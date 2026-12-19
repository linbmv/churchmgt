#!/usr/bin/env python3
from __future__ import annotations

import base64
import hashlib
import time
import unittest
from unittest import mock

from tools import church_contacts_console_transport as console
from tools import church_contacts_boot_media as media
from tools.test_church_contacts_boot_media import manifest, pins


class FakeTTY:
    """A byte-level tty peer: responses depend on complete fixed writes."""
    def __init__(self, *, stty_mode: str = "ok", decode_ok: bool = True,
                 tools_ok: bool = True, login: bytes = b"boot\n> Last login: old\nlogin:",
                 root_reply: bytes = b"root\n> \n# "):
        self.incoming = bytearray(login)
        self.outgoing = bytearray()
        self.writes: list[bytes] = []
        self.timeouts: list[float] = []
        self.closed = False
        self.stty_mode = stty_mode
        self.decode_ok = decode_ok
        self.tools_ok = tools_ok
        self.root_reply = root_reply
        self.root_done = self.uid_done = self.stty_done = False
        self.probe_done = self.sync_done = self.stage_done = False
        self.b64_done = self.decode_done = False
        self.decoded = b""
        self.max_line = 0
        self.canonical_violation = False

    def _append(self, data: bytes) -> None:
        self.incoming.extend(data)

    def _respond(self) -> None:
        if not self.root_done and self.outgoing.endswith(console.ROOT_LOGIN):
            self.root_done = True
            self._append(self.root_reply)
        if not self.uid_done and console.UID_COMMAND in self.outgoing:
            self.uid_done = True
            self._append(console.UID_COMMAND + b"__CONTACTS_UID_BEGIN__\n0\n__CONTACTS_UID_END__\n# ")
        if not self.stty_done and self.outgoing.endswith(console.STTY_COMMAND):
            self.stty_done = True
            self._append(console.STTY_COMMAND)
            if self.stty_mode == "fail":
                self._append(b"__CONTACTS_STTY_FAIL__\n# ")
            elif self.stty_mode == "ok":
                self._append(b"__CONTACTS_STTY_OK__\n# ")
            elif self.stty_mode == "echo_only":
                self._append(b"# ")
            else:
                self._append(b"# ")
        if not self.probe_done and self.outgoing.endswith(console.ECHO_PROBE_COMMAND):
            self.probe_done = True
            if self.stty_mode == "echo_only":
                self._append(console.ECHO_PROBE_COMMAND)
            self._append(b"__CONTACTS_ECHO_PROBE__\n# ")
        if not self.sync_done and self.outgoing.endswith(console.PROMPT_SYNC_COMMAND):
            self.sync_done = True
            self._append(b"__CONTACTS_PROMPT_SYNC_OK__\n")
        if not self.stage_done and self.outgoing.endswith(console.STAGE_COMMAND):
            self.stage_done = True
            self._append((b"__CONTACTS_STAGE_OK__\n" if self.tools_ok else b"__CONTACTS_STAGE_FAIL__\n"))
        if not self.b64_done and self.outgoing.endswith(console.B64_HEREDOC_END) and console.B64_HEREDOC_BEGIN in self.outgoing:
            self.b64_done = True
            start = self.outgoing.rfind(console.B64_HEREDOC_BEGIN) + len(console.B64_HEREDOC_BEGIN)
            payload = bytes(self.outgoing[start:-len(console.B64_HEREDOC_END)])
            self.decoded = base64.b64decode(b"".join(payload.splitlines()), validate=True)
        if not self.decode_done and self.b64_done and b"actual=$(sha256sum" in self.outgoing and self.outgoing.endswith(b"\n"):
            self.decode_done = True
            self._append(b"__CONTACTS_DECODE_OK__\n" if self.decode_ok else b"__CONTACTS_DECODE_FAIL__\n")

    def read(self, limit: int, timeout: float) -> bytes:
        self.timeouts.append(timeout)
        if not self.incoming:
            return b""
        count = min(limit, 2, len(self.incoming))
        result = bytes(self.incoming[:count]); del self.incoming[:count]
        return result

    def write(self, data: bytes, timeout: float) -> int:
        self.timeouts.append(timeout)
        count = min(3, len(data))
        piece = bytes(data[:count])
        self.writes.append(piece); self.outgoing.extend(piece)
        self.max_line = max((len(part) for part in bytes(self.outgoing).splitlines()), default=0)
        if self.max_line > 4095:
            self.canonical_violation = True
        self._respond()
        return count

    def close(self) -> None:
        self.closed = True


class ConsoleTransportTests(unittest.TestCase):
    def deadline(self) -> console.Deadline:
        return console.Deadline(10.0)

    def protocol(self, peer: FakeTTY, deadline: console.Deadline | None = None) -> console.ConsoleMediaProtocol:
        d = deadline or self.deadline()
        return console.ConsoleMediaProtocol(console.BufferedByteTransport(peer, d), d)

    def test_read_ahead_preserves_line_nul_line_exactly(self):
        peer = FakeTTY(login=b"line\n{\"id\":1}\x00next\n")
        deadline = self.deadline(); transport = console.BufferedByteTransport(peer, deadline)
        self.assertEqual(transport.read_until(b"\n"), b"line")
        self.assertEqual(transport.read_until(b"\x00"), b'{"id":1}')
        self.assertEqual(transport.read_until(b"\n"), b"next")
        self.assertEqual(transport.buffered_bytes(), b"")

    def test_transfer_uses_actual_renderer_and_decodes_exact_bytes(self):
        peer = FakeTTY(); deadline = self.deadline(); protocol = self.protocol(peer, deadline)
        result = protocol.transfer_validated_media(pins(), manifest()['packages'])
        expected = media.render_media_script(pins(), manifest()['packages']).encode()
        self.assertEqual(peer.decoded, expected)
        self.assertEqual(result.script_sha256, hashlib.sha256(expected).hexdigest())
        self.assertEqual(result.script_bytes, len(expected))
        self.assertLessEqual(peer.max_line, console.MAX_CANONICAL_LINE)
        self.assertFalse(peer.canonical_violation)
        sent = bytes(peer.outgoing)
        self.assertIn(console.PROMPT_SYNC_COMMAND, sent)
        self.assertIn(console.B64_HEREDOC_BEGIN, sent)
        self.assertNotIn(b"send_arbitrary_script", console.__dict__)
        self.assertIs(protocol.deadline, deadline)
        self.assertTrue(peer.timeouts and all(0 < value <= 10.0 for value in peer.timeouts))

    def test_long_line_transfer_is_bounded_and_identity_checked(self):
        rendered = media.render_media_script(pins(), manifest()['packages'])
        self.assertGreater(len(rendered), 90000)
        long_rendered = rendered + "#" + ("x" * 8191) + "\n"
        peer = FakeTTY(); deadline = self.deadline(); protocol = self.protocol(peer, deadline)
        with mock.patch.object(console, "render_media_script", return_value=long_rendered):
            result = protocol.transfer_validated_media(pins(), manifest()['packages'])
        expected = long_rendered.encode()
        self.assertEqual(peer.decoded, expected)
        self.assertEqual(result.script_sha256, hashlib.sha256(expected).hexdigest())
        self.assertLessEqual(peer.max_line, 1024)
        self.assertGreater(len(expected), 96351)

    def test_password_noise_and_unanchored_hash_prompt_reject(self):
        peer = FakeTTY(login=b"Last login: old\nPassword:")
        with self.assertRaises(console.ConsoleError): self.protocol(peer).login_and_uid()
        peer = FakeTTY(root_reply=b"root\nnoise# ")
        with self.assertRaises(console.ConsoleError): self.protocol(peer).login_and_uid()

    def test_uid_must_be_actual_whole_record(self):
        peer = FakeTTY()
        original = peer._respond
        def wrong_uid():
            original()
            if peer.uid_done:
                peer.incoming = bytearray(b"__CONTACTS_UID_BEGIN__\n1\n__CONTACTS_UID_END__\n")
        peer._respond = wrong_uid
        with self.assertRaises(console.ConsoleError): self.protocol(peer).login_and_uid()

    def test_stty_failure_echo_only_and_missing_tools_reject_before_transfer(self):
        for mode in ("fail", "echo_only"):
            peer = FakeTTY(stty_mode=mode)
            with self.assertRaises(console.ConsoleError): self.protocol(peer).transfer_validated_media(pins(), manifest()['packages'])
            self.assertNotIn(console.B64_HEREDOC_BEGIN, bytes(peer.outgoing))
        peer = FakeTTY(tools_ok=False)
        with self.assertRaises(console.ConsoleError): self.protocol(peer).transfer_validated_media(pins(), manifest()['packages'])
        self.assertNotIn(console.B64_HEREDOC_BEGIN, bytes(peer.outgoing))

    def test_transfer_decode_failure_eof_and_expired_deadline_reject(self):
        peer = FakeTTY(decode_ok=False)
        with self.assertRaises(console.ConsoleError): self.protocol(peer).transfer_validated_media(pins(), manifest()['packages'])
        peer = FakeTTY(login=b"login:")
        peer._respond = lambda: None
        with self.assertRaises(console.ConsoleError): self.protocol(peer).transfer_validated_media(pins(), manifest()['packages'])
        expired = self.deadline(); expired.end = time.monotonic() - 1.0
        with self.assertRaises(console.ProbeError): self.protocol(FakeTTY(), expired).login_and_uid()

    def test_partial_write_and_prompt_sync_are_real_transport_events(self):
        peer = FakeTTY(); deadline = self.deadline(); transport = console.BufferedByteTransport(peer, deadline)
        transport.write_all(b"abcde\n")
        self.assertEqual(b"".join(peer.writes), b"abcde\n")
        self.assertGreater(len(peer.writes), 1)
        self.assertTrue(all(0 < timeout <= 10.0 for timeout in peer.timeouts))

    def test_media_phase_integration_is_explicitly_blocked(self):
        peer = FakeTTY()
        with self.assertRaisesRegex(console.ConsoleError, "MEDIA_PHASE_INTEGRATION_BLOCKED"):
            self.protocol(peer).run_media(pins(), manifest()['packages'])
        self.assertEqual(bytes(peer.outgoing), b"")


if __name__ == "__main__":
    unittest.main()
