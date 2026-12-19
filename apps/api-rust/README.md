# Contacts-list library and private Unix service candidate

**SOURCE ONLY / UNCOMPILED / NOT ENABLED.** BASE `363661087f4be037194d078b4b2a7ef2ad15f881`. This preliminary candidate adds a Unix-only `contacts-socket` binary around the existing contacts library. Importing the library has no runtime side effects. The binary exits successfully without a runtime, pool or listener unless `CONTACTS_RUST_ENABLED=true`. Node selection/configuration, Vue, schema, roles, repository, query/business logic and Baileys are unchanged. All new tests and all integration/runtime claims are **UNRUN**.

The production implementation of `ListBackend` delegates to `ContactsRepository::list`. An enabled entry constructs a real SQLx pool using `connect_lazy`, `min_connections(0)` and an explicit maximum. No production URL is supplied or used in this source slice. Synthetic repositories appear only in `tests/socket_service.rs`; they return an empty typed response, record actual calls/actors and provide cancellable pending/error behavior. They do not prove DB execution, projection, RLS or phone privacy end to end.

## Wire and trust

The sole business route is `POST /internal/contacts/list`. The body matches the frozen Node adapter:

```json
{"actor":{"userId":"00000000-0000-4000-8000-000000000001","personId":"00000000-0000-4000-8000-000000000002","roles":["member"],"assignments":[]},"query":{"page":1,"pageSize":20}}
```

These UUIDs are synthetic examples. Top-level, actor, assignment and query objects reject unknown and duplicate fields. Actor IDs, roles and assignments are required. Roles explicitly match only `super_admin`, `admin`, `group_leader`, `member`; an unknown value anywhere rejects the entire request with 400, including a mixed known/unknown array. No assignment promotes a role. Empty roles or nil actor identities produce 403 through the unchanged `row_scope` validation. Malformed UUIDs produce 400. Roles are limited to 16 entries, assignments to 128, assignment scopeType to 64 bytes; nil assignment scopeId is rejected. Optional assignment scope fields may be absent or null.

Query `page` and `pageSize` are required because the Node adapter always materializes them. Optional `q`, `group`, `type` may be omitted but cannot be null. Existing validation enforces page >=1, integral numbers, pageSize 1..100, search <=160 Unicode code points and PostgreSQL bigint offset representability. Person types remain `member` and `gospel_friend`. No new public query coercion or page maximum is introduced. URI query strings are rejected. Content type must be application/json (parameters accepted); content encoding is absent or identity.

`PrivateListener::accept` reads Tokio `peer_cred()` and drops a mismatching stream **before returning any IO to Axum**. Expected UID must be nonroot. A service also refuses to run as root. The deployment requirement is a **shared dedicated nonroot UID** for Node and Rust, with a socket parent owned by that UID and mode 0700, and socket mode 0600. A configured mismatching UID is useful for negative testing but cannot form a functioning Node/Rust deployment under these permissions.

Matching UID authenticates an OS principal, **not a particular executable**. Other processes with that UID can impersonate the caller, mutate same-UID paths and supply roles. Node must still perform existing JWT, password-change and live-role guards; external client JSON must never become this internal actor. Root and hostile same-UID processes are outside this transport trust boundary. Filesystem metadata checks are not a proof of peer program identity. Cross-UID kernel isolation is UNRUN.

Success serializes the existing `ContactListResponse` directly, including RawValue masked phone escapes, using a capped writer and HTTP 200/application/json. No partial success escapes if serialization exceeds the response cap. Error bodies are empty and never contain backend diagnostics: malformed input/query 400, access 403, body cap 413, request overload 503, request deadline 504, repository/serialization/output-cap failure 500, unknown route 404, wrong method 405. Peer rejection and connection-cap overload close the stream before HTTP; these cannot promise an HTTP error status. There is no retry or fallback. The unchanged Node adapter maps remote 403 to 403, other non-200/transport failures to 502, its own timeout to 504 and adapter close to 503.

## Bounds and lifecycle

Every admitted IO owns a connection semaphore permit and an independently running timer with a fixed absolute lifetime. The timer owns a duplicated shutdown handle and calls `shutdown(Both)` even when Hyper is waiting for incomplete headers or blocked writes. IO drop aborts its timer, signals cancellation and releases its permit. The request middleware has a separate immediate concurrency permit, wraps body extraction plus the handler in a deadline, and races against connection-close notification. `Connection: close` enforces the frozen one-request-per-connection contract. Transport closure may be observed before a 504 can be written; the configured request deadline must be shorter than the connection deadline. Disconnect-driven cancellation is bounded even when HTTP polling does not promptly detect EOF; prompt real DB rollback remains unverified.

Shutdown stops admission, signals accepted IO to close, and asks Axum to drain connection tasks. Listener drop also signals active watchdogs; guard drop performs socket cleanup. Accept/setup errors back off instead of spinning; denied/capacity connections yield without spawning work. The transport accepts no TCP or UDP listeners.

Startup does not create directories or unlink stale paths. Each ancestor must be a real directory owned by root or the running UID; group/other writable ancestors are refused except root-owned sticky directories. The immediate parent must be owned by the running UID with exact 0700 permissions. All preexisting final paths, including sockets, symlinks and dangling symlinks, are refused. Binding captures socket dev/inode and parent dev/inode; cleanup removes the path only if the parent remains safe with that identity and the final path is still an owned socket with the original identity. Replaced files/sockets/symlinks are preserved. This is conditional pathname cleanup within the declared UID trust boundary, not atomic protection against a hostile same-UID path race.

A crash/SIGKILL can leave a stale path: restart refuses it. There is no automatic stale unlink or durable service state. An operator must verify/remove a stale socket separately. Filesystem metadata, bind and chmod failures propagate; cleanup failures produce a generic warning. DB write/disk/permission errors are outside this read-only transport candidate's tested evidence.

## Explicit configuration

These settings apply only to the Rust binary; this candidate does not set Node's `CONTACTS_LIST_BACKEND` or enable it.

| Variable | Requirement |
| --- | --- |
| CONTACTS_RUST_ENABLED | Absent/false disables; only true enables; anything else fails |
| CONTACTS_RUST_SOCKET_PATH | Absolute normalized path, <=103 bytes, non-root parent, no NUL/symlink ancestor |
| CONTACTS_RUST_EXPECTED_UID | 1..4294967294, deployment must match the shared service UID |
| CONTACTS_RUST_REQUEST_TIMEOUT_MS | >=1 and strictly less than connection timeout |
| CONTACTS_RUST_CONNECTION_TIMEOUT_MS | <=60000; absolute accepted-connection lifetime |
| CONTACTS_RUST_MAX_BODY_BYTES | 1..65536 |
| CONTACTS_RUST_MAX_RESPONSE_BYTES | 1..8388608; configure no larger than Node's response cap |
| CONTACTS_RUST_MAX_CONNECTIONS | 1..1024 |
| CONTACTS_RUST_MAX_IN_FLIGHT | 1..max connections |
| CONTACTS_RUST_DB_POOL_LIMIT | 1..32 and <=max in flight |
| CONTACTS_RUST_DATABASE_URL | Required only when enabled; parsed lazily without connecting |
| CONTACTS_RUST_DB_APP_ROLE | Explicit existing server-owned role, validated by AppRole::new |

Keep Rust request/connection budgets below Node's whole-operation deadline with adequate scheduling/metadata margin. Capacity numbers must be measured before enabling. The unchanged Node outer RLS transaction can retain one connection while Rust acquires another; the existing default ten-connection pool can be exhausted. Explicit bounds do not resolve or prove this integration risk.

## Existing library behavior retained

`ContactActor` remains deliberately non-Deserialize; private wire structs are a separate admitted transport seam. `ContactsRepository::list` validates actor/query before acquisition, begins `BEGIN READ ONLY`, binds transaction-local application role and all five app settings, and runs count/page/phones/membership reads on that same transaction. It uses explicit role predicates plus existing RLS, never a caller-supplied application DB role. Cancellation drops SQLx transactions; real rollback/pool reuse are UNRUN here.

Admin precedence, leader scope without member fallback, leader-filter intersection, inactive-group eligibility versus active projected group IDs, inclusive UTC dates, first-phone selection, nil/empty phone handling, ECMAScript trim and UTF-16 masking remain in the unchanged library. Count/page isolation and PostgreSQL ordering remain unchanged. Refer to the existing library tests/fixtures; this candidate neither modifies nor reruns them.

## Deferred executable verification

The future executor must supply `CONTACTS_SOCKET_TEST_ROOT` as an existing absolute directory within its own task, with safe ancestors, short path and private ownership. Tests create only unique 0700 children, use synthetic identifiers, run socket IO with timeouts, and clean their own children. No /tmp fallback, production DATABASE_URL lookup, privileged UID switching, DB or Node process is present in the tests. Root execution fails the fixture's nonroot assertion. The sources have no ignored tests.

Future commands below are **UNRUN**, not instructions executed in this source slice:

```
cargo check --offline --locked --manifest-path apps/api-rust/Cargo.toml
cargo build --bin contacts-socket --offline --locked --manifest-path apps/api-rust/Cargo.toml
cargo test --offline --locked --manifest-path apps/api-rust/Cargo.toml --test socket_service
cargo test --offline --locked --manifest-path apps/api-rust/Cargo.toml --lib
```

Dependency versions, packages and Cargo.lock remain unchanged. Only explicit serde_json/raw_value, Tokio/sync features and the binary target are added. Compile compatibility, the new real Unix tests, existing library tests, measured allocation, lifecycle behavior, actual different UID isolation, production DB/PG16/RLS/pool cancellation, Node transport event ordering/differential projection, Vue and performance remain **UNRUN**. Privilege-dependent verification: **需高权限验收房，未验收**. No accepted runtime CODE, source commit, evidence commit or bundle is created by SOURCE1.
