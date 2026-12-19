# Bounded Node adapter / PG17 fixture launcher (SOURCE2)

SOURCE ONLY. `tools/church-node-rust-pg17-acceptance.py` is concrete stdlib launcher source; it has not been imported, executed or used to run any database, application or test. Python AST parsing after CODE is syntax evidence only. TypeScript, pnpm/Vitest version/event behavior and runtime lifecycle assertions remain UNRUN.

## Exact future invocation

From the future admitted repository (direct child of the same task root):

```
python3 tools/church-node-rust-pg17-acceptance.py \
  --config /absolute/same-task/inputs-stage/adapter-runtime.json \
  --config-sha256 <sealed-config-sha256> \
  --limits /absolute/same-task/inputs-stage/adapter-limits.json \
  --limits-sha256 <sealed-limits-sha256> \
  --code <actual-current-test-CODE-SHA>
```

Placeholders are required future sealed material fields, not defaults or current approval. No `--help`/launcher execution occurred in SOURCE2. No runtime budget is created by this source. Node/offline package staging/install and binary qualification must already have happened in that same future task through supported inputs. No automatic install/download/Cargo or oldcluster reuse is performed.

## Required sealed config v1

All fields mandatory, no ambient fallback:

- `version:1`, `codeSha`, `taskRoot`, `repository`, `rustSubtree`. Repository direct child of task, clean actualgitHEAD must equal CLI/configCODE; appsubtree must match git.
- `injectedPaths` mapping `CARGO_HOME`, `CARGO_TARGET_DIR`, `TMPDIR`, exactly matching existing environment. `targetDirectory` must equal injectedtarget. No paths overridden.
- `binaryPath`, `binarySha256`, `binarySourceSubtree`, `binaryBuildReceipt`, `binaryBuildReceiptSha256`. All files same-task, ordinary/no symlinks; binary executable, hash and sealed provenance retained. Context does not treat mere PID existence as a build proof. Controller has separately copied the existing unexecuted binary15499064B/SHA256`f369996908b9f10b1217a811c2660b672d1ed9eb916ab2228643196a13b8460c` with sourceinode/size/hash checks. A later supported stage may seal it as inputs/contacts-socket0600 and copy only to its own bin/contacts-socket0500, then rehash; never chmod the sealedinput. That binary's build provenance remains CODE187/Rustsubtreeaf31, while testCODE is the new commit. No fresh build on testCODE is claimed. These are future material steps, not executed by this source stage or automatically by the launcher.
- `samplerPath`: same-task file with exact SHA256 `522952047e73bc4478a05d74f820a542a72177d0ef91a04a0d67895a14d75170`. Explicit import only after validation; module unchanged.
- `nodePath`, `nodeSha256`: `/usr/bin/node` or explicitly staged ordinary same-task binary; runtime checks Node24 version. `pnpmEntry`, `pnpmSha256`: pinned same-task pnpm10.24.0 entry; no PATH/package-manager auto-resolution.
- `pgBin`, `pgToolSha256` mapping `initdb`, `postgres`, `pg_ctl`, `psql`, `pg_isready`: qualified `/usr/lib/postgresql/17/bin` or sealed same-task toolset; all executables ordinary and hash-pinned. Runtime version must be17.x.
- `dependenciesReceipt`, `dependenciesReceiptSha256`: same-task sealed v1 JSON with `installed:true`, `pnpmVersion:"10.24.0"`, `lockSha256`, `files` (task-relative ordinary resolved filenames -> SHA256), and nonempty `nativeAddons` (sealed `.node` files). Installed vitest/vitest.mjs,fastify/fastify.js,postgres/src/index.js,drizzle-orm/package.json,argon2/package.json must resolve inside task and be individually included. pnpm package links may resolve only to these same-task sealed files; other input paths cannot be symlinks. This receipt must reflect actual qualified installation, not invent dependencies.
- `sourceSha256`: original5migrations in `_journal.json` order, journal itself, original `apps/api-rust/tests/pg17/fixture.sql`, `snapshot.sql`, and optinconfig required. Additional tracked source/test entries may be pinned. Files must remain in this repo and match hashes.
- `outputDirectory`: new absent direct child of task/evidence. `fixtureParent`: new absent direct child of task. No reuse/overwrite of old artifacts. All ancestors safe owned/root directories, no writable foreign ancestors except root-owned sticky directories; generateddirectories0700, context/logfiles0600, Unixpath<=103bytes.
- `expectedTests`: exact keys `test/contacts/rust-adapter-pg17.integration.ts`:7 and `test/contacts/rust-adapter-app-pg17.integration.ts`:5. No filtering/skip/zero-test substitution.

## Required sealed limits v1

Mandatory integer fields: `task_bytes`, `target_bytes`, `aggregate_bytes`, `memory_bytes`, `memory_current_bytes`, `pgdata_bytes`, `evidence_bytes`, `per_log_bytes`, `wall_seconds`, `test_seconds`, `root_free_bytes`, `stage_increment_bytes`, `host_reserve_bytes`, `retained_host_bytes`, `accepted_peer_future_bytes`; nonempty `admission_utc` and `memory_observed_utc`.

Ceilings cannot exceed existing task1744830464B,target1073741824B,aggregate1879048192B,memory6442450944B,PGfixture134217728B,evidence16777216B,perlog2097152B,wholecall280s,testchild120s. Rootfloor cannot fall below21726494720B. Allactual limits and new increment must come from the next separately admitted card; no currentruntime reservation is inferred. Full gate=max(rootfloor,21474836480+acceptedpeerfuture)+newincrement. Existing sandbox6GiB memory limit is preserved and controller must provide its actual currentmemory observation; the launcher does not read hidden/proc or alter cgroups. Dynamic per-process memory visibility remains outside this ordinary sandbox interface; it does not invent memorysamples.

## Actual future sequence and evidence

Before any PG process: validate CODE/cleanstate/production subtrees/binary/tools/dependencies/roots/limits/material hashes, and the complete free-space gate. Create only new fixture/output. Use hash-pinned complete sampler for target/task/evidence/wholefixture, ownerPID/PGID/UID999/rootfree. Wholefixture includes PGDATA/WAL/temp/logs, so itscap conservatively covers all of them. Poll0.5s, sampler keeps one-second shareddeadline/max3completeattempts/0.01sdelay; no partial or unknown=0. Hostreserve and retainedhost included in accounting. Frozen module's failures stop execution; no ignored IO/permission/root faults. Native output reader threads bound eachstream and combinedraw; overflow marks truncation/failure.

Fresh initdb uses ownerchurch_fixture_owner, localtrust/hostreject,localeC/UTF8,1MiB WALsegments; PG listen_addresses empty,Unix0700,sharedbuffers16MiB,temp8MiB,WAL16MiB,maxconnections24. That connection setting explicitly accommodates the unchanged Node defaultpool plus reference/Rust/observer sessions; it is not a measured usage claim. Apply originalfive migrations and fixture. Probe actualPG17/Unix/roleflags/membership/tableowner+RLS. Derive actor user/person mappings by querying originalfixture rows, not cannedresponse state.

Start primary and responsecap16 processes from the identical pinned binary. Both pool1/request1000ms/connection3000ms,UID999; ownprivateparents/sockets0600, distinctapplication_nameschurch_rust_primary/church_rust_cap. The generated version1 context matches `pg17-fixture.ts` fields, actual PIDs, binary, PGlog and people. Only childenv enables Rust. Clear inherited PG*/DATABASE_*/CONTACTS_*/JWT_*/NODE_* configuration and preload options. RuntimeURL uses percent-encoded private Unixhost; no password. Tests generate JWT secrets onlyinmemory. `DATABASE_APP_ROLE=pacams_app`, `DATABASE_URL` application_namechurch_node_app; Node services and Rust share thisnewfixture only.

Two serial testcommands through pinned Node+pnpmentry, no install:

```
<pinned-node> <pinned-pnpm-entry> --filter api exec vitest run --config vitest.pg17.config.ts test/contacts/rust-adapter-pg17.integration.ts
<pinned-node> <pinned-pnpm-entry> --filter api exec vitest run --config vitest.pg17.config.ts test/contacts/rust-adapter-app-pg17.integration.ts
```

Firstunexpectedcommand/test/count/monitor/log/timeout failure stops the next suite. Actualcommands/PIDs/UTC/UID/stdout/stderr/rc recorded; receipt generation cannot substitute for childrc. Compare originalsnapshot.sql output byte-for-byte before/after. Fake responses, fakebackend and newproductiondebugendpoints prohibited.

## Cleanup independent of Vitest hooks

Thirty seconds reserved inside wholecall for cleanup. Monitor checks workdeadline and resources; command loops enforce ownchild limits. Vitest/pnpm group owns its Nodeworkers and transactional psql lockers. If tests/afterAll hang or fail, launcher terminates only its verified processgroup TERM thenKILL after2s with leader unreaped toanchoridentity, drains boundedpipes and reaps adopted descendants. Serverstatement_timeout5s/idletransactiontimeout8s bound abandonedlocks; testhelper finally sendsROLLBACK. No standalone privilegedkill or cross-taskPID accepted.

Finally stop cap+primaryRust groups, require exit0/socketabsence and foreignsentinelsunchanged. PGfaststop thenfallbackimmediate onlyifneeded (records failure); require postmasterexit0,pg_ctlstatus3,isready2,emptyPGsocket/lockdirectory,noPIDfile,shutdownlog. Reap own groups and join rawreaders/monitor. RetainPGDATA/logs/failure receipts. Independent source-level finally exists; actual behavior/scheduling/signals and memory bound require runtime validation. No claim covers uncatchable supervisor/SIGKILL failures; qualified external toolcall timeout still required.

## New app-close source assertion

Exact new selector: `A6 real pending app.close drains before onClose and releases outer transaction`.

GenuinebuildApp, no injectedservices. Start actualrequest under actualPGlock, observe activeNodeoutertransaction and distinctRustpool lockwait, then callapp.close. Require close unsettled and onClose not reached whilehandlerblocked. Releaseownerlock inhelperfinally; require normal200 response, actualonResponse beforeonClose, thencloseresolution. This intentionally does NOT expect directadapterclose503. PreviouslyobservedNodebackendPIDs must disappear or show noopen transaction; Rustreturnsidle. Globalindependentapp then stillreturns member-onlyresponse. Allawaitsbounded; pending/close promises cleaned with allSettled andlauncher kill fallback. ExactFastify behavior remains runtimeUNRUN, not assumed PASS.

## Remaining OPEN

All source typing/runtime/NodeHTTPdiagnostics/pgURL compatibility and actual7+5 suite counts; offline/nativeaddon qualification; freshlimits/toolcall admission; independentreview. Direct service session app.* GUCreset, secondOSUID, realpasswordlogin/MFA,PG16,performance/deployment remain unproved. No productionbehavior/oldassertion changes. SOURCE1 historical OPENlauncher/appclose notes are superseded as codeimplementation by SOURCE2, not as runtimeverification. NewCODE precedes anyfuture evidence.

## FIX2 terminal receipt and signal guard source

Real SIGNALS2 established lateSAVE SIGTERM could leave a PASS receipt while main exited1. A new test-only commit establishes second actualSIGINT handler entry while Event.set notify_all holds its nonreentrant condition and boundeddeadlock. These failures are retained; no oldprobe rerun.

Handler now records signal/failure directly without fail/Event.set/locks, sets mainphasecleanup before raising from work. Cleanup/receipt handlers return without raising. Normal control flow performs stop notifications. Run.save remains one invocation: prepare RESULT and matching checksums into pendingfiles, replace both, freeze terminal_committed, and regenerate once asNOT_PASSED if failure/signalcount changed. Max2publications; no retryuntilquiet. Late signals after explicitterminalflag are ignored as completed-run notifications. This boundary occurs after first publication and before optional monotonicfailure regeneration; consumers must wait for process completion and validmatchingchecksums. Failed publication invalidates checksum manifest when writable and propagatesfailure; if storage refuses all writes the consumer must treat rc!=0/missing-or-invalidmanifest as failure. This is not a two-file filesystem transaction or a crashproof receipt.

Future Python-only command: python3 -B -m unittest -v tools.test_church_node_launcher_signals ; existingcontrols: python3 -B -m unittest -v tools.test_church_node_launcher . RealOSfixture commands use CHURCH_SIGNAL_TEST_OUTPUT and CHURCH_SIGNAL_TEST_CODE set by the bounded executor. New real signal regression green and old12 regression on FIX2 remain NOT_RUN at this source checkpoint because the original execution window elapsed. Do not infer fixes pass from syntax. No Node/PG/Cargo/runtime integration approval.

## IO-FIX3: retain an invalidated success publication before rewriting

A real owned-child SIGTERM at lateSAVE plus injected EACCES on the second `.RESULT.pending` write and fallback `SHA256SUMS.write_text` reproduced an old matching PASS pair with exit1. The original R2 test oracle incorrectly resolved checksum paths one directory too low; the corrected test commits before its targetred and resolves both checks against actual child runtime.task. All prior failures remain immutable.

Before the sole possible second publication, validate current outputdirectory and both prior files as ordinary objects owned by this UID; refuse preexisting retainednames. Move SHA256SUMS first to SHA256SUMS.superseded, then RESULT.json to RESULT.json.superseded, in the same directory. `os.replace` preserves original bytes. A rename failure is terminal, never a successful return. The current receipt checksum enumerator excludes its own checksum/RESULT control names, pending images and all .superseded/.pending entries. No third publication or retryuntilquiet is added. Signal handler/terminal boundary/single save/max2publication behavior is unchanged.

The old preserved successpair is historical, not the current result. Consumers MUST require successful process exit plus current terminal receipt and matching manifest, not filesalone. A completely unwritable directory may prevent rename/invalidation; this code cannot guarantee altered on-disk contents when all writes fail. Such a run remains failed by nonzero exit, even if old files survive. No blanket crashproof/twofiletransaction/OSpermission guarantee. The test injects EACCES at real write calls, not a kernel permission change.

Future bounded Python regressions: `python3 -B -m unittest -fv tools.test_church_node_launcher_signals tools.test_church_node_launcher_io`, then onlyifrc0 `python3 -B -m unittest -fv tools.test_church_node_launcher`. The six existing signalfunctions/ten childcases and twelve oldcontrols are unchanged. Newtarget adds one function/one realchild. Nodeintegration12/PG/runtime remainsUNRUN.
