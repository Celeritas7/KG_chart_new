// Extend historical phase-only CI boundaries for the explicitly reviewed F1
// component changes, while requiring all other learner source to be unchanged.
// This is a source-scope check, not authorization or physical-device evidence.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {F2E2G_REVIEW_BASE,assertF2E2gWorktree} from './check-f2e2g-admin-scope.mjs';

const ranges = [
  ['    function useLearningPath(', '\n    function LockedTopicPanel('],
  ['    function useUserRatings(', '\n    // ==========================================\n    // COMPONENTS'],
  ['    function FlashcardView(', '\n    function ProgressView('],
  // F2E1b/c: explicitly reviewed timed and colour producers only; keep Say It,
  // pronunciation, colour rendering helpers and authorization outside.
  ['    function ColourQuizView(', '\n    // ==========================================\n    // TYPING TEST (timed)'],
  ['    function SpeakView(', '\n    // ==========================================\n    // COLOUR + NOUN QUIZ'],
  ['    function TypingView(', '\n    // ==========================================\n    // CARDS:'],
  ['    function useLevels(', '\n    // ==========================================\n    // WORD BUILDER QUIZ\n'],
  ['    function WordQuizView(', '\n    // ==========================================\n    // SENTENCE QUIZ (kg_chart_sentences)\n'],
  ['    function SentenceQuizView(', '\n    // ==========================================\n    // SPEAK A PARAGRAPH (any sentence group, read in order)\n'],
  // F2E2d: only the account typing-best helpers, not typing normalization,
  // matching, settings or the shared duration/language definitions.
  ['    const TYPING_BEST_KEY =', '\n    const TYPING_LANG_TAGS ='],
  // F2E2e: preserve FlagButton, AddWordModal and Chart behavior around the
  // reviewed batch dialog. The single dialog/controller has separate bounds.
  ['    function BatchFlagModal(', '\n    function AddWordModal('],
];
const recoveryStart = '    // Separate recovery records; never reuse or clear the installed offline outbox.\n';
const script = '  <script src="./js/kg-quiz-save.js"></script>\n';
const sentenceWiring = 'sentenceAccess={props.sentenceAccess} onSessionSaved={props.onSessionSaved} />';
const keyedQuiz = '<QuizView key={`${user?.id || \'guest\'}:${selectedLanguage}`} topics=';

function uniquePosition(source, marker, optional = false) {
  const first = source.indexOf(marker);
  assert(first !== -1 || optional, 'Missing reviewed F1 source boundary: ' + marker);
  assert(first === -1 || source.indexOf(marker, first + marker.length) === -1,
    'Ambiguous reviewed F1 source boundary: ' + marker);
  return first;
}

export function normalizeF1Source(input) {
  let source = input;
  // Only the flag controller/recovery shell and single dialog may change
  // here. Reasons, keyboard/modal detection and legacy compatibility stay
  // above this boundary; FlagButton and DetailModal remain protected.
  const flagStart = uniquePosition(source,
    '    // F2E2e — exact restricted flag submissions and recovery.', true);
  const flagHeader = uniquePosition(source,
    '    // Flag one word (item), one sentence or one colour phrase ({ id, native, meaning, hint }):');
  const flagModal = uniquePosition(source, '    function FlagModal(');
  const flagButtonHeader = uniquePosition(source, '    // Small 🚩 for quiz / Speak screens');
  const singleFlagStart = flagStart === -1 ? flagHeader : flagStart;
  assert(singleFlagStart <= flagHeader && flagHeader < flagModal && flagModal < flagButtonHeader,
    'Invalid reviewed flag component boundary');
  source = source.slice(0, singleFlagStart) + '    /* reviewed flag controller and single dialog */\n' + source.slice(flagButtonHeader);
  // The new account preference controller sits beside AudioControls. Keep
  // SpeakButton, Header, AuthContext and all authentication code outside.
  const preferenceStart = uniquePosition(source,
    '    // F2E2d — shared account preference state and exact recovery.', true);
  const audioHeader = uniquePosition(source,
    '    // Header: ♀/♂ voice + auto-play mute. Saved on the account (kg_chart_user_prefs).');
  const audioControls = uniquePosition(source, '    function AudioControls(');
  const authHeader = uniquePosition(source,
    '\n    // ==========================================\n    // AUTH CONTEXT\n');
  const audioStart = preferenceStart === -1 ? audioHeader : preferenceStart;
  assert(audioStart <= audioHeader && audioHeader < audioControls && audioControls < authHeader,
    'Invalid reviewed account preference component boundary');
  source = source.slice(0, audioStart) + '    /* reviewed account preference components */\n' + source.slice(authHeader);
  // Old unowned storage must remain available for later reconciliation.
  uniquePosition(source, "    const TYPING_BEST_KEY = 'kg_chart_typing_best';");
  uniquePosition(source, script, true);
  source = source.replace(script, '');
  const recovery = uniquePosition(source, recoveryStart, true);
  if (recovery !== -1) {
    const end = uniquePosition(source, '    function WordQuizView(');
    assert(end > recovery, 'Recovery helpers must precede the word quiz');
    source = source.slice(0, recovery) + source.slice(end);
  }
  for (const [startMarker, endMarker] of ranges) {
    const start = uniquePosition(source, startMarker);
    const end = uniquePosition(source, endMarker);
    assert(end > start, 'Invalid F1 source range: ' + startMarker);
    source = source.slice(0, start) + '    /* reviewed F1 component */\n' + source.slice(end);
  }
  // F2E2e: an exact standalone recovery panel is the only AppContent edit.
  // Normalize it first so the earlier preference wiring's position checks
  // still protect the unchanged surrounding providers and panel.
  const flagPanel = '          <FlagRecoveryPanel user={user} languageCode={selectedLanguage} policy={policy} />\n';
  const preferencePanel = '          <PreferenceRecoveryPanel flow={preferences} />\n';
  const flagPanelAt = uniquePosition(source, flagPanel, true);
  assert((flagStart !== -1) === (flagPanelAt !== -1), 'Flag recovery controller and AppContent panel wiring must be complete');
  if (flagPanelAt !== -1) {
    uniquePosition(source, flagPanel + preferencePanel);
    source = source.replace(flagPanel + preferencePanel, preferencePanel);
  }
  // Safari pointer activation does not reliably focus the report button.
  // Admit this one focus call without opening its styling or callbacks.
  const focusedFlagButton = 'onClick={(e) => { e.stopPropagation(); e.currentTarget.focus({ preventScroll: true }); onClick(); }} title="Flag wrong Devanagari, word, picture…"';
  const originalFlagButton = 'onClick={(e) => { e.stopPropagation(); onClick(); }} title="Flag wrong Devanagari, word, picture…"';
  uniquePosition(source, focusedFlagButton, true);
  source = source.replace(focusedFlagButton, originalFlagButton);
  // F2E2d: admit only the complete preference controller/provider/panel wiring
  // at its reviewed AppContent positions. App authorization and navigation
  // remain byte-for-byte protected, including when a marker is moved.
  const oldPreferenceEffect = '      useEffect(() => { if (user) window.KGAudio.initPrefs(supabase, user.id); }, [user]);\n';
  const preferenceWiring = [
    ['      const preferences = usePersonalPreferences(user, policy, verified);\n',
      '      const verified = !access.loading && !access.error && window.KGLearnerAccess.ready(policy);\n', ''],
    ['        <KGPreferenceContext.Provider value={preferences}>\n',
      '      return (\n', '        <RulesContext.Provider value={rules}>\n'],
    ['        </KGPreferenceContext.Provider>\n',
      '        </RulesContext.Provider>\n', '      );'],
    ['          <PreferenceRecoveryPanel flow={preferences} />\n',
      '', '          <PictureDownloads vocabulary={vocabulary} loading={loadingVocab || !priv.loaded} />\n'],
  ];
  const preferenceParts = preferenceWiring.map(([marker]) => uniquePosition(source, marker, true));
  const oldPreferenceAt = uniquePosition(source, oldPreferenceEffect, true);
  if (preferenceParts.some(at => at !== -1)) {
    assert(preferenceParts.every(at => at !== -1) && oldPreferenceAt === -1,
      'Preference AppContent wiring must be complete and replace the legacy init effect');
    for (const [marker, before, after] of preferenceWiring) {
      uniquePosition(source, before + marker + after);
      source = source.replace(before + marker + after, before + after);
    }
  } else {
    assert(oldPreferenceAt !== -1, 'Missing preference AppContent wiring');
    source = source.replace(oldPreferenceEffect, '');
  }
  // Only the exact F2E2a AppContent rating wiring may change.
  const ratingWiring = [
    ['const { ratings, ratingsLoaded, updateRating, clearRating, ratingFlow } = useUserRatings(selectedLanguage, policy);',
      'const { ratings, ratingsLoaded, updateRating, clearRating } = useUserRatings(selectedLanguage);'],
    ['          <RatingRecoveryPanel flow={ratingFlow} vocabulary={vocabulary} />\n',''],
    ["<FlashcardView key={\`${user?.id || 'guest'}:${selectedLanguage}:${policy.state === 'restricted' ? policy.revision : 'legacy'}\`} topics=",
      '<FlashcardView key={selectedLanguage} topics='],
    [" restrictedRatings={policy.state === 'restricted'} />",' />'],
  ];
  for(const [next,old] of ratingWiring){
    uniquePosition(source,next,true);source=source.replace(next,old);
  }
  // F2E2a-R1: transient focus origins at the two existing Chart rating
  // callsites and visibility of the inline strip on focus. Keep the rest of
  // VocabCard and DetailModal protected.
  const ratingOrigins = [
    ['onClick={(e) => { e.stopPropagation(); onRate(item.id, r.id, undefined, e.currentTarget); }}',
      'onClick={(e) => { e.stopPropagation(); onRate(item.id, r.id); }}'],
    ['onClick={(e) => onRate(item.id, r.id, undefined, e.currentTarget)}',
      'onClick={() => onRate(item.id, r.id)}'],
    ['className="absolute bottom-0 left-0 right-0 bg-white/95 border-t border-gray-200 p-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"',
      'className="absolute bottom-0 left-0 right-0 bg-white/95 border-t border-gray-200 p-2 opacity-0 group-hover:opacity-100 transition-opacity"'],
  ];
  for(const [next,old] of ratingOrigins){
    uniquePosition(source,next,true);source=source.replace(next,old);
  }
  // F2E2b: restricted path helper and recovery panel, exact callsite only.
  const completionStart = '    // F2E2b: this hook is inactive for the activation-off legacy path.';
  const at = uniquePosition(source, completionStart, true);
  if(at!==-1){
    // Locate the end via the unchanged LockedTopicPanel boundary rather than
    // any other reviewed component placeholder.
    const boundary=uniquePosition(source,'\n    function LockedTopicPanel(');
    assert(boundary>at);
    source=source.slice(0,at)+'    /* reviewed F1 component */\n'+source.slice(boundary);
  }
  const completionWiring=[
    ['const path = useLearningPath({ user, languageCode: selectedLanguage, topics, vocabulary, rules, policy });',
      'const path = useLearningPath({ user, languageCode: selectedLanguage, topics, vocabulary, rules });'],
    ['          <CompletionRecoveryPanel flow={path.completionFlow} topics={topics} />\n',''],
    ['            ) : path.error ? (\n              <div role="alert" className="max-w-2xl mx-auto p-6">Confirmed learning path unavailable. Reconnect and refresh progress.</div>\n',''],
  ];
  for(const [next,old] of completionWiring){
    uniquePosition(source,next,true);source=source.replace(next,old);
  }
  uniquePosition(source, sentenceWiring, true);
  source = source.replace(sentenceWiring, 'sentenceAccess={props.sentenceAccess} />');
  uniquePosition(source, keyedQuiz, true);
  return source.replace(keyedQuiz, '<QuizView topics=');
}

// R1 is an independently reviewed exception, not an extension of F1.
const R1_REVIEW_BASE = '409884a29a8d84f7efd34bca429fc8cc507b229c';
function normalizeR1Source(input) {
  let source = input;
  for (const [startMarker, endMarker] of [
    ['    function AuthProvider({ children }) {', '\n    // ==========================================\n    // U3C1: VERIFIED, PER-ACCOUNT LEARNER VIEW'],
    ['    function useLearnerAccess(user) {', '\n    // U3C2: separate sentence-group authorization.'],
    ['    function AuthGate({ children }) {', '\n    function App() {'],
  ]) {
    const start = uniquePosition(source, startMarker), end = uniquePosition(source, endMarker);
    assert(end > start, 'Invalid R1 source boundary');
    source = source.slice(0, start) + '    /* reviewed R1 boundary */\n' + source.slice(end);
  }
  return source;
}

export function assertR1ReviewScope(before, after) {
  assert(after.includes('const U3C1_SCOPED_UI_ENABLED = false;'), 'Restricted UI activation must remain OFF');
  assert.equal(normalizeR1Source(before), normalizeR1Source(after),
    'R1 changes outside the reviewed auth provider, auth gate and access snapshot hook are forbidden');
}

// R2 changes the modal lifecycle only. Mutation controllers, flag forms,
 // AppContent, navigation and activation are byte-for-byte protected.
const R2_REVIEW_BASE = '4c30d649c57c023410bbde0e72bfda155adf0da3';
function normalizeR2Source(input) {
  let source = input;
  const helper = uniquePosition(source,'    // R2: shared modal ownership for rating review and single/batch flags.',true);
  const rating = uniquePosition(source,'    function RatingConfirmationDialog(');
  const ratingEnd = uniquePosition(source,'\n    function RatingRecoveryPanel(');
  const start = helper === -1 ? rating : helper;
  assert(start <= rating && rating < ratingEnd,'Invalid R2 rating modal boundary');
  source = source.slice(0,start)+'    /* reviewed R2 rating modal */\n'+source.slice(ratingEnd);
  const flag = uniquePosition(source,'    function FlagDialogShell(');
  const end = uniquePosition(source,'\n    function FlagDraftStatus(');
  assert(end > flag,'Invalid R2 flag modal boundary');
  return source.slice(0,flag)+'    /* reviewed R2 flag modal */\n'+source.slice(end);
}
export function assertR2ReviewScope(before,after) {
  assert(after.includes('const U3C1_SCOPED_UI_ENABLED = false;'),'Restricted UI activation must remain OFF');
  assert.equal(normalizeR2Source(before),normalizeR2Source(after),'R2 must not change unrelated learner source or mutation controllers');
}

// R1A is pinned to the reviewed offline-auth checkpoint. Canonical learner
// source, audio, recovery, pack/sync/quiz data paths and activation stay closed.
const R1A_REVIEW_BASE = '3b593cdc5e293d81e82c1d29583b8bdce50898cf';
const R1A_WORKFLOWS = [
  ".github/workflows/kg-u3d1-offline-policy.yml",
  ".github/workflows/kg-u3d2a-scoped-pack.yml",
  ".github/workflows/kg-u3d2b1-private-media-stage.yml",
  ".github/workflows/kg-u3d2b2-private-playback.yml",
  ".github/workflows/kg-u3d3a-outbox-hold.yml",
  ".github/workflows/kg-u3d3b-restricted-bundles.yml",
  ".github/workflows/kg-u3d3c-restricted-sync.yml",
  ".github/workflows/kg-u4a-device-acceptance.yml"
];
const R1A_NEW_FILES = [
  "docs/R1A-OFFLINE-AUTH-LIFECYCLE.md",
  "tools/tests/c3b-browser.mjs",
  "tools/tests/r1a-offline-auth-browser.mjs"
];
const R1A_ALLOWED_FILES = new Set([...R1A_NEW_FILES,...R1A_WORKFLOWS,
  'offline/runtime.js','tools/check-f1-review-scope.mjs','tools/tests/u4b2b3d-review-scope.test.mjs']);
const R1A_FLAGS=['U3D1_OFFLINE_ACCESS_ENABLED','U3D2_SCOPED_PACK_PREVIEW_ENABLED',
  'U3D2B1_PRIVATE_MEDIA_STAGE_ENABLED','U3D2B2_PRIVATE_OFFLINE_PLAYBACK_ENABLED',
  'U3D3A_OUTBOX_HOLD_ENABLED','U3D3B_RESTRICTED_PACKS_ENABLED','U3D3C_RESTRICTED_SYNC_ENABLED'];

function normalizeR1ARuntime(input) {
  let source=input;
  const declarations=uniquePosition(source,'  let accountEpoch=0;');
  const flags=uniquePosition(source,'  // U3D1: OFF by default.');
  assert(flags>declarations,'Invalid R1A auth generation declaration boundary');
  source=source.slice(0,declarations)+'  /* reviewed R1A auth generations */\n'+source.slice(flags);
  for(const name of ['kg_chart_is_allowed','kg_chart_is_admin']){
    const old="    if(name==='"+name+"')";
    const next="    if(!navigator.onLine && name==='"+name+"')";
    const before=uniquePosition(source,old,true),after=uniquePosition(source,next,true);
    assert((before===-1)!==(after===-1),'Missing or duplicate reviewed local auth RPC');
    source=source.replace(next,old);
  }
  const helpers=uniquePosition(source,'  const callbackPending=()=>',true);
  const wrap=uniquePosition(source,'  function wrapClient(client) {');
  const media=uniquePosition(source,'  async function readMedia(url) {');
  const start=helpers===-1?wrap:helpers;
  assert(start<=wrap&&wrap<media,'Invalid R1A adapter boundary');
  source=source.slice(0,start)+'  /* reviewed R1A adapter/enrollment/lock/pack metadata */\n'+source.slice(media);
  const languages=uniquePosition(source,'  async function listLanguages() {');
  const settings=uniquePosition(source,'  function openSettings() {');
  assert(settings>languages,'Invalid R1A owner language metadata boundary');
  source=source.slice(0,languages)+'  /* reviewed R1A language metadata */\n'+source.slice(settings);
  const record=uniquePosition(source,"      const record=await get('enroll:'+previous);");
  const local=uniquePosition(source,'    if(currentEnrollment()) {\n      await loadPacks();');
  assert(local>record,'Invalid R1A cold-start enrollment boundary');
  return source.slice(0,record)+'      /* reviewed R1A cold-start enrollment */\n'+source.slice(local);
}

export function assertR1ARuntimeReviewScope(before,after){
  for(const flag of R1A_FLAGS)uniquePosition(after,'const '+flag+' = false;');
  assert.equal(normalizeR1ARuntime(before),normalizeR1ARuntime(after),
    'R1A must not change recovery, pack or queue protocols, local authorization flags or unrelated runtime paths');
}

function assertR1AFileScope(base){
  const paths=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  for(const path of paths)assert(R1A_ALLOWED_FILES.has(path),'Unreviewed R1A file: '+path);
  // The legacy workflow path guards may admit these exact reviewed files,
  // but no permission, trigger, test execution or deny-list changes.
  for(const path of R1A_WORKFLOWS){
    const before=execFileSync('git',['show',base+':'+path],{encoding:'utf8'});
    const lines=before.split('\n');
    const matches=lines.map((line,i)=>line.includes('offline/runtime.js|')&&line.trimEnd().endsWith(')')?i:-1).filter(i=>i>=0);
    assert.equal(matches.length,1,'Unexpected workflow scope guard: '+path);
    const i=matches[0], line=lines[i];
    const allowed=[...R1A_NEW_FILES,...R1A_WORKFLOWS].filter(file=>!line.split('|').map(x=>x.trim().replace(/\)$/,'')).includes(file));
    lines[i]=line.slice(0,-1)+'|'+allowed.join('|')+')';
    assert.equal(readFileSync(path,'utf8'),lines.join('\n'),'R1A workflow may only add exact review paths: '+path);
  }
}

// R1B is independently pinned to the merged R1A checkpoint. It admits
// recovery ownership and cancellation only, not further auth or queue changes.
const R1B_REVIEW_BASE='743c87008e6874146e5fa507e61a4eac4477a6e0';
const R1B_ALLOWED_FILES=new Set([
  'offline/runtime.js','offline/tests/quiz-save-queue.test.mjs',
  'tools/check-f1-review-scope.mjs','tools/tests/u4b2b3d-review-scope.test.mjs',
]);

function normalizeR1BRuntime(input){
  let source=input;
  const oldLock='    accountEpoch++;readinessReport=null;heldOutboxReview=null;';
  const newLock='    accountEpoch++;cancelRecoveryTransactions();readinessReport=null;heldOutboxReview=null;';
  const oldAt=uniquePosition(source,oldLock,true),newAt=uniquePosition(source,newLock,true);
  assert((oldAt===-1)!==(newAt===-1),'Missing or duplicate recovery cancellation hook');
  source=source.replace(newLock,oldLock);
  const recoveryHelper=uniquePosition(source,'  // R1B: immutable recovery ownership and cancellable IDB transactions.',true);
  const exportAt=uniquePosition(source,'  async function exportRecovery() {');
  const importAt=uniquePosition(source,'  async function importRecovery(file) {');
  const end=uniquePosition(source,'  const esc =');
  const start=recoveryHelper===-1?exportAt:recoveryHelper;
  assert(start<=exportAt&&exportAt<importAt&&importAt<end,'Invalid R1B recovery boundary');
  source=source.slice(0,start)+'  /* reviewed recovery ownership */\n'+source.slice(end);
  const uiHelper=uniquePosition(source,'    const runRecovery=action=>{',true);
  const exportUI=uniquePosition(source,"    node.querySelector('#kg-export')?.addEventListener('click',");
  const importUI=uniquePosition(source,"    node.querySelector('#kg-import')?.addEventListener('change',");
  const afterUI=uniquePosition(source,"    node.querySelector('#kg-auto')?.addEventListener('change',");
  const uiStart=uiHelper===-1?exportUI:uiHelper;
  assert(uiStart<=exportUI&&exportUI<importUI&&importUI<afterUI,'Invalid recovery panel boundary');
  return source.slice(0,uiStart)+'    /* reviewed recovery error presentation */\n'+source.slice(afterUI);
}
export function assertR1BRuntimeReviewScope(before,after){
  for(const flag of R1A_FLAGS)uniquePosition(after,'const '+flag+' = false;');
  assert.equal(normalizeR1BRuntime(before),normalizeR1BRuntime(after),
    'R1B must not change authentication, sync, pack, quiz, outbox or unrelated runtime paths');
}
function assertR1BFileScope(base){
  const paths=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  for(const path of paths)assert(R1B_ALLOWED_FILES.has(path),'Unreviewed R1B file: '+path);
}

// R2A only admits normal keyboard focus in the shared Tab handler.
const R2A_REVIEW_BASE='5971336147dbd395ce53b9c1a5b4722201fe15a1';
const R2A_ALLOWED_FILES=new Set([
  'index.html','tools/tests/u4b2b3d-quiz-ui-browser.mjs',
  'tools/check-f1-review-scope.mjs','tools/tests/u4b2b3d-review-scope.test.mjs',
]);
export function assertR2AReviewScope(before,after){
  const oldLine='          controls[next].focus({preventScroll:true});';
  const newLine='          controls[next].focus();';
  uniquePosition(before,oldLine);
  uniquePosition(after,newLine);
  assert.equal(after,before.replace(oldLine,newLine),
    'R2A must change only the shared keyboard Tab focus call');
  assert(after.includes('const U3C1_SCOPED_UI_ENABLED = false;'),'Scoped UI activation must remain OFF');
}
function assertR2AFileScope(base){
  const paths=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  for(const path of paths)assert(R2A_ALLOWED_FILES.has(path),'Unreviewed R2A file: '+path);
}

// R3 corrects only preference archive/recovery lifecycle, not other save
// modules, quiz producers, authorization, media or the installed outbox.
const R3_REVIEW_BASE='9ef5b183dec16eef5b1f32d365112a16fb148169';
const R3_ALLOWED_FILES=new Set([
  'index.html','js/kg-quiz-save.js','tools/tests/u4b2b3d-quiz-save.test.mjs',
  'tools/tests/u4b2b3d-quiz-ui-browser.mjs','tools/check-f1-review-scope.mjs',
  'tools/tests/u4b2b3d-review-scope.test.mjs',
]);
function replaceR3Boundary(source,first,last){
  const start=uniquePosition(source,first),end=uniquePosition(source,last);
  assert(end>start,'Invalid R3 recovery boundary');
  return source.slice(0,start)+'/* reviewed preference archive lifecycle */\n'+source.slice(end);
}
export function assertR3ReviewScope(before,after,helperBefore,helperAfter){
  assert(after.includes('const U3C1_SCOPED_UI_ENABLED = false;'),'Scoped UI activation must remain OFF');
  const normalizeApp=source=>replaceR3Boundary(source,'    const preferenceMemory = new Map();','    function PreferenceRecoveryPanel({ flow }) {');
  const normalizeHelper=source=>replaceR3Boundary(source,'// F2E2d: account-wide, versioned preference events.','// F2E2e: immutable authored flag selections');
  assert.equal(normalizeApp(before),normalizeApp(after),'R3 must not change unrelated learner source or preference UI');
  assert.equal(normalizeHelper(helperBefore),normalizeHelper(helperAfter),'R3 must not change other mutation or recovery protocols');
}
function assertR3FileScope(base){
  const paths=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  for(const path of paths)assert(R3_ALLOWED_FILES.has(path),'Unreviewed R3 file: '+path);
}

// R2B retains R2 ownership and R2A traversal, changing only the two shared
// dialog entry callbacks used by opening, queue promotion and redirection.
const R2B_REVIEW_BASE='2cb16cdb8f32626ed04d2045552707c09484b14c';
const R2B_ALLOWED_FILES=new Set([
  'index.html','tools/tests/u4b2b3d-quiz-ui-browser.mjs',
  'tools/check-f1-review-scope.mjs','tools/tests/u4b2b3d-review-scope.test.mjs',
  'docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',
]);
export function assertR2BReviewScope(before,after){
  const changes=[
    [
      '      const focusInside=()=>((busy || cancelButton.current?.disabled)?dialog.current:cancelButton.current)?.focus({preventScroll:true});',
      '      const focusInside=()=>((busy || cancelButton.current?.disabled)?dialog.current:cancelButton.current)?.focus();',
    ],
    [
      '        (close || dialog.current)?.focus({preventScroll:true});',
      '        (close || dialog.current)?.focus();',
    ],
  ];
  let expected=before;
  for(const [oldLine,newLine] of changes){
    uniquePosition(before,oldLine);
    uniquePosition(after,newLine);
    expected=expected.replace(oldLine,newLine);
  }
  assert.equal(after,expected,'R2B must change only the rating and flag dialog entry focus calls');
  assert(after.includes('const U3C1_SCOPED_UI_ENABLED = false;'),'Scoped UI activation must remain OFF');
}
function assertR2BFileScope(base){
  const paths=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  for(const path of paths)assert(R2B_ALLOWED_FILES.has(path),'Unreviewed R2B file: '+path);
}

// R3A only changes preference storage ordering and its completion witness.
// Keep provenance validation, remote mutation protocols and all consumers intact.
const R3A_REVIEW_BASE='304c4967ead31b99e0b501873f4af15634b6c598';
const R3A_ALLOWED_FILES=new Set([
  'js/kg-quiz-save.js','tools/tests/u4b2b3d-quiz-save.test.mjs',
  'tools/tests/u4b2b3d-quiz-ui-browser.mjs','tools/check-f1-review-scope.mjs',
  'tools/tests/u4b2b3d-review-scope.test.mjs','docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',
]);
function normalizeR3AHelper(source){
  const first=uniquePosition(source,'// F2E2d: account-wide, versioned preference events.');
  const last=uniquePosition(source,'// F2E2e: immutable authored flag selections');
  assert(last>first,'Invalid R3A preference module boundary');
  let preference=source.slice(first,last);
  const oldExport='    storagePrefix:PREFIX,archivePrefix:ARCHIVE};';
  const newExport='    storagePrefix:PREFIX,archivePrefix:ARCHIVE,completionPrefix:COMPLETE};';
  const oldAt=uniquePosition(preference,oldExport,true),newAt=uniquePosition(preference,newExport,true);
  assert((oldAt===-1)!==(newAt===-1),'Missing or ambiguous R3A storage exports');
  preference=preference.replace(newExport,oldExport);
  const validation=uniquePosition(preference,'  function validate(e){');
  const start=uniquePosition(preference,"  const key=e=>PREFIX+e.ownerId+':'+e.eventId;");
  const store=uniquePosition(preference,'  function createStore(');
  const end=uniquePosition(preference,"  const rpcError=e=>['40001','23505'].includes(e?.code)\n");
  const exports=uniquePosition(preference,'  root.KGPreferenceSave={createStore,parseState,read,save,validate,typingKey,instant,\n');
  assert(validation<start&&start<store&&store<end&&end<exports,'Invalid R3A storage boundary');
  preference=preference.slice(0,start)+'/* reviewed preference storage ordering */\n'+preference.slice(end);
  return source.slice(0,first)+preference+source.slice(last);
}
export function assertR3AReviewScope(before,after,helperBefore,helperAfter){
  assert.equal(after,before,'R3A canonical learner source, including R2B and all consumers, must be unchanged');
  assert(after.includes('const U3C1_SCOPED_UI_ENABLED = false;'),'Scoped UI activation must remain OFF');
  assert.equal(normalizeR3AHelper(helperAfter),normalizeR3AHelper(helperBefore),
    'R3A must preserve provenance validation, existing storage namespaces, remote save protocols and other helper modules');
}
function assertR3AFileScope(base){
  const paths=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  for(const path of paths)assert(R3A_ALLOWED_FILES.has(path),'Unreviewed R3A file: '+path);
}

// R4A has four new, explicitly bounded continuity helpers. All existing
// source, including the exact added callsite fences and retained-tree wiring,
// is fingerprinted after removing those helpers. This is intentionally stricter
// than opening the whole access hook, save controller, quiz or AppContent.
// Refresh the callsite pin only after reviewing each change against the base;
// never derive an expected fingerprint from the file being checked at runtime.
const R4A_REVIEW_BASE='a7a4f307a669566a0be5b6c61cb2facfbdf3ac63';
const R4A_BASE_SOURCE_SHA256='cd858316835a799de0ada5cd73ed679172d17aa99a3ee71a757184e570ce01f0';
const R4A_REVIEWED_CALLSITES_SHA256='3e58b37d9277afafc440be118899ad09a1bf9e6da612ade7fed77e64f59aeee6';
const R4A_ALLOWED_FILES=new Set([
  'index.html','tools/tests/u4b2b3d-quiz-ui-browser.mjs',
  'offline/tests/typing-topic.test.mjs',
  'tools/check-f1-review-scope.mjs','tools/tests/u4b2b3d-review-scope.test.mjs',
  'docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',
]);
const R4A_NEW_BLOCKS=[
  [
    "    // R4A: a retained study tree is presentation, never an authorization cache.\n",
    "    function useLearnerAccess(user) {"
  ],
  [
    "      // R4A: retain the opening order and editor state while verification\n",
    "      let rootState = null, revision = 0, redirecting = false;"
  ],
  [
    "      const hold = () => {\n",
    "      const add = entry => {"
  ],
  [
    "      // R4A: keep only captured word/typing presentation through verification.\n",
    "      const screen = (() => {"
  ]
];
const sourceFingerprint=source=>createHash('sha256').update(source).digest('hex');
function r4aReviewedCallsites(source){
  for(const [first,last] of R4A_NEW_BLOCKS){
    const start=uniquePosition(source,first),end=uniquePosition(source,last);
    assert(end>start,'Invalid R4A continuity boundary');
    source=source.slice(0,start)+source.slice(end);
  }
  return source;
}
export function assertR4AReviewScope(before,after,helperBefore,helperAfter){
  assert.equal(sourceFingerprint(before),R4A_BASE_SOURCE_SHA256,'R4A requires the reviewed merged R3A checkpoint');
  uniquePosition(after,'const U3C1_SCOPED_UI_ENABLED = false;');
  assert.equal(sourceFingerprint(r4aReviewedCallsites(after)),R4A_REVIEWED_CALLSITES_SHA256,
    'R4A must preserve the exact reviewed callsite fences and all source outside its new continuity helpers');
  assert.equal(helperAfter,helperBefore,'R4A must preserve every save, recovery and archive protocol byte');
}
// The extracted legacy TypingView fixture needs only the new context and
// layout-hook stub. Its topic, storage and producer assertions stay exact.
export function assertR4ATypingFixtureScope(before,after){
  const insertions=[
    ['    useContext:c=>c, useRef:value=>refs[refCursor++]||=( {current:value} ),\n','    useLayoutEffect(){},\n'],
    ['    KGPreferenceContext:null,KGMediaScopeContext:null,useContext:c=>c,\n','    KGStudyActivityContext:null,\n'],
  ];
  let expected=before;
  for(const [anchor,addition] of insertions){
    uniquePosition(before,anchor);uniquePosition(after,anchor+addition);
    expected=expected.replace(anchor,anchor+addition);
  }
  assert.equal(after,expected,'R4A may add only legacy fixture context/layout stubs, preserving every existing assertion');
}
export function assertR4AReviewFiles(paths){
  for(const path of paths)assert(R4A_ALLOWED_FILES.has(path),'Unreviewed R4A file: '+path);
}
function assertR4AFileScope(base){
  const paths=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  assertR4AReviewFiles(paths);
  const typingFixture='offline/tests/typing-topic.test.mjs';
  const originalFixture=execFileSync('git',['show',base+':'+typingFixture],{encoding:'utf8'});
  assertR4ATypingFixtureScope(originalFixture,readFileSync(typingFixture,'utf8'));
  for(const path of ['js/kg-quiz-save.js','offline/runtime.js','js/kg-audio.js']){
    const original=execFileSync('git',['show',base+':'+path],{encoding:'utf8',maxBuffer:1024*1024});
    assert.equal(readFileSync(path,'utf8'),original,'R4A must preserve '+path);
  }
}

// R4B reviews the finite sentence-group continuity diff against merged R4A.
// Pin every canonical source byte after that review instead of opening whole
// quiz, navigation or authority regions. A later source edit needs another
// explicit review and pin; this fingerprint is never derived at check time.
const R4B_REVIEW_BASE='be6981437a5c40b6b153f5f17edda94de0ae9c8b';
const R4B_BASE_SOURCE_SHA256='fba37bfa3b950a8b9e4b81e3520d42f88bef28b581fba57960c430973c00f741';
const R4B_REVIEWED_SOURCE_SHA256='1ff1d93ad3c4c79aede901b2af944db5aec8612d2863f05190e58c2444576321';
const R4B_ALLOWED_FILES=new Set([
  'index.html','tools/tests/u4b2b3d-quiz-ui-browser.mjs',
  'tools/check-f1-review-scope.mjs','tools/tests/u4b2b3d-review-scope.test.mjs',
  'docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',
]);
export function assertR4BReviewScope(before,after,helperBefore,helperAfter){
  assert.equal(sourceFingerprint(before),R4B_BASE_SOURCE_SHA256,
    'R4B requires the reviewed merged R4A checkpoint');
  uniquePosition(after,'const U3C1_SCOPED_UI_ENABLED = false;');
  assert.equal(sourceFingerprint(after),R4B_REVIEWED_SOURCE_SHA256,
    'R4B must preserve the exact independently reviewed sentence-group continuity diff and all remaining source');
  assert.equal(helperAfter,helperBefore,'R4B must preserve every save, recovery and archive protocol byte');
}
export function assertR4BReviewFiles(paths){
  for(const path of paths)assert(R4B_ALLOWED_FILES.has(path),'Unreviewed R4B file: '+path);
}
function assertR4BFileScope(base){
  const paths=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  assertR4BReviewFiles(paths);
  for(const path of ['js/kg-quiz-save.js','offline/runtime.js','js/kg-audio.js',
    'js/kg-learner-access.js','js/kg-sentence-access.js','offline/tests/typing-topic.test.mjs']){
    const original=execFileSync('git',['show',base+':'+path],{encoding:'utf8',maxBuffer:1024*1024});
    assert.equal(readFileSync(path,'utf8'),original,'R4B must preserve '+path);
  }
}


// F4 adds only the exact navigation adapter and the two reviewed callsites.
const F4_REVIEW_BASE='048cee4278e8f052711b047fe7415276bfe3a444';
const F4_NAVIGATION_EDITS=[
  [
    "      // Pending group verification is not a revocation of the saved Quiz view.",
    "      // F4: navigation shares the rendered scope, but rechecks live authority\n      // at activation in case a refresh has already invalidated the old button.\n      const canNavigateView = view => (!U3C1_SCOPED_UI_ENABLED || access.isCurrent(policy)) &&\n        window.KGLearnerAccess.canView(policy, view, sentenceAccess.isCurrent() ? sentenceAccess : null);\n      // Pending group verification is not a revocation of the saved Quiz view."
  ],
  [
    "activeView={selectedView} onViewChange={view => { if (window.KGLearnerAccess.canView(policy, view)) setActiveView(view); }}",
    "activeView={selectedView} onViewChange={view => { if (canNavigateView(view)) setActiveView(view); }}"
  ],
  [
    "onGoQuiz={window.KGLearnerAccess.canView(policy, 'quiz') ? () => setActiveView('quiz') : null}",
    "onGoQuiz={canNavigateView('quiz') ? () => { if (canNavigateView('quiz')) setActiveView('quiz'); } : null}"
  ]
];
const F4_ALLOWED_FILES=new Set([
  'index.html','tools/tests/u4b2b3d-quiz-ui-browser.mjs',
  'tools/check-f1-review-scope.mjs','tools/tests/u4b2b3d-review-scope.test.mjs',
  'docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',
]);
export function assertF4ReviewScope(before,after){
  assert.equal(sourceFingerprint(before),R4B_REVIEWED_SOURCE_SHA256,
    'F4 requires the reviewed merged R4B checkpoint');
  let expected=before;
  for(const [oldLine,newLine] of F4_NAVIGATION_EDITS){
    uniquePosition(expected,oldLine);uniquePosition(after,newLine);
    expected=expected.replace(oldLine,()=>newLine);
  }
  uniquePosition(after,'const U3C1_SCOPED_UI_ENABLED = false;');
  assert.equal(after,expected,'F4 must preserve all source except the exact verified navigation edits');
}
export function assertF4ReviewFiles(paths){
  for(const path of paths)assert(F4_ALLOWED_FILES.has(path),'Unreviewed F4 file: '+path);
}
function assertF4FileScope(base){
  const paths=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  assertF4ReviewFiles(paths);
  for(const path of ['js/kg-quiz-save.js','offline/runtime.js','js/kg-audio.js',
    'js/kg-learner-access.js','js/kg-sentence-access.js','offline/tests/typing-topic.test.mjs']){
    const original=execFileSync('git',['show',base+':'+path],{encoding:'utf8',maxBuffer:1024*1024});
    assert.equal(readFileSync(path,'utf8'),original,'F4 must preserve '+path);
  }
}


// R4C is pinned to the merged F4 source. Apply exact reviewed replacements
// to the two catalog loaders and topic selection only; no broad regions.
const R4C_REVIEW_BASE='d482a4ff107652f314860a7f589a1631262433a5';
const R4C_CATALOG_EDITS=[
  [
    "      const [loadedFor, setLoadedFor] = useState(null);",
    "      const [loadedFor, setLoadedFor] = useState(null);\n      const [confirmed, setConfirmed] = useState(false);"
  ],
  [
    "        setLoading(true);\n        setLoadedFor(null);",
    "        setLoading(true);\n        setLoadedFor(null);\n        setConfirmed(false);"
  ],
  [
    "            setLoadedFor(scope);\n            setLoading(false);",
    "            setConfirmed(!error && Array.isArray(data));\n            setLoadedFor(scope);\n            setLoading(false);"
  ],
  [
    "        loading: !!scope && (loading || loadedFor !== scope),",
    "        loading: !!scope && (loading || loadedFor !== scope),\n        confirmed: !!scope && loadedFor === scope && !loading && confirmed,"
  ]
];
const R4C_SELECTION_EDITS=[
  [
    "const { topics: allTopics, loading: loadingTopics } = useTopics",
    "const { topics: allTopics, loading: loadingTopics, confirmed: topicsConfirmed } = useTopics"
  ],
  [
    "const { vocabulary: allVocabulary, loading: loadingVocab } = useVocabulary",
    "const { vocabulary: allVocabulary, loading: loadingVocab, confirmed: vocabularyConfirmed } = useVocabulary"
  ],
  [
    "      const visibleTopics = path.topics;\n      const fontClassApp",
    "      const visibleTopics = path.topics;\n      // R4C: the intended topic is a preference, never an authorization cache.\n      // Temporary catalog/private/path gaps do not prove the topic was removed.\n      const scopedTopicSelection = policy?.state === 'restricted';\n      const topicSelectionReady = !scopedTopicSelection || (!loadingLangs &&\n        topicsConfirmed && vocabularyConfirmed && priv.loaded && !priv.error &&\n        !path.loading && !path.error && rules.loaded);\n      const activeTopicVisible = visibleTopics.some(t => t.id === activeTopic);\n      const fontClassApp"
  ],
  [
    "      useEffect(() => { if (verified && selectedLanguage && activeTopic) saveToStorage(STORAGE_KEYS.topic, activeTopic); },\n        [verified, selectedLanguage, activeTopic]);",
    "      useEffect(() => {\n        if (!verified || !selectedLanguage || !activeTopic) return;\n        if (scopedTopicSelection && (!topicSelectionReady || !access.isCurrent(policy) || !activeTopicVisible)) return;\n        saveToStorage(STORAGE_KEYS.topic, activeTopic);\n      }, [verified, selectedLanguage, activeTopic, scopedTopicSelection, topicSelectionReady, activeTopicVisible, policy]);"
  ],
  [
    "      useEffect(() => {\n        if (!verified || !selectedLanguage) return;\n        if (visibleTopics.length > 0) {\n          const savedTopicExists = visibleTopics.some(t => t.id === activeTopic);\n          if (!savedTopicExists) setActiveTopic((visibleTopics.find(t => !t.locked) || visibleTopics[0]).id);\n        } else if (!loadingTopics && !loadingVocab && activeTopic !== null) {\n          setActiveTopic(null);\n        }\n      }, [verified, selectedLanguage, visibleTopics, activeTopic, loadingTopics, loadingVocab]);",
    "      useEffect(() => {\n        if (!verified || !selectedLanguage) return;\n        if (scopedTopicSelection && (!topicSelectionReady || !access.isCurrent(policy))) return;\n        if (visibleTopics.length > 0) {\n          if (!activeTopicVisible) setActiveTopic((visibleTopics.find(t => !t.locked) || visibleTopics[0]).id);\n        } else if (!loadingTopics && !loadingVocab && activeTopic !== null) {\n          setActiveTopic(null);\n        }\n      }, [verified, selectedLanguage, visibleTopics, activeTopic, activeTopicVisible,\n          loadingTopics, loadingVocab, scopedTopicSelection, topicSelectionReady, policy]);"
  ],
  [
    "      const topicVocabulary = activeTopic ? vocabulary.filter(v => v.topic_id === activeTopic) : [];",
    "      const topicVocabulary = activeTopic && (!scopedTopicSelection || activeTopicVisible) ? vocabulary.filter(v => v.topic_id === activeTopic) : [];"
  ],
  [
    "activeTopic={activeTopic} onSelect={setActiveTopic} showEnglish={showEnglish}",
    "activeTopic={activeTopic} onSelect={id => {\n                if (!scopedTopicSelection || access.isCurrent(policy) && visibleTopics.some(t => t.id === id)) setActiveTopic(id);\n              }} showEnglish={showEnglish}"
  ]
];
function r4cReplace(source,edits){
  for(const [before,after] of edits){
    uniquePosition(source,before);
    source=source.replace(before,()=>after);
  }
  return source;
}
export function assertR4CReviewScope(before,after,r4bBaseline){
  assertF4ReviewScope(r4bBaseline,before);
  let expected=before;
  for(const [first,last] of [
    ['    function useTopics(languageCode, meaningsInEnglish, ownerId) {','    // Chinese: convert from the pinyin'],
    ['    function useVocabulary(languageCode, meaningsInEnglish, ownerId) {','    function useUserRatings('],
  ]){
    const start=uniquePosition(expected,first),end=uniquePosition(expected,last);
    assert(end>start,'Invalid R4C catalog boundary');
    expected=expected.slice(0,start)+r4cReplace(expected.slice(start,end),R4C_CATALOG_EDITS)+expected.slice(end);
  }
  expected=r4cReplace(expected,R4C_SELECTION_EDITS);
  uniquePosition(after,'const U3C1_SCOPED_UI_ENABLED = false;');
  assert.equal(after,expected,'R4C must preserve all source except exact catalog-confirmation and topic-selection changes');
}
export function assertR4CReviewFiles(paths){assertF4ReviewFiles(paths);}

// F2E2f is a new, bounded integration from the merged F7B checkpoint.
// Historical guards above keep their immutable fixtures and semantics.
export const F2E2F_REVIEW_BASE='c20024981402b90f215b223143a2fe16a08ab8f4';
const F2E2F_BASE_SOURCE_SHA256='cd9fef75b4f0a35c10643626488e0228a0d7bb618176245c0944509c3ec4ea75';
export const F2E2F_COMPAT_WORKFLOWS=[
  'kg-u3c1-learner-access','kg-u3c2b1-protected-player','kg-u3c2b2-protected-media',
  'kg-u3d1-offline-policy','kg-u3d2a-scoped-pack','kg-u3d2b1-private-media-stage',
  'kg-u3d2b2-private-playback','kg-u3d3a-outbox-hold','kg-u3d3b-restricted-bundles',
  'kg-u3d3c-restricted-sync','kg-u4a-device-acceptance',
].map(name=>'.github/workflows/'+name+'.yml');
const F2E2F_ALLOWED_FILES=new Set([
  'index.html','js/kg-pronunciation.js','tools/build-offline.mjs','package.json',
  'supabase/functions/kg-pronounce/core.ts','supabase/functions/kg-pronounce/index.ts',
  'supabase/functions/kg-pronounce/router.ts','supabase/functions/kg-pronounce/protocol.mjs',
  'tools/tests/u4b2-f2d3d2-pronunciation-edge-candidate.mjs',
  'tools/tests/u4b2-f2e2f-pronunciation-edge-route.test.mjs','tools/tests/u4b2b3d-pronunciation.test.mjs',
  'tools/tests/u4b2b3d-quiz-ui-browser.mjs','tools/check-f1-review-scope.mjs',
  'tools/tests/u4b2b3d-review-scope.test.mjs','.github/workflows/kg-u4b2-backend.yml',
  'docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md','docs/U4B2B3D-F2E2F-PRONUNCIATION-INTEGRATION.md',
  ...F2E2F_COMPAT_WORKFLOWS,
]);
export function assertF2E2fReviewFiles(paths){
  for(const path of paths)assert(F2E2F_ALLOWED_FILES.has(path),'Unreviewed F2E2f file: '+path);
}
function normalizeF2E2fSource(input,integrated){
  let source=input;
  const additions=[
    ['  <script src="./js/kg-quiz-save.js"></script>\n',
      '  <script src="./js/kg-pronunciation.js"></script>\n',''],
    ['          ownerId: user?.id, policy, sentenceScope: sentenceAccess,\n',
      '          isCurrent: access.isCurrent, epoch: access.epoch,\n','        }}>'],
    ['          <FlagRecoveryPanel user={user} languageCode={selectedLanguage} policy={policy} />\n',
      '          <PronunciationRecoveryPanel languageCode={selectedLanguage} />\n',
      '          <PreferenceRecoveryPanel flow={preferences} />'],
  ];
  if(integrated){
    for(const [before,addition,after] of additions){
      uniquePosition(source,addition);uniquePosition(source,before+addition+after);
      source=source.replace(before+addition+after,before+after);
    }
    const prior='    // a 0–100 score, accuracy / fluency / completeness and each word\'s result. Only the scores are saved, never audio.\n';
    const next='    // a 0–100 score, accuracy / fluency / completeness and each word\'s result. The server saves scores, never audio.\n'+
      '    // Restricted checks retain the exact recording on this device until their original outcome is confirmed.\n';
    uniquePosition(source,next);source=source.replace(next,prior);
    const first=uniquePosition(source,'    // F2E2f — exact pronunciation recovery, separate from quiz results and the installed outbox.\n');
    const last=uniquePosition(source,'    // 🎙️ button + recording + checking + card. Hidden when signed out or the browser can\'t record.\n');
    assert(last>first,'Invalid F2E2f recovery boundary');
    source=source.slice(0,first)+source.slice(last);
  }
  for(const [first,last] of [
    ['    function PronounceCheck(','\n    // ---------- pronunciation history (Progress) ----------'],
    ['    function usePronunciationHistory(','    const dayKey ='],
  ]){
    const start=uniquePosition(source,first),end=uniquePosition(source,last);
    assert(end>start,'Invalid F2E2f existing component boundary');
    source=source.slice(0,start)+'    /* reviewed F2E2f pronunciation consumer */\n'+source.slice(end);
  }
  return source;
}
export function assertF2E2fReviewScope(before,after){
  assert.equal(sourceFingerprint(before),F2E2F_BASE_SOURCE_SHA256,'F2E2f requires merged F7B main');
  uniquePosition(after,'const U3C1_SCOPED_UI_ENABLED = false;');
  assert.equal(normalizeF2E2fSource(after,true),normalizeF2E2fSource(before,false),
    'F2E2f must preserve unrelated learner source, every prior save consumer, recorder conversion and score rendering');
}
// Preserve the complete raw diff in workflow logs. Only the obsolete phase
// filename bans are branched, after a whole-change validator succeeds. Earlier
// tests, trigger stanzas, activation greps and all other checks remain exact.
export function f2e2fWorkflowCompatibility(source){
  const lines=source.split('\n');
  const positions=lines.flatMap((line,i)=>line.startsWith('          git diff --name-only "$BASE" HEAD | tee ')?[i]:[]);
  assert.equal(positions.length,1,'Expected one full raw-diff log in a compatibility workflow');
  const start=positions[0]+1;
  let end=start;
  while(end<lines.length && (!lines[end].trim() || lines[end].startsWith('          ')))++end;
  while(end>start && !lines[end-1].trim())--end;
  assert(end>start,'Missing historical filename checks');
  const body=lines.slice(start,end);
  return [...lines.slice(0,start),
    '          # F2E2f: validate the entire bounded change before admitting its new Edge route.',
    `          if [ "$BASE" = "${F2E2F_REVIEW_BASE}" ]; then`,
    '            node tools/check-f1-review-scope.mjs "$BASE" --require-f2e2f',
    '          else',...body.map(line=>line?'  '+line:line),'          fi',...lines.slice(end)].join('\n');
}
export function assertF2E2fSupportingFiles(readBefore,readAfter){
  for(const path of ['js/kg-quiz-save.js','js/kg-audio.js','js/kg-learner-access.js','js/kg-sentence-access.js',
    'offline/runtime.js','offline/sw.js','package-lock.json','.github/workflows/kg-dual-edition.yml',
    'tools/tests/u4b2-f2d3d2-pronunciation-assessment.sql','tools/tests/u4b2-f2d3d2-pronunciation-edge.test.mjs'])
    assert.equal(readAfter(path),readBefore(path),'F2E2f must preserve '+path);
  const core='supabase/functions/kg-pronounce/core.ts';
  assert.equal(readAfter(core),readBefore(core).replace('async function callAzure(', 'export async function callAzure('),
    'Legacy handler and Azure behavior may only gain the reviewed export');
  const entry='supabase/functions/kg-pronounce/index.ts';
  const oldHeader="// KG Chart 🎙️ pronunciation check: Supabase Edge Function. The logic is in core.ts (tested outside Supabase);\n"+
    "// this file only wires in the real Supabase clients and Deno's environment.\n";
  const newHeader="// KG Chart 🎙️ pronunciation check: Supabase Edge Function. router.ts selects\n"+
    "// the reviewed protocol or the preserved core.ts legacy handler. Scoped routing\n"+
    "// stays OFF in source; this entry only wires real clients and Deno's environment.\n";
  assert.equal(readAfter(entry),
    readBefore(entry).replace(oldHeader,newHeader)
      .replace("import { makeHandler } from './core.ts';","import { makeRoutedHandler } from './router.ts';")
      .replace('Deno.serve(makeHandler({','Deno.serve(makeRoutedHandler({'),
    'Real client configuration must stay exact and cannot inject test activation');
  const router=readAfter('supabase/functions/kg-pronounce/router.ts');
  uniquePosition(router,'export const KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED = false;');
  const build='tools/build-offline.mjs',copy="  ['js/kg-quiz-save.js', 'js/kg-quiz-save.js'],\n";
  assert.equal(readAfter(build),readBefore(build).replace(copy,copy+"  ['js/kg-pronunciation.js', 'js/kg-pronunciation.js'],\n"),
    'Offline packaging may only copy the same reviewed pronunciation helper');
  const packageBefore=JSON.parse(readBefore('package.json'));
  packageBefore.scripts['test:quiz-saving']+=' tools/tests/u4b2b3d-pronunciation.test.mjs';
  assert.deepEqual(JSON.parse(readAfter('package.json')),packageBefore,'Only the focused test command may change; no dependency change');
  const backend='.github/workflows/kg-u4b2-backend.yml';
  const edgeTest='          node --experimental-strip-types --test tools/tests/u4b2-f2d3d2-pronunciation-edge.test.mjs\n';
  assert.equal(readAfter(backend),readBefore(backend).replace(edgeTest,
    edgeTest+'          node --experimental-strip-types --test tools/tests/u4b2-f2e2f-pronunciation-edge-route.test.mjs\n'),
    'Required database CI must preserve all triggers, jobs and existing tests');
  for(const path of F2E2F_COMPAT_WORKFLOWS)
    assert.equal(readAfter(path),f2e2fWorkflowCompatibility(readBefore(path)),
      'Only exact whole-phase validation may extend historical filename bans: '+path);
}
function assertF2E2fFileScope(base){
  assert.equal(base,F2E2F_REVIEW_BASE,'The pronunciation exception requires its exact reviewed base');
  // A rename must expose its source deletion as well as its destination;
  // otherwise an old protected file could hide behind an allowed new path.
  const paths=execFileSync('git',['diff','--no-renames','--name-only',base],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  const untracked=execFileSync('git',['ls-files','--others','--exclude-standard'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  assertF2E2fReviewFiles([...paths,...untracked]);
  const readBefore=path=>execFileSync('git',['show',base+':'+path],{encoding:'utf8',maxBuffer:4*1024*1024});
  assertF2E2fSupportingFiles(readBefore,path=>readFileSync(path,'utf8'));
}

export function assertF1ReviewScope(before, after) {
  assert(after.includes('const U3C1_SCOPED_UI_ENABLED = false;'), 'Restricted UI activation must remain OFF');
  assert.equal(normalizeF1Source(after), normalizeF1Source(before),
    'Learner source outside the reviewed quiz/level/rating/recovery/preference/flag regions changed; separate review is required');
}

// F2E2d permits preference lifecycle changes in KGAudio, not a change to
// playback, public/private source resolution or media authorization.
export function normalizeAudioPreferenceSource(input) {
  let source = input;
  const exports = '    setPreferenceScope, applyPreferenceState,\n';
  uniquePosition(source, exports, true);
  source = source.replace(exports, '');
  const initial = uniquePosition(source,
    '  // ---- prefs: voice m/f + mute (');
  const policy = uniquePosition(source, '\n  // U3C2B1: installed sources remain legacy until the separate U3D/U4');
  assert(policy > initial, 'Invalid reviewed audio preference state boundary');
  source = source.slice(0, initial) + '  /* reviewed audio preference state */\n' + source.slice(policy);
  const bridge = uniquePosition(source, '  // F2E2d preference scope', true);
  const init = uniquePosition(source, '  async function initPrefs(');
  const manifests = uniquePosition(source,
    '\n  // ---- manifests: audio/<lang>/clips.json -> { m: [hash], f: [hash] } ----');
  const start = bridge === -1 ? init : bridge;
  assert(start <= init && init < manifests, 'Invalid reviewed audio preference lifecycle boundary');
  return source.slice(0, start) + '  /* reviewed audio preference lifecycle */\n' + source.slice(manifests);
}

export function assertAudioPreferenceReviewScope(before, after) {
  assert.equal(normalizeAudioPreferenceSource(after), normalizeAudioPreferenceSource(before),
    'Audio source outside the reviewed account preference state/lifecycle and exact exports changed; playback and media authorization remain protected');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.argv[2];
  assert(base && /^[a-f0-9]{40}$/.test(base), 'Pass the full merge-base SHA');
  const before = execFileSync('git', ['show', `${base}:index.html`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024});
  // Pin the exception to this reviewed checkpoint. Other merge bases retain F1.
  const after = readFileSync('index.html', 'utf8');
  if(process.argv.includes('--require-f2e2f')) assert.equal(base,F2E2F_REVIEW_BASE,'No pronunciation exception for another base');
  if(process.argv.includes('--require-f2e2g')) assert.equal(base,F2E2G_REVIEW_BASE,'No administrative exception for another base');
  if(base==='9e5f5203e60de4c8f7bb3c719c6fec70840d2006'){
    assert.equal(before,after,'RV3-6 must preserve the entire merged learner source');
  } else if(base==='b943c81425e6807ac1dc13d0dc54e36eadc0a336'){
    assert.equal(before,after,'RV3-5 must preserve the entire merged learner source');
  } else if(base==='0d7a1dcbe78b141e4647878fcbd99ef5a705facf'){
    assert.equal(before,after,'RV3-4 must preserve the entire merged learner source');
  } else if(base==='87376f49323818eb72d26055b75a3e76d92df806'){
    assert.equal(before,after,'RV3-3 must preserve the entire merged learner source');
  } else if(base==='f970d258e6e3f7a6e5df24e83f5197db0b305db2'){
    assert.equal(before,after,'RV3-2 must preserve the entire merged learner source');
  } else if(base==='e8429378c251af5fe3622bd19395a241e7f0680e'){
    assert.equal(before,after,'RV3-1 must preserve the entire merged learner source');
  } else if(base==='9a8eec5aadd6c793cdaada91e250083ec4167b3c'){
    assert.equal(before,after,'F3C must preserve the entire merged learner source');
  } else if(base==='c2a5c8db4c2695c0ff52cb3a4545a747d7f67e27'){
    assert.equal(before,after,'F3B must preserve the entire merged learner source');
  } else if(base==='6e58acbf25cc584c292b25ed0bfad65d8f934477'){
    assert.equal(before,after,'F3A must preserve the entire merged learner source');
  } else if(base===F2E2G_REVIEW_BASE){
    assertF2E2gWorktree(base);
  } else if(base===F2E2F_REVIEW_BASE){
    assertF2E2fReviewScope(before,after);assertF2E2fFileScope(base);
  } else if (base === R1_REVIEW_BASE) assertR1ReviewScope(before, after);
  else if (base === R2_REVIEW_BASE) assertR2ReviewScope(before,after);
  else if (base === R1A_REVIEW_BASE) {
    assert.equal(before,after,'R1A canonical learner source must be unchanged');
    const runtimeBefore=execFileSync('git',['show',base+':offline/runtime.js'],{encoding:'utf8',maxBuffer:1024*1024});
    assertR1ARuntimeReviewScope(runtimeBefore,readFileSync('offline/runtime.js','utf8'));
    assertR1AFileScope(base);
  } else if(base===R1B_REVIEW_BASE){
    assert.equal(before,after,'R1B canonical learner source must be unchanged');
    const runtimeBefore=execFileSync('git',['show',base+':offline/runtime.js'],{encoding:'utf8',maxBuffer:1024*1024});
    assertR1BRuntimeReviewScope(runtimeBefore,readFileSync('offline/runtime.js','utf8'));
    assertR1BFileScope(base);
  } else if(base===R2A_REVIEW_BASE){
    assertR2AReviewScope(before,after);
    assertR2AFileScope(base);
  } else if(base===R3_REVIEW_BASE){
    const helperBefore=execFileSync('git',['show',base+':js/kg-quiz-save.js'],{encoding:'utf8',maxBuffer:1024*1024});
    assertR3ReviewScope(before,after,helperBefore,readFileSync('js/kg-quiz-save.js','utf8'));
    assertR3FileScope(base);
  } else if(base===R2B_REVIEW_BASE){
    assertR2BReviewScope(before,after);
    assertR2BFileScope(base);
  } else if(base===R3A_REVIEW_BASE){
    const helperBefore=execFileSync('git',['show',base+':js/kg-quiz-save.js'],{encoding:'utf8',maxBuffer:1024*1024});
    assertR3AReviewScope(before,after,helperBefore,readFileSync('js/kg-quiz-save.js','utf8'));
    assertR3AFileScope(base);
    for(const path of ['offline/runtime.js','js/kg-audio.js']){
      const original=execFileSync('git',['show',base+':'+path],{encoding:'utf8',maxBuffer:1024*1024});
      assert.equal(readFileSync(path,'utf8'),original,'R3A must preserve '+path);
    }
  } else if(base===R4A_REVIEW_BASE){
    const helperBefore=execFileSync('git',['show',base+':js/kg-quiz-save.js'],{encoding:'utf8',maxBuffer:1024*1024});
    assertR4AReviewScope(before,after,helperBefore,readFileSync('js/kg-quiz-save.js','utf8'));
    assertR4AFileScope(base);
  } else if(base===R4B_REVIEW_BASE){
    const helperBefore=execFileSync('git',['show',base+':js/kg-quiz-save.js'],{encoding:'utf8',maxBuffer:1024*1024});
    assertR4BReviewScope(before,after,helperBefore,readFileSync('js/kg-quiz-save.js','utf8'));
    assertR4BFileScope(base);
  } else if(base===F4_REVIEW_BASE){
    assertF4ReviewScope(before,after);
    assertF4FileScope(base);
  } else if(base===R4C_REVIEW_BASE){
    const r4bBaseline=execFileSync('git',['show',F4_REVIEW_BASE+':index.html'],{encoding:'utf8',maxBuffer:4*1024*1024});
    assertR4CReviewScope(before,after,r4bBaseline);
    assertF4FileScope(base);
  } else assertF1ReviewScope(before, after);
  const audioBefore = execFileSync('git', ['show', `${base}:js/kg-audio.js`], {encoding: 'utf8', maxBuffer: 1024 * 1024});
  if(base===R1A_REVIEW_BASE||base===R1B_REVIEW_BASE||base===R2A_REVIEW_BASE||base===R3_REVIEW_BASE||base===R2B_REVIEW_BASE)assert.equal(audioBefore,readFileSync('js/kg-audio.js','utf8'),'R1A/R1B/R2A/R3/R2B audio source must be unchanged');
  assertAudioPreferenceReviewScope(audioBefore, readFileSync('js/kg-audio.js', 'utf8'));
  console.log('F1_REVIEW_SCOPE_PASS: unrelated learner source, restricted UI gate and audio playback/security preserved');
}
