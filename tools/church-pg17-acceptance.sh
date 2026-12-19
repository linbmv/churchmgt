#!/usr/bin/env bash
# Synthetic-only PG17 acceptance; all subprocesses finish within this invocation.
set -Eeuo pipefail
if [[ ${1:-} != --bounded ]]; then
  exec timeout --signal=TERM --kill-after=20s 270s bash "$0" --bounded
fi
umask 077
repo=$(cd "$(dirname "$0")/.." && pwd -P)
cd "$repo"
task=$(cd .. && pwd -P)
pg=/usr/lib/postgresql/17/bin
[[ $(id -u) != 0 && -O "$task" && -f "$task/inputs/READY" ]] || { echo 'BLOCKED: private unprivileged task required'; exit 70; }
# Ignore no inherited connection credential: explicitly remove all libpq variables.
for name in $(compgen -e); do
  case "$name" in PG*|DATABASE_URL|DATABASE_APP_ROLE) unset "$name";; esac
done
export CARGO_BUILD_JOBS=2 CARGO_NET_OFFLINE=true
mkdir -p "$task/evidence" "$task/pg17"
fixture=$(mktemp -d "$task/pg17/f.XXXXXX")
logdir=$(mktemp -d "$task/evidence/pg17-run.XXXXXX")
mkdir -m 700 "$fixture/s"
printf 'CHURCH-PG17-VERIFY1\n' > "$fixture/marker"
export CHURCH_PG17_FIXTURE="$fixture"
phase=setup
pid=''
header() {
  rustc --version
  cargo --version
  "$pg/postgres" --version
  echo "tested_sha=$(git rev-parse HEAD)"
  echo 'git status --short:'
  git status --short
  printf 'command=%s\n' "$*"
}
run() {
  printf 'timestamp=%s command=' "$(date -u +%FT%TZ)"
  printf '%q ' "$@"
  echo
  local rc=0
  "$@" || rc=$?
  echo "command_exit=$rc"
  return "$rc"
}
sample() {
  python3 - "$task" "$fixture" "$logdir" "$1" <<'PY'
import datetime, json, pathlib, shutil, subprocess, sys
root, fixture, logs = map(pathlib.Path, sys.argv[1:4])
paths = {'whole_task':root, 'inputs':root/'inputs', 'seed':root/'cargo-home',
         'vendor':root/'deps/vendor', 'target':root/'target', 'PGDATA':fixture/'data',
         'all_pg_fixtures':root/'pg17', 'logs':root/'evidence'}
def allocated(p):
    return int(subprocess.check_output(['du','-s','-B1',str(p)]).split()[0]) if p.exists() else 0
record = {'utc':datetime.datetime.now(datetime.timezone.utc).isoformat(), 'boundary':sys.argv[4],
          'allocated_bytes':{name:allocated(p) for name,p in paths.items()},
          'available_bytes':shutil.disk_usage(root).free, 'reservation_bytes':2143289344}
with (logs/'allocations.jsonl').open('a') as out: out.write(json.dumps(record)+'\n')
print('allocation_sample='+json.dumps(record))
if record['allocated_bytes']['whole_task'] > record['reservation_bytes']:
    print('BLOCKED reservation excess_bytes='+str(record['allocated_bytes']['whole_task']-record['reservation_bytes']))
    sys.exit(75)
PY
}
cleanup() {
  local rc=$? stop_rc=0 status_rc=0 ready_rc=0
  trap - EXIT TERM INT
  set +e
  echo "cleanup_start=$(date -u +%FT%TZ) phase=$phase incoming_exit=$rc postmaster_pid=$pid"
  if [[ -f "$fixture/data/postmaster.pid" ]]; then
    run "$pg/pg_ctl" -D "$fixture/data" -m fast -w -t 15 stop
    stop_rc=$?
    if [[ $stop_rc != 0 ]]; then
      run "$pg/pg_ctl" -D "$fixture/data" -m immediate -w -t 10 stop
      stop_rc=$?
    fi
  fi
  if [[ -d "$fixture/data" ]]; then
    run "$pg/pg_ctl" -D "$fixture/data" status
    status_rc=$?
    run "$pg/pg_isready" -h "$fixture/s" -p 5432 -U church_fixture_owner -d church_fixture -t 2
    ready_rc=$?
    local socket_count
    socket_count=$(find "$fixture/s" -mindepth 1 -maxdepth 1 | wc -l)
    echo "stop_verification pg_ctl_status=$status_rc pg_isready=$ready_rc socket_entries=$socket_count pidfile_present=$([[ -e "$fixture/data/postmaster.pid" ]] && echo true || echo false)"
    # Require command status, no socket/lock, and server shutdown log; PID absence alone is insufficient.
    if [[ $stop_rc != 0 || $status_rc != 3 || $ready_rc != 2 || $socket_count != 0 || -e "$fixture/data/postmaster.pid" ]]; then rc=71; fi
    if [[ -n $pid ]]; then
      if kill -0 "$pid" 2>/dev/null; then echo 'BLOCKED: postmaster still exists'; rc=71; fi
      if ! grep -q 'database system is shut down' "$logdir/postgres.log"; then echo 'BLOCKED: no shutdown record'; rc=71; fi
    fi
  fi
  sample after_stop || rc=$?
  echo "stop_complete=$(date -u +%FT%TZ) final_exit=$rc"
  if [[ -f "$logdir/postgres.log" ]]; then echo "exit_code=$rc" >> "$logdir/postgres.log"; fi
  printf '{"exit_code":%s,"phase":"%s","postmaster_pid":"%s","pg_ctl_stop_exit":%s,"pg_ctl_status_exit":%s,"pg_isready_exit":%s}\n' "$rc" "$phase" "$pid" "$stop_rc" "$status_rc" "$ready_rc" > "$logdir/lifecycle.json"
  echo "diagnostics=$logdir fixture=$fixture"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 124' TERM
trap 'exit 130' INT
header bash tools/church-pg17-acceptance.sh
id
sample setup
phase=compile
sample before_compilation
run timeout 180s cargo test --offline --locked --manifest-path apps/api-rust/Cargo.toml --test pg17_acceptance --no-run
sample after_compilation
phase=initdb
run timeout 30s "$pg/initdb" -D "$fixture/data" --username=church_fixture_owner --auth-local=trust --auth-host=reject --encoding=UTF8 --locale=C --no-instructions --wal-segsize=1
cat >> "$fixture/data/postgresql.conf" <<EOF
listen_addresses = ''
port = 5432
unix_socket_directories = '$fixture/s'
unix_socket_permissions = 0700
max_connections = 8
superuser_reserved_connections = 1
shared_buffers = '16MB'
work_mem = '1MB'
maintenance_work_mem = '8MB'
temp_file_limit = '8MB'
min_wal_size = '2MB'
max_wal_size = '16MB'
wal_buffers = '1MB'
max_wal_senders = 0
max_worker_processes = 0
autovacuum = off
dynamic_shared_memory_type = mmap
timezone = 'UTC'
log_timezone = 'UTC'
statement_timeout = '5s'
idle_in_transaction_session_timeout = '10s'
log_statement = 'all'
log_connections = on
log_disconnections = on
log_line_prefix = '%m [%p] %u@%d %a '
EOF
# initdb generated local trust + host reject; the only listener is the owned private socket.
cp "$fixture/data/pg_hba.conf" "$logdir/pg_hba.conf"
header "$pg/pg_ctl -D $fixture/data -l $logdir/postgres.log -w -t 15 start" > "$logdir/postgres.log"
sample before_db_start
phase=start
run "$pg/pg_ctl" -D "$fixture/data" -l "$logdir/postgres.log" -w -t 15 start
pid=$(head -n1 "$fixture/data/postmaster.pid")
echo "start_complete=$(date -u +%FT%TZ) postmaster_pid=$pid socket=$fixture/s worker_uid=$(id -u)"
run ps -p "$pid" -o pid,ppid,uid,comm,args
psql=("$pg/psql" -X -v ON_ERROR_STOP=1 -h "$fixture/s" -p 5432 -U church_fixture_owner)
run "${psql[@]}" -d postgres -c 'CREATE DATABASE church_fixture OWNER church_fixture_owner;'
phase=migrations
# Apply original migration files unchanged and in journal order; stop at first error.
for migration in apps/api/drizzle/[0-9][0-9][0-9][0-9]_*.sql; do
  run "${psql[@]}" -d church_fixture -f "$migration"
done
phase=fixture
run "${psql[@]}" -d church_fixture -f apps/api-rust/tests/pg17/fixture.sql
run "${psql[@]}" -d church_fixture -c "SELECT version(),current_user,session_user; SELECT name,setting,unit FROM pg_settings WHERE name IN ('server_version','listen_addresses','unix_socket_directories','unix_socket_permissions','data_directory','lc_collate','lc_ctype','timezone','max_connections','shared_buffers','work_mem','maintenance_work_mem','temp_file_limit','min_wal_size','max_wal_size','wal_segment_size','dynamic_shared_memory_type') ORDER BY name; SELECT extname,extversion FROM pg_extension ORDER BY extname; SELECT r.rolname,m.admin_option,m.inherit_option,m.set_option FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid WHERE m.member='church_fixture_login'::regrole;"
sample after_fixture
"${psql[@]}" -d church_fixture -At -f apps/api-rust/tests/pg17/snapshot.sql > "$logdir/snapshot-before.txt"
phase=tests
set +e
run timeout 60s cargo test --offline --locked --manifest-path apps/api-rust/Cargo.toml --test pg17_acceptance -- --nocapture --test-threads=1
result=$?
set -e
sample after_tests
"${psql[@]}" -d church_fixture -At -f apps/api-rust/tests/pg17/snapshot.sql > "$logdir/snapshot-after.txt"
run cmp "$logdir/snapshot-before.txt" "$logdir/snapshot-after.txt"
echo 'all_public_tables_unchanged=true (owner snapshots before/after runtime tests)'
phase=complete
exit "$result"
