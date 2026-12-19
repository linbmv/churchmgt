//! Real PG17 acceptance. Run only through tools/church-pg17-acceptance.sh.
//! Repository assertions use public library calls; direct SQL probes are labelled separately.
use churchmgt_contacts::{
    access::{AccessError, ContactActor, Role, RoleAssignment},
    query::{ContactListQuery, PersonType},
    repository::{AppRole, ContactsRepository, RepositoryError},
};
use serde_json::{json, Value};
use sqlx::{postgres::{PgConnectOptions, PgPoolOptions, PgSslMode}, PgPool, Postgres, Row, Transaction};
use std::{os::unix::fs::{FileTypeExt, MetadataExt, PermissionsExt}, path::PathBuf, time::Duration};
use uuid::Uuid;

const SHARED_PHONE: &str = "+00000001001";
const MEMBER_PHONE: &str = "00123456789";

fn id(kind: u32, number: u32) -> Uuid {
    Uuid::parse_str(&format!("{kind}0000000-0000-0000-0000-{number:012}")).unwrap()
}
fn actor(number: u32, role: Role, groups: &[u32]) -> ContactActor {
    ContactActor {
        user_id: id(3, number), person_id: id(1, number), roles: vec![role],
        assignments: groups.iter().map(|g| RoleAssignment {
            role: Role::GroupLeader, scope_type: Some("group".into()), scope_id: Some(id(2, *g)),
        }).collect(),
    }
}
fn options() -> PgConnectOptions {
    // Never parse a supplied URL, use pgpass, or fall back to TCP/external sockets.
    for (name, _) in std::env::vars_os() {
        let name = name.to_string_lossy();
        assert!(!name.starts_with("PG") && name != "DATABASE_URL" && name != "DATABASE_APP_ROLE",
            "external connection configuration is forbidden: {name}");
    }
    let repo = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().parent().unwrap().canonicalize().unwrap();
    let task = repo.parent().unwrap();
    let fixture = PathBuf::from(std::env::var_os("CHURCH_PG17_FIXTURE").expect("run the private fixture runner"));
    let canonical = fixture.canonicalize().unwrap();
    assert_eq!(fixture, canonical, "fixture must have no symlink components");
    assert_eq!(fixture.parent().unwrap(), task.join("pg17"));
    assert!(fixture.file_name().unwrap().to_str().unwrap().starts_with("f."));
    assert_eq!(std::fs::read_to_string(fixture.join("marker")).unwrap(), "CHURCH-PG17-VERIFY1\n");
    assert_eq!(std::fs::read_to_string(fixture.join("data/PG_VERSION")).unwrap().trim(), "17");
    for path in [&fixture, &fixture.join("s"), &fixture.join("data")] {
        let meta = path.symlink_metadata().unwrap();
        assert!(meta.is_dir() && !meta.file_type().is_symlink());
        assert_eq!(meta.uid(), task.metadata().unwrap().uid());
        assert_ne!(meta.uid(), 0, "fixture may not run as root");
        assert_eq!(meta.permissions().mode() & 0o777, 0o700);
    }
    assert!(fixture.join("s/.s.PGSQL.5432").symlink_metadata().unwrap().file_type().is_socket());
    let postmaster = std::fs::read_to_string(fixture.join("data/postmaster.pid")).unwrap();
    assert_eq!(postmaster.lines().nth(1).unwrap(), fixture.join("data").to_str().unwrap());
    assert_eq!(postmaster.lines().nth(4).unwrap(), fixture.join("s").to_str().unwrap());
    PgConnectOptions::new_without_pgpass()
        .socket(fixture.join("s")).host(fixture.join("s").to_str().unwrap()).port(5432)
        .username("church_fixture_login").database("church_fixture")
        .ssl_mode(PgSslMode::Disable).application_name("church_pg17_acceptance")
        .options([("statement_timeout", "5000"), ("lock_timeout", "250"), ("timezone", "UTC")])
}
async fn pool() -> PgPool {
    PgPoolOptions::new().max_connections(1).min_connections(0)
        .idle_timeout(None).max_lifetime(None).acquire_timeout(Duration::from_secs(3))
        .connect_with(options()).await.expect("fixture connection (environment failure)")
}
fn repository(pool: &PgPool) -> ContactsRepository {
    ContactsRepository::new(pool.clone(), AppRole::default())
}
async fn list(pool: &PgPool, actor: &ContactActor, query: ContactListQuery) -> Value {
    let response = repository(pool).list(Some(actor), &query).await.expect("real repository list");
    let value = serde_json::to_value(response).unwrap();
    println!("repository user={} response={value}", actor.user_id);
    value
}
fn assert_page(value: &Value, ids: &[u32], total: u64, page: u64, size: u64) {
    assert_eq!(value["items"].as_array().unwrap().iter().map(|v| v["id"].as_str().unwrap()).collect::<Vec<_>>(),
        ids.iter().map(|n| id(1, *n).to_string()).collect::<Vec<_>>());
    assert_eq!(value["pagination"], json!({"page":page,"pageSize":size,"total":total,"totalPages":total.div_ceil(size)}));
    assert_eq!(value.as_object().unwrap().len(), 2);
}
fn assert_full(value: &Value, number: u32, name: &str, kind: &str, groups: &[u32], phone: Option<&str>) {
    let item = value["items"].as_array().unwrap().iter().find(|v| v["id"] == id(1, number).to_string()).unwrap();
    assert_eq!(item, &json!({"id":id(1, number),"displayName":name,"personType":kind,
        "groupIds":groups.iter().map(|n| id(2,*n)).collect::<Vec<_>>(),"primaryPhone":phone}));
}
async fn context(tx: &mut Transaction<'_, Postgres>, actor: &ContactActor) {
    sqlx::query("SET LOCAL ROLE pacams_app").execute(&mut **tx).await.unwrap();
    sqlx::query("SELECT set_config('app.user_id',$1,true), set_config('app.person_id',$2,true), set_config('app.roles',$3,true), set_config('app.assignments',$4,true), set_config('app.auth_flow','false',true)")
        .bind(actor.user_id.to_string()).bind(actor.person_id.to_string())
        .bind(serde_json::to_string(&actor.roles).unwrap()).bind(serde_json::to_string(&actor.assignments).unwrap())
        .execute(&mut **tx).await.unwrap();
}
async fn clean_context(pool: &PgPool, expected_pid: Option<i32>) -> i32 {
    let row = sqlx::query("SELECT pg_backend_pid() AS pid, current_user::text AS role, session_user::text AS login, current_setting('role') AS local_role, current_setting('transaction_read_only') AS read_only,
        current_setting('app.user_id',true) AS user_id, current_setting('app.person_id',true) AS person_id,
        current_setting('app.roles',true) AS roles, current_setting('app.assignments',true) AS assignments,
        current_setting('app.auth_flow',true) AS auth_flow").fetch_one(pool).await.unwrap();
    let pid: i32 = row.get("pid");
    if let Some(expected) = expected_pid { assert_eq!(pid, expected, "must reuse actual backend, not reconnect"); }
    for field in ["user_id", "person_id", "roles", "assignments", "auth_flow"] {
        let v: Option<String> = row.get(field);
        assert!(v.as_deref().is_none_or(str::is_empty), "residual {field}: {v:?}");
        println!("post_transaction pid={pid} {field}={v:?}");
    }
    assert_eq!(row.get::<String,_>("role"), "church_fixture_login");
    assert_eq!(row.get::<String,_>("login"), "church_fixture_login");
    assert_eq!(row.get::<String,_>("local_role"), "none");
    assert_eq!(row.get::<String,_>("read_only"), "off");
    println!("post_transaction pid={pid} role=none current_user=church_fixture_login read_only=off");
    pid
}
fn assert_sqlstate(error: sqlx::Error, expected: &str) {
    let db = error.as_database_error().expect("actual database error, not environment/pool failure");
    println!("actual_database_error code={:?} message={}", db.code(), db.message());
    assert_eq!(db.code().as_deref(), Some(expected));
}

#[tokio::test]
async fn pg17_role_scopes_and_fields() {
    let pool = pool().await;
    for (n, role) in [(9, Role::SuperAdmin), (4, Role::Admin)] {
        let v = list(&pool, &actor(n, role, &[]), ContactListQuery::default()).await;
        assert_page(&v, &[1,2,3,4,5,6,9], 7, 1, 20);
        assert_full(&v, 1, "合成阿甲", "member", &[1], Some(SHARED_PHONE));
        assert_full(&v, 2, "Synthetic Bob", "member", &[2], Some(SHARED_PHONE));
        assert_full(&v, 3, "合成共友", "gospel_friend", &[1,2], Some(MEMBER_PHONE));
        assert_full(&v, 5, "Synthetic Future", "member", &[], Some("00000000005"));
        assert_full(&v, 9, "Synthetic Zero", "member", &[], None);
    }
    for (n, group, expected) in [(1,1,vec![1,3]), (2,2,vec![2,3])] {
        let v = list(&pool, &actor(n, Role::GroupLeader, &[group]), ContactListQuery::default()).await;
        assert_page(&v, &expected, 2, 1, 20);
        assert_full(&v, 3, "合成共友", "gospel_friend", &[1,2], Some(MEMBER_PHONE));
    }
    let v = list(&pool, &actor(3, Role::Member, &[]), ContactListQuery::default()).await;
    assert_page(&v, &[3], 1, 1, 20);
    let masked = format!("{}****{}", &MEMBER_PHONE[..3], &MEMBER_PHONE[MEMBER_PHONE.len()-4..]);
    assert_eq!(v["items"][0], json!({"id":id(1,3),"displayName":"合成共友","personType":"gospel_friend",
        "groupIds":[id(2,1),id(2,2)],"maskedPhone":masked}));
    let serialized = serde_json::to_string(&v).unwrap();
    for raw in [MEMBER_PHONE, SHARED_PHONE, "00000000005", "00000009999"] {
        assert!(!serialized.contains(raw), "restricted JSON contains private phone");
    }
    clean_context(&pool, None).await;
    pool.close().await;
}

#[tokio::test]
async fn pg17_filters_pagination_and_shared_identity() {
    let pool = pool().await;
    let admin = actor(4, Role::Admin, &[]);
    let v = list(&pool, &admin, ContactListQuery {page:Some(2.0),page_size:Some(2.0),..Default::default()}).await;
    assert_page(&v, &[3,4], 7, 2, 2);
    assert!(v["items"][1]["primaryPhone"].is_null());
    assert_eq!(v["items"][1]["groupIds"], json!([]));
    let v = list(&pool, &admin, ContactListQuery {page:Some(9.0),page_size:Some(2.0),..Default::default()}).await;
    assert_page(&v, &[], 7, 9, 2);
    let v = list(&pool, &admin, ContactListQuery {group:Some(id(2,1)),..Default::default()}).await;
    assert_page(&v, &[1,3], 2, 1, 20); // today inclusive; future/expired/archived/inactive excluded
    let v = list(&pool, &admin, ContactListQuery {group:Some(id(2,3)),..Default::default()}).await;
    assert_page(&v, &[4], 1, 1, 20); // inactive group eligible, omitted from projection
    assert_eq!(v["items"][0]["groupIds"], json!([]));
    let v = list(&pool, &admin, ContactListQuery {person_type:Some(PersonType::GospelFriend),..Default::default()}).await;
    assert_page(&v, &[3], 1, 1, 20);
    for (q, expected) in [("  BOB  ",vec![2]), ("共友",vec![3]), ("_100%",vec![4]), ("\\",vec![4]), (SHARED_PHONE,vec![])] {
        let v = list(&pool, &admin, ContactListQuery {q:Some(q.into()),..Default::default()}).await;
        assert_page(&v, &expected, expected.len() as u64, 1, 20);
    }
    let v = list(&pool, &admin, ContactListQuery::default()).await;
    assert_ne!(v["items"][0]["id"], v["items"][1]["id"]);
    assert_eq!(v["items"][0]["primaryPhone"], SHARED_PHONE);
    assert_eq!(v["items"][1]["primaryPhone"], SHARED_PHONE);
    pool.close().await;
}

#[tokio::test]
async fn pg17_missing_insufficient_and_wrong_group() {
    let pool = pool().await;
    let repo = repository(&pool);
    // Holding the only connection proves these rejections cannot acquire a DB connection.
    let held = pool.acquire().await.unwrap();
    let result = tokio::time::timeout(Duration::from_secs(1), repo.list(None, &ContactListQuery::default())).await.unwrap();
    assert!(matches!(result, Err(RepositoryError::Access(AccessError::MissingActor))));
    let mut insufficient = actor(3, Role::Member, &[]);
    insufficient.roles.clear();
    let result = tokio::time::timeout(Duration::from_secs(1), repo.list(Some(&insufficient), &ContactListQuery::default())).await.unwrap();
    assert!(matches!(result, Err(RepositoryError::Access(AccessError::InsufficientRole))));
    println!("pre_query_denial MissingActor + InsufficientRole while sole pool connection held; NOT a SQL/RLS denial");
    drop(held);
    let leader = actor(1, Role::GroupLeader, &[1]);
    let v = list(&pool, &leader, ContactListQuery {group:Some(id(2,2)),..Default::default()}).await;
    assert_page(&v, &[3], 1, 1, 20); // A+B survives; B-only cannot appear
    let v = list(&pool, &leader, ContactListQuery {q:Some("Bob".into()),group:Some(id(2,2)),..Default::default()}).await;
    assert_page(&v, &[], 0, 1, 20);
    let v = list(&pool, &actor(1, Role::GroupLeader, &[]), ContactListQuery::default()).await;
    assert_page(&v, &[], 0, 1, 20);
    let v = list(&pool, &actor(3, Role::Member, &[]), ContactListQuery {q:Some("Bob".into()),..Default::default()}).await;
    assert_page(&v, &[], 0, 1, 20);
    // Claims cannot replace live DB assignment checks: member pretending to be admin sees only self.
    let v = list(&pool, &actor(3, Role::Admin, &[]), ContactListQuery::default()).await;
    assert_page(&v, &[3], 1, 1, 20);
    pool.close().await;
}

#[tokio::test]
async fn pg17_runtime_metadata_rls_and_read_only() {
    let pool = pool().await;
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("SET LOCAL ROLE pacams_app").execute(&mut *tx).await.unwrap();
    let row = sqlx::query("SELECT current_user::text AS role, session_user::text AS login,
        current_setting('server_version_num')::int AS version, inet_server_addr() IS NULL AS unix_socket,
        current_setting('listen_addresses') AS listen, (SELECT datcollate FROM pg_database WHERE datname=current_database()) AS locale,
        current_setting('timezone') AS timezone").fetch_one(&mut *tx).await.unwrap();
    assert_eq!(row.get::<String,_>("role"), "pacams_app");
    assert_eq!(row.get::<String,_>("login"), "church_fixture_login");
    assert!((170000..180000).contains(&row.get::<i32,_>("version")));
    assert!(row.get::<bool,_>("unix_socket"));
    assert_eq!(row.get::<String,_>("listen"), "");
    println!("database_metadata version={} role=pacams_app login=church_fixture_login unix_socket=true listen='' locale={} timezone={}",
        row.get::<i32,_>("version"), row.get::<String,_>("locale"), row.get::<String,_>("timezone"));
    for row in sqlx::query("SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolcanlogin, rolinherit FROM pg_roles WHERE rolname IN (current_user,session_user) ORDER BY rolname")
        .fetch_all(&mut *tx).await.unwrap() {
        for flag in ["rolsuper","rolbypassrls","rolcreatedb","rolcreaterole","rolinherit"] {
            assert!(!row.get::<bool,_>(flag), "runtime must not have {flag}");
        }
        println!("runtime_role {} super=false bypassrls=false createdb=false createrole=false inherit=false login={}",row.get::<String,_>("rolname"),row.get::<bool,_>("rolcanlogin"));
    }
    let membership = sqlx::query("SELECT pg_has_role(session_user,'pacams_app','MEMBER') AS app_member, pg_has_role(session_user,'church_fixture_owner','MEMBER') AS owner_member")
        .fetch_one(&mut *tx).await.unwrap();
    assert!(membership.get::<bool,_>("app_member"));
    assert!(!membership.get::<bool,_>("owner_member"));
    sqlx::query("RESET ROLE").execute(&mut *tx).await.unwrap();
    let reset = sqlx::query("SELECT current_user::text AS role, has_table_privilege(current_user,'public.people','SELECT') AS can_select, has_table_privilege(current_user,'public.people','INSERT') AS can_insert")
        .fetch_one(&mut *tx).await.unwrap();
    assert_eq!(reset.get::<String,_>("role"), "church_fixture_login");
    assert!(!reset.get::<bool,_>("can_select"));
    assert!(!reset.get::<bool,_>("can_insert"));
    println!("membership app=true owner=false; RESET ROLE -> church_fixture_login SELECT=false INSERT=false; no owner/superuser escalation");
    sqlx::query("SET LOCAL ROLE pacams_app").execute(&mut *tx).await.unwrap();
    for row in sqlx::query("SELECT c.relname, c.relrowsecurity, pg_get_userbyid(c.relowner)::text AS owner,
        has_table_privilege(current_user,c.oid,'SELECT') AS can_select,
        has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,
        has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,
        has_table_privilege(current_user,c.oid,'DELETE') AS can_delete
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' ORDER BY c.relname")
        .fetch_all(&mut *tx).await.unwrap() {
        assert!(row.get::<bool,_>("relrowsecurity"));
        assert_eq!(row.get::<String,_>("owner"), "church_fixture_owner");
        for flag in ["can_select","can_insert","can_update","can_delete"] { assert!(row.get::<bool,_>(flag)); }
        println!("table={} owner=church_fixture_owner rls=true CRUD_grants=true",row.get::<String,_>("relname"));
    }
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM public.person_phones").fetch_one(&mut *tx).await.unwrap();
    assert_eq!(count,0, "unscoped real RLS must hide phones");
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM public.people").fetch_one(&mut *tx).await.unwrap();
    assert_eq!(count,0, "unscoped real RLS must hide people");
    context(&mut tx, &actor(1,Role::GroupLeader,&[1])).await;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM public.person_phones WHERE person_id=$1")
        .bind(id(1,2)).fetch_one(&mut *tx).await.unwrap();
    assert_eq!(count,0, "actual RLS hides B-only private phone from leader A");
    println!("actual_RLS_select unscoped people=0 phones=0 leader_A_B_only_phones=0 (successful SELECT, not SQL error)");
    tx.rollback().await.unwrap();

    let mut tx = pool.begin().await.unwrap();
    context(&mut tx, &actor(3,Role::Member,&[])).await;
    let err = sqlx::query("INSERT INTO public.people(id,display_name) VALUES ('10000000-0000-0000-0000-000000000099','Synthetic denied')")
        .execute(&mut *tx).await.unwrap_err();
    assert!(err.as_database_error().unwrap().message().contains("row-level security"));
    assert_sqlstate(err,"42501");
    tx.rollback().await.unwrap();

    // Supplemental database enforcement probe. The runner also snapshots ALL public
    // tables around the real repository suite and retains its BEGIN READ ONLY server trace.
    let mut tx = pool.begin_with("BEGIN READ ONLY").await.unwrap();
    context(&mut tx, &actor(4,Role::Admin,&[])).await;
    let read_only: String = sqlx::query_scalar("SHOW transaction_read_only").fetch_one(&mut *tx).await.unwrap();
    assert_eq!(read_only,"on");
    let err = sqlx::query("INSERT INTO public.people(id,display_name) VALUES ('10000000-0000-0000-0000-000000000099','Synthetic denied')")
        .execute(&mut *tx).await.unwrap_err();
    assert_sqlstate(err,"25006");
    tx.rollback().await.unwrap();
    clean_context(&pool,None).await;
    let v = list(&pool,&actor(3,Role::Member,&[]),ContactListQuery::default()).await;
    assert_page(&v,&[3],1,1,20);
    pool.close().await;
}

#[tokio::test]
async fn pg17_single_connection_context_after_database_error() {
    let pool = pool().await;
    let pid = clean_context(&pool,None).await;
    let a = actor(1,Role::GroupLeader,&[1]);
    let b = actor(2,Role::GroupLeader,&[2]);
    for (who, expected) in [(&a,vec![1,3]),(&b,vec![2,3]),(&a,vec![1,3])] {
        let v = list(&pool,who,ContactListQuery::default()).await;
        assert_page(&v,&expected,2,1,20);
        clean_context(&pool,Some(pid)).await;
    }
    // A real non-owner connection blocks people reads. The repository installs actor
    // context before count(*) hits lock_timeout; SQLx must roll back before pool reuse.
    let locker_pool = pool_for_lock().await;
    let mut lock = locker_pool.begin().await.unwrap();
    context(&mut lock,&actor(4,Role::Admin,&[])).await;
    sqlx::query("LOCK TABLE public.people IN ACCESS EXCLUSIVE MODE").execute(&mut *lock).await.unwrap();
    let result = repository(&pool).list(Some(&a),&ContactListQuery::default()).await;
    match result {
        Err(RepositoryError::Database(error)) => assert_sqlstate(error,"55P03"),
        _ => panic!("expected actual count query lock_timeout after context installation"),
    }
    lock.rollback().await.unwrap();
    clean_context(&pool,Some(pid)).await;
    let member = actor(3,Role::Member,&[]);
    let v = list(&pool,&member,ContactListQuery::default()).await;
    assert_page(&v,&[3],1,1,20);
    assert!(v["items"][0].get("primaryPhone").is_none());
    assert!(!v.to_string().contains(MEMBER_PHONE));
    clean_context(&pool,Some(pid)).await;
    let v = list(&pool,&b,ContactListQuery::default()).await;
    assert_page(&v,&[2,3],2,1,20);
    clean_context(&pool,Some(pid)).await;
    locker_pool.close().await;
    pool.close().await;
}
async fn pool_for_lock() -> PgPool { pool().await }
