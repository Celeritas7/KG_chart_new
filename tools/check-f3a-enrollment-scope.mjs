// F3A exact-base fixture-only enrollment phase. No general filename exception.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const BASE='6e58acbf25cc584c292b25ed0bfad65d8f934477';
const ROOT=new URL('..',import.meta.url);
const workflows=[
  'kg-u3d1-offline-policy','kg-u3d2a-scoped-pack','kg-u3d2b1-private-media-stage',
  'kg-u3d2b2-private-playback','kg-u3d3a-outbox-hold','kg-u3d3b-restricted-bundles',
  'kg-u3d3c-restricted-sync','kg-u4a-device-acceptance',
].map(name=>'.github/workflows/'+name+'.yml');
const backend='.github/workflows/kg-u4b2-backend.yml';
const historical='tools/tests/u4b2b3d-review-scope.test.mjs';
const dispatcher='tools/check-f1-review-scope.mjs';
const additions=[
  'tools/check-f3a-enrollment-scope.mjs',
  'tools/tests/u4b2-f3a-atomic-enrollment.sql',
  'tools/tests/u4b2-f3a-atomic-enrollment.py',
  'docs/U4B2B3D-F3A-ATOMIC-ENROLLMENT.md',
];
const expectedPaths=[...workflows,backend,historical,dispatcher,...additions].sort();
function replaceOne(s,from,to){
  assert.equal(s.split(from).length,2,'Expected one exact reviewed seam: '+from);
  return s.replace(from,()=>to);
}
const workflowSeam='            node tools/check-f1-review-scope.mjs "$BASE" --require-f2e2g\n          else';
const workflowReplacement='            node tools/check-f1-review-scope.mjs "$BASE" --require-f2e2g\n'+
  '          elif [ "$BASE" = "'+BASE+'" ]; then\n'+
  '            node tools/check-f3a-enrollment-scope.mjs "$BASE"\n          else';
const destroy='      - name: Destroy synthetic database\n';
const step='      - name: Verify F3A atomic restricted enrollment and identity races\n'+
  '        run: |\n          set -euo pipefail\n'+
  '          docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-f3a-atomic-enrollment.sql\n'+
  '          timeout 240s python3 tools/tests/u4b2-f3a-atomic-enrollment.py\n';
const historicalSeam="  if(!adminAfter.has(path))adminAfter.set(path,readFileSync(new URL('../../'+path,import.meta.url),'utf8'));";
const historicalReplacement="  // Preserve the completed F2E2g source/CI contract at its reviewed merge.\n"+
  "  if(!adminAfter.has(path))adminAfter.set(path,execFileSync('git',['show','"+BASE+"'+':'+path],\n"+
  "    {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024}));";

function checkPaths(paths){
  assert.deepEqual([...paths].sort(),expectedPaths,
    'F3A admits only four new fixture/record files, the exact backend append, and historical CI compatibility');
}
function checkHistorical(before,after){
  const dispatcherSeam="  if(base===F2E2G_REVIEW_BASE){\n    assertF2E2gWorktree(base);";
  const dispatcherReplacement="  if(base==='6e58acbf25cc584c292b25ed0bfad65d8f934477'){\n    assert.equal(before,after,'F3A must preserve the entire merged learner source');\n  } else if(base===F2E2G_REVIEW_BASE){\n    assertF2E2gWorktree(base);";
  assert.equal(after(dispatcher),replaceOne(before(dispatcher),dispatcherSeam,dispatcherReplacement),
    'Earlier dispatch branches remain exact; F3A requires byte-identical learner source');
  assert.equal(after(historical),replaceOne(before(historical),historicalSeam,historicalReplacement),
    'Every previous assertion must remain intact; freeze only its F2E2g input reader');
  assert.equal(after(backend),replaceOne(before(backend),destroy,step+destroy),
    'All previous database tests and the unconditional trigger must remain byte-identical');
  for(const path of workflows)assert.equal(after(path),replaceOne(before(path),workflowSeam,workflowReplacement),
    'Historical CI may add only the exact F3A-base validator: '+path);
}
assert.equal(process.argv[2],BASE,'F3A scope must use the exact reviewed merged checkpoint');
const paths=execFileSync('git',['diff','--no-renames','--name-only',BASE],
  {cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
const extra=execFileSync('git',['ls-files','--others','--exclude-standard'],
  {cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
checkPaths([...paths,...extra]);
const before=path=>execFileSync('git',['show',BASE+':'+path],
  {cwd:ROOT,encoding:'utf8',maxBuffer:4*1024*1024});
const after=path=>readFileSync(new URL(path,ROOT),'utf8');
checkHistorical(before,after);
for(const path of additions)assert(after(path).trim(),'Missing required F3A file: '+path);
for(const path of additions){
  assert.throws(()=>before(path),'F3A additions must not replace existing files: '+path);
}
assert.throws(()=>checkPaths([...expectedPaths,'index.html']));
assert.throws(()=>checkPaths(expectedPaths.filter(path=>path!==backend)));
assert.throws(()=>checkHistorical(before,path=>path===backend?after(path).replace('timeout 240s python3 tools/tests/u4b2-f3a-atomic-enrollment.py','true # bypass'):after(path)));
assert.throws(()=>checkHistorical(before,path=>path===historical?after(path)+'\n// changed historical test':after(path)));
for(const workflow of workflows)
  assert.throws(()=>checkHistorical(before,path=>path===workflow?after(path).replace('  pull_request:','  pull_request:\n    branches: [never]'):after(path)));
console.log('F3A_SCOPE_PASS: only isolated enrollment fixtures and exact-base CI integration; prior source and tests preserved');
