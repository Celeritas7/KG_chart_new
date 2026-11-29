// RV3-4 exact-base fixture scope; preserve every previous test and source.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const BASE="0d7a1dcbe78b141e4647878fcbd99ef5a705facf";
const ROOT=new URL('..',import.meta.url);
const workflows=[".github/workflows/kg-u3d1-offline-policy.yml",".github/workflows/kg-u3d2a-scoped-pack.yml",".github/workflows/kg-u3d2b1-private-media-stage.yml",".github/workflows/kg-u3d2b2-private-playback.yml",".github/workflows/kg-u3d3a-outbox-hold.yml",".github/workflows/kg-u3d3b-restricted-bundles.yml",".github/workflows/kg-u3d3c-restricted-sync.yml",".github/workflows/kg-u4a-device-acceptance.yml"];
const earlyWorkflows=[".github/workflows/kg-u3c1-learner-access.yml",".github/workflows/kg-u3c2b1-protected-player.yml",".github/workflows/kg-u3c2b2-protected-media.yml"];
const earlySeam="            node tools/check-f1-review-scope.mjs \"$BASE\" --require-f2e2f\n          else";
const earlyReplacement="            node tools/check-f1-review-scope.mjs \"$BASE\" --require-f2e2f\n          elif [ \"$BASE\" = \"0d7a1dcbe78b141e4647878fcbd99ef5a705facf\" ]; then\n            node tools/check-rv34-pronunciation-scope.mjs \"$BASE\"\n          else";
const backend=".github/workflows/kg-u4b2-backend.yml", dispatcher="tools/check-f1-review-scope.mjs";
const additions=["tools/check-rv34-pronunciation-scope.mjs","tools/tests/u4b2-rv34-pronunciation.sql","tools/tests/u4b2-rv34-pronunciation.py","tools/tests/u4b2-rv34-historical-seed.sql","tools/tests/u4b2-rv34-pronunciation-edge.test.mjs","docs/U4B2B3D-RV3-4-PRONUNCIATION-LIFECYCLE.md"];
const edgeChanges=["supabase/functions/kg-pronounce/core.ts","supabase/functions/kg-pronounce/router.ts","supabase/functions/kg-pronounce/protocol.mjs","tools/tests/u4b2-f2e2f-pronunciation-edge-route.test.mjs"];
const expected=[...workflows,...earlyWorkflows,backend,dispatcher,...additions,...edgeChanges].sort();
function replaceOne(s,from,to){
  assert.equal(s.split(from).length,2,'Expected exactly one reviewed seam: '+from);
  return s.replace(from,()=>to);
}
function checkPaths(paths){
  assert.deepEqual([...paths].sort(),expected,'Only RV3-4 fixture and exact historical CI compatibility are allowed');
}
const workflowSeam="            node tools/check-rv33-revocation-scope.mjs \"$BASE\"\n          else";
const workflowReplacement="            node tools/check-rv33-revocation-scope.mjs \"$BASE\"\n          elif [ \"$BASE\" = \"0d7a1dcbe78b141e4647878fcbd99ef5a705facf\" ]; then\n            node tools/check-rv34-pronunciation-scope.mjs \"$BASE\"\n          else";
const dispSeam="  if(base==='87376f49323818eb72d26055b75a3e76d92df806'){";
const dispReplacement="  if(base==='0d7a1dcbe78b141e4647878fcbd99ef5a705facf'){\n    assert.equal(before,after,'RV3-4 must preserve the entire merged learner source');\n  } else if(base==='87376f49323818eb72d26055b75a3e76d92df806'){";
const destroy="      - name: Destroy synthetic database\n";
const step="      - name: Reproduce and correct RV3-4 pronunciation lifecycle gaps\n        run: |\n          set -euo pipefail\n          timeout 240s python3 tools/tests/u4b2-rv34-pronunciation.py before\n          docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-rv34-pronunciation.sql\n          timeout 240s python3 tools/tests/u4b2-rv34-pronunciation.py after\n          node --experimental-strip-types --test tools/tests/u4b2-rv34-pronunciation-edge.test.mjs\n";
const workflowWithBaseline="            node tools/check-rv33-revocation-scope.mjs \"$BASE\"\n          elif [ \"$BASE\" = \"0d7a1dcbe78b141e4647878fcbd99ef5a705facf\" ]; then\n            node tools/check-rv34-pronunciation-scope.mjs \"$BASE\"\n            RV34_BASELINE=\"$BASE\" node --experimental-strip-types --test tools/tests/u4b2-rv34-pronunciation-edge.test.mjs\n          else";
const seedSeam="      - name: Verify F3A atomic restricted enrollment and identity races\n";
const seedStep="      - name: Seed fictional pre-F3A legacy identities for RV3-4\n        run: docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-rv34-historical-seed.sql\n";
function check(before,after){
  assert.equal(after(dispatcher),replaceOne(before(dispatcher),dispSeam,dispReplacement));
  assert.equal(after(backend),replaceOne(replaceOne(before(backend),seedSeam,seedStep+seedSeam),destroy,step+destroy));
  for(const path of workflows)
    assert.equal(after(path),replaceOne(before(path),workflowSeam,path===workflows[0]?workflowWithBaseline:workflowReplacement),'Historical workflow must remain exact: '+path);
  for(const path of earlyWorkflows)
    assert.equal(after(path),replaceOne(before(path),earlySeam,earlyReplacement),'Historical early workflow must remain exact: '+path);
}
assert.equal(process.argv[2],BASE,'RV3-4 requires exact reviewed main');
const paths=execFileSync('git',['diff','--no-renames','--name-only',BASE],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
const extra=execFileSync('git',['ls-files','--others','--exclude-standard'],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
checkPaths([...paths,...extra]);
const before=path=>execFileSync('git',['show',BASE+':'+path],{cwd:ROOT,encoding:'utf8',maxBuffer:4*1024*1024});
const after=path=>readFileSync(new URL(path,ROOT),'utf8');
check(before,after);
for(const path of additions){
  assert(after(path).trim(),'Missing RV3-4 file '+path);
  assert.throws(()=>before(path),'New fixture must not replace a prior file: '+path);
}
const router=after('supabase/functions/kg-pronounce/router.ts');
assert.equal(router.split('export const KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED = false;').length,2,'Scoped routing must remain off');
assert.equal(before('supabase/functions/kg-pronounce/index.ts'),after('supabase/functions/kg-pronounce/index.ts'));
assert.equal(before('js/kg-pronunciation.js'),after('js/kg-pronunciation.js'));
assert.throws(()=>checkPaths([...expected,'index.html']));
assert.throws(()=>checkPaths([...expected,'sql/production.sql']));
assert.throws(()=>checkPaths([...expected,'supabase/functions/kg-pronounce/index.ts']));
assert.throws(()=>checkPaths(expected.filter(path=>path!==backend)));
for(const stage of ['before','after'])
  assert.throws(()=>check(before,path=>path===backend?after(path).replace('timeout 240s python3 tools/tests/u4b2-rv34-pronunciation.py '+stage,'true # bypass'):after(path)));
for(const path of [...workflows,...earlyWorkflows])
  assert.throws(()=>check(before,p=>p===path?after(p).replace('  pull_request:','  pull_request:\n    branches: [never]'):after(p)));
console.log('RV34_SCOPE_PASS: only pronunciation continuity and exact CI integration; prior tests, application and activation preserved');
