#![cfg(unix)]
//! SOURCE ONLY: every test below is UNRUN. Real Unix transport, synthetic repository only.
//! Executor must provide CONTACTS_SOCKET_TEST_ROOT: an existing task-private absolute directory.
//! No DB, Node, real second UID, production environment or external socket is used.

use std::{
    fs::{self, DirBuilder},
    io::{Read, Write},
    os::unix::{fs::{DirBuilderExt, MetadataExt, PermissionsExt, symlink}, net::UnixStream},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, atomic::{AtomicBool, AtomicUsize, Ordering}},
    time::Duration,
};

use churchmgt_contacts::{
    access::{ContactActor, Role, RowScope, row_scope},
    contacts::ContactListResponse,
    query::ContactListQuery,
    repository::RepositoryError,
    service::{BoundService, EnabledConfig, ListBackend, ListFuture, ServiceConfig, ServiceCounters, local_uid},
};
use serde_json::{Value, json};
use tokio::{sync::oneshot, task::JoinHandle, time::{Instant, sleep, timeout}};

const USER: &str = "00000000-0000-4000-8000-000000000001";
const PERSON: &str = "00000000-0000-4000-8000-000000000002";
const GROUP: &str = "00000000-0000-4000-8000-000000000003";
static NEXT: AtomicUsize = AtomicUsize::new(0);

struct Fixture { path: PathBuf }
impl Fixture {
    fn new() -> Self {
        let root = PathBuf::from(std::env::var_os("CONTACTS_SOCKET_TEST_ROOT")
            .expect("set CONTACTS_SOCKET_TEST_ROOT to this task's private fixture root"));
        assert!(root.is_absolute());
        let meta = fs::symlink_metadata(&root).unwrap();
        assert!(meta.is_dir() && !meta.file_type().is_symlink());
        let path = root.join(format!("s{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::SeqCst)));
        DirBuilder::new().mode(0o700).create(&path).unwrap();
        assert!(path.join("s").as_os_str().len() <= 103, "fixture socket path must fit frozen transport limit");
        Self { path }
    }
    fn socket(&self) -> PathBuf { self.path.join("s") }
    fn config(&self) -> ServiceConfig {
        let uid = local_uid().unwrap();
        assert_ne!(uid, 0, "do not run private Unix tests as root");
        ServiceConfig {
            socket_path: self.socket(), expected_uid: uid,
            request_timeout: Duration::from_millis(800), connection_timeout: Duration::from_secs(2),
            max_body_bytes: 4096, max_response_bytes: 4096, max_connections: 4, max_in_flight: 2,
        }
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        // Only this test's unique generated subtree. Failures are not hidden on normal test exit.
        if let Err(e) = fs::remove_dir_all(&self.path) {
            if !std::thread::panicking() { panic!("fixture cleanup failed: {e}"); }
        }
    }
}

struct SyntheticRepository {
    calls: AtomicUsize,
    active: AtomicUsize,
    drops: AtomicUsize,
    block: AtomicBool,
    fail: AtomicBool,
    scopes: Mutex<Vec<RowScope>>,
    roles: Mutex<Vec<Vec<Role>>>,
}
impl SyntheticRepository {
    fn new() -> Arc<Self> {
        Arc::new(Self { calls: AtomicUsize::new(0), active: AtomicUsize::new(0), drops: AtomicUsize::new(0),
            block: AtomicBool::new(false), fail: AtomicBool::new(false), scopes: Mutex::new(Vec::new()),
            roles: Mutex::new(Vec::new()) })
    }
}
struct CallGuard<'a>(&'a SyntheticRepository);
impl Drop for CallGuard<'_> {
    fn drop(&mut self) {
        self.0.active.fetch_sub(1, Ordering::SeqCst);
        self.0.drops.fetch_add(1, Ordering::SeqCst);
    }
}
impl ListBackend for SyntheticRepository {
    fn list<'a>(&'a self, actor: &'a ContactActor, query: &'a ContactListQuery) -> ListFuture<'a> {
        Box::pin(async move {
            self.calls.fetch_add(1, Ordering::SeqCst);
            self.active.fetch_add(1, Ordering::SeqCst);
            let _guard = CallGuard(self);
            assert_eq!(actor.user_id.to_string(), USER);
            assert_eq!(actor.person_id.to_string(), PERSON);
            self.scopes.lock().unwrap().push(row_scope(Some(actor)).unwrap());
            self.roles.lock().unwrap().push(actor.roles.clone());
            if self.block.load(Ordering::SeqCst) { std::future::pending::<()>().await; }
            if self.fail.load(Ordering::SeqCst) {
                return Err(RepositoryError::InvalidStoredValue("synthetic-private-detail"));
            }
            let window = query.validate().map_err(RepositoryError::Query)?;
            Ok(ContactListResponse { items: Vec::new(), pagination: window.pagination(0) })
        })
    }
}

struct Running {
    path: PathBuf,
    counters: Arc<ServiceCounters>,
    stop: Option<oneshot::Sender<()>>,
    task: Option<JoinHandle<std::io::Result<()>>>,
}
impl Running {
    fn start(config: ServiceConfig, backend: Arc<SyntheticRepository>) -> Self {
        let path = config.socket_path.clone();
        let service = BoundService::bind(config, backend).unwrap();
        let counters = service.counters();
        let (stop, stopped) = oneshot::channel();
        let task = tokio::spawn(service.run(async { let _ = stopped.await; }));
        Self { path, counters, stop: Some(stop), task: Some(task) }
    }
    async fn finish(mut self) {
        self.stop.take().unwrap().send(()).unwrap();
        let task = self.task.as_mut().unwrap();
        timeout(Duration::from_secs(4), task).await.expect("bounded service shutdown").unwrap().unwrap();
        self.task.take();
        assert_eq!(self.counters.active_connections.load(Ordering::SeqCst), 0);
    }
}
impl Drop for Running {
    fn drop(&mut self) {
        if let Some(stop) = self.stop.take() { let _ = stop.send(()); }
        if let Some(task) = self.task.take() { task.abort(); }
    }
}

fn payload() -> Value {
    json!({"actor": {"userId": USER, "personId": PERSON, "roles": ["member"], "assignments": []},
        "query": {"page": 1, "pageSize": 20}})
}
fn raw_request(method: &str, path: &str, body: &[u8]) -> Vec<u8> {
    let mut bytes = format!("{method} {path} HTTP/1.1\r\nHost: private\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).into_bytes();
    bytes.extend_from_slice(body);
    bytes
}
fn open(path: &Path) -> UnixStream {
    let stream = UnixStream::connect(path).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(4))).unwrap();
    stream.set_write_timeout(Some(Duration::from_secs(4))).unwrap();
    stream
}
fn read_closed(mut stream: UnixStream) -> Vec<u8> {
    let mut result = Vec::new();
    let mut buf = [0u8; 2048];
    loop {
        match stream.read(&mut buf) {
            Ok(0) => return result,
            Ok(n) => { result.extend_from_slice(&buf[..n]); assert!(result.len() <= 32_768); },
            Err(e) if matches!(e.kind(), std::io::ErrorKind::ConnectionReset | std::io::ErrorKind::BrokenPipe) => return result,
            Err(e) => panic!("connection was not closed within bound: {e}"),
        }
    }
}
async fn exchange(path: &Path, bytes: Vec<u8>) -> Vec<u8> {
    let path = path.to_owned();
    timeout(Duration::from_secs(5), tokio::task::spawn_blocking(move || {
        let mut stream = open(&path);
        if let Err(e) = stream.write_all(&bytes) {
            assert!(matches!(e.kind(), std::io::ErrorKind::BrokenPipe | std::io::ErrorKind::ConnectionReset));
        }
        read_closed(stream)
    })).await.unwrap().unwrap()
}
fn status(bytes: &[u8]) -> u16 {
    let head = std::str::from_utf8(bytes).unwrap();
    head.split_whitespace().nth(1).expect("HTTP status line").parse().unwrap()
}
fn response_body(bytes: &[u8]) -> &[u8] {
    let i = bytes.windows(4).position(|s| s == b"\r\n\r\n").unwrap();
    &bytes[i + 4..]
}
async fn post(path: &Path, value: &Value) -> Vec<u8> {
    exchange(path, raw_request("POST", "/internal/contacts/list", &serde_json::to_vec(value).unwrap())).await
}
async fn eventually(mut predicate: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(3);
    while !predicate() {
        assert!(Instant::now() < deadline, "observable state did not reach expected bound");
        sleep(Duration::from_millis(5)).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn matching_uid_exact_wire_and_roles() {
    let fixture = Fixture::new();
    let backend = SyntheticRepository::new();
    let server = Running::start(fixture.config(), backend.clone());
    assert_eq!(fs::symlink_metadata(&server.path).unwrap().mode() & 0o777, 0o600);
    let output = post(&server.path, &payload()).await;
    assert_eq!(status(&output), 200);
    assert!(String::from_utf8_lossy(&output).to_ascii_lowercase().contains("content-type: application/json\r\n"));
    assert_eq!(serde_json::from_slice::<Value>(response_body(&output)).unwrap(),
        json!({"items": [], "pagination": {"page": 1, "pageSize": 20, "total": 0, "totalPages": 0}}));
    assert_eq!(backend.scopes.lock().unwrap()[0], RowScope::SelfOnly(PERSON.parse().unwrap()));
    let mut value = payload();
    value["actor"]["assignments"] = json!([{"role":"admin"}]);
    assert_eq!(status(&post(&server.path, &value).await), 200);
    assert_eq!(backend.scopes.lock().unwrap()[1], RowScope::SelfOnly(PERSON.parse().unwrap()));
    for (name, role) in [("super_admin", Role::SuperAdmin), ("admin", Role::Admin),
        ("group_leader", Role::GroupLeader), ("member", Role::Member)] {
        value["actor"]["roles"] = json!([name]);
        value["actor"]["assignments"] = json!([{"role": name, "scopeType": null, "scopeId": null}]);
        value["query"] = json!({"page": 2, "pageSize": 3, "q": "test", "group": GROUP, "type":"member"});
        let output = post(&server.path, &value).await;
        assert_eq!(status(&output), 200);
        assert_eq!(serde_json::from_slice::<Value>(response_body(&output)).unwrap()["pagination"]["page"], 2);
        assert_eq!(backend.roles.lock().unwrap().last().unwrap(), &vec![role]);
    }
    assert_eq!(backend.scopes.lock().unwrap()[4], RowScope::Leader(Vec::new()));
    assert_eq!(server.counters.rejected_peer.load(Ordering::SeqCst), 0);
    server.finish().await;
    assert!(!fixture.socket().exists(), "own socket must be removed after shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn configured_uid_mismatch_precedes_http_and_handler() {
    let fixture = Fixture::new();
    let backend = SyntheticRepository::new();
    let mut config = fixture.config();
    config.expected_uid = if config.expected_uid == 1 { 2 } else { 1 };
    let server = Running::start(config, backend.clone());
    let output = exchange(&server.path, b"deliberately not HTTP or JSON".to_vec()).await;
    assert!(output.is_empty());
    eventually(|| server.counters.rejected_peer.load(Ordering::SeqCst) == 1).await;
    assert_eq!(server.counters.handler_calls.load(Ordering::SeqCst), 0);
    assert_eq!(server.counters.admitted.load(Ordering::SeqCst), 0);
    assert_eq!(backend.calls.load(Ordering::SeqCst), 0);
    server.finish().await;
    // Same actual UID, different configured expected UID: NOT a second-OS-user test.
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn malformed_roles_bounds_and_statuses() {
    let fixture = Fixture::new();
    let backend = SyntheticRepository::new();
    let server = Running::start(fixture.config(), backend.clone());
    let mut cases = Vec::new();
    for roles in [json!(["owner"]), json!(["member", "owner"]), json!(null)] {
        let mut value = payload(); value["actor"]["roles"] = roles; cases.push((value, 400));
    }
    let mut missing = payload(); missing["actor"].as_object_mut().unwrap().remove("roles"); cases.push((missing, 400));
    let mut empty = payload(); empty["actor"]["roles"] = json!([]); cases.push((empty, 403));
    for key in ["userId", "personId"] {
        let mut nil = payload(); nil["actor"][key] = json!("00000000-0000-0000-0000-000000000000"); cases.push((nil, 403));
        let mut bad = payload(); bad["actor"][key] = json!("bad-uuid"); cases.push((bad, 400));
    }
    for (key, bad) in [("page", json!(0)), ("page", json!(1.5)), ("page", json!(1e30)),
        ("pageSize", json!(0)), ("pageSize", json!(101)), ("pageSize", json!("20")),
        ("q", json!("x".repeat(161))), ("q", json!(null)), ("group", json!("invalid")),
        ("type", json!("unknown")), ("extra", json!(true))] {
        let mut value = payload(); value["query"][key] = bad; cases.push((value, 400));
    }
    for target in ["actor", "query"] {
        let mut value = payload(); value[target]["unknown"] = json!(1); cases.push((value, 400));
    }
    for assignment in [json!({"role":"owner"}), json!({"role":"member","scopeId":"bad"}),
        json!({"role":"member","extra":true})] {
        let mut value = payload(); value["actor"]["assignments"] = json!([assignment]); cases.push((value, 400));
    }
    let mut extra = payload(); extra["unexpected"] = json!(1); cases.push((extra, 400));
    for (value, expected) in cases {
        assert_eq!(status(&post(&server.path, &value).await), expected, "case: {value}");
    }
    for raw in [b"{".as_slice(), b"\xff".as_slice(), b"[]".as_slice(),
        br#"{"actor":{},"actor":{},"query":{}}"#.as_slice()] {
        assert_eq!(status(&exchange(&server.path, raw_request("POST", "/internal/contacts/list", raw)).await), 400);
    }
    assert_eq!(status(&exchange(&server.path, raw_request("POST", "/internal/contacts/list", &vec![b' '; 4097])).await), 413);
    assert_eq!(status(&exchange(&server.path, raw_request("GET", "/internal/contacts/list", b"")).await), 405);
    assert_eq!(status(&exchange(&server.path, raw_request("POST", "/missing", b"{}")).await), 404);
    assert_eq!(status(&exchange(&server.path, raw_request("POST", "/internal/contacts/list?admin=1", b"{}")).await), 400);
    assert_eq!(backend.calls.load(Ordering::SeqCst), 0);
    assert_eq!(status(&post(&server.path, &payload()).await), 200, "rejections must release capacity");
    server.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn request_overload_timeout_drops_future_and_recovers() {
    let fixture = Fixture::new();
    let backend = SyntheticRepository::new();
    backend.block.store(true, Ordering::SeqCst);
    let mut config = fixture.config(); config.max_in_flight = 1;
    let server = Running::start(config, backend.clone());
    let path = server.path.clone();
    let first = tokio::spawn(async move { post(&path, &payload()).await });
    eventually(|| backend.active.load(Ordering::SeqCst) == 1).await;
    assert_eq!(status(&post(&server.path, &payload()).await), 503);
    assert_eq!(backend.calls.load(Ordering::SeqCst), 1);
    assert_eq!(status(&first.await.unwrap()), 504);
    eventually(|| backend.active.load(Ordering::SeqCst) == 0).await;
    assert_eq!(backend.drops.load(Ordering::SeqCst), 1);
    backend.block.store(false, Ordering::SeqCst);
    assert_eq!(status(&post(&server.path, &payload()).await), 200);
    server.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn slow_headers_connection_capacity_and_absolute_deadline() {
    let fixture = Fixture::new();
    let backend = SyntheticRepository::new();
    let mut config = fixture.config();
    config.max_connections = 1; config.max_in_flight = 1;
    config.request_timeout = Duration::from_millis(500); config.connection_timeout = Duration::from_millis(1200);
    let server = Running::start(config, backend.clone());
    let mut slow = open(&server.path);
    slow.write_all(b"POST /internal/contacts/list HTTP/1.1\r\nHost:").unwrap();
    eventually(|| server.counters.active_connections.load(Ordering::SeqCst) == 1).await;
    let output = post(&server.path, &payload()).await;
    assert!(output.is_empty(), "pre-HTTP capacity rejects by closing transport");
    assert_eq!(server.counters.rejected_capacity.load(Ordering::SeqCst), 1);
    assert_eq!(server.counters.handler_calls.load(Ordering::SeqCst), 0);
    let start = Instant::now();
    let bytes = tokio::task::spawn_blocking(move || read_closed(slow)).await.unwrap();
    assert!(bytes.is_empty());
    assert!(start.elapsed() < Duration::from_secs(3));
    eventually(|| server.counters.active_connections.load(Ordering::SeqCst) == 0).await;
    assert_eq!(status(&post(&server.path, &payload()).await), 200);
    server.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn stalled_body_timeout_and_client_drop_release_capacity() {
    let fixture = Fixture::new();
    let backend = SyntheticRepository::new();
    let mut config = fixture.config(); config.max_connections = 1; config.max_in_flight = 1;
    let server = Running::start(config, backend.clone());
    let bytes = b"POST /internal/contacts/list HTTP/1.1\r\nHost: private\r\nContent-Type: application/json\r\nContent-Length: 100\r\nConnection: close\r\n\r\n{".to_vec();
    assert_eq!(status(&exchange(&server.path, bytes).await), 504);
    eventually(|| server.counters.active_connections.load(Ordering::SeqCst) == 0).await;
    assert_eq!(backend.calls.load(Ordering::SeqCst), 0);
    backend.block.store(true, Ordering::SeqCst);
    let mut client = open(&server.path);
    client.write_all(&raw_request("POST", "/internal/contacts/list", &serde_json::to_vec(&payload()).unwrap())).unwrap();
    eventually(|| backend.active.load(Ordering::SeqCst) == 1).await;
    drop(client);
    eventually(|| backend.active.load(Ordering::SeqCst) == 0
        && server.counters.active_connections.load(Ordering::SeqCst) == 0).await;
    assert_eq!(backend.drops.load(Ordering::SeqCst), 1);
    backend.block.store(false, Ordering::SeqCst);
    assert_eq!(status(&post(&server.path, &payload()).await), 200);
    server.finish().await;
    // Drop is guaranteed by the absolute/request bound; prompt DB rollback is still UNRUN.
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn output_cap_and_internal_errors_are_generic() {
    let fixture = Fixture::new();
    let backend = SyntheticRepository::new();
    let mut config = fixture.config(); config.max_response_bytes = 16;
    let server = Running::start(config, backend.clone());
    let output = post(&server.path, &payload()).await;
    assert_eq!(status(&output), 500);
    assert!(response_body(&output).is_empty(), "partial serialized success must not escape");
    server.finish().await;
    backend.fail.store(true, Ordering::SeqCst);
    let server = Running::start(fixture.config(), backend.clone());
    let output = post(&server.path, &payload()).await;
    assert_eq!(status(&output), 500);
    assert!(!String::from_utf8_lossy(&output).contains("synthetic-private-detail"));
    assert!(response_body(&output).is_empty());
    server.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn unsafe_parents_preexisting_paths_and_symlinks_are_preserved() {
    let fixture = Fixture::new();
    let config = fixture.config();
    let backend = SyntheticRepository::new();
    fs::write(&config.socket_path, b"keep file").unwrap();
    assert!(BoundService::bind(config.clone(), backend.clone()).is_err());
    assert_eq!(fs::read(&config.socket_path).unwrap(), b"keep file");
    fs::remove_file(&config.socket_path).unwrap();
    let old = std::os::unix::net::UnixListener::bind(&config.socket_path).unwrap();
    let inode = fs::symlink_metadata(&config.socket_path).unwrap().ino();
    assert!(BoundService::bind(config.clone(), backend.clone()).is_err());
    assert_eq!(fs::symlink_metadata(&config.socket_path).unwrap().ino(), inode);
    drop(old); fs::remove_file(&config.socket_path).unwrap();
    let target = fixture.path.join("target"); fs::write(&target, b"keep target").unwrap();
    symlink(&target, &config.socket_path).unwrap();
    assert!(BoundService::bind(config.clone(), backend.clone()).is_err());
    assert_eq!(fs::read_link(&config.socket_path).unwrap(), target);
    assert_eq!(fs::read(&target).unwrap(), b"keep target");
    fs::remove_file(&config.socket_path).unwrap();
    for mode in [0o755, 0o770, 0o1700] {
        fs::set_permissions(&fixture.path, fs::Permissions::from_mode(mode)).unwrap();
        assert!(BoundService::bind(config.clone(), backend.clone()).is_err());
        assert!(!config.socket_path.exists());
    }
    fs::set_permissions(&fixture.path, fs::Permissions::from_mode(0o700)).unwrap();
    let real = fixture.path.join("real"); DirBuilder::new().mode(0o700).create(&real).unwrap();
    let link = fixture.path.join("link"); symlink(&real, &link).unwrap();
    let mut linked = config.clone(); linked.socket_path = link.join("s");
    assert!(BoundService::bind(linked, backend.clone()).is_err());
    let service = BoundService::bind(config, backend).unwrap();
    drop(service);
    assert!(!fixture.socket().exists());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn own_socket_cleanup_preserves_replacement_file_and_socket() {
    let fixture = Fixture::new();
    let backend = SyntheticRepository::new();
    let server = Running::start(fixture.config(), backend.clone());
    assert_eq!(status(&post(&server.path, &payload()).await), 200);
    fs::remove_file(&server.path).unwrap();
    fs::write(&server.path, b"replacement").unwrap();
    server.finish().await;
    assert_eq!(fs::read(fixture.socket()).unwrap(), b"replacement");
    fs::remove_file(fixture.socket()).unwrap();
    let server = Running::start(fixture.config(), backend);
    fs::remove_file(&server.path).unwrap();
    let replacement = std::os::unix::net::UnixListener::bind(&server.path).unwrap();
    let meta = fs::symlink_metadata(&server.path).unwrap();
    server.finish().await;
    let after = fs::symlink_metadata(fixture.socket()).unwrap();
    assert_eq!((after.dev(), after.ino()), (meta.dev(), meta.ino()));
    drop(replacement);
    fs::remove_file(fixture.socket()).unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn shutdown_and_task_abort_drop_in_flight_work() {
    let fixture = Fixture::new();
    let backend = SyntheticRepository::new(); backend.block.store(true, Ordering::SeqCst);
    for abort in [false, true] {
        let mut server = Running::start(fixture.config(), backend.clone());
        let path = server.path.clone();
        let client = tokio::spawn(async move { post(&path, &payload()).await });
        eventually(|| backend.active.load(Ordering::SeqCst) == 1).await;
        if abort {
            server.task.as_ref().unwrap().abort();
            let result = timeout(Duration::from_secs(4), server.task.take().unwrap()).await.unwrap();
            assert!(result.unwrap_err().is_cancelled());
            eventually(|| server.counters.active_connections.load(Ordering::SeqCst) == 0).await;
        } else { server.finish().await; }
        eventually(|| backend.active.load(Ordering::SeqCst) == 0).await;
        let _ = timeout(Duration::from_secs(4), client).await.unwrap().unwrap();
        assert!(!fixture.socket().exists());
    }
    assert_eq!(backend.drops.load(Ordering::SeqCst), 2);
}

#[test]
fn disabled_default_and_required_config_without_runtime() {
    let mut reads = Vec::new();
    assert!(EnabledConfig::from_lookup(|key| { reads.push(key.to_owned()); None }).unwrap().is_none());
    assert_eq!(reads, vec!["CONTACTS_RUST_ENABLED"]);
    assert!(EnabledConfig::from_lookup(|key| {
        assert_eq!(key, "CONTACTS_RUST_ENABLED"); Some("false".into())
    }).unwrap().is_none());
    assert!(EnabledConfig::from_lookup(|_| Some("yes".into())).is_err());
    assert!(EnabledConfig::from_lookup(|key| (key == "CONTACTS_RUST_ENABLED").then(|| "true".into())).is_err());
    let fixture = Fixture::new();
    let settings = vec![
        ("CONTACTS_RUST_ENABLED", "true".to_owned()),
        ("CONTACTS_RUST_SOCKET_PATH", fixture.socket().to_str().unwrap().to_owned()),
        ("CONTACTS_RUST_EXPECTED_UID", "1234".to_owned()),
        ("CONTACTS_RUST_REQUEST_TIMEOUT_MS", "200".to_owned()),
        ("CONTACTS_RUST_CONNECTION_TIMEOUT_MS", "500".to_owned()),
        ("CONTACTS_RUST_MAX_BODY_BYTES", "4096".to_owned()),
        ("CONTACTS_RUST_MAX_RESPONSE_BYTES", "4096".to_owned()),
        ("CONTACTS_RUST_MAX_CONNECTIONS", "4".to_owned()),
        ("CONTACTS_RUST_MAX_IN_FLIGHT", "2".to_owned()),
        ("CONTACTS_RUST_DB_POOL_LIMIT", "1".to_owned()),
        ("CONTACTS_RUST_DB_APP_ROLE", "pacams_app".to_owned()),
        // Intentionally invalid URL, no credential. Pure parsing must not connect/construct a pool.
        ("CONTACTS_RUST_DATABASE_URL", "synthetic-not-a-database-url".to_owned()),
    ];
    assert!(EnabledConfig::from_lookup(|key| settings.iter().find(|(k, _)| *k == key).map(|(_, v)| v.clone())).unwrap().is_some());
    for missing in settings.iter().skip(1).map(|(k, _)| *k) {
        assert!(EnabledConfig::from_lookup(|key| settings.iter().find(|(k, _)| *k == key && *k != missing)
            .map(|(_, v)| v.clone())).is_err(), "required {missing}");
    }
    for (key, bad) in [("CONTACTS_RUST_EXPECTED_UID", "0"), ("CONTACTS_RUST_EXPECTED_UID", "4294967295"),
        ("CONTACTS_RUST_REQUEST_TIMEOUT_MS", "500"), ("CONTACTS_RUST_CONNECTION_TIMEOUT_MS", "60001"),
        ("CONTACTS_RUST_MAX_BODY_BYTES", "65537"), ("CONTACTS_RUST_MAX_RESPONSE_BYTES", "8388609"),
        ("CONTACTS_RUST_MAX_CONNECTIONS", "0"), ("CONTACTS_RUST_MAX_IN_FLIGHT", "5"),
        ("CONTACTS_RUST_DB_POOL_LIMIT", "0"), ("CONTACTS_RUST_DB_POOL_LIMIT", "3"),
        ("CONTACTS_RUST_DB_APP_ROLE", "bad-role"), ("CONTACTS_RUST_SOCKET_PATH", "relative/s")] {
        assert!(EnabledConfig::from_lookup(|name| if name == key { Some(bad.into()) }
            else { settings.iter().find(|(k, _)| *k == name).map(|(_, v)| v.clone()) }).is_err(), "invalid {key}");
    }
    assert!(!fixture.socket().exists());
}
