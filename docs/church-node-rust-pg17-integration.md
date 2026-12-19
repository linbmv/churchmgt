# Opt-in real Node adapter / application / PG17 integration source

SOURCE2 update: the concrete bounded launcher and actual application pending-close/drain test are now implemented as source. See [launcher contract](church-node-rust-pg17-launcher.md) for exact CLI, sealed inputs, limits and cleanup. The SOURCE1 checkpoint descriptions below retain their historical limitations; launcher/appclose implementation gaps are superseded by SOURCE2 source, while ALL typing/runtime claims remain UNRUN. No existing selector or assertion was weakened.

Status: SOURCE_ONLY, TYPECHECK AND ALL EXECUTION UNRUN. This change adds reusable test source, not runtime evidence or production enablement. Parent production CODE187ab6a55d466c56a92088bb7d157ff3a00d7652 and Rust subtreeaf31e3a246316417d7df9344964419527f738aa0 are unchanged. Historical LIVE2 native-Node HTTP proof is not evidence that these tests or the actual Node adapter have run.

## Selection and exact future commands

After separately admitted offline package staging/install, a qualified launcher must start a fresh synthetic PG17 cluster and two real Rust processes inside the SAME future task. The launcher then sets the variables below and runs, from the repository root:

```
pnpm --filter api exec vitest run --config vitest.pg17.config.ts test/contacts/rust-adapter-pg17.integration.ts
pnpm --filter api exec vitest run --config vitest.pg17.config.ts test/contacts/rust-adapter-app-pg17.integration.ts
```

Use pinned pnpm10.24.0 via its supplied offline entry if not installed; do not download. The separate config includes only `test/contacts/*pg17.integration.ts`, fileParallelism=false/maxWorkers1. The original default `test/**/*.test.ts` and package/lock files are untouched. Missing context, tools, dependencies, binary, fixture, identity or permissions throws rather than skips. No describe.skip/it.skip or fake backend/transport is used.

The launcher itself is **NOT IMPLEMENTED HERE**. No runnable startup command is invented. These are exact suite commands consuming the interface, conditional on a later implemented/registered bounded launcher. This source checkpoint is partial for lifecycle and pending-close application coverage.

## Required same-task context (version1)

`CHURCH_NODE_PG17_CONTEXT` is an existing private, same-UID regular JSON file inside the future task, with no symlink components and at most64KiB. The test locates its repository from import.meta.url and requires the task to be its immediate parent. Context fields:

- `version:1`, `codeSha`: actual future committed test CODE; `taskRoot` and `fixtureRoot`: normalized absolute task-owned paths. Fixture and service/PG parent directories0700, service sockets0600, socket paths <=103bytes.
- `pgSocketDirectory`, `pgLog`, `serviceSocket`, `responseCapSocket`: paths inside that fresh fixture. No inherited/production/cross-task path. PostgreSQL must listen only on the private Unix directory/port5432.
- `psql`: exact qualified executable, equal to `CHURCH_PG17_BIN + '/psql'`, no symlink. Tool access is not a startup permission.
- `postgresPid`, `rustPid`, `cappedRustPid`: live launcher-owned PIDs. pid existence alone is not executable identity; launcher evidence MUST bind each UID/argv/binary hash. Test checks live processes and binary/path/hash but does not claim it has read their executable mappings.
- `binaryPath`, `binarySha256`: immutable application binary inside this same task, matching explicit `CHURCH_NODE_PG17_BINARY_SHA256`. Launcher must bind its production source/build provenance; these tests never rebuild or alter it.
- `rustApplicationName`: unique `church_[a-z0-9_]+` PG application name for the primary Rust pool. Primary Rust settings: request1000ms,connection3000ms,pool1,body65536,response1048576,connections8,inflight4,expectedUID999. Context `requestTimeoutMs:1000`, `connectionTimeoutMs:3000`, `dbPoolLimit:1` are checked, but actual binary environment must also be recorded by launcher.
- The second actual binary uses the same immutable source and private fixtureDB, separate0700parent/socket and application_name, and max_response_bytes16. This produces a real serialization-cap500. No canned serverresponse or modifiedproduction code is acceptable. It is a required fixture, not an optional silently-skipped case.
- `people`: synthetic mapping keys `1`,`2`,`3`,`4`,`9`, each `{userId,personId}`, copied from the unchanged committed fixture SQL; no invented external identity. Fresh actors are structured-cloned for every call.

Environment: `CHURCH_NODE_PG17_CODE_SHA` must match actual clean git HEAD AND context.codeSha; `CHURCH_NODE_PG17_BINARY_SHA256` binds binary; `CHURCH_PG17_BIN` supplies admitted tool directory. Set `DATABASE_APP_ROLE=pacams_app` because buildApp has no appRole option. Set `DATABASE_URL` exactly to the context's fixture runtime URL with application_name `church_node_app`:
`postgresql://church_fixture_login@localhost:5432/church_fixture?host=<percent-encoded pgSocketDirectory>&application_name=church_node_app&sslmode=disable`.
Only the Unix host query is allowed; future runtime must demonstrate each Node/Rust session is local. Do not inherit credentials/PG* settings. All data synthetic; no URL password. JWT secrets are generated in memory per buildApp and never logged.

Apply original five migrations, fixture.sql and snapshot.sql unchanged. Login church_fixture_login is NOINHERIT/NOSUPERUSER/NOBYPASSRLS/NOCREATEDB/NOCREATEROLE, member of pacams_app but not church_fixture_owner. Runtime uses SET LOCAL ROLE pacams_app and all five app settings. Tests inspect actual roles, RLS runtime context and PostgreSQL17 version. Snapshot output must be identical before/after each suite. Direct reference service calls execute only inside createDatabase(...).withRlsContext; missing application RLS context is not bypassed with allowUnscoped.

## Implemented source and honest gaps

A1 implemented source: direct unchanged RustContactsListAdapter, real createDatabase and DatabaseContactsService delegate/reference; exact IDs/DTO fields/pagination/privacy, duplicate phone with different UUIDs, roles/admin/superadmin/leaderA/B/member, literal search, wrong-group intersection, absentphone and filters. No request/readMetadata dependency overrides. Runtime result UNRUN.

A2 implemented source: empty/unknown-only local403 with zero native attempts; mixedknown/unknown remote400 mapped502; actual buildApp JWT/tokenkind/password-change/role/query denials plus positive calibration before zeroRustSQL assertions. Forged actor/backendquery cannot replace authenticated context. SyntheticJWT proof is not login/password/MFA proof. Runtime UNRUN.

A3 implemented source: actual generated missing/file fixtures and wrong configuredUID999->998, no production-parent chmod. This is not a real secondOS identity. Runtime UNRUN.

A4 implemented source: actualremote403 from nilidentity, remote400 from mixedrole, requiredrealcap500, real lock-driven Rust504 mapped502, shorterNode deadline504 and adapter.close pending/new503. Actual native HTTP diagnostics count one request or zero for local rejection; immutable production adapter has no fallback. Operations are recorded separately from nativeHTTP response events. Not every response/rawwire byte is observed: intent JSON/hash is explicitly an operation intent, never a pretend packetcapture. Runtime UNRUN.

A5 implemented source: singleRustpool A/B/A actualbackendPID, locktimeout/cancel/close/release/unrelatedactor recovery, idle/noopen-transaction observation, before/after snapshots. Direct service session app.* GUC inspection remains OPEN; external pg_stat_activity cannot inspect another session's settings. Observedresponse alone is not a reset claim. Runtime UNRUN.

A6 partial implemented source: buildApp has ONLY databaseUrl/contactsBackend/freshJWT secrets (no identityService/contactsService/contactsRustDependencies). Observe actualNode outer transaction overlapping distinctRust lockwait session; recover after success, remoteerror and ownNode deadline. Explicit observedsession bound20, no assumption postgres-js poolmax1. App.close while in-flight and its drain/onClose ordering remain OPEN (directadapter.close is covered separately). Runtime UNRUN.

A7 source provenance: newbranch/commit from187; unchanged production/oldtests/defaultNode/Vue/Rustsubtree; finding registration/revert only extra metadata. Later actualtests must bind this new CODE, not claim187 already contained them.

A8 source-only outputs/checksums: staticpath/import review only. No Node/tsc/Vitest/Cargo/DB/server/package execution. Dependency versions/native addons, TypeScript/API/event compatibility, timing, exact syscall/resource limits and all runtime assertions remain UNRUN until qualified execution. Existing oldchecksum files remain immutable historical checkpoints; new external receipts bind this source commit/metadata.

## Lifecycle ownership required for later execution

The helper owns only its Node database reference connection, adapters/apps and transactional psql lockers. Tests use try/finally/afterAll to release locks, close resources and compare snapshots; locks have statement/idle transaction deadlines and bounded child termination. Fixtures and PG/Rust startup/shutdown belong to the future admitted launcher, which must finally stop bothRust processes andPG, verify group/socket/pidfile absence and independentPGstatus/isready/shutdownlog, preservefailedraw and maintain capacity/time/log monitoring. A Vitest afterAll hook cannot guarantee cleanup after processSIGKILL; the external launcher is mandatory.

Future source work: implement/freeze that launcher and exact context generator; independentreview/typecheck in stagedoffline environment; add bounded actualapp pending-close coverage; qualify same-task Node+Rust+PG resource budget. No missing step is counted as a pass. No newcollector, externalcluster, TCP, realmemberdata, productionenablement, UIDswitch or sandboxchange is authorized by these sources.
