#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import tools.church_contacts_cdp_pipe as cdp


class ScriptedTransport:
    def __init__(self, handler, *, max_write=7, max_read=13):
        self.handler = handler
        self.max_write = max_write
        self.max_read = max_read
        self.outgoing = bytearray()
        self.incoming = bytearray()
        self.commands = []
        self.closed = False

    def write(self, data):
        piece = data[: self.max_write]
        self.outgoing.extend(piece)
        while b'\0' in self.outgoing:
            raw, _, remainder = self.outgoing.partition(b'\0')
            self.outgoing = bytearray(remainder)
            command = json.loads(raw.decode('utf-8'))
            self.commands.append(command)
            for response in self.handler(command, self):
                self.incoming.extend(json.dumps(response, separators=(',', ':')).encode() + b'\0')
        return len(piece)

    def read(self, max_bytes):
        if not self.incoming:
            return b''
        size = min(max_bytes, self.max_read, len(self.incoming))
        piece = bytes(self.incoming[:size])
        del self.incoming[:size]
        return piece

    def close(self):
        self.closed = True


def response(command, result=None, *, session=None, error=None):
    value = {'id': command['id']}
    if session is not None:
        value['sessionId'] = session
    if error is not None:
        value['error'] = error
    else:
        value['result'] = result or {}
    return value


class GoodPeer:
    def __init__(self, *, final_value=cdp.SYNTHETIC_TOKEN, wrong_session=False, error_method=None,
                 cleanup_error=None, ready=True):
        self.final_value = final_value
        self.wrong_session = wrong_session
        self.error_method = error_method
        self.cleanup_error = cleanup_error
        self.ready = ready
        self.inserted = False
        self.clicked = False

    def __call__(self, command, _transport):
        method = command['method']
        session = command.get('sessionId')
        if method == self.error_method:
            return [response(command, error={'code': -32000, 'message': 'synthetic failure'}, session=session)]
        if method == 'Target.createTarget':
            return [response(command, {'targetId': 'target-1'})]
        if method == 'Target.attachToTarget':
            return [response(command, {'sessionId': 'session-1'})]
        if method == 'Runtime.evaluate':
            expression = command['params']['expression']
            if expression == cdp.READY_EXPRESSION:
                value = self.ready
            elif expression == cdp.FOCUS_EXPRESSION:
                value = True
            elif expression == cdp.BUTTON_RECT_EXPRESSION:
                value = {'x': 10, 'y': 20, 'width': 80, 'height': 20}
            else:
                value = self.final_value if self.clicked else ''
            result = {'result': {'type': 'string' if isinstance(value, str) else 'boolean', 'value': value}}
            return [response(command, result, session='wrong' if self.wrong_session else session)]
        if method == 'Input.insertText':
            self.inserted = command['params']['text'] == cdp.SYNTHETIC_TOKEN
        if method == 'Input.dispatchMouseEvent' and command['params']['type'] == 'mouseReleased':
            self.clicked = self.inserted
        if method in {'Target.detachFromTarget', 'Target.closeTarget'} and self.cleanup_error == method:
            return [response(command, error={'code': -32001, 'message': 'cleanup failure'})]
        return [response(command, session=session)]


class ProtocolTests(unittest.TestCase):
    def test_split_nul_frames_and_partial_writes_successful_fixed_sequence(self):
        peer = GoodPeer()
        transport = ScriptedTransport(peer, max_write=1, max_read=3)
        client = cdp.CdpClient(transport, deadline_seconds=5)
        result = cdp.run_fixed_probe(client)
        self.assertTrue(result.passed)
        methods = [command['method'] for command in transport.commands]
        self.assertEqual(methods[:5], ['Target.createTarget', 'Target.attachToTarget', 'Page.enable', 'Runtime.enable', 'Runtime.evaluate'])
        self.assertIn('Input.insertText', methods)
        self.assertEqual([command['params']['type'] for command in transport.commands if command['method'] == 'Input.dispatchMouseEvent'], ['mousePressed', 'mouseReleased'])
        self.assertEqual(methods[-2:], ['Target.detachFromTarget', 'Target.closeTarget'])
        self.assertEqual(transport.commands[0]['params']['url'], cdp.FIXED_DATA_URL)
        self.assertTrue(transport.commands[1]['params']['flatten'])
        self.assertFalse(any('expression' in command.get('params', {}) and command['params']['expression'] == 'eval' for command in transport.commands))

    def test_unrelated_event_is_tolerated_but_event_cap_fails(self):
        class EventPeer(GoodPeer):
            def __call__(self, command, transport):
                if command['id'] == 1:
                    return [{'method': 'Target.targetCreated', 'params': {}}] + super().__call__(command, transport)
                return super().__call__(command, transport)
        transport = ScriptedTransport(EventPeer())
        result = cdp.run_fixed_probe(cdp.CdpClient(transport, deadline_seconds=5))
        self.assertTrue(result.passed)
        self.assertEqual(cdp.CdpClient.__name__, 'CdpClient')

        def cap_handler(command, _transport):
            if command['id'] != 1:
                return []
            return [{'method': 'Synthetic.event', 'n': n} for n in range(cdp.MAX_EVENTS + 1)]
        capped = ScriptedTransport(cap_handler)
        with self.assertRaises(cdp.ProbeError):
            cdp.CdpClient(capped, deadline_seconds=5).command('Synthetic.command')

    def test_session_mismatch_and_cdp_error_fail_closed(self):
        mismatch = ScriptedTransport(GoodPeer(wrong_session=True))
        result = cdp.run_fixed_probe(cdp.CdpClient(mismatch, deadline_seconds=5))
        self.assertFalse(result.passed)
        self.assertIn('session mismatch', result.primary_error)
        self.assertIn('Target.closeTarget', result.steps)
        errors = ScriptedTransport(GoodPeer(error_method='Runtime.enable'))
        result = cdp.run_fixed_probe(cdp.CdpClient(errors, deadline_seconds=5))
        self.assertFalse(result.passed)
        self.assertIn('CDP command error', result.primary_error)
        self.assertTrue(result.cleanup_error is None)

    def test_malformed_oversize_cumulative_eof_and_deadline_reject(self):
        malformed = ScriptedTransport(lambda _command, _transport: [])
        malformed.incoming.extend(b'{not-json}\0')
        with self.assertRaises(cdp.ProbeError):
            cdp.CdpClient(malformed, deadline_seconds=5).command('Synthetic.command')
        oversized = ScriptedTransport(lambda _command, _transport: [])
        oversized.incoming.extend(b'a' * (cdp.MAX_FRAME_BYTES + 1) + b'\0')
        with self.assertRaises(cdp.ProbeError):
            cdp.CdpClient(oversized, deadline_seconds=5).command('Synthetic.command')
        cumulative = ScriptedTransport(lambda _command, _transport: [])
        cumulative.incoming.extend(b''.join(json.dumps({'method': 'e', 'data': 'x' * 900000}).encode() + b'\0' for _ in range(5)))
        with self.assertRaises(cdp.ProbeError):
            cdp.CdpClient(cumulative, deadline_seconds=5).command('Synthetic.command')
        eof = ScriptedTransport(lambda _command, _transport: [])
        with self.assertRaisesRegex(cdp.ProbeError, 'EOF'):
            cdp.CdpClient(eof, deadline_seconds=5).command('Synthetic.command')

        class DeadlineTransport(ScriptedTransport):
            def read(self, _max_bytes):
                raise TimeoutError('synthetic deadline')
        with self.assertRaises(TimeoutError):
            cdp.CdpClient(DeadlineTransport(lambda _command, _transport: []), deadline_seconds=1).command('Synthetic.command')

    def test_final_dom_mismatch_and_cleanup_failures_never_pass(self):
        mismatch = ScriptedTransport(GoodPeer(final_value='WRONG'))
        result = cdp.run_fixed_probe(cdp.CdpClient(mismatch, deadline_seconds=5))
        self.assertFalse(result.passed)
        self.assertIn('result mismatch', result.primary_error)
        self.assertIn('Target.closeTarget', result.steps)
        cleanup = ScriptedTransport(GoodPeer(cleanup_error='Target.detachFromTarget'))
        result = cdp.run_fixed_probe(cdp.CdpClient(cleanup, deadline_seconds=5))
        self.assertFalse(result.passed)
        self.assertIn('detach:', result.cleanup_error)
        both = ScriptedTransport(GoodPeer(cleanup_error='Target.closeTarget'))
        result = cdp.run_fixed_probe(cdp.CdpClient(both, deadline_seconds=5))
        self.assertFalse(result.passed)
        self.assertIn('close:', result.cleanup_error)

    def test_fixed_evidence_rejects_symlink_and_preexisting_and_preserves_partial(self):
        result = cdp.ProbeResult(True, None, None, 't', 's', ['fixed'], [])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / 'output'
            root.mkdir()
            cdp.write_evidence(root, result, trace=[])
            self.assertTrue((root / 'result.json').is_file())
            self.assertTrue((root / 'trace.jsonl').is_file())
            with self.assertRaises(cdp.EvidenceError):
                cdp.write_evidence(root, result)
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / 'target'
            target.mkdir()
            link = Path(directory) / 'link'
            link.symlink_to(target, target_is_directory=True)
            with self.assertRaises(cdp.EvidenceError):
                cdp.write_evidence(link, result)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / 'output'
            root.mkdir()
            (root / 'trace.jsonl').mkdir()
            with self.assertRaises(cdp.EvidenceError):
                cdp.write_evidence(root, result, trace=[])
            self.assertFalse((root / 'result.json').exists(), 'F_EVIDENCE_WRITE_FAILURE_LEFT_CURRENT_PASS')
            self.assertTrue((root / 'trace.jsonl').is_dir())
            self.assertEqual([entry.name for entry in root.iterdir()], ['trace.jsonl'])

    def test_F_EVIDENCE_WRITE_FAILURE_LEFT_CURRENT_PASS_trace_write_error(self):
        result = cdp.ProbeResult(True, None, None, 't', 's', ['fixed'], [])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / 'output'
            root.mkdir()
            original_open = cdp._open_exclusive
            partial = b'{"partial":true}'

            class PartialTraceFailure:
                def __init__(self, stream):
                    self.stream = stream

                def write(self, data):
                    self.stream.write(partial)
                    raise OSError('synthetic trace write failure')

                def flush(self):
                    self.stream.flush()

                def fileno(self):
                    return self.stream.fileno()

                def close(self):
                    self.stream.close()

            def injected_open(path):
                stream = original_open(path)
                if path == root / 'trace.jsonl':
                    return PartialTraceFailure(stream)
                return stream

            with patch.object(cdp, '_open_exclusive', injected_open):
                with self.assertRaises(cdp.EvidenceError):
                    cdp.write_evidence(root, result, trace=[{'event': 'synthetic'}])
            self.assertFalse((root / 'result.json').exists(), 'F_EVIDENCE_WRITE_FAILURE_LEFT_CURRENT_PASS')
            self.assertEqual((root / 'trace.jsonl').read_bytes(), partial)
            self.assertFalse(json.loads((root / 'trace.jsonl').read_text()).get('passed', False))

    def test_evidence_partial_result_write_failure_never_publishes(self):
        result = cdp.ProbeResult(True, None, None, 't', 's', ['fixed'], [])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / 'output'
            root.mkdir()
            original_open = cdp._open_exclusive
            partial = b'{"partial":true}'
            partial_stream_holder = {}

            class PartialResultFailure:
                def __init__(self, stream):
                    self.stream = stream
                    self.closed = False

                def write(self, data):
                    self.stream.write(partial)
                    raise OSError('synthetic result partial failure')

                def flush(self):
                    self.stream.flush()

                def fileno(self):
                    return self.stream.fileno()

                def close(self):
                    self.closed = True
                    self.stream.close()

            def injected_open(path):
                stream = original_open(path)
                if path == root / 'result.json.partial':
                    partial_stream_holder['stream'] = PartialResultFailure(stream)
                    return partial_stream_holder['stream']
                return stream

            with patch.object(cdp, '_open_exclusive', injected_open):
                with self.assertRaises(cdp.EvidenceError):
                    cdp.write_evidence(root, result)
            self.assertTrue(partial_stream_holder['stream'].closed, 'F_PARTIAL_WRITE_STREAM_NOT_CLOSED')
            self.assertFalse((root / 'result.json').exists(), 'F_EVIDENCE_WRITE_FAILURE_LEFT_CURRENT_PASS')
            self.assertEqual((root / 'result.json.partial').read_bytes(), partial)
            self.assertFalse(json.loads((root / 'result.json.partial').read_text()).get('passed', False))

    def test_evidence_fsync_failure_never_publishes(self):
        result = cdp.ProbeResult(True, None, None, 't', 's', ['fixed'], [])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / 'output'
            root.mkdir()
            original_fsync = cdp.os.fsync
            calls = []

            def fail_result_fsync(descriptor):
                calls.append(descriptor)
                if len(calls) == 2:
                    raise OSError('synthetic result fsync failure')
                return original_fsync(descriptor)

            with patch.object(cdp.os, 'fsync', fail_result_fsync):
                with self.assertRaises(cdp.EvidenceError):
                    cdp.write_evidence(root, result, trace=[{'event': 'synthetic'}])
            self.assertEqual(len(calls), 2)
            self.assertFalse((root / 'result.json').exists(), 'F_EVIDENCE_WRITE_FAILURE_LEFT_CURRENT_PASS')
            self.assertTrue((root / 'trace.jsonl').is_file())
            self.assertTrue((root / 'result.json.partial').is_file())

    def test_evidence_final_publish_link_failure_never_publishes(self):
        result = cdp.ProbeResult(True, None, None, 't', 's', ['fixed'], [])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / 'output'
            root.mkdir()

            def fail_link(_partial, _result):
                raise OSError('synthetic final publish failure')

            with patch.object(cdp.os, 'link', fail_link):
                with self.assertRaises(cdp.EvidenceError):
                    cdp.write_evidence(root, result, trace=[{'event': 'synthetic'}])
            self.assertFalse((root / 'result.json').exists(), 'F_EVIDENCE_WRITE_FAILURE_LEFT_CURRENT_PASS')
            self.assertTrue((root / 'trace.jsonl').is_file())
            self.assertTrue((root / 'result.json.partial').is_file())

    def test_fixed_cli_has_no_caller_parameters(self):
        self.assertEqual(cdp.main(['--url', 'https://example.invalid']), 2)
        self.assertEqual(cdp.FIXED_SOCKET_PATH, '/run/contacts-probe/private/cdp.sock')
        self.assertEqual(cdp.FIXED_OUTPUT_PATH, '/run/contacts-probe/private/output')
        with self.assertRaises(ValueError):
            cdp.Deadline(cdp.MAX_DEADLINE_SECONDS + 1)


if __name__ == '__main__':
    unittest.main(verbosity=2)
