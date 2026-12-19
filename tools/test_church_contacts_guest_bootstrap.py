#!/usr/bin/env python3
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import tools.church_contacts_guest_bootstrap as guest


ZERO = '0' * 64


def synthetic_manifest():
    packages = []
    for index in range(guest.PACKAGE_COUNT):
        repo = 'main' if index % 2 == 0 else 'community'
        filename = f'synthetic-{index:03d}.apk'
        size = 1 if index < guest.PACKAGE_COUNT - 1 else guest.PACKAGE_BYTES - (guest.PACKAGE_COUNT - 1)
        packages.append({
            'repo': repo,
            'filename': filename,
            'tar_path': f'offline-repos/{repo}/aarch64/{filename}',
            'bytes': size,
            'sha256': ZERO,
            'index_checksum_C': ZERO,
            'source_url': f'https://example.invalid/{repo}/{filename}',
        })
    return {
        'count': guest.PACKAGE_COUNT,
        'total_package_bytes': guest.PACKAGE_BYTES,
        'archive_sha256': guest.ARCHIVE_SHA256,
        'archive_bytes': guest.ARCHIVE_BYTES,
        'packages': packages,
    }


def synthetic_pins():
    return {
        'artifacts': {
            name: {'filename': f'{name}.img', 'sha256': ZERO}
            for name in ('kernel', 'initramfs', 'iso', 'package_archive', 'package_manifest')
        },
        'public_keys': [{'name': 'synthetic.rsa.pub', 'sha256': ZERO}],
    }


class ScriptedSerial:
    def __init__(self, data, *, chunk=2):
        self.data = bytearray(data)
        self.chunk = chunk
        self.writes = bytearray()
        self.closed = False

    def read(self, limit):
        if not self.data:
            return b''
        count = min(limit, self.chunk, len(self.data))
        out = bytes(self.data[:count]); del self.data[:count]
        return out

    def write(self, data):
        count = min(3, len(data)); self.writes.extend(data[:count]); return count

    def close(self):
        self.closed = True


class GuestBootstrapTests(unittest.TestCase):
    def test_manifest_accepts_187_distinct_synthetic_entries(self):
        checked = guest.validate_manifest(synthetic_manifest())
        self.assertEqual(len(checked['packages']), 187)
        self.assertEqual(sum(item['bytes'] for item in checked['packages']), guest.PACKAGE_BYTES)
        self.assertEqual(len({item['tar_path'] for item in checked['packages']}), 187)

    def test_pins_require_real_literal_hashes_and_record_descriptor(self):
        checked = guest.validate_pins(synthetic_pins(), synthetic_manifest())
        self.assertEqual(len(checked.descriptor_sha256), 64)
        self.assertEqual(checked.public_keys[0][0], 'synthetic.rsa.pub')
        bad = synthetic_pins(); bad['artifacts']['kernel']['sha256'] = 'UNKNOWN'
        with self.assertRaises(guest.BootstrapError): guest.validate_pins(bad, synthetic_manifest())
        bad = synthetic_pins(); bad['artifacts']['kernel']['sha256'] = 'sha256:' + ZERO
        with self.assertRaises(guest.BootstrapError): guest.validate_pins(bad, synthetic_manifest())

    def test_missing_unknown_signature_blob_and_duplicate_key_reject(self):
        bad = synthetic_pins(); bad['public_keys'] = []
        with self.assertRaises(guest.BootstrapError): guest.validate_pins(bad, synthetic_manifest())
        bad = synthetic_pins(); bad['public_keys'][0]['name'] = 'foo.SIGN.RSA'
        with self.assertRaises(guest.BootstrapError): guest.validate_pins(bad, synthetic_manifest())
        bad = synthetic_pins(); bad['public_keys'].append(dict(bad['public_keys'][0]))
        with self.assertRaises(guest.BootstrapError): guest.validate_pins(bad, synthetic_manifest())

    def test_manifest_missing_extra_duplicate_path_and_bad_identity_reject(self):
        base = synthetic_manifest()
        for mutation in ('missing', 'extra', 'duplicate', 'wrong_archive', 'wrong_sum', 'wrong_path'):
            bad = copy.deepcopy(base)
            if mutation == 'missing': bad['packages'].pop()
            elif mutation == 'extra': bad['packages'].append(copy.deepcopy(bad['packages'][0]))
            elif mutation == 'duplicate': bad['packages'][1]['tar_path'] = bad['packages'][0]['tar_path']
            elif mutation == 'wrong_archive': bad['archive_sha256'] = 'f' * 64
            elif mutation == 'wrong_sum': bad['packages'][0]['bytes'] += 1
            else: bad['packages'][0]['tar_path'] = 'offline-repos/main/aarch64/../escape.apk'
            with self.subTest(mutation=mutation), self.assertRaises(guest.BootstrapError):
                guest.validate_manifest(bad)

    def test_package_path_repo_filename_url_and_index_hash_are_strict(self):
        for field, value in [('repo', 'unknown'), ('filename', '../x.apk'), ('source_url', 'file:///x'), ('index_checksum_C', 'bad')]:
            bad = synthetic_manifest(); bad['packages'][0][field] = value
            with self.subTest(field=field), self.assertRaises(guest.BootstrapError): guest.validate_manifest(bad)

    def test_serial_login_root_uid_and_split_output(self):
        serial = ScriptedSerial(b'noise\nlogin: \nwelcome\n# \n0\n', chunk=1)
        machine = guest.SerialMachine(serial, deadline_seconds=5)
        witness = machine.run_console_witness()
        self.assertEqual(witness['root_uid'], '0')
        self.assertIn(b'root\n', serial.writes)
        self.assertIn(b'id -u\n', serial.writes)
        self.assertIn(b'set -eu', serial.writes)

    def test_serial_password_unknown_eof_oversize_and_transition_limits_reject(self):
        for data in (b'login: \nPassword:\n', b'login: \nunknown\n', b'login: \n#\n'):
            with self.subTest(data=data), self.assertRaises(guest.BootstrapError):
                guest.SerialMachine(ScriptedSerial(data), deadline_seconds=5).run_console_witness()
        serial = ScriptedSerial(b'login: \n' + b'x' * (guest.MAX_LINE_BYTES + 1) + b'\n')
        with self.assertRaises(guest.BootstrapError): guest.SerialMachine(serial, deadline_seconds=5).run_console_witness()
        serial = ScriptedSerial(b'\n' * (guest.MAX_TRANSITIONS + 1))
        with self.assertRaises(guest.BootstrapError): guest.SerialMachine(serial, deadline_seconds=5).run_console_witness()

    def test_witness_requires_uid_sandbox_and_namespace_fields(self):
        value = {'root_uid': '0', 'browser_uid': '1000', 'cap_eff': '0', 'renderer_uid': '1001', 'no_new_privs': '1', 'seccomp': '2', 'pid_namespace': 'p', 'net_namespace': 'n'}
        witness = guest.validate_witness(value)
        self.assertEqual(witness.browser_uid, '1000')
        for key in ('root_uid', 'browser_uid', 'cap_eff', 'no_new_privs', 'seccomp'):
            bad = dict(value); bad[key] = 'wrong'
            with self.subTest(key=key), self.assertRaises(guest.BootstrapError): guest.validate_witness(bad)

    def test_browser_pass_requires_result_and_witness_cleanup(self):
        witness = {'root_uid': '0', 'browser_uid': '1000', 'cap_eff': '0', 'renderer_uid': '1001', 'no_new_privs': '1', 'seccomp': '2', 'pid_namespace': 'p', 'net_namespace': 'n'}
        result = guest.ProbeResult(True, None, None, 't', 's', [], [])
        self.assertTrue(guest.accept_browser_pass(result, witness, True))
        self.assertFalse(guest.accept_browser_pass(guest.ProbeResult(False, 'x', None, 't', 's', [], []), witness, True))
        self.assertFalse(guest.accept_browser_pass(result, witness, False))

    def test_fixed_script_has_no_generic_execution_or_network_flags(self):
        script = guest.FIXED_GUEST_SCRIPT
        self.assertNotIn('apk add', script)
        self.assertNotIn('curl', script)
        self.assertNotIn('sh -c', script)
        self.assertIn('id -u', script)
        self.assertEqual(guest.FIXED_CONTROL_SOCKET, '/run/contacts-probe/private/control/serial.sock')
        self.assertEqual(guest.FIXED_OUTPUT_PATH, '/run/contacts-probe/private/output')

    def test_forbidden_meta_attack_values_are_rejected_without_execution(self):
        for attack in ('x;touch_y', 'x$(id)', 'x|id', 'x&&id', 'x`id`', "x'y", 'x"y', 'x\ny', 'x\ry'):
            bad = synthetic_pins()
            bad['artifacts']['kernel']['filename'] = attack
            with self.subTest(attack=repr(attack)), self.assertRaises(guest.BootstrapError):
                guest.validate_pins(bad, synthetic_manifest())

    def test_cli_rejects_arguments_and_does_not_admit_runtime(self):
        self.assertEqual(guest.main(['--socket', '/tmp/x']), 2)

    def test_manifest_does_not_claim_real_archive_from_synthetic_data(self):
        checked = guest.validate_pins(synthetic_pins(), synthetic_manifest())
        self.assertEqual(checked.manifest['archive_sha256'], guest.ARCHIVE_SHA256)
        self.assertNotEqual(hashlib.sha256(b'synthetic package archive').hexdigest(), guest.ARCHIVE_SHA256)


if __name__ == '__main__':
    unittest.main(verbosity=2)
