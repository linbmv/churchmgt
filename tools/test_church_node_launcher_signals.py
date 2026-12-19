"""Real owned-child OS-signal regressions; DB/Node/material seams only.
These do not execute PG, Node, sockets, or the launcher's actual work body.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import selectors
import signal
import socket
import subprocess
import sys
import threading
import time
import traceback
import unittest
from types import MethodType, SimpleNamespace

SOURCE = Path(__file__).with_name('church-node-rust-pg17-acceptance.py')


def sha(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def child(mode, number, directory, release_fd):
    directory=Path(directory); release_fd=int(release_fd); number=int(number)
    assert os.getuid()==999
    pipe_limit = min(4096, os.fpathconf(1, 'PC_PIPE_BUF'))
    def event(kind, **values):
        data = (json.dumps({'event':kind,'pid':os.getpid(),'ppid':os.getppid(),'uid':os.getuid(),
                           'at':time.monotonic(),**values}) + '\n').encode('utf-8')
        assert len(data) <= pipe_limit, 'signal witness exceeds atomic pipe line bound'
        assert os.write(1, data) == len(data), 'incomplete signal witness write'
    def gate(phase):
        event('ready',phase=phase)
        assert os.read(release_fd,1)==b'G'
        event('released',phase=phase)
    spec=importlib.util.spec_from_file_location('actual_launcher_fix2',SOURCE)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    actual=module.Run; runtime=actual.__new__(actual)
    runtime.args=SimpleNamespace(code=os.environ['CHURCH_SIGNAL_TEST_CODE'],config_sha256='1'*64,limits_sha256='2'*64)
    runtime.limits={'wall_seconds':5};runtime.start=time.monotonic();runtime.task=directory.parent.parent
    runtime.output=directory/'output';runtime.output.mkdir(mode=0o700)
    runtime.failure=None;runtime.lock=threading.RLock();runtime.stop=threading.Event()
    runtime.monitor_done=threading.Event();runtime.phase='setup';runtime.children=[];runtime.services={}
    runtime.records=[];runtime.signals=[];runtime.cleanup={};runtime.samples=[];runtime.raw_bytes=0
    observed={'save_calls':0,'cleanup_calls':0,'cleanup_returns':0,'physical_results':0,'work_after_gate':False,
              'forbidden_effects':0,'handler_entries':0,'condition_gate':False}
    class Monitor(threading.Thread):
        def run(self): runtime.monitor_done.wait(4)
        def join(self,timeout=None):
            if mode=='cleanup':gate('CLEANUP')
            super().join(timeout)
            event('monitor_joined',alive=self.is_alive())
    runtime.monitor=Monitor();runtime.monitor.start()
    audit=(directory/'audit-marker.txt').open('x')
    class Audit:
        def close(self):audit.write('cleanup reached audit.close\n');audit.close();event('audit_closed')
    runtime.audit=Audit()
    runtime.sample=MethodType(lambda self:event('sampling_seam',measured=False),runtime)
    def execute(self):
        event('work_enter')
        if mode in ('baseline','work','nested'):gate('WORK')
        observed['work_after_gate']=True;event('work_finished')
    runtime.execute=MethodType(execute,runtime)
    original_notify=runtime.stop._cond.notify_all
    def notify():
        # Event.set has already acquired its actual non-reentrant Condition.
        if mode=='nested' and not observed['condition_gate']:
            observed['condition_gate']=True
            owned=runtime.stop._cond._is_owned()
            event('condition_lock_held',owned=owned)
            assert owned
            gate('EVENT_CONDITION_SECOND_SIGNAL')
        return original_notify()
    runtime.stop._cond.notify_all=notify
    original_register=signal.signal
    def register(sig,handler):
        def witness(delivered,frame):
            observed['handler_entries']+=1
            event('handler_enter',signal=delivered,entry=observed['handler_entries'])
            try:return handler(delivered,frame)
            finally:event('handler_exit',signal=delivered,failure=runtime.failure,recorded=list(runtime.signals))
        return original_register(sig,witness)
    module.signal.signal=register
    module.preflight=lambda args:()
    module.Run=lambda *args:runtime
    def forbidden(*args,**kwargs):
        observed['forbidden_effects']+=1
        raise AssertionError('FORBIDDEN_SERVICE_NETWORK_OR_SIGNAL_EFFECT')
    subprocess.Popen=forbidden;subprocess.run=forbidden;os.kill=forbidden;os.killpg=forbidden
    socket.socket=forbidden;socket.create_connection=forbidden
    original_write=Path.write_text
    def write(path,data,*args,**kwargs):
        if path.parent==runtime.output and path.name in ('RESULT.json','.RESULT.pending'):
            observed['physical_results']+=1
            event('result_serialized',number=observed['physical_results'],value=json.loads(data))
            if mode=='save' and observed['physical_results']==1:gate('SAVE_AFTER_SERIALIZATION')
        return original_write(path,data,*args,**kwargs)
    Path.write_text=write
    committed_gate=False
    def trace(frame,event_name,arg):
        nonlocal committed_gate
        if frame.f_code is actual.cleanup_all.__code__:
            if event_name=='call':observed['cleanup_calls']+=1
            elif event_name=='return':observed['cleanup_returns']+=1
            return trace
        if frame.f_code is actual.save.__code__:
            if event_name=='call':observed['save_calls']+=1
            if mode=='committed' and event_name=='line' and getattr(runtime,'terminal_committed',False) and not committed_gate:
                committed_gate=True;gate('AFTER_TERMINAL_COMMIT')
            return trace
        return None
    sys.settrace(trace)
    sys.argv=['launcher','--config',str(directory/'unusedconfig'),'--config-sha256','1'*64,
              '--limits',str(directory/'unusedlimits'),'--limits-sha256','2'*64,'--code',runtime.args.code]
    event('identity',mode=mode,source_sha256=sha(SOURCE),pgid=os.getpgid(0))
    rc=None;escaped=None
    try:rc=module.main()
    except BaseException as error:escaped=repr(error);traceback.print_exc()
    finally:
        sys.settrace(None);Path.write_text=original_write
        runtime.monitor_done.set();threading.Thread.join(runtime.monitor,timeout=1)
        if not audit.closed:audit.close()
    receipt=runtime.output/'RESULT.json';value=json.loads(receipt.read_text()) if receipt.exists() else None
    sums=runtime.output/'SHA256SUMS';checksum_valid=False;checksum_entries=[]
    if sums.exists():
        checksum_entries=sums.read_text().splitlines()
        checksum_valid=bool(checksum_entries) and all(sha(runtime.task/line.split(None,1)[1])==line.split()[0] for line in checksum_entries)
    final={'mode':mode,'pid':os.getpid(),'ppid':os.getppid(),'uid':999,'rc':rc,'escaped':escaped,
           'observed':observed,'receipt':value,'checksum_valid':checksum_valid,'checksum_entries':checksum_entries,
           'failure_after':runtime.failure,'signals_after':runtime.signals,'terminal_committed':getattr(runtime,'terminal_committed',False),
           'monitor_joined':not runtime.monitor.is_alive(),'source_sha256':sha(SOURCE)}
    (directory/'child-result.json').write_text(json.dumps(final,indent=2)+'\n')
    event('done',rc=rc,escaped=escaped)
    os.close(release_fd)
    raise SystemExit(rc if rc is not None else 90)


class RealSignalTests(unittest.TestCase):
    def scenario(self,mode,number):
        root=Path(os.environ['CHURCH_SIGNAL_TEST_OUTPUT']).resolve();root.mkdir(mode=0o700,parents=True,exist_ok=True)
        name=mode+'-'+str(int(number));directory=root/name;directory.mkdir(mode=0o700)
        read_fd,write_fd=os.pipe();began=time.monotonic();end=began+2.5
        argv=[sys.executable,'-B',str(Path(__file__).resolve()),'--child',mode,str(int(number)),str(directory),str(read_fd)]
        err=(directory/'stderr.log').open('xb')
        p=subprocess.Popen(argv,stdout=subprocess.PIPE,stderr=err,stdin=subprocess.DEVNULL,
                           pass_fds=(read_fd,),start_new_session=True)
        os.close(read_fd);selector=selectors.DefaultSelector();os.set_blocking(p.stdout.fileno(),False);selector.register(p.stdout,selectors.EVENT_READ)
        events=[];pending=b'';sends=[];done=False;timeout=False
        try:
            while not done:
                if time.monotonic()>=end:timeout=True;break
                for key,_ in selector.select(min(.02,end-time.monotonic())):
                    data=os.read(key.fd,65536)
                    if not data:selector.unregister(key.fileobj);continue
                    pending+=data;self.assertLess(len(pending),131072)
                    while b'\n' in pending:
                        line,pending=pending.split(b'\n',1);event=json.loads(line);events.append(event)
                        self.assertEqual((event['pid'],event['ppid'],event['uid']),(p.pid,os.getpid(),999))
                        if event['event']=='ready':
                            self.assertIsNone(p.poll());self.assertEqual(os.getpgid(p.pid),p.pid)
                            if mode=='baseline':os.write(write_fd,b'G')
                            else:
                                sig=signal.SIGINT if event['phase']=='EVENT_CONDITION_SECOND_SIGNAL' else number
                                os.kill(p.pid,sig);sends.append({'pid':p.pid,'signal':int(sig),'phase':event['phase'],'at':time.monotonic()})
                        elif event['event']=='handler_exit':
                            # Work interruptions unwind instead of consuming release.
                            if mode in ('cleanup','save','committed') or mode=='nested' and event['signal']==int(signal.SIGINT):
                                os.write(write_fd,b'G')
                        elif event['event']=='done':done=True
                if p.poll() is not None and not selector.get_map() and not done:break
            if timeout:
                self.assertIsNone(p.poll());self.assertEqual(os.getpgid(p.pid),p.pid);p.kill()
            rc=p.wait(timeout=1)
        finally:
            if p.poll() is None:p.kill();p.wait(timeout=1)
            selector.close();p.stdout.close();os.close(write_fd);err.close()
        record={'mode':mode,'PID':p.pid,'parentPID':os.getpid(),'UID':999,'argv':argv,'events':events,'real_signals':sends,
                'timeout':timeout,'elapsed_seconds':time.monotonic()-began,'actual_rc':rc,'reaped':True,
                'nested_target_observed':any(e['event']=='condition_lock_held' and e['owned'] for e in events)
                  and any(e['event']=='handler_enter' and e['entry']==2 for e in events)}
        output=directory/'child-result.json'
        if output.exists():record['child']=json.loads(output.read_text())
        (directory/'parent-result.json').write_text(json.dumps(record,indent=2)+'\n')
        if mode=='nested':
            self.assertTrue(record['nested_target_observed'],'NESTED_SIGNAL_TARGET_WAS_NOT_REACHED')
            self.assertFalse(timeout,'F2_EVENT_CONDITION_SECOND_SIGNAL_DEADLOCK: real second handler entered while Event condition held')
        else:self.assertFalse(timeout,'phase synchronization timed out')
        self.assertIn('child',record);c=record['child'];o=c['observed']
        self.assertIsNone(c['escaped']);self.assertTrue(c['monitor_joined']);self.assertEqual(o['forbidden_effects'],0)
        self.assertEqual(o['cleanup_calls'],1);self.assertEqual(o['cleanup_returns'],1);self.assertEqual(o['save_calls'],1)
        self.assertTrue(1<=o['physical_results']<=2);self.assertTrue(c['checksum_valid'])
        self.assertTrue(any(line.endswith('/RESULT.json') for line in c['checksum_entries']))
        self.assertFalse(any('.pending' in line or line.endswith('/SHA256SUMS') for line in c['checksum_entries']))
        if mode in ('baseline','committed'):
            self.assertEqual(rc,0);self.assertIsNone(c['receipt']['failure']);self.assertEqual(c['receipt']['status'],'PASS_OPTIN_INTEGRATION_ONLY')
            self.assertEqual(c['signals_after'],[])
            if mode=='committed':self.assertTrue(c['terminal_committed'])
        else:
            self.assertEqual(rc,1)
            self.assertEqual(c['receipt']['status'],'NOT_PASSED','F1_LATE_SIGNAL_PERSISTED_FALSE_PASS')
            self.assertIsNotNone(c['receipt']['failure']);self.assertGreaterEqual(len(c['receipt']['signals']),1)
            if mode=='save':self.assertEqual(o['physical_results'],2)
            if mode=='nested':self.assertEqual(len(c['receipt']['signals']),2)
        try:os.killpg(p.pid,0)
        except ProcessLookupError:pass
        else:self.fail('owned child group survived')
        return record

    def test_baseline(self):self.scenario('baseline',0)
    def test_work_TERM_and_INT(self):
        for sig in (signal.SIGTERM,signal.SIGINT):
            with self.subTest(signal=sig.name):self.scenario('work',sig)
    def test_cleanup_TERM_and_INT(self):
        for sig in (signal.SIGTERM,signal.SIGINT):
            with self.subTest(signal=sig.name):self.scenario('cleanup',sig)
    def test_late_save_TERM_and_INT(self):
        for sig in (signal.SIGTERM,signal.SIGINT):
            with self.subTest(signal=sig.name):self.scenario('save',sig)
    def test_nested_event_condition_signal(self):self.scenario('nested',signal.SIGTERM)
    def test_after_terminal_commit_TERM_and_INT(self):
        for sig in (signal.SIGTERM,signal.SIGINT):
            with self.subTest(signal=sig.name):self.scenario('committed',sig)


if __name__=='__main__':
    if len(sys.argv)>1 and sys.argv[1]=='--child':child(*sys.argv[2:])
    else:unittest.main()
