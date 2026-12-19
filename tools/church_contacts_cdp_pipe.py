#!/usr/bin/env python3
"""Bounded, fixed Chromium CDP remote-debugging-pipe contacts probe.

This module contains no process launcher, browser bootstrap, navigation input, or
caller-supplied JavaScript.  A future owner-controlled unit may provide a
bidirectional byte transport connected to Chromium's pipe (FD3 read / FD4
write) or use the fixed Unix socket connector in the CLI.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
import socket
import sys
import time
from typing import Any, Callable, Protocol

FIXED_SOCKET_PATH = "/run/contacts-probe/private/cdp.sock"
FIXED_OUTPUT_PATH = "/run/contacts-probe/private/output"
MAX_FRAME_BYTES = 1 * 1024 * 1024
MAX_INBOUND_BYTES = 4 * 1024 * 1024
MAX_EVENTS = 128
MAX_DEADLINE_SECONDS = 240.0
EVIDENCE_BYTES = 1 * 1024 * 1024
SYNTHETIC_TOKEN = "CDP_PIPE_SYNTHETIC_TOKEN"

# The page, expressions, and target URL are constants: this is deliberately not
# a generic browser runner or an evaluator for caller-provided JavaScript.
FIXED_PAGE_HTML = """<!doctype html>
<html><body>
<label for="probe-input">Synthetic input</label>
<input id="probe-input" type="text">
<button id="probe-button" type="button">Apply</button>
<output id="probe-result"></output>
<script>
const input = document.getElementById('probe-input');
const button = document.getElementById('probe-button');
const result = document.getElementById('probe-result');
button.addEventListener('click', () => { result.textContent = input.value; });
</script>
</body></html>"""
FIXED_DATA_URL = "data:text/html;charset=utf-8," + FIXED_PAGE_HTML
READY_EXPRESSION = "document.readyState === 'complete'"
FOCUS_EXPRESSION = "document.getElementById('probe-input').focus(); true"
BUTTON_RECT_EXPRESSION = "(() => { const r = document.getElementById('probe-button').getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; })()"
RESULT_EXPRESSION = "document.getElementById('probe-result').textContent"


class ProbeError(Exception):
    """A bounded protocol, interaction, or transport failure."""


class EvidenceError(ProbeError):
    """The fixed evidence output could not be created safely."""


class ByteTransport(Protocol):
    def read(self, max_bytes: int) -> bytes: ...

    def write(self, data: bytes) -> int: ...

    def close(self) -> None: ...


class Deadline:
    def __init__(self, seconds: float) -> None:
        if not 0 < seconds <= MAX_DEADLINE_SECONDS:
            raise ValueError("deadline must be positive and <= 240 seconds")
        self.end = time.monotonic() + seconds

    def remaining(self) -> float:
        left = self.end - time.monotonic()
        if left <= 0:
            raise ProbeError("CDP total deadline exceeded")
        return left


class FrameReader:
    def __init__(self, transport: ByteTransport, deadline: Deadline) -> None:
        self.transport = transport
        self.deadline = deadline
        self.buffer = bytearray()
        self.inbound_bytes = 0

    def next(self) -> dict[str, Any]:
        while True:
            nul = self.buffer.find(b"\0")
            if nul >= 0:
                payload = bytes(self.buffer[:nul])
                del self.buffer[: nul + 1]
                if not payload or len(payload) > MAX_FRAME_BYTES:
                    raise ProbeError("malformed or oversized CDP frame")
                try:
                    value = json.loads(payload.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                    raise ProbeError("malformed CDP JSON frame") from exc
                if not isinstance(value, dict):
                    raise ProbeError("CDP frame must be a JSON object")
                return value
            if len(self.buffer) > MAX_FRAME_BYTES:
                raise ProbeError("CDP frame exceeds 1 MiB")
            self.deadline.remaining()
            chunk = self.transport.read(min(65536, MAX_FRAME_BYTES + 1 - len(self.buffer)))
            if not chunk:
                raise ProbeError("CDP transport EOF")
            self.inbound_bytes += len(chunk)
            if self.inbound_bytes > MAX_INBOUND_BYTES:
                raise ProbeError("CDP inbound cumulative limit exceeded")
            self.buffer.extend(chunk)


def _write_all(transport: ByteTransport, data: bytes, deadline: Deadline) -> None:
    sent = 0
    while sent < len(data):
        deadline.remaining()
        count = transport.write(data[sent:])
        if not isinstance(count, int) or count <= 0:
            raise ProbeError("CDP transport write made no progress")
        sent += count


@dataclass
class CommandRecord:
    command_id: int
    method: str
    params: dict[str, Any]
    session_id: str | None


class CdpClient:
    def __init__(self, transport: ByteTransport, deadline_seconds: float = 240.0) -> None:
        self.transport = transport
        self.deadline = Deadline(deadline_seconds)
        self.reader = FrameReader(transport, self.deadline)
        self.next_id = 0
        self.event_count = 0
        self.commands: list[CommandRecord] = []

    def command(self, method: str, params: dict[str, Any] | None = None, *, session_id: str | None = None) -> dict[str, Any]:
        self.next_id += 1
        command_id = self.next_id
        payload: dict[str, Any] = {"id": command_id, "method": method}
        if params:
            payload["params"] = params
        if session_id is not None:
            payload["sessionId"] = session_id
        encoded = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8") + b"\0"
        if len(encoded) - 1 > MAX_FRAME_BYTES:
            raise ProbeError("outbound CDP frame exceeds 1 MiB")
        self.commands.append(CommandRecord(command_id, method, dict(params or {}), session_id))
        _write_all(self.transport, encoded, self.deadline)
        while True:
            message = self.reader.next()
            if "id" not in message:
                self.event_count += 1
                if self.event_count > MAX_EVENTS:
                    raise ProbeError("CDP unrelated event limit exceeded")
                continue
            if message.get("id") != command_id:
                raise ProbeError("unexpected CDP command id")
            if session_id is not None and message.get("sessionId") != session_id:
                raise ProbeError("CDP command response session mismatch")
            if session_id is None and "sessionId" in message:
                raise ProbeError("unexpected CDP command response session")
            if "error" in message:
                raise ProbeError("CDP command error: " + json.dumps(message["error"], separators=(",", ":")))
            result = message.get("result")
            if not isinstance(result, dict):
                raise ProbeError("CDP command result is not an object")
            return result

    def close(self) -> None:
        self.transport.close()


@dataclass
class ProbeResult:
    passed: bool
    primary_error: str | None
    cleanup_error: str | None
    target_id: str | None
    session_id: str | None
    steps: list[str]
    commands: list[dict[str, Any]]

    def as_dict(self) -> dict[str, Any]:
        return {
            "passed": self.passed,
            "primary_error": self.primary_error,
            "cleanup_error": self.cleanup_error,
            "target_id": self.target_id,
            "session_id": self.session_id,
            "steps": self.steps,
            "commands": self.commands,
            "runtime_scope": "synthetic fixed CDP interaction only; no auth or contacts proof",
        }


def _result_value(result: dict[str, Any]) -> Any:
    remote = result.get("result")
    if not isinstance(remote, dict) or "value" not in remote:
        raise ProbeError("Runtime.evaluate returned no value")
    return remote["value"]


def run_fixed_probe(client: CdpClient) -> ProbeResult:
    target_id: str | None = None
    session_id: str | None = None
    steps: list[str] = []
    primary_error: str | None = None
    cleanup_error: str | None = None
    try:
        target = client.command("Target.createTarget", {"url": FIXED_DATA_URL})
        target_id = target.get("targetId")
        if not isinstance(target_id, str) or not target_id:
            raise ProbeError("Target.createTarget returned no targetId")
        steps.append("Target.createTarget")
        attached = client.command("Target.attachToTarget", {"targetId": target_id, "flatten": True})
        session_id = attached.get("sessionId")
        if not isinstance(session_id, str) or not session_id:
            raise ProbeError("Target.attachToTarget returned no sessionId")
        steps.append("Target.attachToTarget")
        client.command("Page.enable", session_id=session_id)
        steps.append("Page.enable")
        client.command("Runtime.enable", session_id=session_id)
        steps.append("Runtime.enable")
        ready = False
        for _ in range(10):
            ready = _result_value(client.command("Runtime.evaluate", {"expression": READY_EXPRESSION, "returnByValue": True}, session_id=session_id)) is True
            if ready:
                break
        if not ready:
            raise ProbeError("fixed page did not become ready")
        steps.append("Page.ready")
        if _result_value(client.command("Runtime.evaluate", {"expression": FOCUS_EXPRESSION, "returnByValue": True}, session_id=session_id)) is not True:
            raise ProbeError("fixed input focus failed")
        steps.append("Input.focus")
        client.command("Input.insertText", {"text": SYNTHETIC_TOKEN}, session_id=session_id)
        steps.append("Input.insertText")
        rect = _result_value(client.command("Runtime.evaluate", {"expression": BUTTON_RECT_EXPRESSION, "returnByValue": True}, session_id=session_id))
        if not isinstance(rect, dict) or not all(isinstance(rect.get(key), (int, float)) for key in ("x", "y", "width", "height")) or rect["width"] <= 0 or rect["height"] <= 0:
            raise ProbeError("fixed button geometry invalid")
        steps.append("Input.buttonGeometry")
        x = float(rect["x"]) + float(rect["width"]) / 2
        y = float(rect["y"]) + float(rect["height"]) / 2
        for event_type in ("mousePressed", "mouseReleased"):
            client.command("Input.dispatchMouseEvent", {"type": event_type, "x": x, "y": y, "button": "left", "clickCount": 1}, session_id=session_id)
        steps.append("Input.click")
        value = _result_value(client.command("Runtime.evaluate", {"expression": RESULT_EXPRESSION, "returnByValue": True}, session_id=session_id))
        if value != SYNTHETIC_TOKEN:
            raise ProbeError("fixed page result mismatch")
        steps.append("Result.assert")
    except Exception as exc:
        primary_error = str(exc)
    finally:
        cleanup_errors: list[str] = []
        if session_id is not None:
            try:
                client.command("Target.detachFromTarget", {"sessionId": session_id})
                steps.append("Target.detachFromTarget")
            except Exception as exc:
                cleanup_errors.append("detach: " + str(exc))
        if target_id is not None:
            try:
                client.command("Target.closeTarget", {"targetId": target_id})
                steps.append("Target.closeTarget")
            except Exception as exc:
                cleanup_errors.append("close: " + str(exc))
        cleanup_error = "; ".join(cleanup_errors) or None
    passed = primary_error is None and cleanup_error is None and "Result.assert" in steps and "Target.closeTarget" in steps
    return ProbeResult(passed, primary_error, cleanup_error, target_id, session_id, steps, [record.__dict__ for record in client.commands])


def _safe_output_root(output_root: str | os.PathLike[str]) -> Path:
    path = Path(output_root)
    if not path.is_absolute() or path != Path(os.path.normpath(path)):
        raise EvidenceError("output root must be a canonical absolute directory")
    if path.is_symlink() or not path.is_dir():
        raise EvidenceError("output root must be a regular directory")
    return path


def _open_exclusive(path: Path):
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    try:
        descriptor = os.open(path, flags, 0o600)
    except Exception as exc:
        raise EvidenceError("evidence output open failed") from exc
    try:
        return os.fdopen(descriptor, "wb", closefd=True)
    except Exception as exc:
        os.close(descriptor)
        raise EvidenceError("evidence output stream failed") from exc


def _write_stream_fully(stream, data: bytes) -> None:
    view = memoryview(data)
    offset = 0
    while offset < len(view):
        count = stream.write(view[offset:])
        if not isinstance(count, int) or count <= 0:
            raise EvidenceError("evidence output write made no progress")
        offset += count


def _flush_sync_close(stream) -> None:
    stream.flush()
    os.fsync(stream.fileno())
    stream.close()


def write_evidence(output_root: str | os.PathLike[str], result: ProbeResult, trace: list[dict[str, Any]] | None = None) -> None:
    root = _safe_output_root(output_root)
    result_path = root / "result.json"
    partial_path = root / "result.json.partial"
    trace_path = root / "trace.jsonl"
    for path in (result_path, partial_path, trace_path):
        if path.exists() or path.is_symlink():
            raise EvidenceError("evidence output already exists")
    result_bytes = (json.dumps(result.as_dict(), separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")
    trace_bytes = b"" if trace is None else b"".join((json.dumps(item, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8") for item in trace)
    if len(trace_bytes) + (2 * len(result_bytes)) > EVIDENCE_BYTES:
        raise EvidenceError("evidence exceeds 1 MiB")
    trace_stream = None
    partial_stream = None
    try:
        if trace is not None:
            trace_stream = _open_exclusive(trace_path)
            _write_stream_fully(trace_stream, trace_bytes)
            _flush_sync_close(trace_stream)
            trace_stream = None
        partial_stream = _open_exclusive(partial_path)
        _write_stream_fully(partial_stream, result_bytes)
        _flush_sync_close(partial_stream)
        partial_stream = None
        # This is the last fallible operation.  The partial inode is retained
        # intentionally as the conservative receipt of the published result.
        os.link(partial_path, result_path)
    except Exception as primary_error:
        cleanup_errors: list[str] = []
        for label, stream in (("partial", partial_stream), ("trace", trace_stream)):
            if stream is None:
                continue
            try:
                stream.close()
            except Exception as cleanup_error:
                cleanup_errors.append(label + ": " + str(cleanup_error))
        message = "evidence write failed: " + str(primary_error)
        if cleanup_errors:
            message += "; cleanup failed: " + "; ".join(cleanup_errors)
        raise EvidenceError(message) from primary_error


class UnixSocketTransport:
    def __init__(self, connection: socket.socket, deadline: Deadline) -> None:
        self.connection = connection
        self.deadline = deadline

    def read(self, max_bytes: int) -> bytes:
        self.connection.settimeout(self.deadline.remaining())
        return self.connection.recv(max_bytes)

    def write(self, data: bytes) -> int:
        self.connection.settimeout(self.deadline.remaining())
        return self.connection.send(data)

    def close(self) -> None:
        self.connection.close()


def connect_fixed_socket(deadline_seconds: float = MAX_DEADLINE_SECONDS) -> UnixSocketTransport:
    deadline = Deadline(deadline_seconds)
    connection = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        connection.settimeout(deadline.remaining())
        connection.connect(FIXED_SOCKET_PATH)
        return UnixSocketTransport(connection, deadline)
    except Exception:
        connection.close()
        raise


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if args:
        print("fixed probe accepts no arguments", file=sys.stderr)
        return 2
    transport: UnixSocketTransport | None = None
    result: ProbeResult | None = None
    try:
        transport = connect_fixed_socket()
        client = CdpClient(transport)
        result = run_fixed_probe(client)
        write_evidence(FIXED_OUTPUT_PATH, result)
        return 0 if result.passed else 1
    except Exception as exc:
        if result is None:
            print("fixed CDP probe failed: " + str(exc), file=sys.stderr)
        return 1
    finally:
        if transport is not None:
            transport.close()


if __name__ == "__main__":
    raise SystemExit(main())
