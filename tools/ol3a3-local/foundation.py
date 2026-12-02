#!/usr/bin/env python3
"""OL-3A3-Z1: disposable, local-only Supabase foundation, no hosted credentials.

Run on a dedicated Linux/WSL Docker host with the reviewed Supabase CLI.
Never links a project, pulls a database, deploys a function, or activates access.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import tempfile
import time
import tomllib
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[2]
BASE = 'e922621cf599a337cd66ba6e894caa942272e85f'
CLI_VERSION = '2.76.8'
BUNDLE_SHA = 'd185d63b1970ebcd223241faab34544db95f355f61d9bd6b54e9b1b7571b850c'
SOURCE1 = 'tools/tests/ol1a-production-shape.sql'
SOURCE2 = 'tools/tests/ol1b-production-shape.sql'
API = 'http://127.0.0.1:54321'
SOCKET = Path('/var/run/docker.sock')
UUID_PATTERN = r'10000000-0000-0000-0000-\d{12}'
EXPECTED_EMAILS = (
    'admin', 'japanese', 'burmese', 'reviewer', 'unconfirmed', 'outsider',
    'registry', 'unconfirmed-admin', 'race',
)
INACTIVE_LEGACY = {
    'contract': 1, 'mode': 'legacy', 'revision': 0, 'server_enforced': False,
    'languages': None, 'topics': None, 'features': None,
}


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def pinned(path):
    data = (ROOT / path).read_bytes()
    expected = subprocess.check_output(['git', 'show', f'{BASE}:{path}'], cwd=ROOT)
    require(data == expected, f'Reviewed source drift: {path}')
    return data.decode('utf-8')


def once(text, pattern, replacement):
    result, count = re.subn(pattern, replacement, text, flags=re.S)
    require(count == 1, 'Exact fixture adaptation boundary changed')
    return result


def fixture_source():
    first, second = pinned(SOURCE1), pinned(SOURCE2)
    # Remove only the disposable plain-Postgres guard and Auth/role stand-ins.
    # The actual local Supabase services own these objects.
    first = once(
        first,
        r"(?m)^DO \$\$ BEGIN IF current_database\(\)<>'kg_ol1a_fixture' THEN\n.*?^GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;\n",
        '')
    first = once(first, r"(?m)^CREATE OR REPLACE FUNCTION auth\.uid\(\)\n.*?^\$function\$;\n", '')
    seed_pattern = r"(?m)^INSERT INTO auth\.users\(id,email,email_confirmed_at\) VALUES\n(.*?);\n"
    match = re.search(seed_pattern, first, flags=re.S)
    require(match is not None, 'Missing original fictional identity seed')
    rows = re.findall(r"\('("+UUID_PATTERN+r")','([^']+)',(now\(\)|NULL)\)", match.group(1))
    expected = [(f'10000000-0000-0000-0000-{i:012d}', f'{name}@example.invalid',
                 'NULL' if name.startswith('unconfirmed') else 'now()')
                for i, name in enumerate(EXPECTED_EMAILS, 1)]
    require(rows == expected, 'Unexpected fictional identity inventory')
    first = once(first, seed_pattern, '')
    second = once(second, r"(?m)^DO \$\$ BEGIN\n  IF current_database\(\) <> 'kg_ol1a_fixture'\n.*?^END \$\$;\n", '')
    second = once(second, r"(?m)^CREATE FUNCTION auth\.jwt\(\) RETURNS jsonb.*?^\$function\$;\n", '')
    source = first + '\n' + second
    require(not re.search(r'(?im)^\s*(CREATE|ALTER|DROP)\s+(?:OR REPLACE\s+)?(?:SCHEMA auth\b|FUNCTION auth\.|TABLE auth\.users\b|ROLE\b)', source),
            'Auth stand-in unexpectedly retained')
    require('INSERT INTO auth.users' not in source, 'Direct Auth seed unexpectedly retained')
    return source, rows


def adapted_fixture(source, rows, ids):
    require(set(ids) == {old for old, _, _ in rows}, 'Identity map incomplete')
    require(len(set(ids.values())) == len(rows), 'Duplicate actual Auth identity')
    for value in ids.values():
        require(str(uuid.UUID(value)) == value, 'Noncanonical actual Auth identity')
    result = re.sub(UUID_PATTERN, lambda m: ids[m.group()], source)
    require(not re.search(UUID_PATTERN, result), 'Untranslated fictional UID')
    return ('-- OL3A3-Z1 local fixture only; real Auth identities remapped.\n'
            'SET search_path = public, pg_catalog;\n' + result)


def review_bundle():
    data = subprocess.check_output(['python3', str(ROOT / 'tools/build-ol3a2c-review.py'), '--bundle'], cwd=ROOT)
    require(hashlib.sha256(data).hexdigest() == BUNDLE_SHA, 'Reviewed inactive bundle drift')
    return data.decode('utf-8')


def source_check():
    source, rows = fixture_source()
    mapping = {old: str(uuid.UUID(int=i+100)) for i, (old, _, _) in enumerate(rows)}
    fixture = adapted_fixture(source, rows, mapping)
    require('CREATE TABLE public.kg_chart_users' in fixture, 'Source shape lost')
    require('CREATE TABLE public."kg_chart_quiz_sessions"' in fixture, 'Historical fixture lost')
    require('REFERENCES auth.users(id)' in fixture, 'Actual Auth foreign keys lost')
    require(mapping[rows[1][0]] in fixture, 'History remapping absent')
    require('CREATE FUNCTION auth.jwt()' not in fixture and 'CREATE OR REPLACE FUNCTION auth.uid()' not in fixture,
            'Stub Auth functions retained')
    review_bundle()
    print('OL3A3_Z1_SOURCE_PASS: pinned fictional fixtures, native Auth retained, exact inactive bundle')


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError('Local HTTP redirect refused')


class Local:
    def __init__(self, work):
        self.work = work
        self.project = 'kg-ol3z1-' + secrets.token_hex(6)
        self.network = self.project + '-net'
        self.db = 'supabase_db_' + self.project
        self.home = work / 'home'
        self.home.mkdir()
        # No inherited cloud access token, provider secrets, project links,
        # proxy config or Docker remote context. Local UNIX socket only.
        self.env = {
            'PATH': os.environ['PATH'], 'HOME': str(self.home),
            'DOCKER_HOST': 'unix:///var/run/docker.sock', 'LANG': 'C.UTF-8', 'CI': 'true',
        }
        self.http = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        self.network_created = False
        self.initialized = False
        self.secret = None
        self.anon = None
        self.password = secrets.token_urlsafe(24)

    def run(self, *args, data=None, timeout=60, check=True):
        p = subprocess.run(args, cwd=self.work, env=self.env, input=data, text=True,
                           capture_output=True, timeout=timeout)
        if check and p.returncode:
            # Avoid dumping local credentials, tokens, or complete command payloads.
            err = re.sub(r'eyJ[A-Za-z0-9._-]+|sb_(?:secret|publishable)_[A-Za-z0-9_-]+',
                         '[redacted]', p.stderr[-2500:])
            raise RuntimeError(f'{args[0]} {args[1] if len(args)>1 else ""} failed ({p.returncode}): {err}')
        return p

    def docker(self, *args, **kwargs):
        return self.run('docker', *args, **kwargs)

    def cli(self, *args, **kwargs):
        return self.run('supabase', *args, **kwargs)

    def verify_container(self):
        d = json.loads(self.docker('inspect', self.db).stdout)
        require(len(d) == 1 and d[0]['Name'] == '/' + self.db and d[0]['State']['Running'],
                'Local database container identity mismatch')
        require(set(d[0]['NetworkSettings']['Networks']) == {self.network},
                'Local database is not exclusively on the disposable network')

    def pg(self, sql):
        self.verify_container()
        return self.docker('exec', '-i', self.db, 'psql', '-X', '-qAt',
                           '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1',
                           data=sql, timeout=150).stdout.strip()

    def request(self, method, path, *, key, bearer=None, body=None):
        require(path.startswith('/') and not path.startswith('//') and '://' not in path,
                'Only local relative paths accepted')
        headers = {'apikey': key, 'Authorization': 'Bearer ' + (bearer or key),
                   'Accept': 'application/json'}
        data = None
        if body is not None:
            headers['Content-Type'] = 'application/json'
            data = json.dumps(body).encode()
        req = urllib.request.Request(API + path, data=data, headers=headers, method=method)
        try:
            response = self.http.open(req, timeout=20)
        except urllib.error.HTTPError as e:
            response = e
        with response as res:
            raw = res.read(1024 * 1024 + 1)
            require(len(raw) <= 1024 * 1024, 'Unexpected local response size')
            try:
                obj = json.loads(raw) if raw else None
            except (UnicodeError, ValueError):
                obj = None
            return res.status, obj

    def start(self):
        require(SOCKET.is_socket(), 'Linux/WSL local Docker socket required; remote Docker forbidden')
        require(self.cli('--version').stdout.strip() == CLI_VERSION, 'Unreviewed Supabase CLI version')
        self.docker('info', '--format', '{{.ServerVersion}}')
        self.cli('init')
        self.initialized = True
        conf = self.work / 'supabase/config.toml'
        config = conf.read_text()
        config = once(config, r'(?m)^project_id = "[^"]+"$', f'project_id = "{self.project}"')
        config = once(config, r'(?m)^(\[analytics\]\nenabled = )true$', r'\g<1>false')
        config = once(config, r'(?m)^(# If enabled, users need to confirm their email address before signing in\.\nenable_confirmations = )false
        conf.write_text(config)
        c = tomllib.loads(config)
        require(c['project_id'] == self.project and c['db']['major_version'] == 17 and
                c['api']['port'] == 54321 and c['db']['port'] == 54322 and c['auth']['enabled']
                and c['auth']['email']['enable_confirmations'] and not c['auth']['sms']['enable_confirmations']
                and not c['analytics']['enabled']
                and c['edge_runtime']['enabled'] and set(c['api']['schemas']) == {'public', 'graphql_public'},
                'Local configuration mismatch')
        require(not (self.work / 'supabase/.temp/project-ref').exists(), 'Linked project forbidden')
        self.docker('network', 'create', '--driver', 'bridge', '--opt',
                    'com.docker.network.bridge.host_binding_ipv4=127.0.0.1', self.network)
        self.network_created = True
        self.cli('start', '--network-id', self.network, timeout=540)
        # Validate actual service bindings before using any key or SQL.
        network = json.loads(self.docker('network', 'inspect', self.network).stdout)[0]
        require(network['Options'].get('com.docker.network.bridge.host_binding_ipv4') == '127.0.0.1',
                'Loopback network binding missing')
        names = [x['Name'] for x in network['Containers'].values()]
        require(self.db in names and 'supabase_kong_' + self.project in names
                and 'supabase_auth_' + self.project in names and 'supabase_rest_' + self.project in names,
                'Required real local services absent')
        require(all(n.startswith('supabase_') and n.endswith('_'+self.project) for n in names),
                'Unexpected container on isolated network')
        for name in names:
            item = json.loads(self.docker('inspect', name).stdout)[0]
            for binds in item['NetworkSettings']['Ports'].values():
                for binding in binds or []:
                    require(binding['HostIp'] in ('127.0.0.1', '::1'),
                            'A local service port is not loopback bound')
        status = json.loads(self.cli('status', '--network-id', self.network, '-o', 'json').stdout)
        require(status.get('API_URL') in (API, 'http://localhost:54321'), 'Nonlocal API URL refused')
        # Legacy JWT keys intentionally match the existing app contract.
        self.anon, self.secret = status.get('ANON_KEY'), status.get('SERVICE_ROLE_KEY')
        require(isinstance(self.anon, str) and self.anon.startswith('eyJ') and
                isinstance(self.secret, str) and self.secret.startswith('eyJ') and self.anon != self.secret,
                'Local legacy API keys unavailable')
        require(self.pg("""SELECT current_database()='postgres' AND
              current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND
              to_regclass('auth.users') IS NOT NULL AND to_regprocedure('auth.uid()') IS NOT NULL
              AND to_regprocedure('auth.jwt()') IS NOT NULL
              AND to_regclass('public.kg_chart_users') IS NULL
              AND NOT EXISTS(SELECT 1 FROM auth.users);""") == 't',
                'Database is not a fresh native Supabase PG17 instance')
        print('OL3A3_Z1_STACK_PASS: native local Auth, PostgREST, gateway, loopback-only network')

    def auth_hash(self):
        return self.pg("SELECT md5(pg_get_functiondef('auth.uid()'::regprocedure)||pg_get_functiondef('auth.jwt()'::regprocedure));")

    def provision(self):
        source, rows = fixture_source()
        original_auth = self.auth_hash()
        ids = {}
        for old, email, confirmed in rows:
            status, obj = self.request('POST', '/auth/v1/admin/users', key=self.secret,
                body={'email': email, 'password': self.password, 'email_confirm': confirmed != 'NULL'})
            require(status in (200, 201) and isinstance(obj, dict) and obj.get('email') == email,
                    f'Local Auth admin create failed for fictional identity: HTTP {status}')
            ids[old] = obj.get('id')
        require(self.pg("SELECT count(*)=9 AND count(email_confirmed_at)=7 FROM auth.users;") == 't',
                'Actual Auth confirmation state differs from fixture')
        self.pg(adapted_fixture(source, rows, ids))
        metadata = subprocess.check_output(['python3', str(ROOT / 'tools/build-ol3a-review.py'), '--preflight'], cwd=ROOT, text=True)
        report = json.loads(self.pg(metadata))
        require(report['source_tables'] == 21 and report['source_functions'] == 14 and
                report['source_policies'] == 64 and report['source_triggers'] == 8 and
                all(report[k] == [] for k in ('table_mismatches', 'function_mismatches',
                                             'extra_kg_relations', 'extra_kg_functions', 'candidate_schemas')),
                'Local source catalog differs from the reviewed KG fixture')
        self.pg(review_bundle())
        require(self.auth_hash() == original_auth, 'Native Auth UID/JWT functions changed')
        require(self.pg("""SELECT EXISTS(SELECT 1 FROM pg_constraint
          WHERE conrelid='public.kg_chart_access_profiles'::regclass AND conname='kg_ol1a_legacy_only'
          AND convalidated AND pg_get_constraintdef(oid)='CHECK ((mode = ''legacy''::text))')
          AND NOT EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners)
          AND NOT EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context);""") == 't',
                'Inactive candidate boundary lost')
        print('OL3A3_Z1_BUNDLE_PASS: 21/21 source tables, 14/14 functions, 64 policies, 8 triggers; native Auth preserved; inactive')
        self.pg("NOTIFY pgrst, 'reload schema';")
        return {email: ids[old] for old, email, _ in rows}

    def login(self, email, uid):
        code, data = self.request('POST', '/auth/v1/token?grant_type=password', key=self.anon,
                                  body={'email': email, 'password': self.password})
        require(code == 200 and isinstance(data, dict) and data.get('user', {}).get('id') == uid,
                f'Actual local Auth login failed: HTTP {code}')
        token = data.get('access_token')
        require(isinstance(token, str) and token.count('.') == 2, 'Actual Auth access token absent')
        code, user = self.request('GET', '/auth/v1/user', key=self.anon, bearer=token)
        require(code == 200 and user.get('id') == uid and user.get('email') == email,
                'Actual Auth getUser mismatch')
        return token

    def smoke(self, ids):
        email = 'japanese@example.invalid'
        token = self.login(email, ids[email])
        path = '/rest/v1/rpc/kg_chart_u3_my_access_snapshot'
        # Wait only for local PostgREST schema-cache reload, not permission errors.
        for _ in range(30):
            code, obj = self.request('POST', path, key=self.anon, bearer=token, body={})
            if code == 200:
                break
            if not (isinstance(obj, dict) and obj.get('code') == 'PGRST202'):
                raise RuntimeError(f'Local legacy snapshot unexpected HTTP {code}, code={obj.get("code") if isinstance(obj,dict) else None}')
            time.sleep(1)
        require(code == 200 and obj == INACTIVE_LEGACY, 'Actual legacy snapshot mismatch')
        outsider = 'outsider@example.invalid'
        outsider_token = self.login(outsider, ids[outsider])
        code, obj = self.request('POST', path, key=self.anon, bearer=outsider_token, body={})
        require(code == 403 and isinstance(obj, dict) and obj.get('code') == '42501',
                f'Actual local outsider was not denied as expected: HTTP {code}')
        require(self.pg("SELECT count(*) FROM kg_chart_ol1b_private.learners;") == '0', 'Managed identity unexpectedly created')
        print('OL3A3_Z1_HTTP_SMOKE_PASS: actual local Auth sign-in/getUser, legacy snapshot, outsider denial')

    def cleanup(self):
        if self.initialized and self.network_created:
            result = self.cli('stop', '--no-backup', '--network-id', self.network,
                              timeout=120, check=False)
            require(result.returncode == 0, 'Local stack stop failed; inspect this disposable project only')
            self.docker('network', 'rm', self.network, check=False)
            containers = self.docker('ps', '-a', '--format', '{{.Names}}').stdout.splitlines()
            volumes = self.docker('volume', 'ls', '--format', '{{.Name}}').stdout.splitlines()
            require(not any(n.endswith('_' + self.project) for n in containers + volumes),
                    'Disposable local containers/volumes remain')
            require(self.docker('network', 'inspect', self.network, check=False).returncode != 0,
                    'Disposable local network remains')
            print('OL3A3_Z1_CLEANUP_PASS: isolated stack and data removed')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--check-source', action='store_true')
    mode.add_argument('--run-local', action='store_true')
    args = parser.parse_args()
    source_check()
    if args.check_source:
        return
    # New unlinked directory; never use the repository's supabase directory.
    with tempfile.TemporaryDirectory(prefix='kg-ol3a3-z1-') as temp:
        local = Local(Path(temp))
        try:
            local.start()
            local.smoke(local.provision())
        finally:
            local.cleanup()


if __name__ == '__main__':
    main()
, r'\g<1>true')
        conf.write_text(config)
        c = tomllib.loads(config)
        require(c['project_id'] == self.project and c['db']['major_version'] == 17 and
                c['api']['port'] == 54321 and c['db']['port'] == 54322 and c['auth']['enabled']
                and c['auth']['email']['enable_confirmations'] and not c['analytics']['enabled']
                and c['edge_runtime']['enabled'] and set(c['api']['schemas']) == {'public', 'graphql_public'},
                'Local configuration mismatch')
        require(not (self.work / 'supabase/.temp/project-ref').exists(), 'Linked project forbidden')
        self.docker('network', 'create', '--driver', 'bridge', '--opt',
                    'com.docker.network.bridge.host_binding_ipv4=127.0.0.1', self.network)
        self.network_created = True
        self.cli('start', '--network-id', self.network, timeout=540)
        # Validate actual service bindings before using any key or SQL.
        network = json.loads(self.docker('network', 'inspect', self.network).stdout)[0]
        require(network['Options'].get('com.docker.network.bridge.host_binding_ipv4') == '127.0.0.1',
                'Loopback network binding missing')
        names = [x['Name'] for x in network['Containers'].values()]
        require(self.db in names and 'supabase_kong_' + self.project in names
                and 'supabase_auth_' + self.project in names and 'supabase_rest_' + self.project in names,
                'Required real local services absent')
        require(all(n.startswith('supabase_') and n.endswith('_'+self.project) for n in names),
                'Unexpected container on isolated network')
        for name in names:
            item = json.loads(self.docker('inspect', name).stdout)[0]
            for binds in item['NetworkSettings']['Ports'].values():
                for binding in binds or []:
                    require(binding['HostIp'] in ('127.0.0.1', '::1'),
                            'A local service port is not loopback bound')
        status = json.loads(self.cli('status', '--network-id', self.network, '-o', 'json').stdout)
        require(status.get('API_URL') in (API, 'http://localhost:54321'), 'Nonlocal API URL refused')
        # Legacy JWT keys intentionally match the existing app contract.
        self.anon, self.secret = status.get('ANON_KEY'), status.get('SERVICE_ROLE_KEY')
        require(isinstance(self.anon, str) and self.anon.startswith('eyJ') and
                isinstance(self.secret, str) and self.secret.startswith('eyJ') and self.anon != self.secret,
                'Local legacy API keys unavailable')
        require(self.pg("""SELECT current_database()='postgres' AND
              current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND
              to_regclass('auth.users') IS NOT NULL AND to_regprocedure('auth.uid()') IS NOT NULL
              AND to_regprocedure('auth.jwt()') IS NOT NULL
              AND to_regclass('public.kg_chart_users') IS NULL
              AND NOT EXISTS(SELECT 1 FROM auth.users);""") == 't',
                'Database is not a fresh native Supabase PG17 instance')
        print('OL3A3_Z1_STACK_PASS: native local Auth, PostgREST, gateway, loopback-only network')

    def auth_hash(self):
        return self.pg("SELECT md5(pg_get_functiondef('auth.uid()'::regprocedure)||pg_get_functiondef('auth.jwt()'::regprocedure));")

    def provision(self):
        source, rows = fixture_source()
        original_auth = self.auth_hash()
        ids = {}
        for old, email, confirmed in rows:
            status, obj = self.request('POST', '/auth/v1/admin/users', key=self.secret,
                body={'email': email, 'password': self.password, 'email_confirm': confirmed != 'NULL'})
            require(status in (200, 201) and isinstance(obj, dict) and obj.get('email') == email,
                    f'Local Auth admin create failed for fictional identity: HTTP {status}')
            ids[old] = obj.get('id')
        require(self.pg("SELECT count(*)=9 AND count(email_confirmed_at)=7 FROM auth.users;") == 't',
                'Actual Auth confirmation state differs from fixture')
        self.pg(adapted_fixture(source, rows, ids))
        metadata = subprocess.check_output(['python3', str(ROOT / 'tools/build-ol3a-review.py'), '--preflight'], cwd=ROOT, text=True)
        report = json.loads(self.pg(metadata))
        require(report['source_tables'] == 21 and report['source_functions'] == 14 and
                report['source_policies'] == 64 and report['source_triggers'] == 8 and
                all(report[k] == [] for k in ('table_mismatches', 'function_mismatches',
                                             'extra_kg_relations', 'extra_kg_functions', 'candidate_schemas')),
                'Local source catalog differs from the reviewed KG fixture')
        self.pg(review_bundle())
        require(self.auth_hash() == original_auth, 'Native Auth UID/JWT functions changed')
        require(self.pg("""SELECT EXISTS(SELECT 1 FROM pg_constraint
          WHERE conrelid='public.kg_chart_access_profiles'::regclass AND conname='kg_ol1a_legacy_only'
          AND convalidated AND pg_get_constraintdef(oid)='CHECK ((mode = ''legacy''::text))')
          AND NOT EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners)
          AND NOT EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context);""") == 't',
                'Inactive candidate boundary lost')
        print('OL3A3_Z1_BUNDLE_PASS: 21/21 source tables, 14/14 functions, 64 policies, 8 triggers; native Auth preserved; inactive')
        self.pg("NOTIFY pgrst, 'reload schema';")
        return {email: ids[old] for old, email, _ in rows}

    def login(self, email, uid):
        code, data = self.request('POST', '/auth/v1/token?grant_type=password', key=self.anon,
                                  body={'email': email, 'password': self.password})
        require(code == 200 and isinstance(data, dict) and data.get('user', {}).get('id') == uid,
                f'Actual local Auth login failed: HTTP {code}')
        token = data.get('access_token')
        require(isinstance(token, str) and token.count('.') == 2, 'Actual Auth access token absent')
        code, user = self.request('GET', '/auth/v1/user', key=self.anon, bearer=token)
        require(code == 200 and user.get('id') == uid and user.get('email') == email,
                'Actual Auth getUser mismatch')
        return token

    def smoke(self, ids):
        email = 'japanese@example.invalid'
        token = self.login(email, ids[email])
        path = '/rest/v1/rpc/kg_chart_u3_my_access_snapshot'
        # Wait only for local PostgREST schema-cache reload, not permission errors.
        for _ in range(30):
            code, obj = self.request('POST', path, key=self.anon, bearer=token, body={})
            if code == 200:
                break
            if not (isinstance(obj, dict) and obj.get('code') == 'PGRST202'):
                raise RuntimeError(f'Local legacy snapshot unexpected HTTP {code}, code={obj.get("code") if isinstance(obj,dict) else None}')
            time.sleep(1)
        require(code == 200 and obj == INACTIVE_LEGACY, 'Actual legacy snapshot mismatch')
        outsider = 'outsider@example.invalid'
        outsider_token = self.login(outsider, ids[outsider])
        code, obj = self.request('POST', path, key=self.anon, bearer=outsider_token, body={})
        require(code == 403 and isinstance(obj, dict) and obj.get('code') == '42501',
                f'Actual local outsider was not denied as expected: HTTP {code}')
        require(self.pg("SELECT count(*) FROM kg_chart_ol1b_private.learners;") == '0', 'Managed identity unexpectedly created')
        print('OL3A3_Z1_HTTP_SMOKE_PASS: actual local Auth sign-in/getUser, legacy snapshot, outsider denial')

    def cleanup(self):
        if self.initialized and self.network_created:
            result = self.cli('stop', '--no-backup', '--network-id', self.network,
                              timeout=120, check=False)
            require(result.returncode == 0, 'Local stack stop failed; inspect this disposable project only')
            self.docker('network', 'rm', self.network, check=False)
            containers = self.docker('ps', '-a', '--format', '{{.Names}}').stdout.splitlines()
            volumes = self.docker('volume', 'ls', '--format', '{{.Name}}').stdout.splitlines()
            require(not any(n.endswith('_' + self.project) for n in containers + volumes),
                    'Disposable local containers/volumes remain')
            require(self.docker('network', 'inspect', self.network, check=False).returncode != 0,
                    'Disposable local network remains')
            print('OL3A3_Z1_CLEANUP_PASS: isolated stack and data removed')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--check-source', action='store_true')
    mode.add_argument('--run-local', action='store_true')
    args = parser.parse_args()
    source_check()
    if args.check_source:
        return
    # New unlinked directory; never use the repository's supabase directory.
    with tempfile.TemporaryDirectory(prefix='kg-ol3a3-z1-') as temp:
        local = Local(Path(temp))
        try:
            local.start()
            local.smoke(local.provision())
        finally:
            local.cleanup()


if __name__ == '__main__':
    main()
