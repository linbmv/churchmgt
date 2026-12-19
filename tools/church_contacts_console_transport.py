#!/usr/bin/env python3
"""Bounded injected console transport and fixed media transfer handoff.

No endpoint is opened here.  A future owner may adapt the fixed serial socket
and provide the same endpoint methods; this source validates console bytes and
transfers only the frozen renderer's validated output.
"""
from __future__ import annotations

import base64
import hashlib
from dataclasses import dataclass
from typing import Any, Protocol

try:
    from tools.church_contacts_cdp_pipe import Deadline, ProbeError
    from tools.church_contacts_boot_media import parse_media_phases, render_media_script
except ImportError:
    from church_contacts_cdp_pipe import Deadline, ProbeError
    from church_contacts_boot_media import parse_media_phases, render_media_script

FIXED_CONTROL_SOCKET = "/run/contacts-probe/private/control/serial.sock"
STAGING_B64_PATH = "/run/contacts-probe/private/control/media-script.b64"
STAGING_SCRIPT_PATH = "/run/contacts-probe/private/control/media-script.sh"
MAX_TOTAL_BYTES = 4 * 1024 * 1024
MAX_LINE_BYTES = 64 * 1024
MAX_SCRIPT_BYTES = 256 * 1024
MAX_CANONICAL_LINE = 1024
MAX_B64_LINE = 512
MAX_PHASE_LINES = 128
ROOT_LOGIN = b"root\n"
UID_COMMAND = b"printf '__CONTACTS_UID_BEGIN__\\n'; id -u; printf '__CONTACTS_UID_END__\\n'\n"
STTY_COMMAND = b"stty -echo && printf '__CONTACTS_STTY_OK__\\n' || printf '__CONTACTS_STTY_FAIL__\\n'\n"
ECHO_PROBE_COMMAND = b"printf '__CONTACTS_ECHO_PROBE__\\n'\n"
PROMPT_SYNC_COMMAND = b"PROMPT_COMMAND=''; PS1=''; PS2=''; printf '__CONTACTS_PROMPT_SYNC_OK__\\n'\n"
STAGE_COMMAND = (b"command -v base64 >/dev/null 2>&1 && command -v sha256sum >/dev/null 2>&1 "
                 b"&& umask 077 && : > " + STAGING_B64_PATH.encode() +
                 b" && printf '__CONTACTS_STAGE_OK__\\n' || printf '__CONTACTS_STAGE_FAIL__\\n'\n")
B64_HEREDOC_BEGIN = (b"base64 -d < " + STAGING_B64_PATH.encode() + b" > " + STAGING_SCRIPT_PATH.encode() +
                     b" <<'__CONTACTS_MEDIA_B64__'\n")
B64_HEREDOC_END = b"__CONTACTS_MEDIA_B64__\n"


class ConsoleError(ProbeError):
    pass


class ByteEndpoint(Protocol):
    def read(self, limit: int, timeout: float) -> bytes: ...
    def write(self, data: bytes, timeout: float) -> int: ...
    def close(self) -> None: ...


class BufferedByteTransport:
    def __init__(self, endpoint: ByteEndpoint, deadline: Deadline) -> None:
        self.endpoint = endpoint
        self.deadline = deadline
        self.buffer = bytearray()
        self.total_read = 0

    def _timeout(self) -> float:
        return self.deadline.remaining()

    @staticmethod
    def _check_lines(data: bytes) -> None:
        if not isinstance(data, bytes):
            raise ConsoleError("console write must be bytes")
        for line in data.splitlines(keepends=True):
            if len(line) > MAX_CANONICAL_LINE:
                raise ConsoleError("console canonical line exceeds bound")
        if data and not data.endswith((b"\n", b"\r")) and len(data.rsplit(b"\n", 1)[-1]) > MAX_CANONICAL_LINE:
            raise ConsoleError("console unterminated line exceeds bound")

    def read(self, limit: int = 4096) -> bytes:
        if limit <= 0:
            raise ConsoleError("read limit must be positive")
        data = self.endpoint.read(limit, self._timeout())
        if not data:
            raise ConsoleError("console EOF")
        if not isinstance(data, bytes):
            raise ConsoleError("console endpoint returned non-bytes")
        self.total_read += len(data)
        if self.total_read > MAX_TOTAL_BYTES:
            raise ConsoleError("console input limit exceeded")
        return data

    def write_all(self, data: bytes) -> None:
        if not isinstance(data, bytes) or len(data) > MAX_SCRIPT_BYTES:
            raise ConsoleError("console write is not bounded")
        self._check_lines(data)
        offset = 0
        while offset < len(data):
            count = self.endpoint.write(data[offset:], self._timeout())
            if not isinstance(count, int) or count <= 0:
                raise ConsoleError("console write made no progress")
            offset += count

    def read_until(self, delimiter: bytes, *, max_bytes: int = MAX_LINE_BYTES) -> bytes:
        if not delimiter or len(delimiter) > 32:
            raise ConsoleError("invalid delimiter")
        while True:
            position = self.buffer.find(delimiter)
            if position >= 0:
                value = bytes(self.buffer[:position])
                del self.buffer[:position + len(delimiter)]
                if len(value) > max_bytes:
                    raise ConsoleError("console record exceeds bound")
                return value
            if len(self.buffer) > max_bytes:
                raise ConsoleError("console record exceeds bound")
            self.buffer.extend(self.read(min(4096, max_bytes + 1 - len(self.buffer))))

    def read_line(self) -> str:
        raw = self.read_until(b"\n")
        try:
            return raw.decode("utf-8", "strict").rstrip("\r")
        except UnicodeDecodeError as exc:
            raise ConsoleError("console output is not UTF-8") from exc

    def buffered_bytes(self) -> bytes:
        return bytes(self.buffer)

    def close(self) -> None:
        self.endpoint.close()


@dataclass(frozen=True)
class MediaTransfer:
    script_sha256: str
    script_bytes: int
    buffered_bytes: bytes


class ConsoleMediaProtocol:
    def __init__(self, transport: BufferedByteTransport, deadline: Deadline) -> None:
        self.transport = transport
        self.deadline = deadline

    def _wait_token(self, token: bytes, *, reject: tuple[bytes, ...] = ()) -> None:
        collected = bytearray(self.transport.buffer)
        self.transport.buffer.clear()
        while True:
            self.deadline.remaining()
            for bad in reject:
                if bad in collected:
                    raise ConsoleError("forbidden console prompt")
            position = collected.find(token)
            if position >= 0:
                last_login = collected.find(b"Last login:") if token == b"login:" else -1
                if 0 <= last_login < position:
                    del collected[:position + len(token)]
                    continue
                del collected[:position + len(token)]
                self.transport.buffer = collected
                return
            if len(collected) > MAX_LINE_BYTES:
                raise ConsoleError("prompt exceeds bound")
            collected.extend(self.transport.read(min(4096, MAX_LINE_BYTES + 1 - len(collected))))

    def _wait_shell_prompt(self, prompt: bytes = b"# ") -> None:
        collected = bytearray(self.transport.buffer)
        self.transport.buffer.clear()
        while True:
            position = collected.find(prompt)
            while position >= 0:
                if position == 0 or collected[position - 1] in b"\r\n":
                    del collected[:position + len(prompt)]
                    self.transport.buffer = collected
                    return
                position = collected.find(prompt, position + 1)
            if len(collected) > MAX_LINE_BYTES:
                raise ConsoleError("shell prompt exceeds bound")
            collected.extend(self.transport.read(min(4096, MAX_LINE_BYTES + 1 - len(collected))))

    def _wait_marker(self, expected: bytes, *, failures: tuple[bytes, ...] = (), allowed_echo: bytes | None = None) -> None:
        expected_text = expected.decode("ascii")
        allowed_echo_text = allowed_echo.decode("ascii").strip() if allowed_echo else None
        for _ in range(32):
            line = self.transport.read_line()
            if line == expected_text:
                return
            if allowed_echo_text is not None and line == allowed_echo_text:
                continue
            if any(line == failure.decode("ascii") for failure in failures):
                raise ConsoleError("guest command reported failure")
            if expected_text in line:
                raise ConsoleError("marker appeared only in command echo")
        raise ConsoleError("required console marker missing")

    def _read_uid(self) -> None:
        begin = end = False
        uid: str | None = None
        for _ in range(16):
            line = self.transport.read_line()
            if line == "__CONTACTS_UID_BEGIN__":
                if begin:
                    raise ConsoleError("duplicate UID begin")
                begin = True
                continue
            if line == "__CONTACTS_UID_END__":
                if not begin or end:
                    raise ConsoleError("invalid UID end")
                end = True
                break
            if begin and line in {"0", "1"}:
                if uid is not None:
                    raise ConsoleError("duplicate UID record")
                uid = line
        if not begin or not end or uid != "0":
            raise ConsoleError("actual whole UID0 sentinel missing")

    def login_and_uid(self) -> None:
        self._wait_token(b"login:", reject=(b"Password:", b"password:"))
        self.transport.write_all(ROOT_LOGIN)
        self._wait_shell_prompt(b"# ")
        self.transport.write_all(UID_COMMAND)
        self._read_uid()
        self._wait_shell_prompt(b"# ")
        self.transport.write_all(STTY_COMMAND)
        self._wait_marker(b"__CONTACTS_STTY_OK__", failures=(b"__CONTACTS_STTY_FAIL__",), allowed_echo=STTY_COMMAND)
        self._wait_shell_prompt(b"# ")
        self.transport.write_all(ECHO_PROBE_COMMAND)
        self._wait_marker(b"__CONTACTS_ECHO_PROBE__")
        self._wait_shell_prompt(b"# ")
        self.transport.write_all(PROMPT_SYNC_COMMAND)
        self._wait_marker(b"__CONTACTS_PROMPT_SYNC_OK__")

    def _transfer_encoded(self, script: bytes, script_sha256: str) -> None:
        self.transport.write_all(STAGE_COMMAND)
        self._wait_marker(b"__CONTACTS_STAGE_OK__", failures=(b"__CONTACTS_STAGE_FAIL__",))
        self.transport.write_all(B64_HEREDOC_BEGIN)
        encoded = base64.b64encode(script).decode("ascii")
        for offset in range(0, len(encoded), MAX_B64_LINE):
            self.transport.write_all(encoded[offset:offset + MAX_B64_LINE].encode("ascii") + b"\n")
        self.transport.write_all(B64_HEREDOC_END)
        decode_command = (
            b"actual=$(sha256sum " + STAGING_SCRIPT_PATH.encode() +
            b" | awk '{print $1}') && [ \"$actual\" = '" + script_sha256.encode() +
            b"' ] && printf '__CONTACTS_DECODE_OK__\\n' || printf '__CONTACTS_DECODE_FAIL__\\n'\n"
        )
        self.transport.write_all(decode_command)
        self._wait_marker(b"__CONTACTS_DECODE_OK__", failures=(b"__CONTACTS_DECODE_FAIL__",))

    def transfer_validated_media(self, pins: Any, packages: Any) -> MediaTransfer:
        script = render_media_script(pins, packages).encode("utf-8")
        if len(script) > MAX_SCRIPT_BYTES:
            raise ConsoleError("rendered media script exceeds 256 KiB")
        digest = hashlib.sha256(script).hexdigest()
        self.login_and_uid()
        self._transfer_encoded(script, digest)
        return MediaTransfer(digest, len(script), self.transport.buffered_bytes())

    def run_media(self, pins: Any, packages: Any) -> MediaTransfer:
        """Explicitly blocked until the frozen media phase parser is repaired."""
        script = render_media_script(pins, packages)
        if "MEDIA_READY" in script:
            raise ConsoleError("MEDIA_PHASE_INTEGRATION_BLOCKED: renderer emits MEDIA_READY but frozen parser expects legacy six-line witness")
        parse_media_phases(())
        raise ConsoleError("MEDIA_PHASE_INTEGRATION_BLOCKED")
