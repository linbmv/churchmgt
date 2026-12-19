#!/usr/bin/env python3
"""Source-only fixed guest bootstrap contract for the contacts CDP probe.

The module validates reviewed, data-only pins and exercises a bounded serial
state machine through an injected transport.  It never opens the fixed host
socket, starts a guest/browser, launches a process, or evaluates caller input.
"""
from __future__ import annotations

import hashlib
import json
import os
from dataclasses import dataclass
from pathlib import Path
import re
import sys
import time
from typing import Any, Protocol

try:
    from tools.church_contacts_cdp_pipe import ProbeError, ProbeResult, run_fixed_probe, write_evidence
except ImportError:
    from church_contacts_cdp_pipe import ProbeError, ProbeResult, run_fixed_probe, write_evidence

FIXED_CONTROL_SOCKET = "/run/contacts-probe/private/control/serial.sock"
FIXED_PINS_PATH = "/run/contacts-probe/ro/boot-pins.json"
FIXED_MANIFEST_PATH = "/run/contacts-probe/ro/package-manifest.json"
FIXED_OUTPUT_PATH = "/run/contacts-probe/private/output"
ARCHIVE_SHA256 = "999391033a8e109ea9f8c5cfd7c2aa9bcbde6afdeaf5b1adb19dab27b7f33e41"
ARCHIVE_BYTES = 257013760
PACKAGE_COUNT = 187
PACKAGE_BYTES = 256858236
PACKAGE_REPOS = {"main", "community"}
MAX_TOTAL_BYTES = 4 * 1024 * 1024
MAX_LINE_BYTES = 64 * 1024
MAX_TRANSITIONS = 128
MAX_DEADLINE_SECONDS = 240.0
SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9+._-]*$")
HEX64 = re.compile(r"^[0-9a-fA-F]{64}$")
FORBIDDEN_META = re.compile(r"""[\x00-\x20\x7f;|&`$(){}<>\\'"]""")
FIXED_GUEST_SCRIPT = """set -eu
id -u
cat /sys/class/block/vd*/serial
cat /sys/class/block/vd*/size
"""
FIXED_CHROMIUM_RELATIVE = "usr/lib/chromium/chromium-headless-shell"
FIXED_KEY_RELATIVE = "etc/apk/keys"


class BootstrapError(ProbeError):
    pass


def _fail(message: str) -> None:
    raise BootstrapError(message)


def _hex(value: Any, label: str) -> str:
    if not isinstance(value, str) or not HEX64.fullmatch(value) or value.upper() == "UNKNOWN":
        _fail(label + " must be a literal 64-hex digest")
    return value.lower()


def _safe_name(value: Any, label: str) -> str:
    if not isinstance(value, str) or not SAFE_NAME.fullmatch(value) or value in {".", ".."} or "/" in value or "\\" in value or FORBIDDEN_META.search(value):
        _fail(label + " is not a safe Alpine filename")
    return value


def _safe_relative(value: Any, label: str) -> str:
    if not isinstance(value, str) or not value or value.startswith("/") or ".." in value.split("/") or FORBIDDEN_META.search(value):
        _fail(label + " is not a safe relative path")
    return value


def _mapping(value: Any, label: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        _fail(label + " must be an object")
    return value


@dataclass(frozen=True)
class ValidatedPins:
    descriptor_sha256: str
    artifacts: dict[str, tuple[str, str]]
    public_keys: tuple[tuple[str, str], ...]
    manifest: dict[str, Any]


def validate_manifest(manifest: Any) -> dict[str, Any]:
    obj = _mapping(manifest, "manifest")
    if obj.get("count") != PACKAGE_COUNT or obj.get("total_package_bytes") != PACKAGE_BYTES:
        _fail("manifest package count or byte total mismatch")
    if _hex(obj.get("archive_sha256"), "manifest archive_sha256") != ARCHIVE_SHA256 or obj.get("archive_bytes") != ARCHIVE_BYTES:
        _fail("manifest archive identity mismatch")
    packages = obj.get("packages")
    if not isinstance(packages, list) or len(packages) != PACKAGE_COUNT:
        _fail("manifest must contain exactly 187 packages")
    seen: set[str] = set(); total = 0
    for index, item in enumerate(packages):
        entry = _mapping(item, f"package[{index}]")
        repo = entry.get("repo")
        if repo not in PACKAGE_REPOS:
            _fail(f"package[{index}] repo is not whitelisted")
        filename = _safe_name(entry.get("filename"), f"package[{index}].filename")
        tar_path = entry.get("tar_path")
        expected_path = f"offline-repos/{repo}/aarch64/{filename}"
        if tar_path != expected_path or tar_path in seen:
            _fail(f"package[{index}] tar path is invalid or duplicated")
        seen.add(tar_path)
        size = entry.get("bytes")
        if not isinstance(size, int) or size <= 0:
            _fail(f"package[{index}] bytes invalid")
        total += size
        _hex(entry.get("sha256"), f"package[{index}].sha256")
        _hex(entry.get("index_checksum_C"), f"package[{index}].index_checksum_C")
        source_url = entry.get("source_url")
        if not isinstance(source_url, str) or not source_url.startswith("https://") or FORBIDDEN_META.search(source_url):
            _fail(f"package[{index}] source_url invalid")
    if total != PACKAGE_BYTES:
        _fail("manifest package byte sum mismatch")
    return obj


def validate_pins(pins: Any, manifest: Any) -> ValidatedPins:
    obj = _mapping(pins, "boot pins")
    artifacts_obj = _mapping(obj.get("artifacts"), "artifacts")
    required = ("kernel", "initramfs", "iso", "package_archive", "package_manifest")
    if set(artifacts_obj) != set(required):
        _fail("artifacts must contain exactly the five fixed inputs")
    artifacts: dict[str, tuple[str, str]] = {}
    for label in required:
        item = _mapping(artifacts_obj.get(label), f"artifact {label}")
        filename = _safe_name(item.get("filename"), f"artifact {label}.filename")
        digest = _hex(item.get("sha256"), f"artifact {label}.sha256")
        artifacts[label] = (filename, digest)
    keys = obj.get("public_keys")
    if not isinstance(keys, list) or not keys:
        _fail("public_keys must be nonempty")
    public_keys: list[tuple[str, str]] = []
    names: set[str] = set()
    for index, item in enumerate(keys):
        key = _mapping(item, f"public_keys[{index}]")
        name = _safe_name(key.get("name"), f"public_keys[{index}].name")
        if ".SIGN." in name or name in names:
            _fail("signature blob or duplicate public key name rejected")
        names.add(name)
        public_keys.append((name, _hex(key.get("sha256"), f"public_keys[{index}].sha256")))
    checked_manifest = validate_manifest(manifest)
    canonical = json.dumps({"artifacts": artifacts_obj, "public_keys": keys}, sort_keys=True, separators=(",", ":")).encode()
    return ValidatedPins(hashlib.sha256(canonical).hexdigest(), artifacts, tuple(public_keys), checked_manifest)


class ByteSerial(Protocol):
    def read(self, limit: int) -> bytes: ...
    def write(self, data: bytes) -> int: ...
    def close(self) -> None: ...


class SerialMachine:
    """Bounded console protocol; all guest output is treated as untrusted data."""
    def __init__(self, serial: ByteSerial, deadline_seconds: float = MAX_DEADLINE_SECONDS) -> None:
        if not 0 < deadline_seconds <= MAX_DEADLINE_SECONDS:
            raise BootstrapError("serial deadline must be <= 240 seconds")
        self.serial = serial
        self.end = time.monotonic() + deadline_seconds
        self.total = 0
        self.transitions = 0
        self.buffer = bytearray()

    def _remaining(self) -> None:
        if time.monotonic() >= self.end:
            _fail("serial deadline exceeded")

    def _send(self, data: bytes) -> None:
        offset = 0
        while offset < len(data):
            self._remaining(); count = self.serial.write(data[offset:])
            if not isinstance(count, int) or count <= 0:
                _fail("serial write made no progress")
            offset += count

    def _line(self) -> str:
        while b"\n" not in self.buffer:
            self._remaining(); chunk = self.serial.read(min(4096, MAX_LINE_BYTES + 1 - len(self.buffer)))
            if not chunk:
                _fail("serial EOF before required phase")
            self.total += len(chunk)
            if self.total > MAX_TOTAL_BYTES:
                _fail("serial cumulative input limit exceeded")
            self.buffer.extend(chunk)
            if len(self.buffer) > MAX_LINE_BYTES:
                _fail("serial line exceeds bound")
        raw, _, rest = self.buffer.partition(b"\n"); self.buffer = bytearray(rest)
        try:
            return raw.decode("utf-8", "strict").rstrip("\r")
        except UnicodeDecodeError:
            _fail("serial output is not UTF-8")

    def _next(self) -> str:
        self.transitions += 1
        if self.transitions > MAX_TRANSITIONS:
            _fail("serial transition limit exceeded")
        return self._line()

    def run_console_witness(self) -> dict[str, str]:
        phase = "login"
        while True:
            line = self._next()
            if phase == "login":
                if "password" in line.lower():
                    _fail("unexpected password prompt")
                if line.endswith("login:") or "login:" in line:
                    self._send(b"root\n"); phase = "root"
            elif phase == "root":
                if "password" in line.lower():
                    _fail("password prompt forbidden")
                if line.rstrip().endswith("#"):
                    self._send(b"id -u\n"); phase = "uid"
            elif phase == "uid":
                if line.strip() != "0":
                    _fail("root UID sentinel missing")
                self._send(FIXED_GUEST_SCRIPT.encode()); return {"root_uid": "0", "phase": "script_sent"}


@dataclass(frozen=True)
class GuestWitness:
    root_uid: str
    browser_uid: str
    cap_eff: str
    renderer_uid: str
    no_new_privs: str
    seccomp: str
    pid_namespace: str
    net_namespace: str


def validate_witness(value: Any) -> GuestWitness:
    obj = _mapping(value, "guest witness")
    required = ("root_uid", "browser_uid", "cap_eff", "renderer_uid", "no_new_privs", "seccomp", "pid_namespace", "net_namespace")
    if any(not isinstance(obj.get(key), str) or not obj[key] for key in required):
        _fail("guest witness incomplete")
    if obj["root_uid"] != "0" or obj["browser_uid"] != "1000" or obj["cap_eff"] != "0" or obj["no_new_privs"] != "1" or obj["seccomp"] != "2":
        _fail("guest security witness values are not the required sentinels")
    return GuestWitness(*(obj[key] for key in required))


def accept_browser_pass(result: ProbeResult, witness: Any, cleanup_ok: bool) -> bool:
    validate_witness(witness)
    return bool(result.passed and cleanup_ok)


def descriptor_from_fixed_files() -> ValidatedPins:
    # This is deliberately the only descriptor read helper; it does not connect.
    pins = json.loads(Path(FIXED_PINS_PATH).read_text())
    manifest = json.loads(Path(FIXED_MANIFEST_PATH).read_text())
    return validate_pins(pins, manifest)


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if args:
        return 2
    try:
        checked = descriptor_from_fixed_files()
        print(json.dumps({"descriptor_sha256": checked.descriptor_sha256, "status": "validated_only_runtime_not_admitted"}, separators=(",", ":")))
        return 2
    except Exception as exc:
        print("guest bootstrap refused: " + str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
