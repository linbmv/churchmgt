"""Focused Python-only launcher guards; never runs PG, Node, Cargo or OS signals.

The memory checks call the real preflight function and stop at the first later
accounting read. Signal controls call the handler registered by the real main;
only Run's expensive/process boundary is replaced with an event-recording fake.
These tests do not establish real DB, kernel signal or cgroup acceptance.
"""
from contextlib import ExitStack
import importlib.util
from pathlib import Path
import signal
from types import SimpleNamespace
import unittest
from unittest.mock import patch

MODULE_PATH = Path(__file__).with_name('church-node-rust-pg17-acceptance.py')
spec = importlib.util.spec_from_file_location('church_launcher_guard_subject', MODULE_PATH)
launcher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(launcher)  # Definitions only; __main__ is not invoked.


class LaterAccountingReached(Exception):
    pass


class NoEffects(unittest.TestCase):
    def setUp(self):
        self.stack = ExitStack()
        self.effects = []
        def denied(*args, **kwargs):
            self.effects.append((args, kwargs))
            raise AssertionError('FORBIDDEN_REAL_PROCESS_SIGNAL_OR_SOCKET')
        for target in ('subprocess.Popen', 'subprocess.run', 'os.kill', 'os.killpg',
                       'socket.socket', 'socket.create_connection'):
            self.stack.enter_context(patch(target, side_effect=denied))
        self.addCleanup(self.stack.close)
        self.addCleanup(lambda: self.assertEqual(self.effects, [], 'zero real process/signal/socket effects'))


class MemoryPredicateTests(NoEffects):
    def observe(self, value=None, missing=False):
        touched = []
        class Limits(dict):
            def __getitem__(self, key):
                touched.append(key)
                if key == 'stage_increment_bytes':
                    raise LaterAccountingReached('real memory predicate accepted observation')
                return super().__getitem__(key)
        limits = Limits(version=1, **launcher.MAXIMA)
        if not missing:
            limits['memory_current_bytes'] = value
        config = {'version': 1, 'taskRoot': '/synthetic-task', 'repository': '/synthetic-task/work',
                  'codeSha': 'a' * 40, 'rustSubtree': 'b' * 40}
        args = SimpleNamespace(config='/synthetic-task/config.json', config_sha256='c' * 64,
                               limits='/synthetic-task/limits.json', limits_sha256='d' * 64,
                               code='a' * 40)
        def git(_repo, *argv):
            return '' if argv[0] == 'status' else 'b' * 40 if argv[-1] == 'HEAD:apps/api-rust' else 'a' * 40
        with patch.object(launcher, 'read_sealed', side_effect=[config, limits]), \
                patch.object(launcher, 'ordinary', side_effect=lambda path, **_: Path(path)), \
                patch.object(launcher, 'inside', side_effect=lambda _task, path, **_: Path(path)), \
                patch.object(launcher, 'git', side_effect=git), \
                patch.object(launcher.os, 'getuid', return_value=999):
            try:
                launcher.preflight(args)
            except LaterAccountingReached:
                return {'result': 'accepted_predicate', 'touched': touched}
            except RuntimeError as error:
                return {'result': 'rejected_predicate', 'error': str(error), 'touched': touched}
            except KeyError as error:
                return {'result': 'missing_key', 'key': error.args[0], 'touched': touched}
        self.fail('unexpected preflight completion beyond fixture boundary')

    def assertRejected(self, value):
        result = self.observe(value)
        self.assertEqual(result['result'], 'rejected_predicate')
        self.assertEqual(result['error'], 'fresh controller memory observation required')
        self.assertNotIn('stage_increment_bytes', result['touched'])

    def test_zero_observation_is_rejected_at_memory_predicate(self):
        result = self.observe(0)
        self.assertEqual(result['result'], 'rejected_predicate',
                         'F1_ZERO_MEMORY_REACHED_LATER_ACCOUNTING: zero must fail the real memory predicate')
        self.assertEqual(result['error'], 'fresh controller memory observation required')
        self.assertNotIn('stage_increment_bytes', result['touched'])

    def test_positive_integers_reach_next_accounting_boundary(self):
        for value in (1, 123456789, 6442450943):
            with self.subTest(value=value):
                self.assertEqual(self.observe(value)['result'], 'accepted_predicate')

    def test_boolean_negative_ceiling_float_and_string_rejected(self):
        for value in (False, True, -1, -6442450944, 6442450944, 6442450945, 1.0, '1', None):
            with self.subTest(value=repr(value)):
                self.assertRejected(value)

    def test_missing_memory_key_fails_before_later_effects(self):
        result = self.observe(missing=True)
        self.assertEqual(result['result'], 'missing_key')
        self.assertEqual(result['key'], 'memory_current_bytes')
        self.assertNotIn('stage_increment_bytes', result['touched'])


class MainSignalTests(NoEffects):
    def exercise(self, inject_phase=None, signum=signal.SIGTERM, raise_phase=None,
                 forced_save_result=None):
        handlers = {}
        events = []
        owner = self
        class ControlRuntime:
            def __init__(self):
                self.failure = None
                self.signals = []
                self.phase = 'setup'
                self.cleanup_finished = False
                self.save_calls = 0
                self.receipt = None
            def fail(self, reason):
                events.append(('fail', str(reason)))
                if self.failure is None:
                    self.failure = str(reason)
            def inject(self, phase):
                if inject_phase == phase:
                    owner.assertIn(signum, handlers)
                    events.append(('inject_registered_handler', phase, signum.name))
                    handlers[signum](signum, None)  # No os.kill or real signal delivery.
            def execute(self):
                events.append(('execute_begin',))
                self.inject('execute')
                if raise_phase == 'execute':
                    raise RuntimeError('CONTROL_WORK_ERROR')
                events.append(('execute_finished',))
            def cleanup_all(self):
                events.append(('cleanup_begin',))
                self.inject('cleanup')
                if raise_phase == 'cleanup':
                    raise RuntimeError('CONTROL_CLEANUP_ERROR')
                self.cleanup_finished = True
                events.append(('cleanup_finished',))
            def save(self):
                self.save_calls += 1
                events.append(('save_begin',))
                self.inject('save')
                if raise_phase == 'save':
                    raise OSError('CONTROL_RECEIPT_WRITE_ERROR')
                # This only records the actual main/handler control effects. It
                # is not a predefined PG/resource state or integration result.
                self.receipt = {'failure': self.failure, 'signals': list(self.signals),
                                'cleanup_finished': self.cleanup_finished}
                events.append(('save_finished',))
                return forced_save_result if forced_save_result is not None else int(self.failure is not None)
        runtime = ControlRuntime()
        def register(number, handler):
            self.assertIn(number, (signal.SIGTERM, signal.SIGINT))
            handlers[number] = handler
        argv = ['launcher', '--config', '/fixture/config', '--config-sha256', 'c' * 64,
                '--limits', '/fixture/limits', '--limits-sha256', 'd' * 64, '--code', 'a' * 40]
        with patch.object(launcher.sys, 'argv', argv), \
                patch.object(launcher, 'preflight', return_value=('bounded fixture metadata',)), \
                patch.object(launcher, 'Run', return_value=runtime) as boundary, \
                patch.object(launcher.signal, 'signal', side_effect=register):
            try:
                result = launcher.main()
                escaped = None
            except BaseException as error:
                result = None
                escaped = error
        self.assertEqual(boundary.call_count, 1)
        self.assertEqual(set(handlers), {signal.SIGTERM, signal.SIGINT})
        return SimpleNamespace(runtime=runtime, events=events, result=result, escaped=escaped)

    def test_term_and_int_during_cleanup_finish_and_save_once(self):
        observations = [self.exercise('cleanup', signum) for signum in (signal.SIGTERM, signal.SIGINT)]
        self.assertTrue(all(item.escaped is None for item in observations),
                        'F2_CLEANUP_SIGNAL_ESCAPED_BEFORE_RECEIPT: registered handler must not throw during cleanup')
        for item in observations:
            self.assertTrue(item.runtime.cleanup_finished)
            self.assertEqual(item.runtime.save_calls, 1)
            self.assertIsNotNone(item.runtime.receipt)
            self.assertIn('external signal', item.runtime.receipt['failure'])
            self.assertEqual(item.result, 1)
            self.assertEqual(len(item.runtime.signals), 1)

    def test_work_signals_interrupt_then_cleanup_and_save_failure(self):
        for signum in (signal.SIGTERM, signal.SIGINT):
            with self.subTest(signal=signum.name):
                item = self.exercise('execute', signum)
                self.assertIsNone(item.escaped)
                self.assertNotIn(('execute_finished',), item.events)
                self.assertTrue(item.runtime.cleanup_finished)
                self.assertEqual(item.runtime.save_calls, 1)
                self.assertEqual(item.result, 1)
                self.assertIn('external signal', item.runtime.receipt['failure'])
                self.assertEqual(len(item.runtime.signals), 1)

    def test_receipt_signals_do_not_throw_and_cannot_be_pass(self):
        for signum in (signal.SIGTERM, signal.SIGINT):
            with self.subTest(signal=signum.name):
                item = self.exercise('save', signum)
                self.assertIsNone(item.escaped)
                self.assertEqual(item.runtime.save_calls, 1)
                self.assertTrue(item.runtime.cleanup_finished)
                self.assertIn('external signal', item.runtime.receipt['failure'])
                self.assertEqual(item.result, 1)

    def test_work_exception_reaches_cleanup_and_one_failure_receipt(self):
        item = self.exercise(raise_phase='execute')
        self.assertIsNone(item.escaped)
        self.assertTrue(item.runtime.cleanup_finished)
        self.assertEqual(item.runtime.save_calls, 1)
        self.assertIn('CONTROL_WORK_ERROR', item.runtime.receipt['failure'])
        self.assertEqual(item.result, 1)

    def test_cleanup_exception_still_attempts_one_failure_receipt(self):
        item = self.exercise(raise_phase='cleanup')
        self.assertIsNone(item.escaped)
        self.assertEqual(item.runtime.save_calls, 1)
        self.assertIn('CONTROL_CLEANUP_ERROR', item.runtime.receipt['failure'])
        self.assertEqual(item.result, 1)

    def test_save_exception_is_failure_with_no_second_save(self):
        item = self.exercise(raise_phase='save')
        self.assertIsNone(item.escaped)
        self.assertEqual(item.runtime.save_calls, 1)
        self.assertIsNone(item.runtime.receipt)
        self.assertIn('CONTROL_RECEIPT_WRITE_ERROR', item.runtime.failure)
        self.assertEqual(item.result, 1)

    def test_late_recorded_signal_overrides_success_return_value(self):
        item = self.exercise('save', forced_save_result=0)
        self.assertIsNone(item.escaped)
        self.assertEqual(item.runtime.save_calls, 1)
        self.assertEqual(item.result, 1)

    def test_normal_execution_cleanup_and_save_once(self):
        item = self.exercise()
        self.assertIsNone(item.escaped)
        self.assertEqual(item.result, 0)
        self.assertTrue(item.runtime.cleanup_finished)
        self.assertIsNone(item.runtime.receipt['failure'])
        self.assertEqual(item.runtime.save_calls, 1)
        self.assertEqual(item.runtime.signals, [])


if __name__ == '__main__':
    unittest.main()
