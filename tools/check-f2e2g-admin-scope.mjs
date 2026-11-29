// F2E2g is an admin-only source integration from the reviewed F2E2f merge.
// Keep earlier guards and every learner/offline/server contract unchanged.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const F2E2G_REVIEW_BASE='748764c49f1ecaa8bd6b4195fd9645a9e1c587ac';
const ROOT=new URL('..',import.meta.url);
const ADMIN_BASE_SHA256='a4e1dc7b8b2479827935b5b5055e52d6f50377dc4a2f1cb9d27f4010bad1ddac';
export const F2E2G_COMPAT_WORKFLOWS=[
  'kg-u3d1-offline-policy','kg-u3d2a-scoped-pack','kg-u3d2b1-private-media-stage',
  'kg-u3d2b2-private-playback','kg-u3d3a-outbox-hold','kg-u3d3b-restricted-bundles',
  'kg-u3d3c-restricted-sync','kg-u4a-device-acceptance',
].map(name=>'.github/workflows/'+name+'.yml');
const NEW_FILES=[
  'js/kg-admin-path-controls.js','js/kg-admin-path-ui.js',
  'tools/check-f2e2g-admin-scope.mjs',
  'tools/tests/u4b2-f2e2g-admin-controls.sql','tools/tests/u4b2-f2e2g-admin-controls.py',
  'tools/tests/u4b2b3d-admin-controls.test.mjs','tools/tests/u4b2b3d-admin-ui-browser.mjs',
  'docs/U4B2B3D-F2E2G-ADMIN-CONTROLS.md',
];
const ALLOWED_FILES=new Set([
  ...NEW_FILES,'kg-chart-admin.html','package.json','tools/check-f1-review-scope.mjs',
  'tools/tests/u4b2b3d-review-scope.test.mjs','.github/workflows/kg-u4b2-backend.yml',
  'tools/tests/u4b2b3d-quiz-ui-browser.mjs',
  'docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',...F2E2G_COMPAT_WORKFLOWS,
]);
const TEST_MARKER='\n// F2E2g: independent admin-only scope tests; earlier phase assertions remain intact.\n';
const DISPATCH_IMPORT="import {F2E2G_REVIEW_BASE,assertF2E2gWorktree} from './check-f2e2g-admin-scope.mjs';\n";
const TEST_IMPORT="import {F2E2G_REVIEW_BASE,F2E2G_COMPAT_WORKFLOWS,assertF2E2gReviewFiles,assertF2E2gAdminHTML,assertF2E2gSupportingFiles,f2e2gScopeDispatcher,f2e2gHistoricalTestPrefix,f2e2gWorkflowCompatibility} from '../check-f2e2g-admin-scope.mjs';\n";
const fingerprint=source=>createHash('sha256').update(source).digest('hex');
function unique(source,text){
  const i=source.indexOf(text);
  assert(i>=0,'Missing exact F2E2g integration boundary: '+text);
  assert.equal(source.indexOf(text,i+text.length),-1,'Duplicate F2E2g integration boundary: '+text);
  return i;
}
function replace(source,before,after){unique(source,before);return source.replace(before,()=>after);}

export function assertF2E2gReviewFiles(paths){
  for(const path of paths)assert(ALLOWED_FILES.has(path),'Unreviewed F2E2g file: '+path);
}

// The reviewed HTML change is additive routing into the two new helpers.
// Every original authentication check, legacy handler, raw data read, content
// editor, U2 asset and unrelated UI byte remains outside these exact seams.
const ADMIN_BOOTSTRAP=[
  'const KG_ADMIN_PATH_CONTROLS_ENABLED = false;',
  '// F2E2g — bounded, source-disabled administrative path controls.',
  'let adminPathControls=null;',
  'function openAdminPathControl(operation,input={}){',
  '  if(!KG_ADMIN_PATH_CONTROLS_ENABLED)return false;',
  '  showModal(\'<div id="kg-admin-path-control"></div>\');',
  '  const container=document.getElementById(\'kg-admin-path-control\');',
  '  try{',
  '    if(!window.KGAdminPathUI||!window.KGAdminPathControls)throw Error(\'Verified administrative controls did not load. Refresh before continuing.\');',
  '    if(!adminPathControls)adminPathControls=window.KGAdminPathUI.create({sb,actorId:ADMIN_USER_ID,',
  '      getCatalog:()=>({users:S.users,languages:S.languages,topics:S.topics,unlocks:S.unlocks}),onClose:closeModal});',
  '    adminPathControls.open({operation,...input},container);',
  '  }catch(error){container.textContent=error.message||\'Verified administrative controls are unavailable.\';}',
  '  return true;',
  '}',
  'function presentAdminPathControls(container){',
  '  const table=container.querySelector(\'.data-table\');',
  '  for(const child of [...container.children])if(child!==table)child.remove();',
  '  for(const button of container.querySelectorAll(\'button[onclick^="openUnlock("]\')){button.disabled=false;button.textContent=\'Review manual access\';}',
  '  const intro=document.createElement(\'section\');intro.dataset.adminPathIntro=\'\';intro.style.cssText=\'padding:14px 18px;margin-bottom:18px;border:1px solid var(--border);border-radius:14px\';',
  '  const text=document.createElement(\'p\');text.textContent=\'Review a targeted path change using verified current state. Learner access and administrator bypass are checked separately.\';intro.append(text);',
  '  for(const [label,operation] of [[\'Review manual access\',\'manual_unlock\'],[\'Review administrator bypass\',\'admin_bypass\']]){',
  '    const button=document.createElement(\'button\');button.className=\'btn\';button.type=\'button\';button.textContent=label;',
  '    button.addEventListener(\'click\',()=>openAdminPathControl(operation));intro.append(button);',
  '  }',
  '  container.prepend(intro);',
  '}',
  'function renderVerifiedLevels(container){',
  '  container.innerHTML=\'<p>Choose a learner and language, verify the current level, then review an explicit override.</p><button type="button" class="btn btn-accent" data-admin-open-level>Review learner level</button>\';',
  '  container.querySelector(\'[data-admin-open-level]\').addEventListener(\'click\',()=>openAdminPathControl(\'level_override\'));',
  '}',
  '// End F2E2g administrative path controls.',
  '',
].join('\n');
const ADMIN_ID="const ADMIN_USER_ID='d469efb7-f9e1-4b49-8b14-75a42b4d22e0';\n";
const HTML_EDITS=[
  [ADMIN_ID,ADMIN_ID+ADMIN_BOOTSTRAP],
  ["item.addEventListener('click',()=>{document.querySelectorAll('.nav-item')",
    "item.addEventListener('click',()=>{if(KG_ADMIN_PATH_CONTROLS_ENABLED)closeModal();document.querySelectorAll('.nav-item')"],
  ['function showModal(h){document.',
    'function showModal(h){if(KG_ADMIN_PATH_CONTROLS_ENABLED)adminPathControls?.close();document.'],
  ['function closeModal(){document.',
    'function closeModal(){if(KG_ADMIN_PATH_CONTROLS_ENABLED)adminPathControls?.close();document.'],
  ['function renderTopics(el){\n',
    'function renderTopics(el){\n  if(KG_ADMIN_PATH_CONTROLS_ENABLED&&!S.topics.length){el.innerHTML=\'\';presentAdminPathControls(el);return;}\n'],
  ['\n}\nfunction editTopic(id){',
    '\n  if(KG_ADMIN_PATH_CONTROLS_ENABLED)presentAdminPathControls(el);\n}\nfunction editTopic(id){'],
  ['async function toggleBypass(){',
    "async function toggleBypass(){if(KG_ADMIN_PATH_CONTROLS_ENABLED){openAdminPathControl('admin_bypass');return;}"],
  ['function openUnlock(topicId){',
    "function openUnlock(topicId){if(KG_ADMIN_PATH_CONTROLS_ENABLED){openAdminPathControl('manual_unlock',{topicId});return;}"],
  ['async function saveUnlock(){\n',
    "async function saveUnlock(){\n  if(KG_ADMIN_PATH_CONTROLS_ENABLED){openAdminPathControl('manual_unlock',{topicId:UNLOCK.topic,languageCode:UNLOCK.lang});return;}\n"],
  ['function openReset(){\n',
    "function openReset(){\n  if(KG_ADMIN_PATH_CONTROLS_ENABLED){openAdminPathControl('path_reset');return;}\n"],
  ['async function doReset(){\n',
    "async function doReset(){\n  if(KG_ADMIN_PATH_CONTROLS_ENABLED){openAdminPathControl('path_reset');return;}\n"],
  ['function renderLevels(el){\n',
    'function renderLevels(el){\n  if(KG_ADMIN_PATH_CONTROLS_ENABLED){renderVerifiedLevels(el);return;}\n'],
  ['async function setLearnerLevel(email,lc,unlocked){\n',
    "async function setLearnerLevel(email,lc,unlocked){\n  if(KG_ADMIN_PATH_CONTROLS_ENABLED){openAdminPathControl('level_override',{email,languageCode:lc,unlocked});return;}\n"],
  ['<script src="./js/kg-admin-access-core.js"></script>\n',
    '<script src="./js/kg-admin-path-controls.js"></script>\n<script src="./js/kg-admin-path-ui.js"></script>\n<script src="./js/kg-admin-access-core.js"></script>\n'],
];
export function assertF2E2gAdminHTML(before,after){
  assert.equal(fingerprint(before),ADMIN_BASE_SHA256,'F2E2g requires the reviewed merged administrative source');
  let expected=before;
  for(const [oldText,newText] of HTML_EDITS)expected=replace(expected,oldText,newText);
  assert.equal(after,expected,'Only the exact gated admin wiring may change; every legacy handler remains intact');
  unique(after,'const KG_ADMIN_PATH_CONTROLS_ENABLED = false;');
}

export function f2e2gScopeDispatcher(before){
  let expected=replace(before,"import {createHash} from 'node:crypto';\n",
    "import {createHash} from 'node:crypto';\n"+DISPATCH_IMPORT);
  expected=replace(expected,"  if(base===F2E2F_REVIEW_BASE){\n",
    "  if(process.argv.includes('--require-f2e2g')) assert.equal(base,F2E2G_REVIEW_BASE,'No administrative exception for another base');\n"+
    "  if(base===F2E2G_REVIEW_BASE){\n    assertF2E2gWorktree(base);\n  } else if(base===F2E2F_REVIEW_BASE){\n");
  return expected;
}
export function f2e2gHistoricalTestPrefix(before){
  let expected=replace(before,'\n\n// Historical guards retain their original wiring fixtures.',
    '\n'+TEST_IMPORT+'\n// Historical guards retain their original wiring fixtures.');
  expected=replace(expected,"const pronunciationSource = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');",
    "// Freeze F2E2f at its merged source; administrative integration has its own contract.\n"+
    "const pronunciationSource = execFileSync('git', ['show', F2E2G_REVIEW_BASE+':index.html'],\n"+
    "  {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024});");
  expected=replace(expected,"  if(!phaseAfter.has(path))phaseAfter.set(path,readFileSync(new URL('../../'+path,import.meta.url),'utf8'));",
    "  if(!phaseAfter.has(path))phaseAfter.set(path,execFileSync('git',['show',F2E2G_REVIEW_BASE+':'+path],\n"+
    "    {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024}));");
  return expected;
}
export function f2e2gWorkflowCompatibility(before){
  return replace(before,'            node tools/check-f1-review-scope.mjs "$BASE" --require-f2e2f\n          else',
    '            node tools/check-f1-review-scope.mjs "$BASE" --require-f2e2f\n'+
    `          elif [ "$BASE" = "${F2E2G_REVIEW_BASE}" ]; then\n`+
    '            node tools/check-f1-review-scope.mjs "$BASE" --require-f2e2g\n          else');
}

let protectedFiles;
function protectedPaths(){
  if(!protectedFiles){
    const paths=execFileSync('git',['ls-tree','-r',F2E2G_REVIEW_BASE],
      {cwd:ROOT,encoding:'utf8'}).trim().split('\n')
      .filter(line=>line.split(' ')[1]==='blob').map(line=>line.slice(line.indexOf('\t')+1));
    const fixed=new Set(['index.html','sw.js','manifest.webmanifest','package-lock.json',
      'tools/build-online.mjs','tools/build-offline.mjs','docs/U4B2B3D-F2E2F-PRONUNCIATION-INTEGRATION.md']);
    protectedFiles=paths.filter(path=>!ALLOWED_FILES.has(path) && (
      fixed.has(path) || path.startsWith('js/') || path.startsWith('offline/') ||
      path.startsWith('sql/') || path.startsWith('supabase/') ||
      path.startsWith('tools/tests/') || path.startsWith('.github/workflows/')));
  }
  return protectedFiles;
}
export function assertF2E2gSupportingFiles(readBefore,readAfter){
  for(const path of protectedPaths())assert.equal(readAfter(path),readBefore(path),
    'F2E2g must preserve the complete existing learner, fixture and release contract: '+path);
  const record='docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md';
  assert(readAfter(record).startsWith(readBefore(record)),
    'The administrative phase record must preserve all earlier decisions and append its own bounded record');

  // Both a saved summary and its transient row can legitimately contain the
  // old prefix. Pin the seven exact-summary selectors and the one recovered
  // summary's direct status element; retain every
  // assertion, scenario, fixture value and other byte in the historical suite.
  const browser='tools/tests/u4b2b3d-quiz-ui-browser.mjs';
  const browserBefore=readBefore(browser);
  const oldLocator='pronunciationPanel(page).getByText(/Pronunciation score saved\\./).waitFor()';
  const exactLocator="pronunciationPanel(page).getByText('Pronunciation score saved. Score: 95/100.',{exact:true}).waitFor()";
  const oldRecovered="pronunciationPanel(page).getByText('Saved earlier. Your pronunciation history has the confirmed result.',{exact:true}).waitFor()";
  const exactRecovered="pronunciationPanel(page).locator(':scope > [role=\"status\"]',{hasText:/^Saved earlier\\. Your pronunciation history has the confirmed result\\.$/}).waitFor()";
  assert.equal(browserBefore.split(oldLocator).length-1,7,
    'The reviewed browser fixture must contain exactly seven ambiguous saved-summary selectors');
  assert.equal(browserBefore.split(oldRecovered).length-1,1,
    'The reviewed browser fixture must contain exactly one recovered-summary selector');
  assert.equal(readAfter(browser),browserBefore.replaceAll(oldLocator,exactLocator).replace(oldRecovered,exactRecovered),
    'Only the seven exact saved-summary selectors and one direct recovered-status selector may change in the historical browser fixture');

  const packageBefore=JSON.parse(readBefore('package.json'));
  packageBefore.scripts['test:admin-controls']='node --test tools/tests/u4b2b3d-admin-controls.test.mjs';
  packageBefore.scripts['test:admin-controls-ui']='node tools/tests/u4b2b3d-admin-ui-browser.mjs';
  packageBefore.scripts['test:quiz-saving']+=' tools/tests/u4b2b3d-admin-controls.test.mjs';
  packageBefore.scripts['test:quiz-saving-ui']+=' && npm run test:admin-controls-ui';
  assert.deepEqual(JSON.parse(readAfter('package.json')),packageBefore,
    'Only the exact additional admin test commands may change; all previous tests and dependency pins remain');

  const backend='.github/workflows/kg-u4b2-backend.yml';
  const destroy='      - name: Destroy synthetic database\n';
  const step='      - name: Verify F2E2g administrative control baselines and exact recovery\n'+
    '        run: |\n          set -euo pipefail\n'+
    '          docker exec -i kg-u4b2-test-db psql -X -v ON_ERROR_STOP=1 -U postgres -d kg_u4b2_fixture < tools/tests/u4b2-f2e2g-admin-controls.sql\n'+
    '          timeout 240s python3 tools/tests/u4b2-f2e2g-admin-controls.py\n';
  assert.equal(readAfter(backend),replace(readBefore(backend),destroy,step+destroy),
    'Database CI may only append the isolated admin baseline fixture after all previous fixtures');
  for(const path of F2E2G_COMPAT_WORKFLOWS)
    assert.equal(readAfter(path),f2e2gWorkflowCompatibility(readBefore(path)),
      'Historical CI may only add the exact-base whole-change validator: '+path);

  const dispatcher='tools/check-f1-review-scope.mjs';
  assert.equal(readAfter(dispatcher),f2e2gScopeDispatcher(readBefore(dispatcher)),
    'Every historical scope guard and dispatcher branch must remain byte-identical outside the exact admin import/branch');
  const tests='tools/tests/u4b2b3d-review-scope.test.mjs',after=readAfter(tests);
  const end=unique(after,TEST_MARKER);
  assert.equal(after.slice(0,end),f2e2gHistoricalTestPrefix(readBefore(tests)),
    'Historical scope tests may only freeze their pronunciation fixture; all assertions must remain intact');
}

export function assertF2E2gWorktree(base){
  assert.equal(base,F2E2G_REVIEW_BASE,'The administrative exception requires its exact reviewed merge base');
  const paths=execFileSync('git',['diff','--no-renames','--name-only',base],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
  const untracked=execFileSync('git',['ls-files','--others','--exclude-standard'],{cwd:ROOT,encoding:'utf8'}).trim().split('\n').filter(Boolean);
  assertF2E2gReviewFiles([...paths,...untracked]);
  const cache=new Map();
  const readBefore=path=>{
    if(!cache.has(path))cache.set(path,execFileSync('git',['show',base+':'+path],
      {cwd:ROOT,encoding:'utf8',maxBuffer:4*1024*1024}));
    return cache.get(path);
  };
  const readAfter=path=>readFileSync(new URL(path,ROOT),'utf8');
  assertF2E2gAdminHTML(readBefore('kg-chart-admin.html'),readAfter('kg-chart-admin.html'));
  assertF2E2gSupportingFiles(readBefore,readAfter);
  for(const path of NEW_FILES)assert(readAfter(path).trim(),'Required F2E2g source/test/document is missing: '+path);
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  assertF2E2gWorktree(process.argv[2]);
  console.log('F2E2G_SCOPE_PASS: exact gated admin integration; existing learner, SQL, Edge, offline and historical CI contracts preserved');
}
