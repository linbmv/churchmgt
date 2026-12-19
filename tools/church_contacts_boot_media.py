#!/usr/bin/env python3
"""Fixed, source-only guest media validation component.

This module validates raw reviewed material and parses bounded future guest
witness phases.  It never opens a socket, mounts/extracts media, launches a
process, installs APKs, or claims MEDIA_READY from synthetic data alone.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, replace
from pathlib import PurePosixPath
import re
import tarfile
from typing import Any, Iterable

EXPECTED_MANIFEST_SHA256 = "a66d0e52f9fddd01d8ad59efdb4dd3b042e4866ac1bbd5f5b4c282c741d9a2c4"
EXPECTED_ARCHIVE_SHA256 = "999391033a8e109ea9f8c5cfd7c2aa9bcbde6afdeaf5b1adb19dab27b7f33e41"
EXPECTED_ARCHIVE_BYTES = 257013760
PACKAGE_COUNT = 187
PACKAGE_BYTES = 256858236
PKGDATA_SERIAL = "PKGDATA"
PKGDATA_SECTORS = 501980
EXPECTED_KEY_SHA256 = "".join(("d11f6b21c61b4274", "e182eb888883a8ba", "8acdbf820dcc7a6d", "82a7d9fc2fd2836d"))
STOCK_KEY_DIR = "/etc/apk/keys"
FIXED_KEY_DIR = "/run/contacts-probe/private/guest-keys"
MAX_MEDIA_BYTES = 3 * 1024 * 1024 * 1024
MAX_PHASE_LINES = 128
MAX_PHASE_BYTES = 4 * 1024 * 1024
SAFE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9+._@-]*$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")
META = re.compile(r"""[\x00-\x20\x7f;|&`$(){}<>\\'"]""")


class MediaError(ValueError):
    pass


def _reject(message: str) -> None:
    raise MediaError(message)


def _hash(value: Any, label: str) -> str:
    if not isinstance(value, str) or not HEX64.fullmatch(value) or value == "0" * 64 or value.upper() == "UNKNOWN":
        _reject(label + " must be a full literal hash")
    return value


def _name(value: Any, label: str) -> str:
    if not isinstance(value, str) or not SAFE.fullmatch(value) or value in {".", ".."} or META.search(value):
        _reject(label + " unsafe")
    return value


def _relative(value: Any, label: str) -> str:
    if not isinstance(value, str) or not value or value.startswith("/") or any(part in {"", ".", ".."} for part in value.split("/")) or META.search(value):
        _reject(label + " unsafe")
    return value


def _obj(value: Any, label: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        _reject(label + " object required")
    return value


@dataclass(frozen=True)
class MediaPins:
    descriptor_sha256: str
    manifest_sha256: str
    archive_sha256: str
    archive_bytes: int
    media: dict[str, tuple[str, str]]
    repo_indexes: dict[str, tuple[str, str]]
    public_key_name: str
    public_key_sha256: str


def parse_pins(pins: Any) -> MediaPins:
    obj = _obj(pins, "pins")
    manifest_sha = _hash(obj.get("manifest_sha256"), "manifest_sha256")
    archive_sha = _hash(obj.get("archive_sha256"), "archive_sha256")
    if manifest_sha != EXPECTED_MANIFEST_SHA256 or archive_sha != EXPECTED_ARCHIVE_SHA256 or obj.get("archive_bytes") != EXPECTED_ARCHIVE_BYTES:
        _reject("reviewed raw manifest/archive identity required")
    media_obj = _obj(obj.get("media"), "media")
    required_media = {"kernel", "initramfs", "iso", "package_archive", "package_manifest"}
    if set(media_obj) != required_media:
        _reject("exact five media pins required")
    media = {}
    for key in sorted(required_media):
        item = _obj(media_obj[key], "media." + key)
        media[key] = (_name(item.get("filename"), "media filename"), _hash(item.get("sha256"), "media hash"))
    indexes_obj = _obj(obj.get("repo_indexes"), "repo_indexes")
    if set(indexes_obj) != {"main", "community"}:
        _reject("exact main/community repo index pins required")
    repo_indexes = {}
    for repo in ("main", "community"):
        item = _obj(indexes_obj[repo], "repo index")
        repo_indexes[repo] = (_name(item.get("filename"), "repo index filename"), _hash(item.get("sha256"), "repo index hash"))
    key = _obj(obj.get("public_key"), "public_key")
    key_name = _name(key.get("filename"), "public key filename")
    key_hash = _hash(key.get("sha256"), "public key hash")
    if not key_name.startswith("arm64-") or not key_name.endswith("616ae350.rsa.pub") or key_hash != EXPECTED_KEY_SHA256 or ".SIGN" in key_name:
        _reject("reviewed ARM64 APK public key required")
    canonical = json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()
    return MediaPins(hashlib.sha256(canonical).hexdigest(), manifest_sha, archive_sha, EXPECTED_ARCHIVE_BYTES, media, repo_indexes, key_name, key_hash)


def parse_descriptor_raw(raw: bytes, descriptor_sha256: str) -> dict[str, Any]:
    if not isinstance(raw, bytes) or not raw:
        _reject("raw descriptor bytes required")
    actual = hashlib.sha256(raw).hexdigest()
    if actual != _hash(descriptor_sha256, "descriptor_sha256"):
        _reject("raw descriptor hash mismatch")
    try:
        return _obj(json.loads(raw.decode("utf-8")), "descriptor")
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise MediaError("descriptor JSON invalid") from exc


def bind_manifest_raw(raw: bytes, pins: Any) -> list[dict[str, Any]]:
    checked = parse_pins(pins)
    actual = hashlib.sha256(raw).hexdigest()
    if actual != EXPECTED_MANIFEST_SHA256 or actual != checked.manifest_sha256:
        _reject("production raw manifest identity mismatch")
    return parse_manifest_raw(raw, checked, production=True)


def parse_manifest_raw(raw: bytes, pins: MediaPins, *, production: bool = True) -> list[dict[str, Any]]:
    if not isinstance(raw, bytes) or len(raw) == 0:
        _reject("raw manifest bytes required")
    digest = hashlib.sha256(raw).hexdigest()
    if production and (digest != EXPECTED_MANIFEST_SHA256 or digest != pins.manifest_sha256):
        _reject("raw manifest hash mismatch before parse")
    try:
        doc = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise MediaError("manifest JSON invalid") from exc
    obj = _obj(doc, "manifest")
    if obj.get("count") != PACKAGE_COUNT or obj.get("total_package_bytes") != PACKAGE_BYTES or obj.get("archive_sha256") != EXPECTED_ARCHIVE_SHA256 or obj.get("archive_bytes") != EXPECTED_ARCHIVE_BYTES:
        _reject("manifest identity mismatch")
    packages = obj.get("packages")
    if not isinstance(packages, list) or len(packages) != PACKAGE_COUNT:
        _reject("exact 187 packages required")
    seen: set[str] = set(); total = 0
    for i, item in enumerate(packages):
        entry = _obj(item, f"package[{i}]")
        repo = entry.get("repo")
        if repo not in {"main", "community"}:
            _reject("package repo not allowed")
        filename = _name(entry.get("filename"), "package filename")
        path = entry.get("tar_path")
        expected = f"offline-repos/{repo}/aarch64/{filename}"
        if path != expected or path in seen:
            _reject("package path duplicate or escape")
        seen.add(path)
        size = entry.get("bytes")
        if not isinstance(size, int) or size <= 0:
            _reject("package size invalid")
        total += size
        _hash(entry.get("sha256"), "package hash")
        _hash(entry.get("index_checksum_C"), "package index hash")
        url = entry.get("source_url")
        if not isinstance(url, str) or not url.startswith("https://") or META.search(url):
            _reject("source URL invalid")
    if total != PACKAGE_BYTES:
        _reject("package byte sum mismatch")
    return packages


def select_pkgdata(serial_values: Iterable[str], size_values: Iterable[str]) -> tuple[str, int]:
    serials = [str(x).strip() for x in serial_values if str(x).strip()]
    sizes = [str(x).strip() for x in size_values if str(x).strip()]
    if len(serials) != 1 or serials[0] != PKGDATA_SERIAL or len(sizes) != 1 or sizes[0] != str(PKGDATA_SECTORS):
        _reject("unique PKGDATA block with exact sector count required")
    return serials[0], int(sizes[0])


def validate_tar_members(members: Iterable[tarfile.TarInfo], packages: Iterable[dict[str, Any]]) -> None:
    allowed = {item["tar_path"] for item in packages}; seen: set[str] = set()
    for member in members:
        name = member.name
        if name.startswith("/") or any(part in {"", ".", ".."} for part in PurePosixPath(name).parts) or META.search(name):
            _reject("tar path escape or metacharacter")
        if name not in allowed or name in seen or not member.isreg() or member.issym() or member.islnk():
            _reject("tar member is missing, extra, duplicate, or non-regular")
        seen.add(name)
    if seen != allowed:
        _reject("tar allowlist incomplete")


def _validate_packages(packages: Any) -> list[dict[str, Any]]:
    if not isinstance(packages, list) or len(packages) != PACKAGE_COUNT:
        _reject("exact 187 packages required")
    seen: set[str] = set(); total = 0
    for i, item in enumerate(packages):
        entry = _obj(item, f"package[{i}]")
        repo = entry.get("repo")
        if repo not in {"main", "community"}:
            _reject("package repo not allowed")
        filename = _name(entry.get("filename"), "package filename")
        path = entry.get("tar_path")
        expected = f"offline-repos/{repo}/aarch64/{filename}"
        if path != expected or path in seen:
            _reject("package path duplicate or escape")
        seen.add(path)
        size = entry.get("bytes")
        if not isinstance(size, int) or size <= 0:
            _reject("package size invalid")
        total += size
        _hash(entry.get("sha256"), "package hash")
        _hash(entry.get("index_checksum_C"), "package index hash")
        url = entry.get("source_url")
        if not isinstance(url, str) or not url.startswith("https://") or META.search(url):
            _reject("source URL invalid")
    if total != PACKAGE_BYTES:
        _reject("package byte sum mismatch")
    return packages


def render_media_script(pins: Any, packages: Any) -> str:
    """Render only the fixed, data-derived media phase script; never execute it."""
    checked = parse_pins(pins)
    entries = _validate_packages(packages)
    expected_paths = "\\n".join(entry["tar_path"] for entry in entries)
    apk_lines = []
    for entry in entries:
        path = entry["tar_path"]
        apk_lines.append('[ -f "$tmp/%s" ] || exit 61' % path)
        apk_lines.append('[ "$(wc -c < "$tmp/%s")" = %s ] || exit 62' % (path, entry["bytes"]))
        apk_lines.append("actual=$(sha256sum -- \\\"$tmp/%s\\\" | awk '{print $1}') || exit 63" % path)
        apk_lines.append('[ "$actual" = %s ] || exit 64' % entry["sha256"])
    apk_paths = " ".join('"$tmp/%s"' % entry["tar_path"] for entry in entries)
    return f'''#!/bin/sh
set -eu
trap 'rc=$?; trap - EXIT HUP INT TERM; printf "MEDIA_END_%s\\n" "$rc"; exit "$rc"' EXIT HUP INT TERM
printf '%s\\n' MEDIA_BEGIN
id -u | grep -Fx '0' || exit 11
count=0
block=''
for d in /sys/class/block/vd*; do
    [ -d "$d" ] || continue
    if [ -r "$d/serial" ]; then serial=$(cat -- "$d/serial")
    elif [ -r "$d/device/serial" ]; then serial=$(cat -- "$d/device/serial")
    else continue
    fi
    if [ "$serial" = '{PKGDATA_SERIAL}' ]; then
        count=$((count + 1)); size=$(cat -- "$d/size")
        [ "$size" = '{PKGDATA_SECTORS}' ] || exit 21
        block="/dev/${{d##*/}}"
    fi
done
[ "$count" = 1 ] || exit 22
[ -b "$block" ] || exit 23
actual_archive=$(sha256sum -- "$block" | awk '{{print $1}}') || exit 24
[ "$actual_archive" = '{checked.archive_sha256}' ] || exit 25
printf '%s\\n' RAW_HASH_OK
tmp=$(mktemp -d /tmp/contacts-media.XXXXXX) || exit 26
mount -t tmpfs -o size=3221225472 none "$tmp" || exit 27
cat > "$tmp/expected.list" <<'MEDIA_EXPECTED_PATHS'
{expected_paths}
MEDIA_EXPECTED_PATHS
LC_ALL=C sort "$tmp/expected.list" -o "$tmp/expected.sorted" || exit 28
tar -tf "$block" > "$tmp/observed.raw" || exit 31
[ "$(wc -l < "$tmp/observed.raw")" = 187 ] || exit 32
LC_ALL=C sort -u "$tmp/observed.raw" > "$tmp/observed.unique" || exit 33
[ "$(wc -l < "$tmp/observed.raw")" = "$(wc -l < "$tmp/observed.unique")" ] || exit 34
[ "$(comm -23 "$tmp/observed.unique" "$tmp/expected.sorted" | wc -l)" = 0 ] || exit 35
[ "$(comm -13 "$tmp/observed.unique" "$tmp/expected.sorted" | wc -l)" = 0 ] || exit 36
tar -tvf "$block" > "$tmp/tar.list" || exit 37
awk '{{if (substr($0,1,1) != "-") exit 1}}' "$tmp/tar.list" || exit 38
tar -xf "$block" -C "$tmp" || exit 39
printf '%s\\n' TAR_OK
{chr(10).join(apk_lines)}
key="{STOCK_KEY_DIR}/{checked.public_key_name}"
[ -f "$key" ] || exit 65
[ "$(wc -c < "$key")" = 800 ] || exit 66
key_actual=$(sha256sum -- "$key" | awk '{{print $1}}') || exit 67
[ "$key_actual" = '{checked.public_key_sha256}' ] || exit 68
mkdir -p -- "{FIXED_KEY_DIR}"
cp -- "$key" "{FIXED_KEY_DIR}/{checked.public_key_name}"
printf '%s\\n' KEY_OK
command -v apk >/dev/null 2>&1 || exit 70
command -v su >/dev/null 2>&1 || exit 71
command -v headless-shell >/dev/null 2>&1 || exit 72
set +e
apk add --no-network --repositories-file /dev/null --keys-dir "{FIXED_KEY_DIR}" {apk_paths}
apk_rc=$?
set -e
[ "$apk_rc" = 0 ] || exit "$apk_rc"
printf '%s\\n' APK_OK_187
printf '%s\\n' MEDIA_READY
'''


def parse_media_phases(lines: Iterable[str]) -> dict[str, Any]:
    values = list(lines)
    if len(values) > MAX_PHASE_LINES or sum(len(x.encode()) + 1 for x in values) > MAX_PHASE_BYTES:
        _reject("phase witness exceeds bound")
    expected = ["MEDIA_BEGIN", "RAW_HASH_OK", "TAR_OK", "KEY_OK", "APK_OK_187", "MEDIA_READY"]
    if len(values) != len(expected) + 1 or values[:len(expected)] != expected:
        _reject("media phases incomplete, duplicated, or out of order")
    match = re.fullmatch(r"MEDIA_END_([0-9]+)", values[-1])
    if not match:
        _reject("media exit witness is malformed")
    exit_code = int(match.group(1), 10)
    return {"media_ready": exit_code == 0, "exit_code": exit_code, "phases": values}


def media_ready(result: dict[str, Any]) -> bool:
    phases = result.get("phases")
    if not isinstance(phases, list):
        return False
    try:
        parsed = parse_media_phases(phases)
    except MediaError:
        return False
    return bool(result.get("media_ready") is True and result.get("exit_code") == 0 and parsed == result)
