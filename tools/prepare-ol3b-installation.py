#!/usr/bin/env python3
"""Prepare the exact OL-3B candidate and a private live catalog receipt. Never installs."""
import argparse
import getpass
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PROJECT = 'ulgrfumbwjovbjzjiems'
HOST = 'aws-1-ap-south-1.pooler.supabase.com'
BUNDLE_HASH = '455c2a370c06d185cb0fbd26b6c2981531b7b90da44fb13343ef1e890904f9bb'
REVIEW_MANIFEST = 'docs/OL-3B-REVIEW-MANIFEST.json'
CAPTURE = ROOT / 'tools/tests/ol3b-private-capture.sql'

def require(ok, message):
    if not ok:
        raise ValueError(message)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def artifacts():
    manifest = json.loads((ROOT / REVIEW_MANIFEST).read_text())
    inactive = manifest['inactive_sql']
    require(inactive['expected_sha256'] == BUNDLE_HASH, 'Manifest digest drift')
    items = inactive['sql_inputs'] + inactive['builders']
    require(len(items) == 15 and len({x['path'] for x in items}) == 15, 'Unexpected source manifest')
    for x in items:
        actual = subprocess.check_output(['git','hash-object','--no-filters',x['path']], cwd=ROOT, text=True).strip()
        require(actual == x['git_blob'], 'Reviewed source drift: ' + x['path'])
    bundle = subprocess.check_output([sys.executable, str(ROOT / inactive['generator']), '--bundle'], cwd=ROOT)
    require(digest(bundle) == BUNDLE_HASH and len(bundle) == 387497, 'Exact candidate bytes mismatch')
    lines = bundle.splitlines()
    require(lines.count(b'BEGIN;') == lines.count(b'COMMIT;') == 1 and lines[-1] == b'COMMIT;', 'Transaction boundary drift')
    require(b'DROP CONSTRAINT kg_ol1a_legacy_only' not in bundle, 'Activation forbidden')
    preflight = subprocess.check_output([sys.executable,str(ROOT / manifest['preflight']['generator']),'--preflight'],cwd=ROOT)
    require(preflight.startswith(b'-- OL-3A1 metadata-only preflight.'), 'Unexpected preflight output')
    return bundle, preflight

def validate_capture(wrapped, *, fixture=False):
    raw = wrapped['baseline'].encode('utf-8')
    require(digest(raw) == wrapped['sha256'], 'Metadata transfer digest mismatch')
    b = json.loads(raw)
    require(b['executor'] == 'postgres' and str(b['server_version']).startswith('17.'), 'Unexpected executor/server')
    require(len(b['relations']) == 23 and sum(r['kind']=='r' for r in b['relations']) == 21, 'Relation scope mismatch')
    require(len(b['affected_functions']) == 8 and len(b['original_function_hashes']) == 14, 'Routine scope mismatch')
    require(len(b['policies']) == 64 and len(b['triggers']) == 9, 'Policy/trigger scope mismatch')
    require(all(r['owner']=='postgres' and r['acl'] is not None for r in b['relations'] + b['affected_functions']), 'Unexpected owner or ACL')
    require(all(r['rls'] and not r['force_rls'] for r in b['relations'] if r['kind']=='r'), 'RLS drift')
    require(not b['column_acls'] and not b['role_memberships'] and not b['acl_anomalies'], 'Privilege drift')
    require(b['external_inbound_fk_count'] == 0, 'External FK into KG tables')
    auth = [t for t in b['triggers'] if t['ns']=='auth' and t['name']=='users']
    require(len(auth)==1 and auth[0]['tgname']=='on_auth_user_created' and auth[0]['tgenabled']=='O', 'Auth trigger drift')
    if not fixture:
        require(b['database']=='postgres', 'Unexpected database')
        require([(d['ns'],d['name'],d['args']) for d in b['external_function_dependencies']] ==
                [('public','catalyst_reserve_generation','uuid')], 'Shared function dependency drift')
    return raw, b

def validate_preflight(p):
    require(p.get('core_shape_matches') is True and p.get('reviewed_hosted_fingerprints_match') is True, 'Official preflight did not pass')
    require(p.get('executor_auth_select') is True and p.get('executor_auth_trigger') is True and
            p.get('executor_public_create') is True, 'Execution authority mismatch')
    require(p.get('kg_publication_count') == 0 and p.get('all_table_publication_count') == 0, 'Realtime surface drift')
    require(p.get('external_view_references') == [], 'External view dependency drift')
    deps = p.get('external_function_references')
    require(isinstance(deps,list) and len(deps)==1 and deps[0]['schema']=='public' and
            deps[0]['name']=='catalyst_reserve_generation' and deps[0]['args']=='uuid' and
            deps[0]['service_execute'] is True and deps[0]['authenticated_execute'] is False,
            'Catalyst dependency drift')
    auth = p.get('auth_user_triggers')
    require(isinstance(auth,list) and len(auth)==1 and auth[0]['tgname']=='on_auth_user_created' and
            auth[0]['tgenabled']=='O' and auth[0]['function_schema']=='public' and
            auth[0]['function_name']=='handle_new_user' and auth[0]['prosecdef'] is True,'Auth signup drift')

def private_write(directory, name, data):
    path = directory / name
    with path.open('xb') as f:
        f.write(data)
    require(path.read_bytes()==data, 'Private receipt write mismatch')
    return path

def prepare(backup, bundle, preflight):
    require(sys.stdin.isatty() and sys.stderr.isatty(), 'Interactive owner terminal required')
    require(shutil.which('psql'), 'Existing local psql client required; no automatic installation')
    root = (Path.home() / 'private-recovery' / 'Technical').resolve()
    backup = backup.expanduser().resolve()
    require(backup.is_relative_to(root) and backup.is_dir(), 'Use the existing private Technical recovery directory')
    for name in ('Technical.dump','archive-list.txt','SHA256SUMS','supabase-ca.crt'):
        require((backup/name).is_file() and (backup/name).stat().st_size>0, 'Required retained recovery file unavailable: '+name)
    print('Target: Technical / '+PROJECT)
    print('Use the Session pooler host in the Technical Connect panel. No connection string or password in chat.')
    require(input('Session pooler hostname: ').strip()==HOST,'Unexpected pooler hostname')
    require(input('Type CAPTURE TECHNICAL READ ONLY: ').strip()=='CAPTURE TECHNICAL READ ONLY','Not authorized')
    password=getpass.getpass('Database password (local only): ')
    require(bool(password),'Missing password')
    os.umask(0o077)
    directory=Path(tempfile.mkdtemp(prefix='ol3b-install-prep-',dir=backup))
    env={k:v for k,v in os.environ.items() if not k.startswith('PG')}
    env.update(PGHOST=HOST,PGPORT='5432',PGDATABASE='postgres',PGUSER='postgres.'+PROJECT,
               PGSSLMODE='verify-full',PGSSLROOTCERT=str(backup/'supabase-ca.crt'),PGCONNECT_TIMEOUT='10',PGPASSWORD=password)
    command=['psql','-X','-qAt','--no-password','--set=ON_ERROR_STOP=1']
    query=(b'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL statement_timeout=\'120s\';\n'
           +preflight+b'\n'+CAPTURE.read_bytes()+b'\nCOMMIT;\n')
    try:
        r=subprocess.run(command,input=query,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,timeout=180)
    finally:
        env.pop('PGPASSWORD',None)
        del password
    private_write(directory,'capture-stderr.txt',r.stderr)
    require(r.returncode==0,'Read-only capture failed; inspect private log locally; do not install')
    rows=[json.loads(line) for line in r.stdout.splitlines() if line.strip()]
    require(len(rows)==2,'Unexpected psql output boundary')
    p,wrapped=rows
    validate_preflight(p)
    raw,b=validate_capture(wrapped)
    private_write(directory,'baseline.json',raw)
    private_write(directory,'baseline.sha256',(wrapped['sha256']+'  baseline.json\n').encode())
    private_write(directory,'official-preflight.json',(json.dumps(p,sort_keys=True,indent=2)+'\n').encode())
    private_write(directory,'official-preflight.sql',preflight)
    private_write(directory,'inactive-candidate.sql',bundle)
    private_write(directory,'inactive-candidate.sha256',(BUNDLE_HASH+'  inactive-candidate.sql\n').encode())
    print('OL3B_PRIVATE_BASELINE_PASS')
    print('PRIVATE_PREPARATION_DIRECTORY='+str(directory))
    print('READ_ONLY_PREPARATION_COMPLETE; NO INSTALLATION EXECUTED')
    print('Gateway exposure/hosted behavior remain unverified; follow the separately approved installation runbook.')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--check-source',action='store_true')
    mode.add_argument('--capture',type=Path,metavar='EXISTING_PRIVATE_BACKUP_DIR')
    a=parser.parse_args()
    try:
        bundle,preflight=artifacts()
        print('OL3B_SOURCE_PASS')
        if a.capture is not None:
            prepare(a.capture,bundle,preflight)
    except (ValueError,KeyError,OSError,subprocess.SubprocessError) as exc:
        # Local diagnostic only; never print DB output, passwords or SQL bodies.
        print('OL3B_PREPARATION_STOP: '+(str(exc) if isinstance(exc,ValueError) and not isinstance(exc,json.JSONDecodeError) else type(exc).__name__),file=sys.stderr)
        return 1
    return 0

if __name__=='__main__':
    sys.exit(main())
