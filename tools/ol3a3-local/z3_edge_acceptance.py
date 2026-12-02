#!/usr/bin/env python3
"""OL-3A3-Z3: real local Edge runtime, native Auth/PostgREST, no paid provider.

This test uses only the source-pinned, random disposable Z1 stack. The
namespace egress fence requires a dedicated ephemeral GitHub-hosted runner.
No production project/URL, credentials, function deployment or linked CLI.
"""
import argparse
import base64
import hashlib
import io
import ipaddress
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import tomllib
import urllib.error
import urllib.request
import wave

from foundation import API, ROOT, Local, INACTIVE_LEGACY, require, source_check
from z2_acceptance import (SNAP, REVIEW, ENROLL, LIFECYCLE, login, rpc, target,
                            selection, state, refresh_session, forged_token,
                            activate_fixture_only, digest_rows, checked_status)

BASE = '8714c43d3c4bb94ad3d887b4656d658fc27d6015'
CATALYST = 'a7d6dbc4cba5c91a4e93f7ab2844c75196bcea7b'
BUNDLE_SHA = '455c2a370c06d185cb0fbd26b6c2981531b7b90da44fb13343ef1e890904f9bb'
SLUGS = {
    'kg-pronounce': ('2.99.3', {
        'ol3-entry.ts': 'f44d89ee4402065958d0980b65917b0ed8fb85fb',
        'ol3-legacy.ts': 'b45c0d57b9e0b0f5ccaadc005897ea81a8a84e4e',
        'core.ts': '307a2851e063fdd02f08cffa51f9626bbb2900ba'}),
    'catalyst-sentence': ('2.119.2', {
        'ol3-entry.ts': '6367eb678050e7af2ea2a6f7bda53324121f25a1',
        'ol3-legacy.ts': 'c2f03c6ec0676385a7a1c170c62c35437c1b474b',
        'core.ts': '8c287e04a068485d97b360ff901f1463076928b0'}),
}
CAT_SQL = {
    'sql/catalyst-schema.sql': '0cc5b293acfa75ed22fde6a4cd42592c1d6c6c2d',
    'sql/catalyst-generated.sql': '5bce93e6a88e6aea3e9289705aa661fb3340576c',
    'sql/catalyst-generation-v2.sql': '9a21876dd6687ccda659539345c93592abf89813',
}
DUMMY = {
    'AZURE_SPEECH_KEY': 'fictional-not-a-provider-key',
    'AZURE_SPEECH_REGION': 'fictional-no-provider',
    'ANTHROPIC_API_KEY': 'fictional-not-a-provider-key',
    'CATALYST_MODEL': 'fictional-no-provider',
}
TABLES = ['public.kg_chart_pronunciation_attempts',
          'public.catalyst_generation_daily', 'public.catalyst_generated']
PRON = 'kg-pronounce'
CAT = 'catalyst-sentence'


def git(repo, *args):
    return subprocess.check_output(['git', '-C', str(repo), *args])


def pinned(repo, ref, path, sha=None):
    data = (repo / path).read_bytes()
    require(data == git(repo, 'show', ref + ':' + path), 'Pinned source drift: ' + path)
    if sha:
        blob = hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
        require(blob == sha, 'Pinned Git blob digest mismatch: ' + path)
    return data


def source_inventory(catalyst):
    require(git(catalyst, 'rev-parse', 'HEAD').decode().strip() == CATALYST,
            'Catalyst checkout must be the exact reviewed commit')
    sources = {}
    for slug, (_, blobs) in SLUGS.items():
        repo, ref = (ROOT, BASE) if slug == PRON else (catalyst, CATALYST)
        sources[slug] = {name: pinned(repo, ref, 'supabase/functions/' + slug + '/' + name, sha)
                         for name, sha in blobs.items()}
    sql = [pinned(catalyst, CATALYST, path, sha).decode('utf-8') for path, sha in CAT_SQL.items()]
    return sources, sql


def check_scope(catalyst):
    expected = {'tools/ol3a3-local/z3_edge_acceptance.py',
                '.github/workflows/kg-ol3a3-z3-local-edge.yml',
                'docs/OL-3A3-Z3-LOCAL-EDGE.md'}
    if git(ROOT, 'merge-base', 'origin/main', 'HEAD').decode().strip() == BASE:
        changes = git(ROOT, 'diff', '--name-status', BASE, 'HEAD').decode().splitlines()
        require(set(changes) == {'A\t' + p for p in expected}, 'Z3 changed unreviewed files')
        git(ROOT, 'diff', '--check', BASE, 'HEAD')
    for path in ('tools/ol3a3-local/foundation.py', 'tools/ol3a3-local/z2_acceptance.py',
                 'tools/build-ol3z2a-review.py', 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql',
                 'index.html', 'kg-chart-admin.html', 'offline/runtime.js'):
        pinned(ROOT, BASE, path)
    source_check()
    bundle = subprocess.check_output(['python3', str(ROOT / 'tools/build-ol3z2a-review.py'), '--bundle'], cwd=ROOT)
    require(hashlib.sha256(bundle).hexdigest() == BUNDLE_SHA, 'Z2A reviewed inactive bundle drift')
    require(not (ROOT / 'supabase/config.toml').exists(), 'Unexpected hosted CLI config')
    result = source_inventory(catalyst)
    print('OL3A3_Z3_SOURCE_PASS: exact KG/Catalyst entrypoints, SDKs, source SQL and inactive bundle', flush=True)
    return result


class EdgeLocal(Local):
    def __init__(self, work, sources):
        super().__init__(work)
        self.sources = sources
        self.edge = 'supabase_edge_runtime_' + self.project
        self.fence_pid = None
        self.fence_baseline = None
        self.fence_installed = False

    def cli(self, *args, **kwargs):
        if args and args[0] == 'start':
            self.stage_edge_sources()
        return super().cli(*args, **kwargs)

    def stage_edge_sources(self):
        # Called only from the new unlinked temporary project after init.
        directory = self.work / 'supabase/functions'
        directory.mkdir(exist_ok=True)
        require(not list(directory.iterdir()), 'Unexpected local function source present')
        config = self.work / 'supabase/config.toml'
        before = tomllib.loads(config.read_text())
        require(not before.get('functions'), 'Unexpected generated function config')
        lines = []
        for slug, (sdk, _) in SLUGS.items():
            folder = directory / slug
            folder.mkdir()
            for name, data in self.sources[slug].items():
                (folder / name).write_bytes(data)
            # The pinned Edge runtime selects BYONM (manual node_modules)
            # if a package.json is discovered without a nodeModulesDir mode.
            # Our source bind is read-only and has no installed node_modules.
            # Use Deno's managed global npm cache instead. Direct npm:
            # imports retain the exact reviewed SDK versions; no TS edits.
            entry = self.sources[slug]['ol3-entry.ts'].decode('utf-8')
            require(entry.count('npm:@supabase/supabase-js@' + sdk) == 1,
                    'Reviewed SDK import missing')
            (folder / 'deno.json').write_text(json.dumps(
                {'nodeModulesDir': 'none', 'lock': False, 'imports': {}}) + '\n')
            require(not (folder / 'package.json').exists()
                    and not (folder / 'node_modules').exists(),
                    'Unreviewed local npm resolution mode')
            lines += [f'[functions.{slug}]', 'enabled = true', 'verify_jwt = false',
                      f'entrypoint = "./functions/{slug}/ol3-entry.ts"', '']
        (directory / '.env').write_text(''.join(k + '=' + v + '\n' for k, v in DUMMY.items()))
        with config.open('a') as f:
            f.write('\n' + '\n'.join(lines))
        actual = tomllib.loads(config.read_text())['functions']
        require(set(actual) == set(SLUGS) and all(
            x['enabled'] and x['verify_jwt'] is False and
            x['entrypoint'] == f'./functions/{slug}/ol3-entry.ts'
            for slug, x in actual.items()), 'Local reviewed entrypoint configuration mismatch')

    def edge_inspect(self):
        self.verify_container()
        d = json.loads(self.docker('inspect', self.edge).stdout)
        require(len(d) == 1 and d[0]['Name'] == '/' + self.edge and d[0]['State']['Running']
                and set(d[0]['NetworkSettings']['Networks']) == {self.network},
                'Edge runtime is not the verified disposable container')
        return d[0]

    def check_edge_config(self):
        d = self.edge_inspect()
        require(d['Config']['Image'].endswith('supabase/edge-runtime:v1.70.3'),
                'Unexpected local Edge runtime image')
        env = dict(v.split('=', 1) for v in d['Config']['Env'] if '=' in v)
        require(all(env.get(k) == v for k, v in DUMMY.items()),
                'Nonfictional or absent provider configuration refused')
        require(env.get('SUPABASE_URL') == 'http://kong:8000'
                and env.get('SUPABASE_ANON_KEY') == self.anon
                and env.get('SUPABASE_SERVICE_ROLE_KEY') == self.secret,
                'Edge runtime is not connected to the disposable stack')
        config = json.loads(env['SUPABASE_INTERNAL_FUNCTIONS_CONFIG'])
        require(set(config) == set(SLUGS) and all(
            x['verifyJWT'] is False and
            x['entrypointPath'].endswith('/' + slug + '/ol3-entry.ts') and
            x['importMapPath'].endswith('/' + slug + '/deno.json')
            for slug, x in config.items()), 'Wrong Edge runtime entrypoint/gateway configuration')
        for slug in SLUGS:
            folder = self.work / 'supabase/functions' / slug
            require(json.loads((folder / 'deno.json').read_text()) ==
                    {'nodeModulesDir': 'none', 'lock': False, 'imports': {}},
                    'Managed npm cache configuration drift')
            require(not (folder / 'package.json').exists(), 'BYONM package discovery forbidden')
        print('OL3A3_Z3A_NPM_CONFIG_PASS: native npm imports, managed Deno cache, no local node_modules', flush=True)
        print('OL3A3_Z3_RUNTIME_CONFIG_PASS: exact explicit entries, handler JWT checks, dummy-only secrets', flush=True)

    def boot_diagnostics(self):
        # Failure evidence only, before destroying the unique disposable
        # runtime. Never dump env, inspect output, request bodies or tokens.
        try:
            self.edge_inspect()
            result = self.docker('logs', '--tail', '120', self.edge, check=False)
            raw = (result.stdout + '\n' + result.stderr)[-16000:]
            for value in (self.anon, self.secret, self.password, *DUMMY.values()):
                if value:
                    raw = raw.replace(value, '[redacted]')
            raw = re.sub(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+',
                         '[redacted-jwt]', raw)
            raw = re.sub(r'(https?://)[^\s/@:]+:[^\s/@]+@', r'\1[redacted]@', raw)
            print('OL3A3_Z3A_EDGE_DIAGNOSTICS_BEGIN', flush=True)
            print(raw, flush=True)
            print('OL3A3_Z3A_EDGE_DIAGNOSTICS_END', flush=True)
        except Exception as exc:
            print('OL3A3_Z3A_EDGE_DIAGNOSTICS_UNAVAILABLE: ' + type(exc).__name__, flush=True)

    def ns(self, binary, *args):
        require(self.fence_pid is not None and self.edge_inspect()['State']['Pid'] == self.fence_pid,
                'Edge runtime namespace changed')
        return self.run('sudo', '-n', 'nsenter', '--target', str(self.fence_pid),
                        '--net', '--', binary, *args).stdout

    def install_fence(self):
        # Only on an ephemeral GitHub-hosted runner, never on a user's
        # existing Docker host. The root operation is inside the verified
        # Edge container network namespace, not the host firewall.
        require(os.environ.get('GITHUB_ACTIONS') == 'true'
                and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted',
                'Z3 network fence requires an ephemeral GitHub-hosted runner')
        d = self.edge_inspect()
        pid = d['State']['Pid']
        require(type(pid) is int and pid > 1, 'No Edge runtime PID')
        edge_ns = self.run('sudo', '-n', 'readlink', f'/proc/{pid}/ns/net').stdout.strip()
        require(edge_ns.startswith('net:[') and edge_ns != os.readlink('/proc/self/ns/net'),
                'Refuse host network namespace')
        self.fence_pid = pid
        network = json.loads(self.docker('network', 'inspect', self.network).stdout)[0]
        subnets = [ipaddress.ip_network(x['Subnet']) for x in network['IPAM']['Config'] if x.get('Subnet')]
        require(len(subnets) == 1 and subnets[0].version == 4 and subnets[0].is_private,
                'Unexpected local Docker subnet')
        for binary, allowed in [('iptables', ['127.0.0.0/8', str(subnets[0])]),
                                ('ip6tables', ['::1/128'])]:
            self.ns(binary, '-w', '-N', 'KGZ3_EGRESS')
            for address in allowed:
                self.ns(binary, '-w', '-A', 'KGZ3_EGRESS', '-d', address, '-j', 'RETURN')
            self.ns(binary, '-w', '-A', 'KGZ3_EGRESS', '-j', 'REJECT')
            self.ns(binary, '-w', '-I', 'OUTPUT', '1', '-j', 'KGZ3_EGRESS')
            self.ns(binary, '-w', '-C', 'OUTPUT', '-j', 'KGZ3_EGRESS')
        self.fence_installed = True
        self.fence_baseline = self.fence_counts()
        print('OL3A3_Z3_EGRESS_FENCE_PASS: only local stack/loopback allowed from Edge namespace', flush=True)

    def fence_counts(self):
        result = []
        for binary in ('iptables', 'ip6tables'):
            self.ns(binary, '-w', '-C', 'OUTPUT', '-j', 'KGZ3_EGRESS')
            rules = self.ns(binary, '-w', '-L', 'KGZ3_EGRESS', '-n', '-v', '-x')
            rejected = [line.split() for line in rules.splitlines() if ' REJECT ' in line]
            require(len(rejected) == 1 and rejected[0][0].isdigit(), 'Missing terminal egress block')
            result.append(int(rejected[0][0]))
        return result

    def call(self, slug, method='POST', token=None, body=None, expected=200, reason=None):
        require(slug in SLUGS and method in ('GET', 'OPTIONS', 'POST'), 'Unknown local Edge route')
        if method == 'POST':
            require(self.fence_installed, 'Edge POST forbidden until namespace fence is installed')
            self.edge_inspect()
        data = None if method != 'POST' else json.dumps(body).encode()
        headers = {'apikey': self.anon, 'Accept': 'application/json'}
        if token is not None:
            headers['Authorization'] = 'Bearer ' + token
        if data is not None:
            headers['Content-Type'] = 'application/json'
        req = urllib.request.Request(API + '/functions/v1/' + slug, data=data, headers=headers, method=method)
        try:
            res = self.http.open(req, timeout=120 if method == 'GET' else 25)
        except urllib.error.HTTPError as exc:
            res = exc
        with res:
            raw = res.read(65537)
            require(len(raw) <= 65536, 'Unexpected Edge response size')
            if method == 'OPTIONS':
                require(res.status == expected and res.headers.get('Access-Control-Allow-Origin') == '*',
                        slug + ': CORS preflight failed')
                return None
            try:
                obj = json.loads(raw)
            except (UnicodeError, ValueError):
                obj = {}
            require(res.status == expected and isinstance(obj, dict)
                    and (reason is None or (obj.get('ok') is False and obj.get('reason') == reason)),
                    f'{slug} {method}: expected HTTP {expected}/{reason}, got {res.status}/{obj.get("reason") if isinstance(obj,dict) else None}, runtime_code={obj.get("code") if isinstance(obj,dict) else None}')
            return obj


def seed_local(local, sql):
    for part in sql:
        local.pg(part)
    local.pg("""BEGIN;
      INSERT INTO public.kg_chart_settings(key,value)
      VALUES ('pronunciation_daily_limit','1'::jsonb),('catalyst_daily_limit','0'::jsonb)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value;
      INSERT INTO public.kg_chart_vocabulary(id,topic_id,english_text,extra_data)
      SELECT ('30000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,
        'food','Fictional word '||n,'{}'::jsonb FROM generate_series(1,6) n;
      INSERT INTO public.kg_chart_vocabulary_translations(vocabulary_id,language_code,native_text)
      SELECT ('30000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,
        'ja','Fictional Japanese word '||n FROM generate_series(1,6) n;
      INSERT INTO public.catalyst_concepts(id,group_name,title,summary)
      VALUES ('fixture_grammar','fictional','Fictional grammar','Local test only');
      INSERT INTO public.catalyst_entries(id,concept_id,language_code,form,note)
      VALUES ('fixture_grammar:ja','fixture_grammar','ja','fictional form','Local test only');
      COMMIT;
      NOTIFY pgrst, 'reload schema';""")
    require(local.pg("""SELECT value='0'::jsonb FROM public.kg_chart_settings WHERE key='catalyst_daily_limit';""") == 't',
            'Local Catalyst quota is not zero')
    require(local.pg("""SELECT count(*)=0 FROM public.catalyst_generated;""") == 't',
            'Unexpected local generated content')
    require(local.pg("""SELECT count(*)=0 FROM public.catalyst_generation_daily;""") == 't',
            'Unexpected local generation reservations')


def pron_body():
    stream = io.BytesIO()
    with wave.open(stream, 'wb') as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(16000)
        wav.writeframes(b'\0' * 32000)
    return {'lang': 'ja', 'text': 'Fictional text', 'audio': base64.b64encode(stream.getvalue()).decode(),
            'source': 'word'}


def accept(local, ids):
    admin = login(local, ids, 'admin')
    legacy = login(local, ids, 'japanese')
    outsider = login(local, ids, 'outsider')
    a, j, f = admin['access'], legacy['access'], outsider['access']
    payload = {PRON: pron_body(), CAT: {'concept_id': 'fixture_grammar',
                                       'target_language': 'ja', 'meaning_language': 'en'}}
    require(rpc(local, j, SNAP) == INACTIVE_LEGACY, 'Legacy account lost admission')
    require(local.pg("""SELECT count(*)>=1 FROM public.kg_chart_pronunciation_attempts
      WHERE user_id='%s'::uuid AND created_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';""" % legacy['uid']) == 't',
            'Fictional pronunciation quota is not exhausted')
    # Legacy positive reaches each actual quota path. No provider success
    # is claimed. Catalyst reserves zero attempts at its paused quota.
    pron_before = digest_rows(local, [TABLES[0]])
    for slug in SLUGS:
        local.call(slug, token=j, body={}, expected=400, reason='bad_request')
        local.call(slug, token=j, body=payload[slug], expected=429, reason='limit')
    require(digest_rows(local, [TABLES[0]]) == pron_before
            and local.pg("SELECT count(*)=0 FROM public.catalyst_generated;") == 't'
            and local.pg("SELECT count(*)=1 AND bool_and(attempts=0 AND user_id='%s'::uuid) FROM public.catalyst_generation_daily;" % legacy['uid']) == 't',
            'Legacy zero-paid quota test changed attempts or generated content')
    print('OL3A3_Z3_LEGACY_QUOTA_PASS: pronunciation limit and real Catalyst zero quota', flush=True)
    stable = digest_rows(local, TABLES)

    def denied(token, status, reason):
        for slug in SLUGS:
            local.call(slug, token=token, body=payload[slug], expected=status, reason=reason)
            if status == 403:
                local.call(slug, token=token, body={}, expected=status, reason=reason)
        require(digest_rows(local, TABLES) == stable, 'Denied Edge request changed paid-route state')

    denied(None, 401, 'auth')
    denied(forged_token(j, admin['uid']), 401, 'auth')
    denied(f, 403, 'not_allowed')
    print('OL3A3_Z3_INITIAL_DENIAL_PASS: anonymous, forged JWT and confirmed outsider', flush=True)

    # Synthetic activation strictly inside the fictional disposable database.
    activate_fixture_only(local)
    person = target(ids, 'outsider')
    review = rpc(local, a, REVIEW, person)
    args = dict(person, p_review_digest=review['review_digest'],
                p_review_reference='Fictional Z3 local identity review',
                p_expected_revision=0, **selection('ja', features=False))
    receipt = rpc(local, a, ENROLL, args)
    require(receipt['uid'] == outsider['uid'] and receipt['mode'] == 'restricted',
            'Fictional managed enrollment did not complete')
    denied(f, 403, 'not_allowed')
    # Confirm retained Auth token can still identify the managed caller;
    # denial is the permission boundary, not a missing/invalid Auth token.
    outsider = refresh_session(local, outsider)
    f = outsider['access']
    require(rpc(local, f, SNAP)['features'] == ['chart'], 'Managed Chart scope missing')
    denied(f, 403, 'not_allowed')
    current = state(local, a, person)
    for next_state in ('disabled', 'revoked'):
        rpc(local, a, LIFECYCLE, dict(person, p_expected_revision=current['revision'], p_to_state=next_state))
        current = state(local, a, person)
        require(current['state'] == next_state, 'Managed lifecycle readback failed')
        denied(f, 403, 'not_allowed')
        outsider = refresh_session(local, outsider)
        f = outsider['access']
        denied(f, 403, 'not_allowed')
    print('OL3A3_Z3_MANAGED_DENIAL_PASS: active, disabled, revoked; old and refreshed native JWTs', flush=True)

    # Actual service-role route still cannot insert a managed pronunciation
    # attempt. The local-only service key is never logged or exposed to users.
    checked_status(local.request('POST', '/rest/v1/kg_chart_pronunciation_attempts',
        key=local.secret, body={'user_id': outsider['uid'], 'language_code': 'ja',
        'source': 'word', 'reference_text': 'Fictional bypass canary', 'score': 1, 'words': []}),
        'managed service insert', code='42501')
    require(digest_rows(local, TABLES) == stable, 'Managed service insert changed data')
    print('OL3A3_Z3_SERVICE_FENCE_PASS: managed direct service insert denied', flush=True)

    # Characterize actual missing-RPC response, not a synthetic handler mock.
    local.verify_container()
    local.pg("ALTER FUNCTION public.kg_chart_u3_my_access_snapshot() RENAME TO kg_chart_u3_my_access_snapshot_z3_held; NOTIFY pgrst, 'reload schema';")
    try:
        for _ in range(30):
            status, data = local.request('POST', '/rest/v1/rpc/' + SNAP,
                                         key=local.anon, bearer=j, body={})
            if status == 404 and isinstance(data, dict) and data.get('code') == 'PGRST202':
                break
            time.sleep(1)
        else:
            raise RuntimeError('Missing-snapshot cache reload not verified')
        local.call(PRON, token=j, body=payload[PRON], expected=503, reason='unconfirmed')
        local.call(CAT, token=j, body=payload[CAT], expected=503, reason='unavailable')
        require(digest_rows(local, TABLES) == stable, 'Missing snapshot changed paid-route state')
    finally:
        local.pg("ALTER FUNCTION public.kg_chart_u3_my_access_snapshot_z3_held() RENAME TO kg_chart_u3_my_access_snapshot; NOTIFY pgrst, 'reload schema';")
    print('OL3A3_Z3_MISSING_SNAPSHOT_PASS: both routes fail closed without fallback', flush=True)
    require(local.fence_counts() == local.fence_baseline, 'Unexpected blocked outbound Edge traffic')
    print('OL3A3_Z3_ACCEPTANCE_PASS: real local Edge/Auth/PostgREST, no provider dispatch, quota and data preserved', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--catalyst', required=True, type=Path)
    parser.add_argument('--check-source', action='store_true')
    args = parser.parse_args()
    sources, sql = check_scope(args.catalyst.resolve())
    if args.check_source:
        return
    require(os.environ.get('GITHUB_ACTIONS') == 'true'
            and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted',
            'Run only on a disposable GitHub-hosted runner')
    with tempfile.TemporaryDirectory(prefix='kg-ol3a3-z3-') as tmp:
        local = EdgeLocal(Path(tmp), sources)
        try:
            local.start()
            local.check_edge_config()
            # The two health GETs are non-paid and do not touch data. Allow
            # public npm dependencies to warm before denying Edge egress.
            for slug in SLUGS:
                response = local.call(slug, method='GET')
                require(response.get('ok') is True and response.get('configured') is True,
                        'Reviewed local Edge health route unavailable')
                local.call(slug, method='OPTIONS')
            local.install_fence()
            ids = local.provision()
            local.pg((ROOT / 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql').read_text())
            local.smoke(ids)
            seed_local(local, sql)
            accept(local, ids)
        except Exception:
            local.boot_diagnostics()
            raise
        finally:
            # Destroying the verified Edge container also destroys its own
            # network namespace and firewall rules. Never touch host rules.
            local.cleanup()


if __name__ == '__main__':
    main()
