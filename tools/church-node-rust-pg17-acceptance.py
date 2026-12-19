#!/usr/bin/env python3
"""Opt-in future acceptance launcher. SOURCE ONLY until separately admitted.

No installation, Cargo, network download, public listener, inherited credentials,
or default limits. Requires hashes supplied by a qualified sealed runtime card.
"""
import argparse
import ctypes
import datetime
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import quote

SAMPLER_SHA = '522952047e73bc4478a05d74f820a542a72177d0ef91a04a0d67895a14d75170'
SUITES = ('test/contacts/rust-adapter-pg17.integration.ts',
          'test/contacts/rust-adapter-app-pg17.integration.ts')
FIXTURE_SQL = 'apps/api-rust/tests/pg17/fixture.sql'
SNAPSHOT_SQL = 'apps/api-rust/tests/pg17/snapshot.sql'
MAXIMA = {'task_bytes': 1744830464, 'target_bytes': 1073741824,
          'aggregate_bytes': 1879048192, 'memory_bytes': 6442450944,
          'pgdata_bytes': 134217728, 'evidence_bytes': 16777216,
          'per_log_bytes': 2097152, 'wall_seconds': 280, 'test_seconds': 120}


def utc():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def sha(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def ordinary(path, *, directory=False, owned=False):
    p = Path(path)
    require(p.is_absolute() and str(p) == os.path.normpath(p)
            and not any(c in str(p) for c in "'\\\n\r\x00"), 'noncanonical/unsafe path')
    for part in reversed((p,) + tuple(p.parents)):
        m = part.lstat()
        require(not stat.S_ISLNK(m.st_mode), 'symlink component prohibited: ' + str(part))
        if part != p:
            require(stat.S_ISDIR(m.st_mode), 'ancestor not directory')
            require(m.st_uid in (0, os.getuid()), 'foreign ancestor owner')
            require(not m.st_mode & 0o022 or m.st_uid == 0 and m.st_mode & stat.S_ISVTX,
                    'unsafe writable ancestor')
    m = p.lstat()
    require(stat.S_ISDIR(m.st_mode) if directory else stat.S_ISREG(m.st_mode), 'wrong path type')
    if owned:
        require(m.st_uid == os.getuid(), 'foreign path owner')
    return p


def inside(task, path, **kwargs):
    p = ordinary(path, **kwargs)
    require(p != task and p.is_relative_to(task), 'outside same task')
    return p


def read_sealed(path, expected):
    p = ordinary(path)
    require(re.fullmatch('[0-9a-f]{64}', expected) is not None and sha(p) == expected,
            'sealed material hash mismatch: ' + str(p))
    require(p.stat().st_size <= 1024 * 1024, 'oversized control input')
    return json.loads(p.read_text())


def git(repo, *args):
    p = subprocess.run(['git', '-c', 'core.hooksPath=/dev/null', *args], cwd=repo,
                       capture_output=True, text=True, timeout=5)
    require(p.returncode == 0, 'git preflight failed: ' + p.stderr)
    return p.stdout.strip()


def preflight(args):
    require(os.getuid() == 999, 'qualified UID999 required')
    config = read_sealed(args.config, args.config_sha256)
    limits = read_sealed(args.limits, args.limits_sha256)
    require(config['version'] == limits['version'] == 1, 'unsupported sealed schema')
    task = ordinary(config['taskRoot'], directory=True, owned=True)
    repo = inside(task, config['repository'], directory=True, owned=True)
    require(repo.parent == task, 'repository must be direct child of task')
    inside(task, args.config); inside(task, args.limits)
    require(git(repo, 'rev-parse', 'HEAD') == args.code == config['codeSha'], 'CODE mismatch')
    require(git(repo, 'status', '--porcelain') == '', 'dirty tracked/index/untracked tree')
    require(git(repo, 'rev-parse', 'HEAD:apps/api-rust') == config['rustSubtree'], 'Rust subtree mismatch')
    for name, ceiling in MAXIMA.items():
        require(type(limits[name]) is int and 0 < limits[name] <= ceiling, 'invalid limit: ' + name)
    require(limits['memory_bytes'] == 6442450944, 'existing sandbox memory ceiling must be retained')
    require(type(limits['memory_current_bytes']) is int and 0 < limits['memory_current_bytes'] < limits['memory_bytes'],
            'fresh controller memory observation required')
    for key in ('stage_increment_bytes', 'host_reserve_bytes', 'retained_host_bytes', 'accepted_peer_future_bytes'):
        require(type(limits[key]) is int and limits[key] >= 0, 'invalid accounting: ' + key)
    require(limits['stage_increment_bytes'] > limits['host_reserve_bytes'], 'no worker growth reserve')
    require(type(limits['root_free_bytes']) is int and limits['root_free_bytes'] >= 21726494720,
            'root floor cannot be lowered')
    require(40 <= limits['wall_seconds'] <= 280 and limits['test_seconds'] <= limits['wall_seconds'] - 30,
            'finite work/cleanup budget required')
    require(limits['admission_utc'] and limits['memory_observed_utc'], 'admission provenance missing')
    free = os.statvfs(task).f_bavail * os.statvfs(task).f_frsize
    gate = max(limits['root_free_bytes'], 21474836480 + limits['accepted_peer_future_bytes']) + limits['stage_increment_bytes']
    require(free >= gate, 'current complete free-space gate failed')
    target = inside(task, config['targetDirectory'], directory=True, owned=True)
    for key in ('CARGO_HOME', 'CARGO_TARGET_DIR', 'TMPDIR'):
        require(os.environ.get(key) == config['injectedPaths'][key], 'injected path changed: ' + key)
        inside(task, config['injectedPaths'][key], directory=True, owned=True)
    require(target == Path(config['injectedPaths']['CARGO_TARGET_DIR']), 'different target')
    binary = inside(task, config['binaryPath'], owned=True)
    require(os.access(binary, os.X_OK) and sha(binary) == config['binarySha256'], 'binary not executable/frozen')
    require(config['binarySourceSubtree'] == config['rustSubtree'] and config['binaryBuildReceiptSha256'],
            'binary build/source provenance missing')
    build_receipt = inside(task, config['binaryBuildReceipt'])
    require(sha(build_receipt) == config['binaryBuildReceiptSha256'], 'binary receipt mismatch')
    sampler = inside(task, config['samplerPath'])
    require(sha(sampler) == SAMPLER_SHA, 'sampler hash mismatch')
    node = ordinary(config['nodePath'])
    require(str(node) == '/usr/bin/node' or node.is_relative_to(task), 'unqualified Node path')
    require(os.access(node, os.X_OK) and sha(node) == config['nodeSha256'], 'Node executable/hash mismatch')
    pnpm = inside(task, config['pnpmEntry'])
    require(sha(pnpm) == config['pnpmSha256'], 'pnpm entry hash mismatch')
    pg = ordinary(config['pgBin'], directory=True)
    require(str(pg) == '/usr/lib/postgresql/17/bin' or pg.is_relative_to(task), 'unqualified PG path')
    for tool in ('initdb', 'postgres', 'pg_ctl', 'psql', 'pg_isready'):
        path = ordinary(pg / tool)
        require(os.access(path, os.X_OK) and sha(path) == config['pgToolSha256'][tool], 'PG tool missing/hash mismatch')
    material = inside(task, config['dependenciesReceipt'])
    deps = read_sealed(material, config['dependenciesReceiptSha256'])
    require(deps['version'] == 1 and deps['installed'] is True and deps['pnpmVersion'] == '10.24.0', 'dependencies not qualified')
    require(deps['lockSha256'] == sha(repo / 'pnpm-lock.yaml'), 'offline lock mismatch')
    require(deps['nativeAddons'], 'native addon qualification missing')
    for rel, digest in deps['files'].items():
        path = inside(task, task / rel)
        require(sha(path) == digest, 'installed material changed: ' + rel)
    for rel in deps['nativeAddons']:
        require(rel in deps['files'] and rel.endswith('.node'), 'unpinned native addon')
    # pnpm dependency links are allowed only when their resolved targets are in
    # this task AND the resolved entry is individually sealed. No other symlinks.
    entries = ('vitest/vitest.mjs', 'fastify/fastify.js', 'postgres/src/index.js',
               'drizzle-orm/package.json', 'argon2/package.json')
    for rel in entries:
        linked = repo / 'apps/api/node_modules' / rel
        resolved = linked.resolve(strict=True)
        inside(task, resolved)
        require(str(resolved.relative_to(task)) in deps['files'], 'dependency entry not sealed: ' + rel)
    journal = json.loads((repo / 'apps/api/drizzle/meta/_journal.json').read_text())
    migrations = ['apps/api/drizzle/' + row['tag'] + '.sql' for row in journal['entries']]
    require(len(migrations) == 5, 'expected original five migrations')
    expected = set(migrations + [FIXTURE_SQL, SNAPSHOT_SQL, 'apps/api/drizzle/meta/_journal.json',
                                  'apps/api/vitest.pg17.config.ts'])
    require(expected.issubset(config['sourceSha256']), 'required source hashes missing')
    for rel, digest in config['sourceSha256'].items():
        path = inside(task, repo / rel)
        require(path.is_relative_to(repo) and sha(path) == digest, 'source identity mismatch')
    require(set(config['expectedTests']) == set(SUITES)
            and config['expectedTests'][SUITES[0]] == 7 and config['expectedTests'][SUITES[1]] == 5,
            'sealed selectors/counts must match current two source suites')
    output = Path(config['outputDirectory']); fixture_parent = Path(config['fixtureParent'])
    require(output.parent == task / 'evidence' and fixture_parent.parent == task
            and output != fixture_parent, 'new evidence/fixture must use declared task roots')
    for path in (output, fixture_parent):
        require(str(path) == os.path.normpath(path) and not any(c in str(path) for c in "'\\\n\r\x00"), 'unsafe new path')
        require(path.is_absolute() and path != task and path.is_relative_to(task)
                and not path.is_relative_to(repo) and not os.path.lexists(path), 'output/fixture already exists or unsafe')
        inside(task, path.parent, directory=True, owned=True)
    return config, limits, task, repo, target, migrations


class Run:
    def __init__(self, args, config, limits, task, repo, target, migrations):
        self.args, self.config, self.limits = args, config, limits
        self.task, self.repo, self.target, self.migrations = task, repo, target, migrations
        self.start = time.monotonic(); self.deadline = self.start + limits['wall_seconds']
        self.work_deadline = self.deadline - 30
        self.output = Path(config['outputDirectory']); self.output.mkdir(mode=0o700)
        parent = Path(config['fixtureParent']); parent.mkdir(mode=0o700)
        self.fixture = Path(tempfile.mkdtemp(prefix='f.', dir=parent)); self.fixture.chmod(0o700)
        for name in ('data', 's', 'r', 'cap'):
            (self.fixture / name).mkdir(mode=0o700)
        for path in (self.fixture/'s/.s.PGSQL.5432', self.fixture/'r/s', self.fixture/'cap/s'):
            require(len(os.fsencode(path)) <= 103, 'private Unix path too long')
        self.children=[]; self.records=[]; self.samples=[]; self.signals=[]; self.cleanup={}
        self.services={}; self.failure=None; self.stop=threading.Event(); self.monitor_done=threading.Event()
        # A Python signal handler can interrupt fail() on the main thread.
        self.lock=threading.RLock(); self.raw_bytes=0; self.phase='setup'; self.baseline=None
        self.env = {key: value for key, value in os.environ.items()
                    if not key.startswith(('PG', 'DATABASE_', 'CONTACTS_', 'CHURCH_NODE_', 'JWT_', 'NODE_'))
                    and key not in ('LD_PRELOAD', 'LD_LIBRARY_PATH', 'PNPM_HOME', 'NPM_CONFIG_REGISTRY')}
        self.env.update(LC_ALL='C', LANG='C')
        self.pg=Path(config['pgBin']); self.binary=Path(config['binaryPath'])
        require(ctypes.CDLL(None, use_errno=True).prctl(36, 1, 0, 0, 0) == 0, 'subreaper unavailable')
        spec=importlib.util.spec_from_file_location('church_frozen_sampler', config['samplerPath'])
        self.module=importlib.util.module_from_spec(spec); sys.modules[spec.name]=self.module
        spec.loader.exec_module(self.module)
        self.audit=self.module.JsonlAudit(self.output/'sampling-attempts.jsonl', limit=limits['per_log_bytes'])
        roots=[]
        for name,path in (('target',target),('task',task),('evidence',self.output),('fixture',self.fixture)):
            m=path.lstat(); roots.append(self.module.PinnedRoot.pin(name,str(path),uid=m.st_uid,mode=stat.S_IMODE(m.st_mode)))
        self.sampler=self.module.Sampler(roots,emit=self.audit,retry_delay=.01,
            owner=lambda:{'pid':os.getpid(),'pgid':os.getpgid(0),'uid':os.getuid()},resource_check=self.resource_guard)
        self.monitor=None

    def fail(self, reason):
        with self.lock:
            if self.failure is None: self.failure=str(reason)
        self.stop.set()

    def resource_guard(self, sample):
        t=sample.totals; l=self.limits
        if self.baseline is None: self.baseline=t['task']
        if t['task'] >= l['task_bytes']: return 'task ceiling'
        if t['target'] >= l['target_bytes']: return 'target ceiling'
        if sample.root_free_bytes < l['root_free_bytes']: return 'root free floor'
        if t['task']-self.baseline+l['host_reserve_bytes'] >= l['stage_increment_bytes']: return 'increment ceiling'
        if t['task']+l['retained_host_bytes']+l['host_reserve_bytes'] >= l['aggregate_bytes']: return 'aggregate ceiling'
        if t['fixture'] >= l['pgdata_bytes']: return 'PGDATA/fixture ceiling'
        if t['evidence'] >= l['evidence_bytes']: return 'evidence ceiling'
        return None

    def sample(self):
        completed=self.sampler.sample(first_deadline=time.monotonic()+1 if self.sampler.current is None else None)
        item={'utc':utc(),'elapsed_seconds':time.monotonic()-self.start,'phase':self.phase,
              'totals':dict(completed.totals),'root_free_bytes':completed.root_free_bytes,
              'attempt':completed.attempt,'owner':dict(completed.owner)}
        self.samples.append(item)
        with (self.output/'resources.jsonl').open('a') as f: f.write(json.dumps(item)+'\n')
        if time.monotonic() >= self.work_deadline and self.phase != 'cleanup': self.fail('TIME_STOP work budget')
        return item

    def watch(self):
        due=time.monotonic()
        try:
            while not self.monitor_done.is_set():
                self.sample(); due+=.5; self.monitor_done.wait(max(0,due-time.monotonic()))
        except BaseException as exc: self.fail('MONITOR_STOP '+repr(exc))

    def pump(self, pipe, path, record, key):
        try:
            with path.open('xb') as f:
                os.chmod(path,0o600); saved=0
                while True:
                    data=pipe.read1(65536)
                    if not data: break
                    with self.lock:
                        room=max(0,min(self.limits['per_log_bytes']-saved,
                                       self.limits['evidence_bytes']//2-self.raw_bytes))
                        self.raw_bytes+=min(room,len(data))
                    f.write(data[:room]); f.flush(); saved+=min(room,len(data))
                    if room < len(data):
                        record['truncated']=True; self.fail('LOG_STOP output cap')
                record[key+'_bytes']=saved
        except BaseException as exc: self.fail('LOG_WRITE_FAILED '+repr(exc))
        finally: pipe.close()

    def launch(self, label, argv, *, env=None, pglog=False):
        require(not self.stop.is_set() or self.phase=='cleanup', 'stopped before '+label)
        p=subprocess.Popen(list(map(str,argv)),cwd=self.repo,env=env or self.env,
                           stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True)
        group=os.getpgid(p.pid); require(group==p.pid,'owned process group identity')
        record={'label':label,'argv':list(map(str,argv)),'utc':utc(),'pid':p.pid,'pgid':group,
                'uid':os.getuid(),'rc':None,'truncated':False}
        child={'p':p,'group':group,'record':record,'readers':[]}
        self.children.append(child); self.records.append(record)
        for key,pipe in (('stdout',p.stdout),('stderr',p.stderr)):
            path=self.fixture/'postgres.log' if pglog and key=='stderr' else self.output/(label+'.'+key+'.log')
            record[key]=str(path)
            thread=threading.Thread(target=self.pump,args=(pipe,path,record,key)); thread.start(); child['readers'].append(thread)
        with (self.output/(label+'-process.json')).open('x') as f: json.dump(record,f,indent=2)
        return child

    def signal(self, child, sig):
        p=child['p']; require(p.returncode is None and os.getpgid(p.pid)==child['group']==p.pid,'signal ownership lost')
        os.killpg(p.pid,sig); self.signals.append({'pid':p.pid,'pgid':p.pid,'signal':signal.Signals(sig).name,'utc':utc()})

    def finish(self, child, terminate=False):
        p=child['p']
        if p.returncode is None:
            if terminate:
                self.signal(child,signal.SIGTERM)
                end=time.monotonic()+2
                while time.monotonic()<end:
                    done=os.waitid(os.P_PID,p.pid,os.WEXITED|os.WNOHANG|os.WNOWAIT)
                    if done and all(not t.is_alive() for t in child['readers']): break
                    time.sleep(.02)
                # Leader remains unreaped and anchors the exact group through kill.
                self.signal(child,signal.SIGKILL)
            p.wait(timeout=2)
        child['record']['rc']=p.returncode; child['record']['end_utc']=utc()
        for t in child['readers']: t.join(timeout=2)
        require(all(not t.is_alive() for t in child['readers']),'raw pipe reader survived')
        return p.returncode

    def run(self,label,argv,timeout=15,allowed=(0,),env=None,cleanup=False):
        child=self.launch(label,argv,env=env); end=min(time.monotonic()+timeout,self.deadline-1 if cleanup else self.work_deadline)
        while True:
            p=child['p']; done=os.waitid(os.P_PID,p.pid,os.WEXITED|os.WNOHANG|os.WNOWAIT)
            if done and all(not t.is_alive() for t in child['readers']): break
            if time.monotonic()>=end or self.stop.is_set() and not cleanup:
                self.fail('TIME_OR_MONITOR_STOP '+label); self.finish(child,True); raise RuntimeError('command interrupted '+label)
            time.sleep(.02)
        rc=self.finish(child); require(rc in allowed,'command '+label+' rc'+str(rc)); return child

    def text(self,child,key='stdout'):
        return Path(child['record'][key]).read_text()

    def sql(self):
        return [self.pg/'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h',self.fixture/'s','-p','5432','-U','church_fixture_owner']

    def wait_socket(self,child,path,seconds):
        end=min(time.monotonic()+seconds,self.work_deadline)
        while not path.exists():
            require(not self.stop.is_set() and time.monotonic()<end,'socket readiness deadline')
            require(not os.waitid(os.P_PID,child['p'].pid,os.WEXITED|os.WNOHANG|os.WNOWAIT),'service exited before socket')
            time.sleep(.025)
        m=path.lstat(); require(stat.S_ISSOCK(m.st_mode) and m.st_uid==999,'socket owner/type')

    def execute(self):
        self.sample(); self.monitor=threading.Thread(target=self.watch); self.monitor.start()
        for name,argv in [('postgres-version',[self.pg/'postgres','--version']),
                          ('node-version',[self.config['nodePath'],'--version'])]:
            actual=self.text(self.run(name,argv,3)).strip()
            require('17.' in actual if name=='postgres-version' else actual.startswith('v24.'), 'qualified executable version mismatch')
        self.phase='initdb'
        self.run('initdb',[self.pg/'initdb','-D',self.fixture/'data','--username=church_fixture_owner',
                 '--auth-local=trust','--auth-host=reject','--encoding=UTF8','--locale=C','--no-instructions','--wal-segsize=1'],30)
        settings={'listen_addresses':"''",'port':'5432','unix_socket_directories':"'"+str(self.fixture/'s')+"'",
                  'unix_socket_permissions':'0700','max_connections':'24','superuser_reserved_connections':'1',
                  'shared_buffers':"'16MB'",'work_mem':"'1MB'",'maintenance_work_mem':"'8MB'",'temp_file_limit':"'8MB'",
                  'min_wal_size':"'2MB'",'max_wal_size':"'16MB'",'wal_buffers':"'1MB'",'max_wal_senders':'0',
                  'max_worker_processes':'0','autovacuum':'off','dynamic_shared_memory_type':'mmap',
                  'timezone':"'UTC'",'log_timezone':"'UTC'",'statement_timeout':"'5s'",
                  'idle_in_transaction_session_timeout':"'8s'",'log_statement':"'all'",'log_connections':'on',
                  'log_disconnections':'on','log_line_prefix':"'%m [%p] %u@%d %a '"}
        with (self.fixture/'data/postgresql.conf').open('a') as f:
            f.write('\n'+'\n'.join(k+' = '+v for k,v in settings.items())+'\n')
        self.phase='PG_start'; pg=self.launch('postgres',[self.pg/'postgres','-D',self.fixture/'data'],pglog=True); self.services['postgres']=pg
        self.wait_socket(pg,self.fixture/'s/.s.PGSQL.5432',15)
        self.run('pg-ready',[self.pg/'pg_isready','-h',self.fixture/'s','-p','5432','-U','church_fixture_owner','-d','postgres','-t','2'],4)
        pidfile=(self.fixture/'data/postmaster.pid').read_text().splitlines()
        require(int(pidfile[0])==pg['p'].pid and pidfile[1]==str(self.fixture/'data') and pidfile[4]==str(self.fixture/'s'),'postmaster identity mismatch')
        self.run('createdb',self.sql()+['-d','postgres','-c','CREATE DATABASE church_fixture OWNER church_fixture_owner;'])
        for index,rel in enumerate(self.migrations): self.run('migration'+str(index),self.sql()+['-d','church_fixture','-f',self.repo/rel],20)
        self.run('fixture',self.sql()+['-d','church_fixture','-f',self.repo/FIXTURE_SQL],20)
        metadata=self.run('metadata',self.sql()+['-d','church_fixture','-c',"SELECT json_build_object('version',current_setting('server_version_num')::int,'unix',inet_server_addr() IS NULL,'listen',current_setting('listen_addresses'),'bad_runtime_roles',(SELECT count(*) FROM pg_roles WHERE rolname IN ('church_fixture_login','pacams_app') AND (rolsuper OR rolbypassrls OR rolinherit OR rolcreatedb OR rolcreaterole)),'roles',(SELECT count(*) FROM pg_roles WHERE rolname IN ('church_fixture_login','pacams_app')),'app_member',pg_has_role('church_fixture_login','pacams_app','MEMBER'),'owner_member',pg_has_role('church_fixture_login','church_fixture_owner','MEMBER'))::text;"])
        actual=json.loads(self.text(metadata)); require(170000<=actual['version']<180000 and actual['unix'] and actual['listen']=='' and actual['bad_runtime_roles']==0 and actual['roles']==2 and actual['app_member'] and not actual['owner_member'],'actual PG role/Unix checks failed')
        rls=self.run('rls-table-metadata',self.sql()+['-d','church_fixture','-c',"SELECT count(*)::text || ':' || count(*) FILTER (WHERE c.relrowsecurity AND pg_get_userbyid(c.relowner)='church_fixture_owner')::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r';"])
        total,secured=map(int,self.text(rls).strip().split(':')); require(total>0 and total==secured,'actual table owner/RLS mismatch')
        ids=self.run('identities',self.sql()+['-d','church_fixture','-c',"SELECT json_object_agg((right(person_id::text,12)::int)::text,json_build_object('userId',id,'personId',person_id))::text FROM public.user_accounts WHERE person_id::text LIKE '10000000-0000-0000-0000-%' AND right(person_id::text,12)::bigint IN (1,2,3,4,9);"])
        people=json.loads(self.text(ids)); require(set(people)=={'1','2','3','4','9'},'synthetic identities incomplete')
        before=self.run('snapshot-before',self.sql()+['-d','church_fixture','-f',self.repo/SNAPSHOT_SQL])
        self.before_snapshot=self.text(before)
        for label,directory,response_cap,appname in [('primary','r',1048576,'church_rust_primary'),('cap','cap',16,'church_rust_cap')]:
            socket=self.fixture/directory/'s'; sentinel=self.fixture/directory/'foreign-sentinel'; sentinel.write_text('preserve synthetic sentinel\n')
            values={'ENABLED':'true','SOCKET_PATH':str(socket),'EXPECTED_UID':'999','REQUEST_TIMEOUT_MS':'1000',
                    'CONNECTION_TIMEOUT_MS':'3000','MAX_BODY_BYTES':'65536','MAX_RESPONSE_BYTES':str(response_cap),
                    'MAX_CONNECTIONS':'8','MAX_IN_FLIGHT':'4','DB_POOL_LIMIT':'1','DB_APP_ROLE':'pacams_app',
                    'DATABASE_URL':self.url(appname)}
            env=dict(self.env); env.update({'CONTACTS_RUST_'+k:v for k,v in values.items()})
            child=self.launch('rust-'+label,[self.binary],env=env); self.services[label]=child
            self.wait_socket(child,socket,5); require(stat.S_IMODE(socket.stat().st_mode)==0o600,'Rust socket permissions')
            self.records[-1]['explicit_service_environment']={'CONTACTS_RUST_'+k:v for k,v in values.items()}
        context={'version':1,'codeSha':self.args.code,'taskRoot':str(self.task),'fixtureRoot':str(self.fixture),
                 'pgSocketDirectory':str(self.fixture/'s'),'pgLog':str(self.fixture/'postgres.log'),
                 'psql':str(self.pg/'psql'),'serviceSocket':str(self.fixture/'r/s'),'responseCapSocket':str(self.fixture/'cap/s'),
                 'rustApplicationName':'church_rust_primary','requestTimeoutMs':1000,'connectionTimeoutMs':3000,'dbPoolLimit':1,
                 'postgresPid':pg['p'].pid,'rustPid':self.services['primary']['p'].pid,'cappedRustPid':self.services['cap']['p'].pid,
                 'binaryPath':str(self.binary),'binarySha256':sha(self.binary),'people':people}
        path=self.output/'context.json'; path.write_text(json.dumps(context,indent=2)+'\n'); path.chmod(0o600)
        env=dict(self.env); env.update(CHURCH_NODE_PG17_CONTEXT=str(path),CHURCH_NODE_PG17_CODE_SHA=self.args.code,
            CHURCH_NODE_PG17_BINARY_SHA256=self.config['binarySha256'],CHURCH_PG17_BIN=str(self.pg),
            DATABASE_APP_ROLE='pacams_app',DATABASE_URL=self.url('church_node_app'),CI='true',npm_config_offline='true')
        for index,suite in enumerate(SUITES):
            self.phase='suite'+str(index)
            child=self.run('suite'+str(index),[self.config['nodePath'],self.config['pnpmEntry'],'--filter','api','exec',
                'vitest','run','--config','vitest.pg17.config.ts',suite],self.limits['test_seconds'],env=env)
            output=self.text(child)
            counts=re.findall(r'Tests\s+(\d+) passed', re.sub(r'\x1b\[[0-9;]*m','',output))
            expected=self.config['expectedTests'][suite]
            require(len(counts)==1 and int(counts[0])==expected and expected>0,'missing/exact test count')
            require(not re.search(r'\d+ (?:skipped|todo)',output),'skipped test substitution')
        self.phase='snapshots'
        after=self.run('snapshot-after',self.sql()+['-d','church_fixture','-f',self.repo/SNAPSHOT_SQL])
        require(self.text(after)==self.before_snapshot,'public tables changed')
        self.snapshot_equal=True
        rawfiles=[Path(record[key]) for record in self.records for key in ('stdout','stderr')]
        self.raw_hashes={str(path):{'bytes':path.stat().st_size,'sha256':sha(path)} for path in rawfiles if path.is_file()}

    def url(self,name):
        return 'postgresql://church_fixture_login@localhost:5432/church_fixture?host='+quote(str(self.fixture/'s'),safe='')+'&application_name='+name+'&sslmode=disable'

    def cleanup_all(self):
        self.phase='cleanup'; errors=[]
        for child in reversed(self.children):
            if child not in self.services.values() and child['p'].returncode is None:
                try:self.finish(child,True)
                except BaseException as exc:errors.append(repr(exc))
        for label in ('cap','primary'):
            if label in self.services:
                try:
                    rc=self.finish(self.services[label],True); require(rc==0,'Rust shutdown failed')
                    directory='r' if label=='primary' else 'cap'
                    require(not os.path.lexists(self.fixture/directory/'s'),'Rust socket survived')
                    require((self.fixture/directory/'foreign-sentinel').read_text()=='preserve synthetic sentinel\n','foreign sentinel changed')
                    self.cleanup[label]={'exit_code':rc,'socket_absent':True,'sentinel_preserved':True}
                except BaseException as exc:errors.append(repr(exc))
        if 'postgres' in self.services:
            try:
                stopped=self.run('pg-stop-fast',[self.pg/'pg_ctl','-D',self.fixture/'data','-m','fast','-w','-t','10','stop'],12,allowed=(0,1),cleanup=True)
                self.cleanup['fast_stop_rc']=stopped['record']['rc']
                if stopped['record']['rc']!=0:
                    self.run('pg-stop-immediate',[self.pg/'pg_ctl','-D',self.fixture/'data','-m','immediate','-w','-t','5','stop'],7,cleanup=True)
                    self.fail('fast stop failed, immediate cleanup used')
                require(self.finish(self.services['postgres']) == 0,'postmaster exit failed')
                status=self.run('pg-status',[self.pg/'pg_ctl','-D',self.fixture/'data','status'],3,allowed=(3,),cleanup=True)
                ready=self.run('pg-isready',[self.pg/'pg_isready','-h',self.fixture/'s','-p','5432','-U','church_fixture_owner','-d','church_fixture','-t','2'],3,allowed=(2,),cleanup=True)
                require(not list((self.fixture/'s').iterdir()) and not (self.fixture/'data/postmaster.pid').exists(),'PG socket/lock/pidfile remains')
                require('database system is shut down' in (self.fixture/'postgres.log').read_text(),'missing shutdown log')
                self.cleanup['postgres']={'status_rc':status['record']['rc'],'isready_rc':ready['record']['rc'],'socket_lock_pidfile_absent':True,'shutdown_log':True}
            except BaseException as exc:errors.append(repr(exc))
        for child in reversed(self.children):
            try:
                if child['p'].returncode is None:self.finish(child,True)
                while True:
                    try:pid,_=os.waitpid(-child['group'],os.WNOHANG)
                    except ChildProcessError:break
                    if not pid:break
                try:os.killpg(child['group'],0)
                except ProcessLookupError:continue
                errors.append('owned group remains:'+str(child['group']))
            except BaseException as exc:errors.append(repr(exc))
        self.monitor_done.set()
        if self.monitor:self.monitor.join(timeout=2)
        if self.monitor and self.monitor.is_alive():errors.append('monitor did not join')
        try:self.sample()
        except BaseException as exc:errors.append('final sample:'+repr(exc))
        self.audit.close()
        self.cleanup['errors']=errors
        if errors:self.fail('CLEANUP_FAILED '+repr(errors))

    def save(self):
        if time.monotonic()-self.start > self.limits['wall_seconds']:
            self.fail('whole-call time exceeded including cleanup')
        publication_state = (self.failure, len(self.signals))
        result={'CODE_SHA':self.args.code,'EVIDENCE_SHA':'NOT_CREATED_DIAGNOSTIC_STAGE',
                'status':'NOT_PASSED' if self.failure else 'PASS_OPTIN_INTEGRATION_ONLY',
                'failure':self.failure,'commands':self.records,'signals':self.signals,'cleanup':self.cleanup,
                'snapshot_equal':getattr(self,'snapshot_equal',False),'samples':len(self.samples),
                'elapsed_seconds':time.monotonic()-self.start,'raw_bytes':self.raw_bytes,
                'resource_caveat':'Complete sampled observations are not quotas or proven absolute peaks',
                'memory_limit':'Existing sandbox6GiB from admission; no hidden/proc read or isolation change',
                'OPEN':['direct Rust session app.* GUC read','real login/MFA','second OS UID','production/performance'],
                'config_sha256':self.args.config_sha256,'limits_sha256':self.args.limits_sha256,
                'launcher_sha256':sha(Path(__file__)),'sampler_sha256':SAMPLER_SHA,
                'raw_sha256':{str(Path(r[k])):{'bytes':Path(r[k]).stat().st_size,'sha256':sha(Path(r[k]))}
                              for r in self.records for k in ('stdout','stderr') if Path(r[k]).is_file()}}
        def publish():
            # Build both images before replacing either. Never hash an old
            # checksum file or pending image into its own manifest.
            serialized = json.dumps(result, indent=2)+'\n'
            receipt = self.output/'RESULT.json'
            checksum = self.output/'SHA256SUMS'
            pending_result = self.output/'.RESULT.pending'
            pending_checksum = self.output/'.SHA256SUMS.pending'
            excluded = {receipt, checksum, pending_result, pending_checksum,
                        self.output/'RESULT.json.superseded', self.output/'SHA256SUMS.superseded'}
            files = sorted(p for p in self.output.rglob('*') if p.is_file() and p not in excluded
                           and not p.name.endswith(('.pending', '.superseded')))
            lines = [sha(p)+'  '+str(p.relative_to(self.task))+'\n' for p in files]
            lines.append(hashlib.sha256(serialized.encode()).hexdigest()+'  '+str(receipt.relative_to(self.task))+'\n')
            pending_result.write_text(serialized)
            pending_checksum.write_text(''.join(lines))
            os.replace(pending_result, receipt)
            os.replace(pending_checksum, checksum)
        try:
            publish()
            # This explicit terminal boundary freezes the signal state. A
            # signal before this assignment is included below; later ones are
            # completed-run notifications and cannot alter the sealed result.
            self.terminal_committed = True
            if publication_state != (self.failure, len(self.signals)):
                result.update(status='NOT_PASSED', failure=self.failure,
                              signals=list(self.signals))
                # Remove the old success pair from its authoritative names
                # before a second write can fail. Keep its exact bytes beside
                # the new receipt; never overwrite an earlier retained file.
                directory = self.output.lstat()
                require(stat.S_ISDIR(directory.st_mode) and directory.st_uid == os.getuid(),
                        'receipt directory ownership/type changed')
                prior = [(self.output/'SHA256SUMS', self.output/'SHA256SUMS.superseded'),
                         (self.output/'RESULT.json', self.output/'RESULT.json.superseded')]
                for current, retained in prior:
                    metadata = current.lstat()
                    require(stat.S_ISREG(metadata.st_mode) and metadata.st_uid == os.getuid(),
                            'prior receipt ownership/type changed')
                    require(not os.path.lexists(retained), 'superseded receipt already exists')
                for current, retained in prior:
                    os.replace(current, retained)
                publish()  # At most one monotonic PASS->FAIL regeneration.
        except BaseException as exc:
            self.terminal_committed = True
            self.fail('receipt publication failed: '+repr(exc))
            # Invalidate any prior successful manifest. No third publication
            # or retry-until-quiet; disk errors propagate as failed finalization.
            try: (self.output/'SHA256SUMS').write_text('INVALID_RECEIPT_PUBLICATION\n')
            except OSError: pass
            raise
        return 1 if result['status'] == 'NOT_PASSED' else 0


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for option in ('config','config-sha256','limits','limits-sha256','code'):
        parser.add_argument('--'+option,required=True)
    args=parser.parse_args()
    # No fixture/service is started until every sealed prerequisite is validated.
    values=preflight(args)
    runtime=Run(args,*values)
    phase='work'
    def interrupted(signum,_frame):
        nonlocal phase
        if getattr(runtime, 'terminal_committed', False):
            return
        # Handler never calls fail(), Event.set(), or acquires any lock.
        runtime.signals.append({'kind':'external','signal':signal.Signals(signum).name,
                                'number':int(signum),'phase':phase,'utc':utc()})
        if runtime.failure is None:
            runtime.failure = 'external signal '+str(signum)
        if phase == 'work':
            phase = 'cleanup'
            raise RuntimeError('interrupted')
        # Normal control flow owns stop notifications and cleanup. A following
        # signal cannot raise while except/finally or Event.set holds its lock.
    signal.signal(signal.SIGTERM,interrupted); signal.signal(signal.SIGINT,interrupted)
    try:runtime.execute()
    except BaseException as exc:runtime.fail(repr(exc))
    finally:
        phase='cleanup'
        try:runtime.cleanup_all()
        except BaseException as exc:runtime.fail('cleanup exception: '+repr(exc))
        phase='receipt'
        try:result=runtime.save()
        except BaseException as exc:
            runtime.fail('receipt exception: '+repr(exc))
            result=1
    return 1 if runtime.failure else result


if __name__=='__main__':
    try:sys.exit(main())
    except Exception as error:
        print('BLOCKED/FAILED: '+str(error),file=sys.stderr)
        sys.exit(1)
