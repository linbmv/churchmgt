//! Private Unix transport. Only an admitted OS peer may supply the internal actor wire DTO.
//! Same UID trusts an OS principal, not a particular program. No listener starts on import.

use std::{
    future::Future,
    io::{self, Write},
    net::Shutdown,
    os::unix::{ffi::OsStrExt, fs::{FileTypeExt, MetadataExt, PermissionsExt}},
    path::{Path, PathBuf},
    pin::Pin,
    sync::{Arc, Mutex, atomic::{AtomicUsize, Ordering}},
    task::{Context, Poll},
    time::Duration,
};

use axum::{
    body::Bytes,
    extract::{ConnectInfo, DefaultBodyLimit, Request, State, connect_info::Connected, rejection::BytesRejection},
    http::{HeaderMap, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::post,
    serve::{IncomingStream, Listener},
    Router,
};
use serde::{Deserialize, Deserializer};
use sqlx::postgres::PgPoolOptions;
use tokio::{
    io::{AsyncRead, AsyncWrite, ReadBuf},
    net::{UnixListener, UnixStream, unix::SocketAddr},
    sync::{OwnedSemaphorePermit, Semaphore, watch},
    task::JoinHandle,
    time::{Instant, sleep, sleep_until, timeout_at},
};
use uuid::Uuid;

use crate::{
    access::{ContactActor, Role, RoleAssignment, row_scope},
    contacts::ContactListResponse,
    query::{ContactListQuery, PersonType},
    repository::{AppRole, ContactsRepository, RepositoryError},
};

pub const LIST_PATH: &str = "/internal/contacts/list";
const MAX_BODY_BYTES: usize = 65_536;
const MAX_RESPONSE_BYTES: usize = 8_388_608;

#[derive(Clone)]
pub struct ServiceConfig {
    pub socket_path: PathBuf,
    pub expected_uid: u32,
    pub request_timeout: Duration,
    pub connection_timeout: Duration,
    pub max_body_bytes: usize,
    pub max_response_bytes: usize,
    pub max_connections: usize,
    pub max_in_flight: usize,
}

#[derive(Debug)]
pub struct ConfigError(&'static str);
impl std::fmt::Display for ConfigError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "invalid contacts socket configuration: {}", self.0)
    }
}
impl std::error::Error for ConfigError {}

impl ServiceConfig {
    pub fn validate(&self) -> Result<(), ConfigError> {
        let raw = self.socket_path.as_os_str().as_bytes();
        if !self.socket_path.is_absolute() || raw.len() > 103 || raw.contains(&0)
            || raw.split(|b| *b == b'/').skip(1).any(|p| p.is_empty() || p == b"." || p == b"..")
            || self.socket_path.parent().is_none_or(|p| p == Path::new("/")) {
            return Err(ConfigError("socket path"));
        }
        if self.expected_uid == 0 || self.expected_uid == u32::MAX {
            return Err(ConfigError("expected nonroot UID"));
        }
        if self.request_timeout < Duration::from_millis(1)
            || self.request_timeout >= self.connection_timeout
            || self.connection_timeout > Duration::from_secs(60) {
            return Err(ConfigError("request/connection deadline"));
        }
        if !(1..=MAX_BODY_BYTES).contains(&self.max_body_bytes)
            || !(1..=MAX_RESPONSE_BYTES).contains(&self.max_response_bytes) {
            return Err(ConfigError("body/response limit"));
        }
        if !(1..=1024).contains(&self.max_connections)
            || self.max_in_flight == 0 || self.max_in_flight > self.max_connections {
            return Err(ConfigError("connection/request concurrency"));
        }
        Ok(())
    }
}

/// No Debug implementation: configuration can contain a database credential.
pub struct EnabledConfig {
    pub service: ServiceConfig,
    database_url: String,
    app_role: AppRole,
    pool_connections: u32,
}

impl EnabledConfig {
    /// Pure configuration parsing; disabled mode does not inspect any other setting.
    /// The binary handles non-Unicode environment values as invalid, not as absence.
    pub fn from_lookup(mut get: impl FnMut(&str) -> Option<String>) -> Result<Option<Self>, ConfigError> {
        match get("CONTACTS_RUST_ENABLED").as_deref() {
            None | Some("false") => return Ok(None),
            Some("true") => {},
            _ => return Err(ConfigError("CONTACTS_RUST_ENABLED")),
        }
        fn required(get: &mut impl FnMut(&str) -> Option<String>, key: &'static str) -> Result<String, ConfigError> {
            get(key).filter(|s| !s.is_empty()).ok_or(ConfigError(key))
        }
        fn number(get: &mut impl FnMut(&str) -> Option<String>, key: &'static str) -> Result<u64, ConfigError> {
            let raw = required(get, key)?;
            if !raw.bytes().all(|b| b.is_ascii_digit()) { return Err(ConfigError(key)); }
            raw.parse().map_err(|_| ConfigError(key))
        }
        fn size(get: &mut impl FnMut(&str) -> Option<String>, key: &'static str) -> Result<usize, ConfigError> {
            usize::try_from(number(get, key)?).map_err(|_| ConfigError(key))
        }
        let service = ServiceConfig {
            socket_path: required(&mut get, "CONTACTS_RUST_SOCKET_PATH")?.into(),
            expected_uid: u32::try_from(number(&mut get, "CONTACTS_RUST_EXPECTED_UID")?)
                .map_err(|_| ConfigError("CONTACTS_RUST_EXPECTED_UID"))?,
            request_timeout: Duration::from_millis(number(&mut get, "CONTACTS_RUST_REQUEST_TIMEOUT_MS")?),
            connection_timeout: Duration::from_millis(number(&mut get, "CONTACTS_RUST_CONNECTION_TIMEOUT_MS")?),
            max_body_bytes: size(&mut get, "CONTACTS_RUST_MAX_BODY_BYTES")?,
            max_response_bytes: size(&mut get, "CONTACTS_RUST_MAX_RESPONSE_BYTES")?,
            max_connections: size(&mut get, "CONTACTS_RUST_MAX_CONNECTIONS")?,
            max_in_flight: size(&mut get, "CONTACTS_RUST_MAX_IN_FLIGHT")?,
        };
        service.validate()?;
        let pool_connections = u32::try_from(number(&mut get, "CONTACTS_RUST_DB_POOL_LIMIT")?)
            .map_err(|_| ConfigError("CONTACTS_RUST_DB_POOL_LIMIT"))?;
        if pool_connections == 0 || pool_connections > 32 || pool_connections as usize > service.max_in_flight {
            return Err(ConfigError("CONTACTS_RUST_DB_POOL_LIMIT"));
        }
        let database_url = required(&mut get, "CONTACTS_RUST_DATABASE_URL")?;
        let app_role = AppRole::new(&required(&mut get, "CONTACTS_RUST_DB_APP_ROLE")?)
            .map_err(|_| ConfigError("CONTACTS_RUST_DB_APP_ROLE"))?;
        Ok(Some(Self { service, database_url, app_role, pool_connections }))
    }

    /// Invoke only inside the explicitly enabled runtime. min_connections(0) and connect_lazy
    /// configure a real pool without opening a connection. Requests use the existing repository.
    pub fn into_service(self) -> Result<(ServiceConfig, Arc<dyn ListBackend>), ConfigError> {
        let pool = PgPoolOptions::new().min_connections(0).max_connections(self.pool_connections)
            .acquire_timeout(self.service.request_timeout)
            .connect_lazy(&self.database_url).map_err(|_| ConfigError("database URL"))?;
        Ok((self.service, Arc::new(ContactsRepository::new(pool, self.app_role))))
    }
}

pub type ListFuture<'a> = Pin<Box<dyn Future<Output = Result<ContactListResponse, RepositoryError>> + Send + 'a>>;

/// Injection seam for transport tests. The binary always installs ContactsRepository.
pub trait ListBackend: Send + Sync + 'static {
    fn list<'a>(&'a self, actor: &'a ContactActor, query: &'a ContactListQuery) -> ListFuture<'a>;
}
impl ListBackend for ContactsRepository {
    fn list<'a>(&'a self, actor: &'a ContactActor, query: &'a ContactListQuery) -> ListFuture<'a> {
        Box::pin(async move { ContactsRepository::list(self, Some(actor), query).await })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WireRequest { actor: WireActor, query: WireQuery }
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WireActor {
    user_id: Uuid,
    person_id: Uuid,
    roles: Vec<String>,
    assignments: Vec<WireAssignment>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WireAssignment {
    role: String,
    #[serde(default)]
    scope_type: Option<String>,
    #[serde(default)]
    scope_id: Option<Uuid>,
}
fn optional_non_null<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where D: Deserializer<'de>, T: Deserialize<'de> {
    T::deserialize(deserializer).map(Some)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WireQuery {
    #[serde(default, deserialize_with = "optional_non_null")]
    q: Option<String>,
    #[serde(default, deserialize_with = "optional_non_null")]
    group: Option<Uuid>,
    #[serde(rename = "type", default, deserialize_with = "optional_non_null")]
    person_type: Option<PersonType>,
    page: f64,
    page_size: f64,
}
fn known_role(value: &str) -> Result<Role, StatusCode> {
    match value {
        "super_admin" => Ok(Role::SuperAdmin),
        "admin" => Ok(Role::Admin),
        "group_leader" => Ok(Role::GroupLeader),
        "member" => Ok(Role::Member),
        _ => Err(StatusCode::BAD_REQUEST),
    }
}
impl WireRequest {
    fn validate(self) -> Result<(ContactActor, ContactListQuery), StatusCode> {
        if self.actor.roles.len() > 16 || self.actor.assignments.len() > 128 {
            return Err(StatusCode::BAD_REQUEST);
        }
        let roles = self.actor.roles.iter().map(|r| known_role(r)).collect::<Result<Vec<_>, _>>()?;
        let assignments = self.actor.assignments.into_iter().map(|a| {
            if a.scope_type.as_ref().is_some_and(|s| s.len() > 64)
                || a.scope_id.is_some_and(|id| id.is_nil()) {
                return Err(StatusCode::BAD_REQUEST);
            }
            Ok(RoleAssignment { role: known_role(&a.role)?, scope_type: a.scope_type, scope_id: a.scope_id })
        }).collect::<Result<Vec<_>, _>>()?;
        let actor = ContactActor { user_id: self.actor.user_id, person_id: self.actor.person_id, roles, assignments };
        // Preserve existing role precedence/scope logic; assignments alone cannot grant a role.
        row_scope(Some(&actor)).map_err(|_| StatusCode::FORBIDDEN)?;
        let query = ContactListQuery {
            q: self.query.q, group: self.query.group, person_type: self.query.person_type,
            page: Some(self.query.page), page_size: Some(self.query.page_size),
        };
        query.validate().map_err(|_| StatusCode::BAD_REQUEST)?;
        Ok((actor, query))
    }
}

#[derive(Default)]
pub struct ServiceCounters {
    pub admitted: AtomicUsize,
    pub rejected_peer: AtomicUsize,
    pub rejected_capacity: AtomicUsize,
    pub active_connections: AtomicUsize,
    pub handler_calls: AtomicUsize,
}
#[derive(Clone)]
struct AppState {
    config: ServiceConfig,
    backend: Arc<dyn ListBackend>,
    requests: Arc<Semaphore>,
    counters: Arc<ServiceCounters>,
}

// Empty error bodies are deliberate: no SQL, input, credentials or internal diagnostics.
fn error(status: StatusCode) -> Response { status.into_response() }

async fn request_guard(
    State(state): State<AppState>, ConnectInfo(peer): ConnectInfo<Connection>, request: Request, next: Next,
) -> Response {
    state.counters.handler_calls.fetch_add(1, Ordering::SeqCst);
    let mut response = if request.uri().query().is_some() {
        error(StatusCode::BAD_REQUEST)
    } else if let Ok(_permit) = state.requests.clone().try_acquire_owned() {
        let mut closed = peer.state.closed.subscribe();
        let deadline = (Instant::now() + state.config.request_timeout).min(peer.deadline);
        let already_closed = *closed.borrow();
        if already_closed {
            error(StatusCode::SERVICE_UNAVAILABLE)
        } else {
            tokio::select! {
                biased;
                _ = closed.changed() => error(StatusCode::SERVICE_UNAVAILABLE),
                result = timeout_at(deadline, next.run(request)) => {
                    result.unwrap_or_else(|_| error(StatusCode::GATEWAY_TIMEOUT))
                }
            }
        }
    } else {
        error(StatusCode::SERVICE_UNAVAILABLE)
    };
    // Frozen Node adapter uses one request per connection; also bound pipelining/keepalive.
    response.headers_mut().insert(header::CONNECTION, axum::http::HeaderValue::from_static("close"));
    response
}

async fn list(State(state): State<AppState>, headers: HeaderMap, body: Result<Bytes, BytesRejection>) -> Response {
    let content_type = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(';').next()).map(str::trim);
    if !content_type.is_some_and(|s| s.eq_ignore_ascii_case("application/json"))
        || headers.get(header::CONTENT_ENCODING).is_some_and(|v| v.as_bytes() != b"identity") {
        return error(StatusCode::BAD_REQUEST);
    }
    let body = match body {
        Ok(body) => body,
        Err(e) => return error(if e.status() == StatusCode::PAYLOAD_TOO_LARGE {
            StatusCode::PAYLOAD_TOO_LARGE
        } else { StatusCode::BAD_REQUEST }),
    };
    let wire: WireRequest = match serde_json::from_slice(&body) {
        Ok(wire) => wire,
        Err(_) => return error(StatusCode::BAD_REQUEST),
    };
    let (actor, query) = match wire.validate() {
        Ok(input) => input,
        Err(status) => return error(status),
    };
    let response = match state.backend.list(&actor, &query).await {
        Ok(response) => response,
        Err(RepositoryError::Access(_)) => return error(StatusCode::FORBIDDEN),
        Err(RepositoryError::Query(_)) => return error(StatusCode::BAD_REQUEST),
        Err(_) => return error(StatusCode::INTERNAL_SERVER_ERROR),
    };
    let mut output = CappedWriter { bytes: Vec::new(), limit: state.config.max_response_bytes };
    // Serialize directly, preserving RawValue's escaped UTF-16 phone slices.
    if serde_json::to_writer(&mut output, &response).is_err() {
        return error(StatusCode::INTERNAL_SERVER_ERROR);
    }
    (StatusCode::OK, [(header::CONTENT_TYPE, "application/json")], output.bytes).into_response()
}
struct CappedWriter { bytes: Vec<u8>, limit: usize }
impl Write for CappedWriter {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > self.limit.saturating_sub(self.bytes.len()) {
            return Err(io::Error::other("response size limit"));
        }
        self.bytes.extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> io::Result<()> { Ok(()) }
}

/// Tokio's supported peer credential API avoids adding libc/nix or reading /proc.
/// Must be called inside a Tokio runtime. The pair is anonymous and dropped immediately.
pub fn local_uid() -> io::Result<u32> {
    let (left, _right) = UnixStream::pair()?;
    Ok(left.peer_cred()?.uid())
}
fn denied(message: &'static str) -> io::Error { io::Error::new(io::ErrorKind::PermissionDenied, message) }
fn check_parent(path: &Path, uid: u32) -> io::Result<std::fs::Metadata> {
    let parent = path.parent().ok_or_else(|| denied("missing private parent"))?;
    let mut current = PathBuf::new();
    for part in parent.components() {
        current.push(part.as_os_str());
        let meta = std::fs::symlink_metadata(&current)?;
        if !meta.is_dir() || meta.file_type().is_symlink() || (meta.uid() != 0 && meta.uid() != uid) {
            return Err(denied("unsafe socket ancestor"));
        }
        // Root-owned sticky ancestors (e.g. /tmp) protect the private child from other UIDs.
        if meta.mode() & 0o022 != 0 && !(meta.uid() == 0 && meta.mode() & 0o1000 != 0) {
            return Err(denied("writable socket ancestor"));
        }
    }
    let meta = std::fs::symlink_metadata(parent)?;
    if meta.uid() != uid || meta.mode() & 0o7777 != 0o700 {
        return Err(denied("socket parent must be owned and mode 0700"));
    }
    Ok(meta)
}
struct SocketGuard { path: PathBuf, uid: u32, dev: u64, ino: u64, parent_dev: u64, parent_ino: u64 }
impl Drop for SocketGuard {
    fn drop(&mut self) {
        let Ok(parent) = check_parent(&self.path, self.uid) else { return; };
        if (parent.dev(), parent.ino()) != (self.parent_dev, self.parent_ino) { return; }
        let Ok(meta) = std::fs::symlink_metadata(&self.path) else { return; };
        if meta.file_type().is_socket() && meta.uid() == self.uid && (meta.dev(), meta.ino()) == (self.dev, self.ino) {
            // Other processes with this same UID are trusted. No cross-UID path mutation is allowed.
            if std::fs::remove_file(&self.path).is_err() { tracing::warn!("contacts socket cleanup failed"); }
        }
    }
}

struct ConnectionState {
    shutdown_socket: Mutex<Option<std::os::unix::net::UnixStream>>,
    closed: watch::Sender<bool>,
}
impl ConnectionState {
    fn close(&self) {
        // close is idempotent and never retains a lock over an await.
        let socket = self.shutdown_socket.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(socket) = socket { let _ = socket.shutdown(Shutdown::Both); }
        self.closed.send_replace(true);
    }
}
#[derive(Clone)]
struct Connection { state: Arc<ConnectionState>, deadline: Instant }
impl Connected<IncomingStream<'_, PrivateListener>> for Connection {
    fn connect_info(stream: IncomingStream<'_, PrivateListener>) -> Self { stream.io().connection.clone() }
}

struct GuardedIo {
    stream: UnixStream,
    connection: Connection,
    watchdog: JoinHandle<()>,
    _permit: OwnedSemaphorePermit,
    counters: Arc<ServiceCounters>,
}
impl Drop for GuardedIo {
    fn drop(&mut self) {
        self.connection.state.close();
        self.watchdog.abort();
        self.counters.active_connections.fetch_sub(1, Ordering::SeqCst);
        // OwnedSemaphorePermit is released even if a serving task is cancelled or panics.
    }
}
impl AsyncRead for GuardedIo {
    fn poll_read(mut self: Pin<&mut Self>, cx: &mut Context<'_>, buf: &mut ReadBuf<'_>) -> Poll<io::Result<()>> {
        let before = buf.filled().len();
        let had_space = buf.remaining() > 0;
        let result = Pin::new(&mut self.stream).poll_read(cx, buf);
        if matches!(&result, Poll::Ready(Err(_)))
            || (had_space && matches!(&result, Poll::Ready(Ok(()))) && buf.filled().len() == before) {
            self.connection.state.close();
        }
        result
    }
}
impl AsyncWrite for GuardedIo {
    fn poll_write(mut self: Pin<&mut Self>, cx: &mut Context<'_>, bytes: &[u8]) -> Poll<io::Result<usize>> {
        let result = Pin::new(&mut self.stream).poll_write(cx, bytes);
        if matches!(&result, Poll::Ready(Err(_))) { self.connection.state.close(); }
        result
    }
    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        let result = Pin::new(&mut self.stream).poll_flush(cx);
        if matches!(&result, Poll::Ready(Err(_))) { self.connection.state.close(); }
        result
    }
    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_shutdown(cx)
    }
}

struct PrivateListener {
    listener: UnixListener,
    config: ServiceConfig,
    connections: Arc<Semaphore>,
    counters: Arc<ServiceCounters>,
    stop: watch::Sender<bool>,
    _socket: SocketGuard,
}
impl Drop for PrivateListener {
    fn drop(&mut self) { self.stop.send_replace(true); }
}
impl Listener for PrivateListener {
    type Io = GuardedIo;
    type Addr = SocketAddr;
    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        loop {
            let (stream, address) = match self.listener.accept().await {
                Ok(accepted) => accepted,
                Err(_) => { tracing::warn!("contacts socket accept failed"); sleep(Duration::from_millis(50)).await; continue; },
            };
            // SECURITY ORDER: no HTTP service, body parser or actor exists before this check.
            if !stream.peer_cred().is_ok_and(|c| c.uid() == self.config.expected_uid) {
                self.counters.rejected_peer.fetch_add(1, Ordering::SeqCst);
                drop(stream);
                tokio::task::yield_now().await;
                continue;
            }
            let permit = match self.connections.clone().try_acquire_owned() {
                Ok(permit) => permit,
                Err(_) => {
                    self.counters.rejected_capacity.fetch_add(1, Ordering::SeqCst);
                    drop(stream);
                    tokio::task::yield_now().await;
                    continue;
                },
            };
            let prepared = (|| -> io::Result<_> {
                let stream = stream.into_std()?;
                let shutdown_socket = stream.try_clone()?;
                Ok((UnixStream::from_std(stream)?, shutdown_socket))
            })();
            let (stream, shutdown_socket) = match prepared {
                Ok(pair) => pair,
                Err(_) => { drop(permit); sleep(Duration::from_millis(50)).await; continue; },
            };
            let (closed, mut ended) = watch::channel(false);
            let state = Arc::new(ConnectionState { shutdown_socket: Mutex::new(Some(shutdown_socket)), closed });
            let deadline = Instant::now() + self.config.connection_timeout;
            let connection = Connection { state: state.clone(), deadline };
            let mut stopped = self.stop.subscribe();
            // Independent timer: slow headers, stalled bodies, blocked writes and idle peers are
            // bounded even while Hyper is not polling this IO. No detached unbounded watchdog.
            let watchdog = tokio::spawn(async move {
                let already_stopped = *stopped.borrow();
                if !already_stopped {
                    tokio::select! {
                        _ = sleep_until(deadline) => {},
                        _ = stopped.changed() => {},
                        _ = ended.changed() => {},
                    }
                }
                state.close();
            });
            self.counters.admitted.fetch_add(1, Ordering::SeqCst);
            self.counters.active_connections.fetch_add(1, Ordering::SeqCst);
            return (GuardedIo { stream, connection, watchdog, _permit: permit, counters: self.counters.clone() }, address);
        }
    }
    fn local_addr(&self) -> io::Result<Self::Addr> { self.listener.local_addr() }
}

pub struct BoundService { listener: PrivateListener, app: Router, stop: watch::Sender<bool> }
impl BoundService {
    /// Does not create directories, delete stale paths or access the database.
    pub fn bind(config: ServiceConfig, backend: Arc<dyn ListBackend>) -> io::Result<Self> {
        config.validate().map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e))?;
        let uid = local_uid()?;
        if uid == 0 { return Err(denied("contacts socket service requires a nonroot UID")); }
        let parent = check_parent(&config.socket_path, uid)?;
        match std::fs::symlink_metadata(&config.socket_path) {
            Ok(_) => return Err(io::Error::new(io::ErrorKind::AlreadyExists, "socket path already exists")),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {},
            Err(e) => return Err(e),
        }
        let listener = UnixListener::bind(&config.socket_path)?;
        let meta = std::fs::symlink_metadata(&config.socket_path)?;
        if !meta.file_type().is_socket() || meta.uid() != uid { return Err(denied("invalid bound socket")); }
        let socket = SocketGuard { path: config.socket_path.clone(), uid, dev: meta.dev(), ino: meta.ino(),
            parent_dev: parent.dev(), parent_ino: parent.ino() };
        let after = check_parent(&config.socket_path, uid)?;
        if (parent.dev(), parent.ino()) != (after.dev(), after.ino()) { return Err(denied("socket parent changed")); }
        std::fs::set_permissions(&config.socket_path, std::fs::Permissions::from_mode(0o600))?;
        let counters = Arc::new(ServiceCounters::default());
        let state = AppState { requests: Arc::new(Semaphore::new(config.max_in_flight)),
            config: config.clone(), backend, counters: counters.clone() };
        let app = Router::new().route(LIST_PATH, post(list))
            .layer(DefaultBodyLimit::max(config.max_body_bytes))
            .layer(middleware::from_fn_with_state(state.clone(), request_guard)).with_state(state);
        let (stop, _) = watch::channel(false);
        Ok(Self { listener: PrivateListener {
            listener, connections: Arc::new(Semaphore::new(config.max_connections)), config, counters,
            stop: stop.clone(), _socket: socket,
        }, app, stop })
    }
    pub fn counters(&self) -> Arc<ServiceCounters> { self.listener.counters.clone() }
    /// Stop admission, close accepted IO and cancel handlers, then let Axum join its connections.
    pub async fn run(self, shutdown: impl Future<Output = ()> + Send + 'static) -> io::Result<()> {
        let Self { listener, app, stop } = self;
        axum::serve(listener, app.into_make_service_with_connect_info::<Connection>())
            .with_graceful_shutdown(async move { shutdown.await; stop.send_replace(true); }).await
    }
}
