#!/usr/bin/env python3
import copy
import hashlib
import io
import json
from pathlib import Path
import shlex
import sys
import tarfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import tools.church_contacts_boot_media as media

ZERO = '1' * 64


def manifest():
    packages=[]
    for i in range(media.PACKAGE_COUNT):
        repo='main' if i % 2 == 0 else 'community'; name=f'p-{i:03d}.apk'; size=1 if i < 186 else media.PACKAGE_BYTES-186
        packages.append({'repo':repo,'filename':name,'tar_path':f'offline-repos/{repo}/aarch64/{name}','bytes':size,'sha256':ZERO,'index_checksum_C':ZERO,'source_url':f'https://example.invalid/{repo}/{name}'})
    return {'count':187,'total_package_bytes':media.PACKAGE_BYTES,'archive_sha256':media.EXPECTED_ARCHIVE_SHA256,'archive_bytes':media.EXPECTED_ARCHIVE_BYTES,'packages':packages}


def pins():
    return {'manifest_sha256':media.EXPECTED_MANIFEST_SHA256,'raw_manifest_sha256':media.EXPECTED_MANIFEST_SHA256,'archive_sha256':media.EXPECTED_ARCHIVE_SHA256,'archive_bytes':media.EXPECTED_ARCHIVE_BYTES,'media':{k:{'filename':k+'.img','sha256':ZERO} for k in ('kernel','initramfs','iso','package_archive','package_manifest')},'repo_indexes':{'main':{'filename':'main.index','sha256':ZERO},'community':{'filename':'community.index','sha256':ZERO}},'public_key':{'filename':'arm64-616ae350.rsa.pub','sha256':media.EXPECTED_KEY_SHA256}}


class MediaTests(unittest.TestCase):
    def test_pins_require_all_media_indexes_and_reviewed_arm64_key(self):
        checked=media.parse_pins(pins()); self.assertEqual(checked.public_key_name,'arm64-616ae350.rsa.pub')
        for field in ('media','repo_indexes','public_key'):
            bad=pins(); bad.pop(field)
            with self.subTest(field=field), self.assertRaises(media.MediaError): media.parse_pins(bad)
        bad=pins(); bad['public_key']['filename']='x86-616ae350.rsa.pub'
        with self.assertRaises(media.MediaError): media.parse_pins(bad)
        bad=pins(); bad['public_key']['filename']='foo.SIGN.RSA'
        with self.assertRaises(media.MediaError): media.parse_pins(bad)

    def test_manifest_raw_hash_and_shape_are_strict(self):
        checked=media.parse_pins(pins()); raw=json.dumps(manifest(),separators=(',',':')).encode()
        self.assertEqual(len(media.parse_manifest_raw(raw,checked,production=False)),187)
        with self.assertRaises(media.MediaError): media.parse_manifest_raw(raw,checked)
        for mutate in ('count','sum','dup','extra','badsha','badpath'):
            bad=manifest()
            if mutate=='count': bad['count']=186
            elif mutate=='sum': bad['packages'][0]['bytes']+=1
            elif mutate=='dup': bad['packages'][1]['tar_path']=bad['packages'][0]['tar_path']
            elif mutate=='extra': bad['packages'][0]['filename']='x;id'
            elif mutate=='badsha': bad['packages'][0]['sha256']='0'*64
            else: bad['packages'][0]['tar_path']='offline-repos/main/aarch64/../x.apk'
            with self.subTest(mutate=mutate), self.assertRaises(media.MediaError): media.parse_manifest_raw(json.dumps(bad,separators=(',',':')).encode(),checked,production=False)

    def test_zero_unknown_prefix_duplicate_and_metachar_pins_reject(self):
        for key,value in [('kernel','0'*64),('initramfs','UNKNOWN'),('iso','sha256:'+ZERO),('package_archive','x$y')]:
            bad=pins(); bad['media'][key]['sha256']=value
            with self.subTest(key=key), self.assertRaises(media.MediaError): media.parse_pins(bad)

    def test_pkgdata_requires_unique_serial_and_exact_size(self):
        self.assertEqual(media.select_pkgdata(['PKGDATA'],['501980']),('PKGDATA',501980))
        for serial,size in [([],['501980']),(['PKGDATA','PKGDATA'],['501980']),(['OTHER'],['501980']),(['PKGDATA'],['0']),(['PKGDATA'],['2']),(['PKGDATA'],['501979'])]:
            with self.subTest(serial=serial,size=size), self.assertRaises(media.MediaError): media.select_pkgdata(serial,size)

    def test_tar_allowlist_rejects_links_escape_extra_missing(self):
        checked=media.parse_pins(pins()); packages=manifest()['packages'][:2]; packages[0]['bytes']=1; packages[1]['bytes']=1
        def members(kind):
            info=[]
            for p in packages:
                t=tarfile.TarInfo(p['tar_path']);t.size=1
                if kind=='link' and not info: t.type=tarfile.SYMTYPE;t.linkname='x'
                if kind=='escape' and not info: t.name='../escape'
                info.append(t)
            if kind=='extra':
                t=tarfile.TarInfo('unexpected');t.size=1;info.append(t)
            if kind=='missing': info=info[:1]
            return info
        media.validate_tar_members(members('ok'),packages)
        for kind in ('link','escape','extra','missing'):
            with self.subTest(kind=kind), self.assertRaises(media.MediaError): media.validate_tar_members(members(kind),packages)

    def test_render_media_script_contains_real_checks_in_order(self):
        script=media.render_media_script(pins(), manifest()['packages'])
        self.assertNotIn('ALL_VERIFIED_APKS', script)
        self.assertIn(media.EXPECTED_KEY_SHA256, script)
        self.assertEqual(script.count('sha256sum'), 189)
        self.assertLess(script.index('actual_archive='), script.index('tar -tvf'))
        self.assertLess(script.index('tar -tvf'), script.index('tar -xf'))
        self.assertLess(script.index("key_actual="), script.index('apk add'))
        for entry in manifest()['packages']:
            self.assertIn(entry['filename'], script)
        self.assertIn('MEDIA_END_%s', script)
        self.assertIn('apk_rc=$?', script)

    def test_phase_parser_requires_all_ordered_phases(self):
        good=['MEDIA_BEGIN','RAW_HASH_OK','TAR_OK','KEY_OK','APK_OK_187','MEDIA_READY','MEDIA_END_0']
        self.assertTrue(media.media_ready(media.parse_media_phases(good)))
        nonzero=media.parse_media_phases(good[:-1]+['MEDIA_END_7'])
        self.assertEqual(nonzero['exit_code'],7); self.assertFalse(nonzero['media_ready'])
        for bad in (good[:-1], ['MEDIA_BEGIN','TAR_OK']+good[2:], good+['EXTRA'], good[:-2]+['MEDIA_READY','MEDIA_READY','MEDIA_END_0'], good[:-1]+['MEDIA_END_x']):
            with self.subTest(bad=bad), self.assertRaises(media.MediaError): media.parse_media_phases(bad)

    def test_script_orders_raw_hash_before_extract_and_forbids_network_fallback(self):
        script=media.render_media_script(pins(), manifest()['packages'])
        self.assertLess(script.index('actual_archive='),script.index('tar -tf'))
        self.assertLess(script.index('tar -tf'),script.index('tar -xf'))
        self.assertIn('--no-network',script);self.assertIn('--repositories-file /dev/null',script);self.assertIn('--keys-dir',script)
        self.assertNotIn('--allow-untrusted',script);self.assertNotIn('curl',script);self.assertNotIn('wget',script);self.assertNotIn('vdb',script)

    def test_media_ready_never_accepts_failure_or_missing_phase(self):
        self.assertFalse(media.media_ready({'media_ready':True,'exit_code':1,'phases':['MEDIA_BEGIN','RAW_HASH_OK','TAR_OK','KEY_OK','APK_OK_187','MEDIA_READY','MEDIA_END_1']}))
        self.assertFalse(media.media_ready({'media_ready':True,'exit_code':0,'phases':['MEDIA_BEGIN']}))

    def test_synthetic_manifest_is_not_production_hash_proof(self):
        checked=media.parse_pins(pins());raw=json.dumps(manifest(),separators=(',',':')).encode()
        self.assertNotEqual(__import__('hashlib').sha256(raw).hexdigest(),checked.manifest_sha256)
        self.assertEqual(len(media.parse_manifest_raw(raw,checked,production=False)),187)
    def test_F_MEDIA_LITERAL_QUOTED_APK_PATH(self):
        script=media.render_media_script(pins(), manifest()['packages'])
        line=next(line for line in script.splitlines() if line.startswith('apk add '))
        argv=shlex.split(line)
        self.assertEqual(argv[:7], ['apk','add','--no-network','--repositories-file','/dev/null','--keys-dir','/run/contacts-probe/private/guest-keys'])
        paths=argv[7:]
        expected=[f"$tmp/{entry['tar_path']}" for entry in manifest()['packages']]
        self.assertEqual(len(paths), media.PACKAGE_COUNT, 'B3 package argv count')
        self.assertTrue(all(path == want for path, want in zip(paths, expected)), 'B3 quoted or wrong APK path token')
        self.assertTrue(all('"' not in path and "'" not in path for path in paths), 'B3 literal quote in APK argv')

    def test_F_MEDIA_ALLOWLIST_NOT_USED(self):
        script=media.render_media_script(pins(), manifest()['packages'])
        before_extract=script[:script.index('tar -xf')]
        self.assertTrue('tar -tf "$block"' in before_extract, 'B2 tar names are not observed')
        self.assertTrue('comm -23' in before_extract, 'B2 missing-entry comparison absent')
        self.assertTrue('comm -13' in before_extract, 'B2 extra-entry comparison absent')
        self.assertLess(before_extract.index('tar -tf'), before_extract.index('comm -23'))
        for entry in manifest()['packages']:
            self.assertIn(entry['tar_path'], before_extract)
        packages=manifest()['packages']
        members=[tarfile.TarInfo(entry['tar_path']) for entry in packages]
        for member in members: member.size=1
        members[-1].name='unexpected'
        with self.assertRaises(media.MediaError): media.validate_tar_members(members, packages)

    def test_F_MEDIA_KEY_FROM_WRONG_ROOT(self):
        script=media.render_media_script(pins(), manifest()['packages'])
        self.assertTrue('key="/etc/apk/keys/' in script, 'B2 key source is not stock root')
        self.assertTrue('key="$tmp/' not in script, 'B2 key source incorrectly uses extraction root')
        self.assertLess(script.index('key_actual='), script.index('cp --'))
        self.assertTrue('[ "$(wc -c < "$key")" = 800 ]' in script, 'B2 key size guard absent')
        altered=pins(); altered['public_key']['filename']='arm64-foo' + chr(64) + '616ae350.rsa.pub'
        self.assertEqual(media.parse_pins(altered).public_key_name, altered['public_key']['filename'])

    def test_F_MEDIA_PHASE_PROTOCOL_MISMATCH(self):
        script=media.render_media_script(pins(), manifest()['packages'])
        labels=['MEDIA_BEGIN','RAW_HASH_OK','TAR_OK','KEY_OK','APK_OK_187','MEDIA_READY']
        for label in labels: self.assertTrue(f"printf '%s\\n' {label}" in script, 'B5 renderer phase label missing: ' + label)
        parsed=media.parse_media_phases(labels+['MEDIA_END_7'])
        self.assertEqual(parsed['exit_code'],7)
        self.assertFalse(parsed['media_ready'])
        for bad in (labels[:-1]+['MEDIA_END_0'], labels+['MEDIA_READY','MEDIA_END_0'], ['MEDIA_BEGIN','TAR_OK']+labels[1:]+['MEDIA_END_0'], labels+['MEDIA_END_x']):
            with self.subTest(bad=bad), self.assertRaises(media.MediaError): media.parse_media_phases(bad)

    def test_F_MEDIA_FULL_KEY_IDENTITY(self):
        expected=''.join(('d11f6b21c61b4274','e182eb888883a8ba','8acdbf820dcc7a6d','82a7d9fc2fd2836d'))
        self.assertEqual(len(expected),64)
        self.assertEqual(media.EXPECTED_KEY_SHA256, expected, 'B6 full ARM64 key identity mismatch')
        for name in ('x86_64-207e4696.rsa.pub','arm64-616ae350.rsa.pub.SIGN.RSA'):
            bad=pins(); bad['public_key']['filename']=name
            with self.subTest(name=name), self.assertRaises(media.MediaError): media.parse_pins(bad)

    def test_F_MEDIA_RAW_BYTES_NOT_BOUND(self):
        raw=json.dumps(manifest(),separators=(',',':')).encode()
        digest=hashlib.sha256(raw).hexdigest()
        self.assertTrue(callable(getattr(media, 'parse_descriptor_raw', None)), 'B6 raw descriptor binding API absent')
        self.assertTrue(callable(getattr(media, 'bind_manifest_raw', None)), 'B6 raw manifest binding API absent')
        self.assertEqual(media.parse_descriptor_raw(raw,digest)['count'],187)
        reordered=json.dumps(manifest(),indent=1).encode()
        with self.assertRaises(media.MediaError): media.parse_descriptor_raw(reordered,digest)
        with self.assertRaises(media.MediaError): media.bind_manifest_raw(raw,pins())

    def test_b7_blocker_rows_are_causal_target_methods(self):
        names={name for name in dir(self) if name.startswith('test_F_MEDIA_')}
        self.assertEqual(names, {'test_F_MEDIA_LITERAL_QUOTED_APK_PATH','test_F_MEDIA_ALLOWLIST_NOT_USED','test_F_MEDIA_KEY_FROM_WRONG_ROOT','test_F_MEDIA_PHASE_PROTOCOL_MISMATCH','test_F_MEDIA_FULL_KEY_IDENTITY','test_F_MEDIA_RAW_BYTES_NOT_BOUND'})


if __name__ == '__main__': unittest.main(verbosity=2)
