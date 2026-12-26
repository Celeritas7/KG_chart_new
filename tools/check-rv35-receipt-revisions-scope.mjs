// RV3-5 exact reviewed-base scope; do not loosen any prior check.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const BASE="b943c81425e6807ac1dc13d0dc54e36eadc0a336";
const ROOT=new URL('..',import.meta.url);
const workflows=[".github/workflows/kg-u3d1-offline-policy.yml",".github/workflows/kg-u3d2a-scoped-pack.yml",".github/workflows/kg-u3d2b1-private-media-stage.yml",".github/workflows/kg-u3d2b2-private-playback.yml",".github/workflows/kg-u3d3a-outbox-hold.yml",".github/workflows/kg-u3d3b-restricted-bundles.yml",".github/workflows/kg-u3d3c-restricted-sync.yml",".github/workflows/kg-u4a-device-acceptance.yml"];
const backend=".github/workflows/kg-u4b2-backend.yml",dispatcher="tools/check-f1-review-scope.mjs";
const additions=["tools/check-rv35-receipt-revisions-scope.mjs","tools/tests/u4b2-rv35-receipt-revisions.sql","tools/tests/u4b2-rv35-receipt-revisions.py","docs/U4B2B3D-RV3-5-RECEIPT-REVISION-INTEGRITY.md"];
const expected=[...workflows,backend,dispatcher,...additions].sort();
const common="            node tools/check-rv34-pronunciation-scope.mjs \"$BASE\"\n          else",baseline="            node tools/check-rv34-pronunciation-scope.mjs \"$BASE\"\n            RV34_BASELINE=\"$BASE\" node --experimental-strip-types --test tools/tests/u4b2-rv34-pronunciation-edge.test.mjs\n          else";
const commonNext="            node tools/check-rv34-pronunciation-scope.mjs \"$BASE\"\n          elif [ \"$BASE\" = \"b943c81425e6807ac1dc13d0dc54e36eadc0a336\" ]; then\n            node tools/check-rv35-receipt-revisions-scope.mjs \"$BASE\"\n          else",baselineNext="            node tools/check-rv34-pronunciation-scope.mjs \"$BASE\"\n            RV34_BASELINE=\"$BASE\" node --experimental-strip-types --test tools/tests/u4b2-rv34-pronunciation-edge.test.mjs\n          elif [ \"$BASE\" = \"b943c81425e6807ac1dc13d0dc54e36eadc0a336\" ]; then\n            node tools/check-rv35-receipt-revisions-scope.mjs \"$BASE\"\n          else";
const dispSeam="  if(base==='0d7a1dcbe78b141e4647878fcbd99ef5a705facf'){",dispReplacement="  if(base==='b943c81425e6807ac1dc13d0dc54e36eadc0a336'){\n    assert.equal(before,after,'RV3-5 must preserve the entire merged learner source');\n  } else if(base==='0d7a1dcbe78b141e4647878fcbd99ef5a705facf'){";
const destroy="      - name: Destroy synthetic database\n",step="      - name: Reproduce and correct RV3-5 receipt revision gaps\n        run: |\n          set -euo pipefail\n          timeout 240s python3 tools/tests/u4b2-rv35-receipt-revisions.py before\n          docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-rv35-receipt-revisions.sql\n          timeout 240s python3 tools/tests/u4b2-rv35-receipt-revisions.py after\n";
function replaceOne(s,from,to){
  assert.equal(s.split(from).length,2,'Expected exactly one reviewed seam: '+from);
  return s.replace(from,()=>to);
}
function checkPaths(paths){assert.deepEqual([...paths].sort(),expected,'Only RV3-5 fixture and exact historical CI integration allowed');}
function check(before,after){
  assert.equal(after(dispatcher),replaceOne(before(dispatcher),dispSeam,dispReplacement));
  assert.equal(after(backend),replaceOne(before(backend),destroy,step+destroy));
  for(const p of workflows)
    assert.equal(after(p),replaceOne(before(p),p===workflows[0]?baseline:common,p===workflows[0]?baselineNext:commonNext),'Historical workflow must remain exact: '+p);
}
assert.equal(process.argv[2],BASE,'RV3-5 requires exact reviewed main');
const paths=execFileSync('git',['diff','--no-renames','--name-only',BASE],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
const extra=execFileSync('git',['ls-files','--others','--exclude-standard'],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
checkPaths([...paths,...extra]);
const before=p=>execFileSync('git',['show',BASE+':'+p],{cwd:ROOT,encoding:'utf8',maxBuffer:4*1024*1024});
const after=p=>readFileSync(new URL(p,ROOT),'utf8');
check(before,after);
for(const p of additions){assert(after(p).trim(),'Missing RV3-5 file '+p);assert.throws(()=>before(p),'Must not replace a prior fixture: '+p);}
assert.throws(()=>checkPaths([...expected,'index.html']));
assert.throws(()=>checkPaths([...expected,'supabase/functions/kg-pronounce/router.ts']));
assert.throws(()=>checkPaths(expected.filter(p=>p!==backend)));
for(const stage of ['before','after'])
  assert.throws(()=>check(before,p=>p===backend?after(p).replace('timeout 240s python3 tools/tests/u4b2-rv35-receipt-revisions.py '+stage,'true # bypass'):after(p)));
for(const p of workflows)
  assert.throws(()=>check(before,x=>x===p?after(x).replace('  pull_request:','  pull_request:\n    branches: [never]'):after(x)));
console.log('RV35_SCOPE_PASS: only receipt revision fixture and exact CI integration; prior tests, application and activation preserved');
