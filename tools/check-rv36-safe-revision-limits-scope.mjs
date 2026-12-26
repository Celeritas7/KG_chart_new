// RV3-6 exact reviewed-base scope; preserve all previous tests and source.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const BASE="9e5f5203e60de4c8f7bb3c719c6fec70840d2006";
const ROOT=new URL('..',import.meta.url);
const workflows=[".github/workflows/kg-u3d1-offline-policy.yml",".github/workflows/kg-u3d2a-scoped-pack.yml",".github/workflows/kg-u3d2b1-private-media-stage.yml",".github/workflows/kg-u3d2b2-private-playback.yml",".github/workflows/kg-u3d3a-outbox-hold.yml",".github/workflows/kg-u3d3b-restricted-bundles.yml",".github/workflows/kg-u3d3c-restricted-sync.yml",".github/workflows/kg-u4a-device-acceptance.yml"];
const backend=".github/workflows/kg-u4b2-backend.yml",dispatcher="tools/check-f1-review-scope.mjs";
const additions=["tools/check-rv36-safe-revision-limits-scope.mjs","tools/tests/u4b2-rv36-safe-revision-limits.sql","tools/tests/u4b2-rv36-safe-revision-limits.py","tools/tests/u4b2-rv36-historical-seed.sql","docs/U4B2B3D-RV3-6-SAFE-REVISION-LIMITS.md"];
const expected=[...workflows,backend,dispatcher,...additions].sort();
const wfSeam="            node tools/check-rv35-receipt-revisions-scope.mjs \"$BASE\"\n          else",wfReplacement="            node tools/check-rv35-receipt-revisions-scope.mjs \"$BASE\"\n          elif [ \"$BASE\" = \"9e5f5203e60de4c8f7bb3c719c6fec70840d2006\" ]; then\n            node tools/check-rv36-safe-revision-limits-scope.mjs \"$BASE\"\n          else";
const dispSeam="  if(base==='b943c81425e6807ac1dc13d0dc54e36eadc0a336'){",dispReplacement="  if(base==='9e5f5203e60de4c8f7bb3c719c6fec70840d2006'){\n    assert.equal(before,after,'RV3-6 must preserve the entire merged learner source');\n  } else if(base==='b943c81425e6807ac1dc13d0dc54e36eadc0a336'){";
const destroy="      - name: Destroy synthetic database\n",step="      - name: Reproduce and correct RV3-6 permission revision bounds\n        run: |\n          set -euo pipefail\n          timeout 240s python3 tools/tests/u4b2-rv36-safe-revision-limits.py before\n          docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-rv36-safe-revision-limits.sql\n          timeout 240s python3 tools/tests/u4b2-rv36-safe-revision-limits.py after\n";
const seedSeam="      - name: Verify F3A atomic restricted enrollment and identity races\n",seedStep="      - name: Seed fictional pre-F3A legacy identities for RV3-6\n        run: docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-rv36-historical-seed.sql\n";
function replaceOne(s,from,to){
  assert.equal(s.split(from).length,2,'Expected exactly one reviewed seam: '+from);
  return s.replace(from,()=>to);
}
function checkPaths(paths){assert.deepEqual([...paths].sort(),expected,'Only RV3-6 fixture and exact historical CI integration allowed');}
function check(before,after){
  assert.equal(after(dispatcher),replaceOne(before(dispatcher),dispSeam,dispReplacement));
  assert.equal(after(backend),replaceOne(replaceOne(before(backend),seedSeam,seedStep+seedSeam),destroy,step+destroy));
  for(const p of workflows) assert.equal(after(p),replaceOne(before(p),wfSeam,wfReplacement),'Historical workflow must remain exact: '+p);
}
assert.equal(process.argv[2],BASE,'RV3-6 requires exact reviewed main');
const paths=execFileSync('git',['diff','--no-renames','--name-only',BASE],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
const extra=execFileSync('git',['ls-files','--others','--exclude-standard'],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
checkPaths([...paths,...extra]);
const before=p=>execFileSync('git',['show',BASE+':'+p],{cwd:ROOT,encoding:'utf8',maxBuffer:4*1024*1024});
const after=p=>readFileSync(new URL(p,ROOT),'utf8');
check(before,after);
for(const p of additions){assert(after(p).trim(),'Missing RV3-6 file '+p);assert.throws(()=>before(p),'Must not replace a prior fixture: '+p);}
assert.throws(()=>checkPaths([...expected,'index.html']));
assert.throws(()=>checkPaths([...expected,'supabase/functions/kg-pronounce/router.ts']));
assert.throws(()=>checkPaths(expected.filter(p=>p!==backend)));
for(const stage of ['before','after'])
  assert.throws(()=>check(before,p=>p===backend?after(p).replace('timeout 240s python3 tools/tests/u4b2-rv36-safe-revision-limits.py '+stage,'true # bypass'):after(p)));
for(const p of workflows)
  assert.throws(()=>check(before,x=>x===p?after(x).replace('  pull_request:','  pull_request:\n    branches: [never]'):after(x)));
console.log('RV36_SCOPE_PASS: only safe revision fixture and exact CI integration; prior tests, application and activation preserved');
