import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import type { ClientRequest } from 'node:http';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Role, type ContactListQueryDto } from '@pacams/shared';
import type { RustContactsConfig } from '../../src/modules/contacts/rust-adapter-config';
import type { ContactActor } from '../../src/modules/contacts/types';

// This helper consumes a future qualified same-task launcher context. It never
// starts PG/Rust, edits their permissions, or fabricates a successful fixture.
interface Context {
  version: 1;
  codeSha: string;
  taskRoot: string;
  fixtureRoot: string;
  pgSocketDirectory: string;
  pgLog: string;
  psql: string;
  serviceSocket: string;
  responseCapSocket: string;
  rustApplicationName: string;
  requestTimeoutMs: number;
  connectionTimeoutMs: number;
  dbPoolLimit: number;
  postgresPid: number;
  rustPid: number;
  cappedRustPid: number;
  binaryPath: string;
  binarySha256: string;
  // Offline launcher binds current committed fixture SQL to these synthetic IDs.
  people: Record<string, { userId: string; personId: string }>;
}
export interface Activity {
  pid: number;
  application_name: string;
  usename: string;
  state: string;
  no_transaction: boolean;
  wait_event_type: string | null;
  unix_socket: boolean;
}
export const id = (kind: number, n: number): string =>
  `${kind}0000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const hash = (text: string | Buffer): string => createHash('sha256').update(text).digest('hex');
const literal = (s: string): string => `'${s.replaceAll("'", "''")}'`;

function required(key: string): string {
  const value = process.env[key];
  assert(value, `Missing explicit integration prerequisite ${key}`);
  return value;
}
function within(root: string, path: string): void {
  assert(isAbsolute(path) && resolve(path) === path, 'absolute normalized fixture path required');
  const rel = relative(root, path);
  assert(rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel), 'outside fixture/task');
}
function safeDirectory(path: string, uid: number, exactPrivate = true): void {
  assert.equal(realpathSync(path), path, 'symlink component prohibited');
  const m = lstatSync(path);
  assert(m.isDirectory() && !m.isSymbolicLink());
  if (exactPrivate) { assert.equal(m.uid, uid); assert.equal(m.mode & 0o7777, 0o700); }
  let parent = path;
  for (;;) {
    const s = lstatSync(parent);
    assert(s.isDirectory() && !s.isSymbolicLink());
    assert(s.uid === 0 || s.uid === uid);
    assert((s.mode & 0o022) === 0 || (s.uid === 0 && (s.mode & 0o1000) !== 0));
    if (dirname(parent) === parent) break;
    parent = dirname(parent);
  }
}

export class Pg17Fixture {
  readonly context: Context;
  readonly repository: string;
  readonly config: RustContactsConfig;
  private sequence = 0;
  private readonly operations = new AsyncLocalStorage<number>();
  private readonly wireCounts = new Map<number, number>();
  private readonly wire = channel('http.client.request.start');
  private readonly subscriber: (message: unknown) => void;
  private readonly cleanupLocks = new Set<() => Promise<void>>();
  private readonly initialSnapshot: string;
  private calibrated = false;

  constructor() {
    assert.equal(process.getuid?.(), 999, 'qualified nonroot UID999 fixture required');
    this.repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
    const task = dirname(this.repository);
    const contextPath = required('CHURCH_NODE_PG17_CONTEXT');
    within(task, contextPath);
    assert.equal(realpathSync(contextPath), contextPath);
    const metadata = lstatSync(contextPath);
    assert(metadata.isFile() && !metadata.isSymbolicLink());
    assert.equal(metadata.uid, 999); assert.equal(metadata.mode & 0o077, 0);
    assert(metadata.size < 65_536);
    this.context = JSON.parse(readFileSync(contextPath, 'utf8')) as Context;
    const c = this.context;
    assert.equal(c.version, 1); assert.equal(c.taskRoot, task);
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: this.repository, encoding: 'utf8', timeout: 2000 }).trim();
    assert.equal(head, required('CHURCH_NODE_PG17_CODE_SHA'));
    assert.equal(c.codeSha, head, 'context must bind future test CODE, not historical CODE187');
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: this.repository, encoding: 'utf8', timeout: 2000 }), '');
    within(task, c.fixtureRoot); safeDirectory(c.fixtureRoot, 999);
    for (const path of [c.pgSocketDirectory, c.serviceSocket, c.responseCapSocket, c.pgLog]) within(c.fixtureRoot, path);
    safeDirectory(c.pgSocketDirectory, 999);
    for (const path of [c.serviceSocket, c.responseCapSocket]) {
      safeDirectory(dirname(path), 999);
      const s = lstatSync(path); assert(s.isSocket() && !s.isSymbolicLink());
      assert.equal(s.uid, 999); assert.equal(s.mode & 0o7777, 0o600);
      assert(Buffer.byteLength(path) <= 103);
    }
    assert.notEqual(c.serviceSocket, c.responseCapSocket);
    assert.equal(realpathSync(c.pgLog), c.pgLog); assert(lstatSync(c.pgLog).isFile());
    within(task, c.binaryPath); assert.equal(realpathSync(c.binaryPath), c.binaryPath);
    assert.equal(hash(readFileSync(c.binaryPath)), c.binarySha256);
    assert.equal(c.binarySha256, required('CHURCH_NODE_PG17_BINARY_SHA256'));
    assert.equal(c.psql, join(required('CHURCH_PG17_BIN'), 'psql'));
    assert.equal(realpathSync(c.psql), c.psql);
    for (const pid of [c.postgresPid, c.rustPid, c.cappedRustPid]) {
      assert(Number.isSafeInteger(pid) && pid > 1); process.kill(pid, 0);
    }
    assert.equal(c.dbPoolLimit, 1); assert.equal(c.requestTimeoutMs, 1000); assert.equal(c.connectionTimeoutMs, 3000);
    assert.match(c.rustApplicationName, /^church_[a-z0-9_]+$/);
    assert.equal(process.env.DATABASE_APP_ROLE, 'pacams_app', 'buildApp has no appRole option');
    assert.equal(required('DATABASE_URL'), this.databaseUrl('church_node_app'), 'lazy Node delegates must remain fixture-local');
    this.config = { mode: 'rust', socketPath: c.serviceSocket, expectedUid: 999, timeoutMs: 5000, maxResponseBytes: 1048576 };
    const role = this.sql("BEGIN; SET LOCAL ROLE pacams_app; SELECT json_build_object('role',current_user,'login',session_user,'unix',inet_server_addr() IS NULL,'listen',current_setting('listen_addresses'),'version',current_setting('server_version_num')::int)::text; ROLLBACK;", 'church_fixture_login');
    const actual = JSON.parse(role) as { role: string; login: string; unix: boolean; listen: string; version: number };
    assert.deepEqual({ role: actual.role, login: actual.login, unix: actual.unix, listen: actual.listen }, { role: 'pacams_app', login: 'church_fixture_login', unix: true, listen: '' });
    assert(actual.version >= 170000 && actual.version < 180000);
    const badFlags = Number(this.sql("SELECT count(*) FROM pg_roles WHERE rolname IN ('church_fixture_login','pacams_app') AND (rolsuper OR rolbypassrls OR rolinherit OR rolcreatedb OR rolcreaterole)"));
    assert.equal(badFlags, 0);
    assert.equal(this.sql("SELECT pg_has_role('church_fixture_login','pacams_app','MEMBER') AND NOT pg_has_role('church_fixture_login','church_fixture_owner','MEMBER')"), 't');
    this.initialSnapshot = this.snapshot();
    this.subscriber = (message) => {
      const n = this.operations.getStore();
      if (n === undefined) return;
      const request = (message as { request?: ClientRequest }).request;
      if (!request || request.path !== '/internal/contacts/list') return;
      this.wireCounts.set(n, (this.wireCounts.get(n) ?? 0) + 1);
      // Observes actual Node HTTP events; never replaces request/lstat or logs headers/JWT.
      console.log(JSON.stringify({ kind: 'native_adapter_wire', sequence: n, method: request.method, path: request.path }));
      request.once('response', (response) => {
        console.log(JSON.stringify({ kind: 'native_adapter_response', sequence: n, status: response.statusCode }));
      });
    };
    this.wire.subscribe(this.subscriber);
  }

  actor(n: number, role: Role, groups: number[] = []): ContactActor {
    const person = this.context.people[String(n)]; assert(person, 'missing sealed synthetic identity');
    assert.equal(person.personId, id(1, n));
    return structuredClone({ userId: person.userId, personId: person.personId, roles: [role], assignments: groups.map((g) => ({ role: Role.GroupLeader, scopeType: 'group', scopeId: id(2, g) })) });
  }
  databaseUrl(name: string): string {
    assert.match(name, /^church_[a-z0-9_]+$/);
    return `postgresql://church_fixture_login@localhost:5432/church_fixture?host=${encodeURIComponent(this.context.pgSocketDirectory)}&application_name=${name}&sslmode=disable`;
  }
  private argv(user: string): string[] {
    assert(['church_fixture_owner', 'church_fixture_login'].includes(user));
    return ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', this.context.pgSocketDirectory, '-p', '5432', '-d', 'church_fixture', '-U', user];
  }
  private env(): NodeJS.ProcessEnv {
    return Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('PG') && !['DATABASE_URL', 'DATABASE_APP_ROLE'].includes(key)));
  }
  sql(query: string, user = 'church_fixture_owner'): string {
    return execFileSync(this.context.psql, [...this.argv(user), '-c', query], { encoding: 'utf8', env: this.env(), timeout: 2000, maxBuffer: 2 * 1024 * 1024 }).trim();
  }
  snapshot(): string {
    return execFileSync(this.context.psql, [...this.argv('church_fixture_owner'), '-f', join(this.repository, 'apps/api-rust/tests/pg17/snapshot.sql')], { encoding: 'utf8', env: this.env(), timeout: 2000, maxBuffer: 1024 * 1024 });
  }
  rustStatements(): number {
    const log = readFileSync(this.context.pgLog, 'utf8'); assert(Buffer.byteLength(log) <= 8 * 1024 * 1024);
    return log.split('\n').filter(line => line.includes(` ${this.context.rustApplicationName} `) && /(?:statement:|execute [^:]*:)/.test(line)).length;
  }
  activity(): Activity[] {
    return JSON.parse(this.sql("SELECT coalesce(json_agg(t),'[]'::json)::text FROM (SELECT pid,application_name,usename,state,xact_start IS NULL AS no_transaction,wait_event_type,client_addr IS NULL AS unix_socket FROM pg_stat_activity WHERE datname=current_database() AND usename='church_fixture_login' ORDER BY pid)t")) as Activity[];
  }
  async until<T>(observe: () => T | undefined, ms = 4000): Promise<T> {
    const end = performance.now() + ms;
    while (performance.now() < end) { const value = observe(); if (value !== undefined) return value; await sleep(15); }
    throw new Error('bounded fixture observation did not arrive');
  }
  async idle(): Promise<Activity> {
    return this.until(() => {
      const rows = this.activity().filter(row => row.application_name === this.context.rustApplicationName);
      const row = rows[0];
      return rows.length === 1 && row?.state === 'idle' && row.no_transaction ? row : undefined;
    });
  }
  async blocked(outer = false): Promise<Activity[]> {
    return this.until(() => {
      const rows = this.activity();
      const rust = rows.find(row => row.application_name === this.context.rustApplicationName && row.wait_event_type === 'Lock');
      const node = rows.find(row => row.application_name === 'church_node_app' && !row.no_transaction);
      if (!rust || (outer && (!node || node.pid === rust.pid))) return undefined;
      assert(rows.length <= 20, 'explicit observed-session bound, not Node max-pool=1 assumption');
      console.log(JSON.stringify({ kind: 'actual_pool_overlap', outer, sessions: rows }));
      return rows;
    }, 750);
  }
  async nodeRecovered(): Promise<void> {
    await this.until(() => {
      const rows = this.activity().filter(row => row.application_name === 'church_node_app');
      return rows.length > 0 && rows.every(row => row.no_transaction) ? true : undefined;
    });
  }
  async observedNodeSessionsReleased(pids: readonly number[]): Promise<void> {
    assert(pids.length > 0 && pids.every(pid => Number.isSafeInteger(pid) && pid > 0), 'must supply actually observed active Node backend PIDs');
    await this.until(() => {
      const remaining = this.activity().filter(row => pids.includes(row.pid));
      // Absence is valid only for identities already observed during overlap.
      // This is actual session disappearance/idle evidence, not fabricated GUCs.
      if (!remaining.every(row => row.no_transaction)) return undefined;
      console.log(JSON.stringify({ kind: 'observed_Node_sessions_released', observedPids: pids, remaining }));
      return true;
    });
  }
  async locked<T>(operation: () => Promise<T>): Promise<T> {
    const child = spawn(this.context.psql, this.argv('church_fixture_owner'), { env: this.env(), stdio: ['pipe', 'pipe', 'pipe'] });
    let output = ''; let errors = ''; let ready = false;
    const exited = new Promise<number | null>((resolveExit, reject) => { child.once('exit', resolveExit); child.once('error', reject); });
    void exited.catch(() => undefined);
    child.stdout.on('data', chunk => { output += String(chunk); assert(output.length < 65536); ready ||= output.includes('LOCK_READY'); });
    child.stderr.on('data', chunk => { errors += String(chunk); });
    let released = false;
    const release = async () => {
      if (released) return; released = true;
      child.stdin.end('ROLLBACK;\n\\q\n');
      const timer = setTimeout(() => child.kill('SIGKILL'), 2000);
      try { assert.equal(await exited, 0, errors); } finally { clearTimeout(timer); this.cleanupLocks.delete(release); }
    };
    this.cleanupLocks.add(release);
    try {
      child.stdin.write("SET statement_timeout='5s'; SET idle_in_transaction_session_timeout='8s'; BEGIN; LOCK TABLE public.people IN ACCESS EXCLUSIVE MODE; SELECT 'LOCK_READY';\n");
      await this.until(() => { assert.equal(child.exitCode, null, errors); return ready ? true : undefined; }, 2000);
      return await operation();
    } finally { await release(); }
  }
  async record<T>(label: string, intent: unknown, expectedStatus: number, expectedAttempts: number, operation: () => Promise<T>): Promise<T> {
    const n = ++this.sequence; this.wireCounts.set(n, 0);
    // The caller passes synthetic actor/query only, never JWTs, secrets or URLs.
    const serialized = JSON.stringify(intent);
    console.log(JSON.stringify({ kind: 'operation_intent', sequence: n, label, body: serialized, sha256: hash(serialized), expectedStatus }));
    let actualStatus = 200;
    try {
      const value = await this.operations.run(n, operation);
      if (typeof value === 'object' && value !== null && 'statusCode' in value) {
        const status = (value as { statusCode: unknown }).statusCode;
        assert.equal(typeof status, 'number'); actualStatus = status as number;
      }
      return value;
    } catch (error) {
      actualStatus = (error as { statusCode?: number }).statusCode ?? 500;
      throw error;
    } finally {
      console.log(JSON.stringify({ kind: 'operation_result', sequence: n, label, actualStatus, wireAttempts: this.wireCounts.get(n) }));
      assert.equal(actualStatus, expectedStatus);
      assert.equal(this.wireCounts.get(n), expectedAttempts, 'actual adapter attempt count; no fallback');
    }
  }
  async calibrate(operation: () => Promise<unknown>): Promise<void> {
    const before = this.rustStatements(); await operation(); await this.idle();
    assert(this.rustStatements() > before, 'positive control must prove Rust statement observation live');
    this.calibrated = true;
  }
  async zeroRustSql(operation: () => Promise<void>): Promise<void> {
    assert(this.calibrated, 'positive calibration required'); await this.idle();
    const before = this.rustStatements(); await operation(); await sleep(25);
    assert.equal(this.rustStatements(), before, 'no Rust business SQL allowed in denied case');
  }
  async close(): Promise<void> {
    const failures: unknown[] = [];
    for (const release of this.cleanupLocks) { try { await release(); } catch (e) { failures.push(e); } }
    this.wire.unsubscribe(this.subscriber);
    try { assert.equal(this.snapshot(), this.initialSnapshot, 'original public-table snapshots unchanged'); } catch (e) { failures.push(e); }
    if (failures.length) throw new AggregateError(failures, 'fixture observer cleanup or snapshot failed');
    // External qualified launcher still owns the PG/Rust process shutdown contract.
  }
}

export const contextFor = (actor: ContactActor) => ({ ...structuredClone(actor), authFlow: false });
export const queryCopy = (query: ContactListQueryDto): ContactListQueryDto => structuredClone(query);
