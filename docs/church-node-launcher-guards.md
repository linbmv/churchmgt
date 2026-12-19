# Launcher guard correction: bounded control-flow evidence

This is an operational Python test-launcher correction only. The actual Node adapter suites (7+5), TypeScript, PostgreSQL/Rust lifecycle, sampler execution, real OS signal delivery and production remain UNRUN here. No business source, numeric resource ceiling, old test assertion or runtime evidence was changed.

Memory admission now requires an exact Python integer strictly greater than zero and strictly less than the unchanged memory ceiling. Booleans, negative/zero/ceiling/above-ceiling values, floats and strings fail. Missing memory_current_bytes still fails closed. A positive number passes only this predicate; timestamps and numbers alone do not prove fresh host measurement or current runtime admission.

The main signal handler retains TERM and INT handling. While work executes, it records the actual received signal/phase/time, marks failure and raises to enter finally cleanup. During cleanup or the single receipt attempt it records the signal and failure without raising. Signals are not ignored globally. Unexpected work/cleanup/receipt exceptions remain failures; a receipt write failure returns failure and is not mislabeled as a saved receipt. Only one save attempt is made. A signal after a stale success-return value cannot cause main to return0 because it rechecks runtime.failure.

The runtime state lock is reentrant because Python handlers run on the main thread and can interrupt a call already holding the failure-state lock. This avoids a same-thread deadlock without changing resource sampling or process cleanup policies. This statement is code reasoning, not an OS signal/cgroup/lifecycle acceptance claim.

## Exact focused regression entry

From repository root, under the ordinary unprivileged runtime with Python stdlib:

```
python3 -B -m unittest -v tools.test_church_node_launcher
```

Target red selectors, first committed without changing the original launcher:

```
python3 -B -m unittest -v \
  tools.test_church_node_launcher.MemoryPredicateTests.test_zero_observation_is_rejected_at_memory_predicate \
  tools.test_church_node_launcher.MainSignalTests.test_term_and_int_during_cleanup_finish_and_save_once
```

The memory fixture calls actual preflight and stops at the first later accounting read. The zero case must fail specifically before that read; it is not satisfied by missing files or an unrelated error. The signal fixture captures handlers registered by actual main(), and invokes the registered callable at work/cleanup/save boundaries. Only the expensive Run/prerequisite boundary is replaced by a recording fixture; output receipt state reflects the handler/control flow, not a prewritten expected database state.

All test cases deny actual subprocess creation, kill/killpg and socket/network APIs. They cannot start a Node/PG service or send a real signal. Tests cover the two target defects, positive memory values, invalid boundary types, missing observation, TERM/INT in work/cleanup/save, normal cleanup, cleanup error, save error and late failure overriding a success return. Actual kernel-signal behavior, system scheduling, long-running resource pressure, filesystem failure and launcher integration still require separately admitted runtime qualification.

Registration is CHURCH-NODE-PG17-LAUNCHER-GUARDS-I3. The new reverse patch restores only the guard implementation and this note to the test-only parent; regression tests remain available. It uses `git apply --unidiff-zero`, recorded explicitly. SOURCE2's earlier zero-context revert and first static-format failure are preserved unchanged. No gitattributes or whitespace-policy change is introduced. Formal EVIDENCE commit, final provenance checks and independent runtime acceptance remain deferred.

## Signal witness transport correction

The preserved IO-FIX3-R3 cleanup-TERM case reached the fixture witness, whose print(...,flush=True) reentered Python's buffered stdout writer before delegating to the actual launcher handler. It failed with reentrant BufferedWriter and empty signal records; this is fixture failure evidence, not a new production launcher defect. No unreliable timing-loop reproduction is run here.

Only that child event() writer now encodes one JSON UTF-8 line and calls os.write(1,data) once. Before handler installation, the fixture obtains PC_PIPE_BUF and caps each event at min(4096,PIPE_BUF); an oversized line or short write fails rather than silently dropping a witness. No buffered stream/lock is used in the handler witness. Readiness/release protocols, all assertions and timeout bounds remain unchanged. The production launcher, I/O fault test, existing12controls and Nodeintegrationtests are unchanged. This improves witness transport only; no claim that all Python operations are async-signal-safe or that real PG/runtime integration has passed.
