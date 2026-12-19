"""One real owned-child late-SAVE signal plus targeted write-failure regression.
Reuses the unchanged real-signal fixture; only its file-write boundary injects
EACCES. This proves receipt handling, not PG/Node/kernel storage permissions.
"""
import errno
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import selectors
import signal
import subprocess
import sys
import time
import unittest

HERE = Path(__file__).parent


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def io_child(directory, release_fd):
    directory = Path(directory)
    native_write = Path.write_text
    faults = []
    writes = 0
    replacements = []
    native_replace = os.replace
    def replace(source, destination, *args, **kwargs):
        result = native_replace(source, destination, *args, **kwargs)
        if Path(source).parent == directory / 'output':
            replacements.append({'source': Path(source).name, 'destination': Path(destination).name})
            native_write(directory / 'replacement-events.json', json.dumps(replacements, indent=2) + '\n')
        return result
    def write(path, data, *args, **kwargs):
        nonlocal writes
        if path == directory / 'output/.RESULT.pending':
            writes += 1
            if writes == 2:
                event = {'fault': 'second_RESULT_pending_write', 'errno': errno.EACCES,
                         'result_writes_attempted': writes,
                         'current_result_exists': (directory / 'output/RESULT.json').exists(),
                         'current_checksum_exists': (directory / 'output/SHA256SUMS').exists(),
                         'old_pair': {}}
                # Capture first published bytes before fault, wherever the
                # implementation has retained them. Never fabricate an old pair.
                for name in ('RESULT.json', 'SHA256SUMS', 'RESULT.json.superseded', 'SHA256SUMS.superseded'):
                    file = directory / 'output' / name
                    if file.exists():
                        event['old_pair'][name] = {'sha256': sha(file), 'bytes': file.stat().st_size,
                                                  'contents': file.read_text()}
                faults.append(event)
                native_write(directory / 'fault-events.json', json.dumps(faults, indent=2) + '\n')
                raise PermissionError(errno.EACCES, 'injected second result write denial', str(path))
        if path == directory / 'output/SHA256SUMS' and writes >= 2:
            faults.append({'fault': 'fallback_checksum_invalidation_write', 'errno': errno.EACCES})
            native_write(directory / 'fault-events.json', json.dumps(faults, indent=2) + '\n')
            raise PermissionError(errno.EACCES, 'injected checksum invalidation denial', str(path))
        return native_write(path, data, *args, **kwargs)
    Path.write_text = write
    os.replace = replace
    spec = importlib.util.spec_from_file_location('unchanged_signal_fixture', HERE / 'test_church_node_launcher_signals.py')
    fixture = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(fixture)
    # Actual imported main/handler/cleanup/save and the existing phase witness.
    fixture.child('save', str(int(signal.SIGTERM)), str(directory), release_fd)


class ReceiptIOTests(unittest.TestCase):
    def test_late_signal_two_write_denials_cannot_leave_current_matching_PASS_pair(self):
        root = Path(os.environ['CHURCH_SIGNAL_TEST_OUTPUT']).resolve()
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        directory = root / 'late-save-double-EACCES'; directory.mkdir(mode=0o700)
        manifest_root = directory.parent.parent  # Reused child runtime.task, not output root.
        read_fd, write_fd = os.pipe(); began = time.monotonic(); end = began + 3
        argv = [sys.executable, '-B', str(Path(__file__).resolve()), '--child', str(directory), str(read_fd)]
        stderr = (directory / 'stderr.log').open('xb')
        p = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=stderr,
                             pass_fds=(read_fd,), start_new_session=True)
        os.close(read_fd)
        selector = selectors.DefaultSelector(); os.set_blocking(p.stdout.fileno(), False)
        selector.register(p.stdout, selectors.EVENT_READ)
        pending = b''; events = []; sent = False; done = False; timed_out = False
        try:
            while not done:
                if time.monotonic() >= end: timed_out = True; break
                for key, _ in selector.select(min(.02, end - time.monotonic())):
                    data = os.read(key.fd, 65536)
                    if not data: selector.unregister(key.fileobj); continue
                    pending += data; self.assertLess(len(pending), 131072)
                    while b'\n' in pending:
                        line, pending = pending.split(b'\n', 1); event = json.loads(line); events.append(event)
                        self.assertEqual((event['pid'], event['ppid'], event['uid']), (p.pid, os.getpid(), 999))
                        if event['event'] == 'ready':
                            self.assertEqual(event['phase'], 'SAVE_AFTER_SERIALIZATION')
                            self.assertFalse(sent); self.assertIsNone(p.poll()); self.assertEqual(os.getpgid(p.pid), p.pid)
                            os.kill(p.pid, signal.SIGTERM); sent = True
                        elif event['event'] == 'handler_exit':
                            self.assertTrue(sent); self.assertEqual(event['signal'], int(signal.SIGTERM))
                            os.write(write_fd, b'G')
                        elif event['event'] == 'done': done = True
                if p.poll() is not None and not selector.get_map() and not done: break
            if timed_out: p.kill()
            rc = p.wait(timeout=1)
        finally:
            if p.poll() is None: p.kill(); p.wait(timeout=1)
            selector.close(); p.stdout.close(); stderr.close(); os.close(write_fd)
        child = json.loads((directory / 'child-result.json').read_text()) if (directory / 'child-result.json').exists() else None
        faults = json.loads((directory / 'fault-events.json').read_text()) if (directory / 'fault-events.json').exists() else []
        current = directory / 'output/RESULT.json'; sums = directory / 'output/SHA256SUMS'
        matching_pass = False
        if current.exists() and sums.exists():
            receipt = json.loads(current.read_text())
            lines = sums.read_text().splitlines()
            matching_pass = receipt['status'] == 'PASS_OPTIN_INTEGRATION_ONLY' and any(
                len(line.split(None, 1)) == 2 and line.split(None, 1)[1] == str(current.relative_to(manifest_root))
                and line.split()[0] == sha(current) for line in lines)
        witness = {'PID': p.pid, 'PPID': os.getpid(), 'UID': os.getuid(), 'actual_rc': rc,
                   'elapsed_seconds': time.monotonic() - began, 'timed_out': timed_out,
                   'real_SIGTERM_sent': sent, 'events': events, 'faults': faults,
                   'matching_current_PASS_pair': matching_pass, 'child': child, 'reaped': True}
        (directory / 'target-witness.json').write_text(json.dumps(witness, indent=2) + '\n')
        self.assertFalse(timed_out, 'TARGET_PHASE_NOT_REACHED_WITHIN_BOUND')
        self.assertTrue(sent); self.assertEqual(rc, 1); self.assertIsNotNone(child)
        self.assertEqual([f['fault'] for f in faults], ['second_RESULT_pending_write', 'fallback_checksum_invalidation_write'])
        self.assertTrue(all(f['errno'] == errno.EACCES for f in faults))
        self.assertEqual(child['observed']['save_calls'], 1)
        self.assertEqual(child['observed']['cleanup_calls'], 1)
        self.assertTrue(child['monitor_joined']); self.assertIsNone(child['escaped'])
        self.assertEqual(child['observed']['physical_results'], 2)
        self.assertFalse(matching_pass,
                         'F3_SECOND_WRITE_AND_INVALIDATION_EACCES_LEFT_MATCHING_PASS: original current filenames must not retain a valid success pair')
        retained_result = directory / 'output/RESULT.json.superseded'
        retained_sums = directory / 'output/SHA256SUMS.superseded'
        self.assertTrue(retained_result.is_file()); self.assertTrue(retained_sums.is_file())
        self.assertEqual(json.loads(retained_result.read_text())['status'], 'PASS_OPTIN_INTEGRATION_ONLY')
        self.assertIn(sha(retained_result) + '  ' + str(current.relative_to(manifest_root)), retained_sums.read_text())
        self.assertFalse(current.exists()); self.assertFalse(sums.exists())
        replacements = json.loads((directory / 'replacement-events.json').read_text())
        retired = [event for event in replacements if event['destination'].endswith('.superseded')]
        self.assertEqual(retired, [{'source': 'SHA256SUMS', 'destination': 'SHA256SUMS.superseded'},
                                   {'source': 'RESULT.json', 'destination': 'RESULT.json.superseded'}])
        for name, evidence in faults[0]['old_pair'].items():
            file = directory / 'output' / name
            self.assertEqual(sha(file), evidence['sha256'])
        try: os.killpg(p.pid, 0)
        except ProcessLookupError: pass
        else: self.fail('owned child group survived')


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--child': io_child(*sys.argv[2:])
    else: unittest.main()
