// F3C exact-base fixture scope; earlier verification stays intact.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const BASE="9a8eec5aadd6c793cdaada91e250083ec4167b3c";
const ROOT=new URL('..',import.meta.url);
const workflows=[".github/workflows/kg-u3d1-offline-policy.yml",".github/workflows/kg-u3d2a-scoped-pack.yml",".github/workflows/kg-u3d2b1-private-media-stage.yml",".github/workflows/kg-u3d2b2-private-playback.yml",".github/workflows/kg-u3d3a-outbox-hold.yml",".github/workflows/kg-u3d3b-restricted-bundles.yml",".github/workflows/kg-u3d3c-restricted-sync.yml",".github/workflows/kg-u4a-device-acceptance.yml"];
const backend=".github/workflows/kg-u4b2-backend.yml", dispatcher="tools/check-f1-review-scope.mjs";
const additions=["tools/check-f3c-reconciliation-scope.mjs","tools/tests/u4b2-f3c-historical-seed.sql","tools/tests/u4b2-f3c-reconciliation.sql","tools/tests/u4b2-f3c-reconciliation.py","docs/U4B2B3D-F3C-RECONCILIATION.md"];
const expected=[...workflows,backend,dispatcher,...additions].sort();
function replaceOne(s,from,to){
  assert.equal(s.split(from).length,2,'Expected exactly one reviewed seam: '+from);
  return s.replace(from,()=>to);
}
function checkPaths(paths){
  assert.deepEqual([...paths].sort(),expected,'Only F3C fixture and exact historical CI compatibility are allowed');
}
const workflowSeam="            node tools/check-f3b-lifecycle-scope.mjs \"$BASE\"\n          else";
const workflowReplacement="            node tools/check-f3b-lifecycle-scope.mjs \"$BASE\"\n          elif [ \"$BASE\" = \"9a8eec5aadd6c793cdaada91e250083ec4167b3c\" ]; then\n            node tools/check-f3c-reconciliation-scope.mjs \"$BASE\"\n          else";
const dispSeam="  if(base==='c2a5c8db4c2695c0ff52cb3a4545a747d7f67e27'){";
const dispReplacement="  if(base==='9a8eec5aadd6c793cdaada91e250083ec4167b3c'){\n    assert.equal(before,after,'F3C must preserve the entire merged learner source');\n  } else if(base==='c2a5c8db4c2695c0ff52cb3a4545a747d7f67e27'){";
const seedSeam="      - name: Verify F3A atomic restricted enrollment and identity races\n";
const seedStep="      - name: Seed fictional pre-F3A history for F3C reconciliation\n        run: docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-f3c-historical-seed.sql\n";
const destroy="      - name: Destroy synthetic database\n";
const step="      - name: Verify F3C historical identity and receipt reconciliation\n        run: |\n          set -euo pipefail\n          docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-f3c-reconciliation.sql\n          timeout 240s python3 tools/tests/u4b2-f3c-reconciliation.py\n";
function check(before,after){
  assert.equal(after(dispatcher),replaceOne(before(dispatcher),dispSeam,dispReplacement));
  assert.equal(after(backend),replaceOne(replaceOne(before(backend),seedSeam,seedStep+seedSeam),destroy,step+destroy));
  for(const path of workflows)
    assert.equal(after(path),replaceOne(before(path),workflowSeam,workflowReplacement),'Historical workflow must remain exact: '+path);
}
assert.equal(process.argv[2],BASE,'F3C requires exact reviewed main');
const paths=execFileSync('git',['diff','--no-renames','--name-only',BASE],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
const extra=execFileSync('git',['ls-files','--others','--exclude-standard'],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
checkPaths([...paths,...extra]);
const before=path=>execFileSync('git',['show',BASE+':'+path],{cwd:ROOT,encoding:'utf8',maxBuffer:4*1024*1024});
const after=path=>readFileSync(new URL(path,ROOT),'utf8');
check(before,after);
for(const path of additions){
  assert(after(path).trim(),'Missing F3C file '+path);
  assert.throws(()=>before(path),'New fixture must not replace a prior file: '+path);
}
assert.throws(()=>checkPaths([...expected,'index.html']));
assert.throws(()=>checkPaths(expected.filter(path=>path!==backend)));
assert.throws(()=>check(before,path=>path===backend?after(path).replace('timeout 240s python3 tools/tests/u4b2-f3c-reconciliation.py','true # bypass'):after(path)));
assert.throws(()=>check(before,path=>path===backend?after(path).replace(seedStep,''):after(path)));
for(const path of workflows)
  assert.throws(()=>check(before,p=>p===path?after(p).replace('  pull_request:','  pull_request:\n    branches: [never]'):after(p)));
console.log('F3C_SCOPE_PASS: only historical reconciliation fixtures and exact CI integration; prior tests, application and activation preserved');
