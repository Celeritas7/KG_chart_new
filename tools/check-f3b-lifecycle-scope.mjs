// F3B exact-base fixture scope. Preserve all earlier implementation and checks.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const BASE="c2a5c8db4c2695c0ff52cb3a4545a747d7f67e27";
const ROOT=new URL('..',import.meta.url);
const workflows=[".github/workflows/kg-u3d1-offline-policy.yml",".github/workflows/kg-u3d2a-scoped-pack.yml",".github/workflows/kg-u3d2b1-private-media-stage.yml",".github/workflows/kg-u3d2b2-private-playback.yml",".github/workflows/kg-u3d3a-outbox-hold.yml",".github/workflows/kg-u3d3b-restricted-bundles.yml",".github/workflows/kg-u3d3c-restricted-sync.yml",".github/workflows/kg-u4a-device-acceptance.yml"];
const backend=".github/workflows/kg-u4b2-backend.yml", dispatcher="tools/check-f1-review-scope.mjs";
const additions=["tools/check-f3b-lifecycle-scope.mjs","tools/tests/u4b2-f3b-learner-lifecycle.sql","tools/tests/u4b2-f3b-learner-lifecycle.py","docs/U4B2B3D-F3B-LEARNER-LIFECYCLE.md"];
const expected=[...workflows,backend,dispatcher,...additions].sort();
function replaceOne(s,from,to){
  assert.equal(s.split(from).length,2,'Expected exactly one reviewed seam: '+from);
  return s.replace(from,()=>to);
}
function checkPaths(paths){
  assert.deepEqual([...paths].sort(),expected,'Only F3B fixture and exact historical CI compatibility are allowed');
}
const workflowSeam="            node tools/check-f3a-enrollment-scope.mjs \"$BASE\"\n          else";
const workflowReplacement="            node tools/check-f3a-enrollment-scope.mjs \"$BASE\"\n          elif [ \"$BASE\" = \"c2a5c8db4c2695c0ff52cb3a4545a747d7f67e27\" ]; then\n            node tools/check-f3b-lifecycle-scope.mjs \"$BASE\"\n          else";
const dispSeam="  if(base==='6e58acbf25cc584c292b25ed0bfad65d8f934477'){";
const dispReplacement="  if(base==='c2a5c8db4c2695c0ff52cb3a4545a747d7f67e27'){\n    assert.equal(before,after,'F3B must preserve the entire merged learner source');\n  } else if(base==='6e58acbf25cc584c292b25ed0bfad65d8f934477'){";
const destroy="      - name: Destroy synthetic database\n";
const step="      - name: Verify F3B durable learner lifecycle and authorization races\n        run: |\n          set -euo pipefail\n          docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-f3b-learner-lifecycle.sql\n          timeout 240s python3 tools/tests/u4b2-f3b-learner-lifecycle.py\n";
function check(before,after){
  assert.equal(after(dispatcher),replaceOne(before(dispatcher),dispSeam,dispReplacement));
  assert.equal(after(backend),replaceOne(before(backend),destroy,step+destroy));
  for(const path of workflows)
    assert.equal(after(path),replaceOne(before(path),workflowSeam,workflowReplacement),'Historical workflow must remain exact: '+path);
}
assert.equal(process.argv[2],BASE,'F3B requires exact reviewed main');
const paths=execFileSync('git',['diff','--no-renames','--name-only',BASE],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
const extra=execFileSync('git',['ls-files','--others','--exclude-standard'],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
checkPaths([...paths,...extra]);
const before=path=>execFileSync('git',['show',BASE+':'+path],{cwd:ROOT,encoding:'utf8',maxBuffer:4*1024*1024});
const after=path=>readFileSync(new URL(path,ROOT),'utf8');
check(before,after);
for(const path of additions){
  assert(after(path).trim(),'Missing F3B file '+path);
  assert.throws(()=>before(path),'New fixture must not replace a prior file: '+path);
}
assert.throws(()=>checkPaths([...expected,'index.html']));
assert.throws(()=>checkPaths(expected.filter(path=>path!==backend)));
assert.throws(()=>check(before,path=>path===backend?after(path).replace('timeout 240s python3 tools/tests/u4b2-f3b-learner-lifecycle.py','true # bypass'):after(path)));
for(const path of workflows)
  assert.throws(()=>check(before,p=>p===path?after(p).replace('  pull_request:','  pull_request:\n    branches: [never]'):after(p)));
console.log('F3B_SCOPE_PASS: only lifecycle fixtures and exact CI integration; prior tests, application and activation preserved');
