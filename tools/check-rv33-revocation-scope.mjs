// RV3-3 exact-base fixture scope; preserve every previous test and source.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const BASE="87376f49323818eb72d26055b75a3e76d92df806";
const ROOT=new URL('..',import.meta.url);
const workflows=[".github/workflows/kg-u3d1-offline-policy.yml",".github/workflows/kg-u3d2a-scoped-pack.yml",".github/workflows/kg-u3d2b1-private-media-stage.yml",".github/workflows/kg-u3d2b2-private-playback.yml",".github/workflows/kg-u3d3a-outbox-hold.yml",".github/workflows/kg-u3d3b-restricted-bundles.yml",".github/workflows/kg-u3d3c-restricted-sync.yml",".github/workflows/kg-u4a-device-acceptance.yml"];
const backend=".github/workflows/kg-u4b2-backend.yml", dispatcher="tools/check-f1-review-scope.mjs";
const additions=["tools/check-rv33-revocation-scope.mjs","tools/tests/u4b2-rv33-revocation.sql","tools/tests/u4b2-rv33-revocation.py","docs/U4B2B3D-RV3-3-REVOCATION.md"];
const expected=[...workflows,backend,dispatcher,...additions].sort();
function replaceOne(s,from,to){
  assert.equal(s.split(from).length,2,'Expected exactly one reviewed seam: '+from);
  return s.replace(from,()=>to);
}
function checkPaths(paths){
  assert.deepEqual([...paths].sort(),expected,'Only RV3-3 fixture and exact historical CI compatibility are allowed');
}
const workflowSeam="            node tools/check-rv32-admin-lifecycle-scope.mjs \"$BASE\"\n          else";
const workflowReplacement="            node tools/check-rv32-admin-lifecycle-scope.mjs \"$BASE\"\n          elif [ \"$BASE\" = \"87376f49323818eb72d26055b75a3e76d92df806\" ]; then\n            node tools/check-rv33-revocation-scope.mjs \"$BASE\"\n          else";
const dispSeam="  if(base==='f970d258e6e3f7a6e5df24e83f5197db0b305db2'){";
const dispReplacement="  if(base==='87376f49323818eb72d26055b75a3e76d92df806'){\n    assert.equal(before,after,'RV3-3 must preserve the entire merged learner source');\n  } else if(base==='f970d258e6e3f7a6e5df24e83f5197db0b305db2'){";
const destroy="      - name: Destroy synthetic database\n";
const step="      - name: Reproduce and correct RV3-3 protected record revocation gaps\n        run: |\n          set -euo pipefail\n          timeout 240s python3 tools/tests/u4b2-rv33-revocation.py before\n          docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-rv33-revocation.sql\n          timeout 240s python3 tools/tests/u4b2-rv33-revocation.py after\n";
function check(before,after){
  assert.equal(after(dispatcher),replaceOne(before(dispatcher),dispSeam,dispReplacement));
  assert.equal(after(backend),replaceOne(before(backend),destroy,step+destroy));
  for(const path of workflows)
    assert.equal(after(path),replaceOne(before(path),workflowSeam,workflowReplacement),'Historical workflow must remain exact: '+path);
}
assert.equal(process.argv[2],BASE,'RV3-3 requires exact reviewed main');
const paths=execFileSync('git',['diff','--no-renames','--name-only',BASE],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
const extra=execFileSync('git',['ls-files','--others','--exclude-standard'],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
checkPaths([...paths,...extra]);
const before=path=>execFileSync('git',['show',BASE+':'+path],{cwd:ROOT,encoding:'utf8',maxBuffer:4*1024*1024});
const after=path=>readFileSync(new URL(path,ROOT),'utf8');
check(before,after);
for(const path of additions){
  assert(after(path).trim(),'Missing RV3-3 file '+path);
  assert.throws(()=>before(path),'New fixture must not replace a prior file: '+path);
}
assert.throws(()=>checkPaths([...expected,'index.html']));
assert.throws(()=>checkPaths(expected.filter(path=>path!==backend)));
for(const stage of ['before','after'])
  assert.throws(()=>check(before,path=>path===backend?after(path).replace('timeout 240s python3 tools/tests/u4b2-rv33-revocation.py '+stage,'true # bypass'):after(path)));
for(const path of workflows)
  assert.throws(()=>check(before,p=>p===path?after(p).replace('  pull_request:','  pull_request:\n    branches: [never]'):after(p)));
console.log('RV33_SCOPE_PASS: only protected-record revocation fixture and exact CI integration; prior tests, application and activation preserved');
