import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {assertF1ReviewScope,assertAudioPreferenceReviewScope,assertR1ReviewScope,assertR2ReviewScope,assertR1ARuntimeReviewScope,assertR1BRuntimeReviewScope,assertR2AReviewScope,assertR3ReviewScope,assertR2BReviewScope,assertR3AReviewScope,assertR4AReviewScope,assertR4AReviewFiles,assertR4ATypingFixtureScope,assertR4BReviewScope,assertR4BReviewFiles,assertF4ReviewScope,assertF4ReviewFiles,assertR4CReviewScope,assertR4CReviewFiles,assertF2E2fReviewScope,assertF2E2fReviewFiles,assertF2E2fSupportingFiles,F2E2F_COMPAT_WORKFLOWS,F2E2F_REVIEW_BASE} from '../check-f1-review-scope.mjs';
import {F2E2G_REVIEW_BASE,F2E2G_COMPAT_WORKFLOWS,assertF2E2gReviewFiles,assertF2E2gAdminHTML,assertF2E2gSupportingFiles,f2e2gScopeDispatcher,f2e2gHistoricalTestPrefix,f2e2gWorkflowCompatibility} from '../check-f2e2g-admin-scope.mjs';

// Historical guards retain their original wiring fixtures. R4B has its own
// independent current-source contract and cannot broaden a prior exception.
const source = execFileSync('git', ['show', 'a7a4f307a669566a0be5b6c61cb2facfbdf3ac63:index.html'],
  {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024});
const r4aSource = execFileSync('git', ['show', 'be6981437a5c40b6b153f5f17edda94de0ae9c8b:index.html'],
  {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024});
const r4bSource = execFileSync('git', ['show', '048cee4278e8f052711b047fe7415276bfe3a444:index.html'],
  {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024});
const f4Source = execFileSync('git', ['show', 'd482a4ff107652f314860a7f589a1631262433a5:index.html'],
  {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024});
// Freeze R4C at its reviewed merged source; the new pronunciation phase has
// a separate contract below and cannot widen the historical assertions.
const r4cSource = execFileSync('git', ['show', F2E2F_REVIEW_BASE+':index.html'],
  {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024});
// Freeze F2E2f at its merged source; administrative integration has its own contract.
const pronunciationSource = execFileSync('git', ['show', F2E2G_REVIEW_BASE+':index.html'],
  {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024});
const audioSource = readFileSync(new URL('../../js/kg-audio.js', import.meta.url), 'utf8');

test('reviewed F1 recovery and quiz behavior can change without broadening the surrounding source scope', () => {
  const edited = source.replace('Results saved', 'Results confirmed');
  assert.notEqual(edited, source);
  assert.doesNotThrow(() => assertF1ReviewScope(source, edited));
});

for (const [label, before, after] of [
  ['restricted flag activation', 'const U3C1_SCOPED_UI_ENABLED = false;', 'const U3C1_SCOPED_UI_ENABLED = true;'],
  ['authentication logic', 'function AuthProvider({ children }) {', 'function AuthProvider({ children }) { return children;'],
  ['authorization logic', 'function useLearnerAccess(user) {', 'function useLearnerAccess(user) { return { state: "legacy" };'],
  ['navigation scope', 'function Header({', 'function Header(/* changed */{'],
  ['unrelated quiz mode', 'function SayItView({', 'function SayItView(/* changed */{'],
  ['colour rendering helper', 'function ColourPicture({', 'function ColourPicture(/* changed */{'],
  ['shared difficulty constants', 'const LEVELS = [', 'const LEVELS = [null,'],
  ['legacy difficulty formula', 'function levelProgress(sessions, level, levelUp = DEFAULT_RULES.level_up) {', 'function levelProgress(sessions, level, levelUp = DEFAULT_RULES.level_up) { return {};'],
  ['typing language definitions', 'const TYPING_LANG_TAGS = {', 'const TYPING_LANG_TAGS = { unexpected: "en",'],
  ['typing normalization', 'const typingNorm = (s) =>', 'const typingNorm = (s) => s ||'],
  ['typing matching', 'function typingMatch(typed, target) {', 'function typingMatch(typed, target) { return {};'],
  ['pronunciation helper', 'const PRON_MAX_SECONDS = 15;', 'const PRON_MAX_SECONDS = 16;'],
  ['unrelated script', '  <script src="./js/kg-sentence-access.js"></script>', '  <script src="./js/kg-sentence-access.js"></script><script src="./unexpected.js"></script>'],
]) test(`F1 scope rejects ${label}`, () => {
  const edited = source.replace(before, after);
  assert.notEqual(edited, source, 'Fixture must alter a real protected boundary');
  assert.throws(() => assertF1ReviewScope(source, edited));
});

test('missing or duplicate component boundaries fail closed', () => {
  assert.throws(() => assertF1ReviewScope(source, source.replace('    function WordQuizView(', '    function RenamedQuizView(')));
  assert.throws(() => assertF1ReviewScope(source, source + '\n    function SentenceQuizView('));
});

test('F2E1c scope admits the reviewed colour producer but not a missing boundary', () => {
  const edited = source.replace('data-colour-option={o.id}', 'data-colour-option={o.id} title="Option"');
  assert.notEqual(edited, source);
  assert.doesNotThrow(() => assertF1ReviewScope(source, edited));
  assert.throws(() => assertF1ReviewScope(source, source.replace('    function ColourQuizView(', '    function RenamedColourQuizView(')));
});

test('F2E2a admits reviewed rating hook and exact wiring only',()=>{
  const edited=source.replace('Rating confirmed.','Rating saved.');
  assert.notEqual(edited,source);
  assert.doesNotThrow(()=>assertF1ReviewScope(source,edited));
  assert.throws(()=>assertF1ReviewScope(source,source.replace('function ProgressView({','function ProgressView(/* changed */{')));
  assert.throws(()=>assertF1ReviewScope(source,source.replace('    function useUserRatings(','    function RenamedRatings(')));
  assert.throws(()=>assertF1ReviewScope(source,source.replace("restrictedRatings={policy.state === 'restricted'}","restrictedRatings={true}")));
});

test('F2E2b keeps the path recovery change bounded',()=>{
  const edited=source.replace('Topic completion confirmed by the server.','Confirmed topic completion.');
  assert.notEqual(edited,source);
  assert.doesNotThrow(()=>assertF1ReviewScope(source,edited));
  assert.throws(()=>assertF1ReviewScope(source,source.replace('function LockedTopicPanel({','function LockedTopicPanel(/* changed */{')));
});

test('F2E2a-R1 admits exact rating focus origins while protecting word-detail behavior',()=>{
  const chart='onClick={(e) => { e.stopPropagation(); onRate(item.id, r.id, undefined, e.currentTarget); }}';
  const detail='onClick={(e) => onRate(item.id, r.id, undefined, e.currentTarget)}';
  const strip='className="absolute bottom-0 left-0 right-0 bg-white/95 border-t border-gray-200 p-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"';
  assert.ok(source.includes(chart)&&source.includes(detail)&&source.includes(strip),'Exercise both actual reviewed rating callsites and focused strip');
  const previous=source.replace(chart,'onClick={(e) => { e.stopPropagation(); onRate(item.id, r.id); }}')
    .replace(detail,'onClick={() => onRate(item.id, r.id)}')
    .replace(strip,strip.replace(' group-focus-within:opacity-100',''));
  assert.doesNotThrow(()=>assertF1ReviewScope(previous,source));
  for(const [before,after] of [
    ['function VocabCard({','function VocabCard(/* changed */{'],
    ['function DetailModal({','function DetailModal(/* changed */{'],
    ['const saveDevanagari = async () => {','const saveDevanagari = async () => { return;'],
    [detail,'onClick={(e) => onRate(item.id, r.id, null, e.currentTarget)}'],
    [strip,strip.replace('bg-white/95','bg-black/95')],
  ]){
    const changed=source.replace(before,after);
    assert.notEqual(changed,source);
    assert.throws(()=>assertF1ReviewScope(source,changed));
  }
  assert.throws(()=>assertF1ReviewScope(source,source+'\n'+detail),'Duplicate origin markers fail closed');
});

test('F2E2d admits preference controls and typing-best helpers without opening adjacent source',()=>{
  for(const marker of ['    function AudioControls(', '    function mergeTypingBests(']){
    assert.ok(source.includes(marker));
    assert.doesNotThrow(()=>assertF1ReviewScope(source,source.replace(marker,marker+'/* reviewed preferences */')));
  }
  const marker='    // F2E2d — shared account preference state and exact recovery.';
  const header='    // Header: ♀/♂ voice + auto-play mute. Saved on the account (kg_chart_user_prefs).';
  const extended=source.includes(marker)?source:source.replace(header,
    marker+'\n    function PreferenceScopeFixture() { return null; }\n\n'+header);
  assert.doesNotThrow(()=>assertF1ReviewScope(source,extended));
  assert.throws(()=>assertF1ReviewScope(extended,extended+'\n'+marker));
  for(const boundary of ['    function AudioControls(', '    const TYPING_BEST_KEY =',
    '\n    const TYPING_LANG_TAGS =', '\n    // ==========================================\n    // AUTH CONTEXT\n']){
    assert.throws(()=>assertF1ReviewScope(source,source.replace(boundary,'/* missing preference boundary */')));
    assert.throws(()=>assertF1ReviewScope(source,source+'\n'+boundary));
  }
  assert.throws(()=>assertF1ReviewScope(source,
    source.replace("const TYPING_BEST_KEY = 'kg_chart_typing_best';","const TYPING_BEST_KEY = 'replacement';")),
    'The historical unowned mirror key must remain available for later reconciliation');
});

test('F2E2d admits only complete exact preference AppContent wiring at reviewed positions',()=>{
  // Reconstruct this earlier integration independently of F2E2e's later
  // recovery panel, which deliberately anchors beside the preference panel.
  let preferenceSource=source;
  const flagStart=preferenceSource.indexOf('    // F2E2e — exact restricted flag submissions and recovery.');
  if(flagStart!==-1){
    const flagEnd=preferenceSource.indexOf('    // Flag one word (item), one sentence or one colour phrase ({ id, native, meaning, hint }):');
    assert.ok(flagEnd>flagStart);
    preferenceSource=(preferenceSource.slice(0,flagStart)+preferenceSource.slice(flagEnd))
      .replace('          <FlagRecoveryPanel user={user} languageCode={selectedLanguage} policy={policy} />\n','');
  }
  const parts=[
    '      const preferences = usePersonalPreferences(user, policy, verified);\n',
    '        <KGPreferenceContext.Provider value={preferences}>\n',
    '        </KGPreferenceContext.Provider>\n',
    '          <PreferenceRecoveryPanel flow={preferences} />\n',
  ];
  const oldEffect='      useEffect(() => { if (user) window.KGAudio.initPrefs(supabase, user.id); }, [user]);\n';
  const manifestEffect='      useEffect(() => { if (selectedLanguage) window.KGAudio.loadManifest(selectedLanguage); }, [selectedLanguage]);\n';
  let previous=preferenceSource;
  for(const part of parts){
    assert.ok(preferenceSource.includes(part),'Exercise actual preference AppContent wiring');
    previous=previous.replace(part,'');
    assert.throws(()=>assertF1ReviewScope(preferenceSource,preferenceSource.replace(part,'')), 'Partial wiring must fail closed');
    assert.throws(()=>assertF1ReviewScope(preferenceSource,preferenceSource+'\n'+part), 'Duplicate wiring must fail closed');
    assert.throws(()=>assertF1ReviewScope(preferenceSource,preferenceSource.replace(part,'')+'\n'+part), 'Moved wiring must fail closed');
  }
  assert.ok(previous.includes(manifestEffect));
  previous=previous.replace(manifestEffect,manifestEffect+oldEffect);
  assert.doesNotThrow(()=>assertF1ReviewScope(previous,preferenceSource));
  for(const [before,after] of [
    ['usePersonalPreferences(user, policy, verified);','usePersonalPreferences(user, policy, true);'],
    ['<KGPreferenceContext.Provider value={preferences}>','<KGPreferenceContext.Provider value={{}}>'],
    ['<PreferenceRecoveryPanel flow={preferences} />','<PreferenceRecoveryPanel flow={null} />'],
  ]){
    const edited=preferenceSource.replace(before,after);
    assert.notEqual(edited,preferenceSource);
    assert.throws(()=>assertF1ReviewScope(preferenceSource,edited));
  }
  assert.throws(()=>assertF1ReviewScope(preferenceSource,preferenceSource.replace(manifestEffect,manifestEffect+oldEffect)),
    'New shared preference ownership cannot coexist with the unconditional legacy initializer');
  assert.throws(()=>assertF1ReviewScope(previous,previous.replace(oldEffect,'')),
    'Deleting the old initializer requires the complete new wiring');
});

const flagControllerMarker='    // F2E2e — exact restricted flag submissions and recovery.';
const singleFlagHeader='    // Flag one word (item), one sentence or one colour phrase ({ id, native, meaning, hint }):';
const flagPanel='          <FlagRecoveryPanel user={user} languageCode={selectedLanguage} policy={policy} />\n';
const preferencePanel='          <PreferenceRecoveryPanel flow={preferences} />\n';
const originalFlagButton='onClick={(e) => { e.stopPropagation(); onClick(); }} title="Flag wrong Devanagari, word, picture…"';
const focusedFlagButton='onClick={(e) => { e.stopPropagation(); e.currentTarget.focus({ preventScroll: true }); onClick(); }} title="Flag wrong Devanagari, word, picture…"';
const integratedFlags=source.includes(flagControllerMarker)?source:source
  .replace(singleFlagHeader,flagControllerMarker+'\n    function FlagRecoveryFixture() {}\n\n'+singleFlagHeader)
  .replace(preferencePanel,flagPanel+preferencePanel)
  .replace(originalFlagButton,focusedFlagButton);

test('F2E2e admits the bounded flag controller, single and batch dialogs',()=>{
  for(const marker of ['    function FlagModal(', '    function BatchFlagModal(']){
    assert.ok(source.includes(marker));
    assert.doesNotThrow(()=>assertF1ReviewScope(source,source.replace(marker,marker+'/* reviewed flag submission */')));
  }
  assert.doesNotThrow(()=>assertF1ReviewScope(source,integratedFlags));
  for(const marker of [singleFlagHeader,'    function FlagModal(',
    '    // Small 🚩 for quiz / Speak screens','    function BatchFlagModal(', '    function AddWordModal(']){
    assert.throws(()=>assertF1ReviewScope(source,source.replace(marker,'/* missing flag boundary */')));
    assert.throws(()=>assertF1ReviewScope(source,source+'\n'+marker));
  }
  assert.throws(()=>assertF1ReviewScope(integratedFlags,integratedFlags+'\n'+flagControllerMarker));
  const moved=integratedFlags.replace(flagControllerMarker,'    // Earlier flag boundary')
    .replace('    const FLAG_REASONS = [',flagControllerMarker+'\n    const FLAG_REASONS = [');
  assert.throws(()=>assertF1ReviewScope(integratedFlags,moved),'Moving the boundary cannot hide shared flag constants or compatibility logic');
});

test('F2E2e requires the exact complete flag panel wiring before the existing preference panel',()=>{
  const start=integratedFlags.indexOf(flagControllerMarker),end=integratedFlags.indexOf(singleFlagHeader);
  assert.ok(start>=0&&end>start&&integratedFlags.includes(flagPanel));
  const previous=(integratedFlags.slice(0,start)+integratedFlags.slice(end))
    .replace(flagPanel,'').replace(focusedFlagButton,originalFlagButton);
  assert.doesNotThrow(()=>assertF1ReviewScope(previous,integratedFlags));
  for(const edited of [
    integratedFlags.replace(flagPanel,''),
    integratedFlags.replace(flagControllerMarker,'    // Missing flag controller boundary'),
    integratedFlags+'\n'+flagPanel,
    integratedFlags.replace(flagPanel,'')+'\n'+flagPanel,
    integratedFlags.replace(flagPanel,flagPanel.replace('user={user}','user={null}')),
    integratedFlags.replace(flagPanel,flagPanel.replace('languageCode={selectedLanguage}','languageCode={currentLanguage}')),
    integratedFlags.replace(flagPanel,flagPanel.replace('policy={policy}','policy={{state:"legacy"}}')),
  ])assert.throws(()=>assertF1ReviewScope(integratedFlags,edited));
});

test('F2E2e admits only the exact report-button focus call and protects its callback and style',()=>{
  assert.ok(integratedFlags.includes(focusedFlagButton));
  assert.doesNotThrow(()=>assertF1ReviewScope(integratedFlags.replace(focusedFlagButton,originalFlagButton),integratedFlags));
  for(const edited of [
    integratedFlags.replace(focusedFlagButton,focusedFlagButton.replace('preventScroll: true','preventScroll: false')),
    integratedFlags.replace(focusedFlagButton,focusedFlagButton.replace('onClick();','onClick(e);')),
    integratedFlags.replace('function FlagButton({','function FlagButton(/* changed */{'),
    integratedFlags.replace("'w-8 h-8 rounded-full text-sm text-gray-400 hover:bg-red-50 hover:text-red-500 transition'",
      "'w-8 h-8 rounded-full text-sm text-red-600 hover:bg-red-50 hover:text-red-500 transition'"),
    integratedFlags+'\n'+focusedFlagButton,
  ]){
    assert.notEqual(edited,integratedFlags);
    assert.throws(()=>assertF1ReviewScope(integratedFlags,edited));
  }
});

for(const [label,before,after] of [
  ['flag reason definitions','    const FLAG_REASONS = [','    const FLAG_REASONS = [null,'],
  ['legacy missing-column helper','const isMissingColumn = (error) => !!error &&','const isMissingColumn = (error) => false &&'],
  ['shared modal shortcut detection','const kgModalOpen = () =>','const kgModalOpen = () => false &&'],
  ['word-detail flag action','onClick={() => onFlag(item)}','onClick={() => onFlag(null)}'],
  ['adjacent word creation','function AddWordModal({','function AddWordModal(/* changed */{'],
])test(`F2E2e scope rejects ${label}`,()=>{
  const edited=integratedFlags.replace(before,after);
  assert.notEqual(edited,integratedFlags,'Fixture must alter actual protected flag-adjacent source');
  assert.throws(()=>assertF1ReviewScope(integratedFlags,edited));
});

test('F2E2d audio scope admits only preference state, lifecycle and exact bridge exports',()=>{
  for(const [before,after] of [
    ["let prefs = { voice: 'f', muted: false };","let prefs = { voice: 'f', muted: false }; /* reviewed preferences */"],
    ['  async function initPrefs(', '  async function initPrefs(/* reviewed preferences */'],
  ]){
    const edited=audioSource.replace(before,after);
    assert.notEqual(edited,audioSource);
    assert.doesNotThrow(()=>assertAudioPreferenceReviewScope(audioSource,edited));
  }
  const bridge='    setPreferenceScope, applyPreferenceState,\n';
  const media='    requireVerifiedMediaPolicy, setVerifiedMediaPolicy,\n';
  const before=audioSource.replace(bridge,'');
  const after=before.replace(media,bridge+media);
  assert.notEqual(after,before);
  assert.doesNotThrow(()=>assertAudioPreferenceReviewScope(before,after));
  assert.throws(()=>assertAudioPreferenceReviewScope(after,after+bridge));
  assert.throws(()=>assertAudioPreferenceReviewScope(after,
    after.replace(bridge,'    setPreferenceScope, applyPreferenceState, unexpectedMediaExport,\n')));
});

for(const [label,before,after] of [
  ['public audio origin', '  const BASE =', '  const BASE = "https://unexpected.invalid/" +'],
  ['historical audio mirror key', "const PREFS_KEY = 'kg_chart_audio_prefs';", "const PREFS_KEY = 'replacement';"],
  ['playback speed', '  const SLOW_RATE = 0.7;', '  const SLOW_RATE = 1;'],
  ['clip hash', '  function hash(text) {', '  function hash(text) { return "changed";'],
  ['public media gate', '  function canUsePublicMedia() {', '  function canUsePublicMedia() { return true;'],
  ['protected media gate', '  function isProtectedMedia() {', '  function isProtectedMedia() { return false;'],
  ['verified media policy', '  function setVerifiedMediaPolicy(access) {', '  function setVerifiedMediaPolicy(access) { return;'],
  ['manifest loading', '  function loadManifest(lang) {', '  function loadManifest(lang) { return;'],
  ['clip resolution', '  function resolve(text, lang, voice) {', '  function resolve(text, lang, voice) { return null;'],
  ['offline lease cleanup', 'offlineLease?.release?.();', '/* removed offline lease cleanup */'],
])test(`F2E2d audio scope rejects ${label}`,()=>{
  const edited=audioSource.replace(before,after);
  assert.notEqual(edited,audioSource,'Fixture must alter the real protected audio source');
  assert.throws(()=>assertAudioPreferenceReviewScope(audioSource,edited));
});

test('F2E2d audio boundaries fail closed when missing, duplicated or moved across media policy',()=>{
  for(const marker of [
    '  // ---- prefs: voice m/f + mute (',
    '\n  // U3C2B1: installed sources remain legacy until the separate U3D/U4',
    '  async function initPrefs(',
    '\n  // ---- manifests: audio/<lang>/clips.json -> { m: [hash], f: [hash] } ----',
  ]){
    assert.throws(()=>assertAudioPreferenceReviewScope(audioSource,audioSource.replace(marker,'/* missing audio boundary */')));
    assert.throws(()=>assertAudioPreferenceReviewScope(audioSource,audioSource+'\n'+marker));
  }
  const marker='  // F2E2d preference scope';
  const without=audioSource.replace(marker,'  // Earlier preference scope');
  const moved=without.replace('  function canUsePublicMedia() {',marker+'\n  function canUsePublicMedia() {');
  assert.throws(()=>assertAudioPreferenceReviewScope(audioSource,moved),
    'Moving the preference boundary must not hide media-policy edits');
});

test('R1 scope admits only authentication, gate and snapshot boundaries at the reviewed checkpoint', () => {
  const authEdit = source.replace('    function AuthProvider({ children }) {', '    function AuthProvider({ children }) { /* reviewed change */');
  const accessEdit = authEdit.replace('    function useLearnerAccess(user) {', '    function useLearnerAccess(user) { /* reviewed change */');
  const gateEdit = accessEdit.replace('    function AuthGate({ children }) {', '    function AuthGate({ children }) { /* reviewed change */');
  assert.notEqual(gateEdit, source);
  assert.doesNotThrow(() => assertR1ReviewScope(source, gateEdit));
  assert.throws(() => assertF1ReviewScope(source, gateEdit));
  for (const changed of [
    gateEdit.replace('const U3C1_SCOPED_UI_ENABLED = false;', 'const U3C1_SCOPED_UI_ENABLED = true;'),
    gateEdit.replace('Results saved', 'Results altered'),
    gateEdit.replace('    function useLearnerAccess(user) {', '    function RenamedAccess(user) {'),
    gateEdit.replace('    function Header({', '    function Header(/* changed */{'),
  ]) {
    assert.notEqual(changed, gateEdit);
    assert.throws(() => assertR1ReviewScope(source, changed));
  }
});

test('R2 scope admits only shared rating and flag modal lifecycle changes', () => {
  const rating=source.replace('    function RatingConfirmationDialog(', '    function RatingConfirmationDialog(/* R2 */');
  const changed=rating.replace('    function FlagDialogShell(', '    function FlagDialogShell(/* R2 */');
  assert.notEqual(changed,source);
  // Boundary markers include only the function name and opening parenthesis.
  assert.doesNotThrow(()=>assertR2ReviewScope(source,changed));
  for(const edited of [
    changed.replace('const U3C1_SCOPED_UI_ENABLED = false;','const U3C1_SCOPED_UI_ENABLED = true;'),
    changed.replace('const requestRestricted=async','const requestRestricted= /* changed */ async'),
    changed.replace('function useFlagSubmission(', 'function useFlagSubmission(/* changed */'),
    changed.replace('function useLearnerAccess(', 'function useLearnerAccess(/* changed */'),
    changed.replace('function FlagModal(', 'function FlagModal(/* changed */'),
    changed.replace('function RatingRecoveryPanel(', 'function RatingRecoveryPanel(/* changed */'),
  ]){
    assert.notEqual(edited,changed);
    assert.throws(()=>assertR2ReviewScope(source,edited));
  }
});

test('R1A runtime scope admits reviewed authentication changes but rejects unrelated changes',()=>{
  const runtime=readFileSync(new URL('../../offline/runtime.js',import.meta.url),'utf8');
  const edited=runtime.replace('  function wrapClient(client) {','  function wrapClient(client) { /* reviewed R1A */');
  assert.notEqual(edited,runtime);
  assert.doesNotThrow(()=>assertR1ARuntimeReviewScope(runtime,edited));
  for(const marker of ["const U3D1_OFFLINE_ACCESS_ENABLED = false;","  async function exportRecovery() {","  async function doSync() {","  async function readMedia(url) {","  const currentEnrollment = () =>","  async function downloadPack(","  function tellWorker() {"]){
    const changed=runtime.replace(marker,marker+' /* out of scope */');
    assert.notEqual(changed,runtime);
    assert.throws(()=>assertR1ARuntimeReviewScope(runtime,changed));
  }
});

test('R1B runtime scope admits recovery isolation but rejects changes to auth, pack, sync and activation',()=>{
  const runtime=readFileSync(new URL('../../offline/runtime.js',import.meta.url),'utf8');
  const edited=runtime.replace('  async function exportRecovery() {','  async function exportRecovery() { /* reviewed R1B */');
  assert.notEqual(edited,runtime);
  assert.doesNotThrow(()=>assertR1BRuntimeReviewScope(runtime,edited));
  for(const marker of [
    '  function wrapClient(client) {','  async function afterVerified(user, isCurrent = () => true) {',
    '  function lockAccount() {','  async function readMedia(url) {',
    '  async function doSync() {','  const currentEnrollment = () =>',
    '  async function downloadPack(','  function tellWorker() {','const U3D1_OFFLINE_ACCESS_ENABLED = false;',
    "    node.querySelector('#kg-auto')?.addEventListener('change',",
  ]){
    const changed=runtime.replace(marker,marker+' /* outside R1B */');
    assert.notEqual(changed,runtime,marker);
    assert.throws(()=>assertR1BRuntimeReviewScope(runtime,changed));
  }
});

test('R2A admits only normal focus for the shared Tab target and protects every other source byte',()=>{
  const current='          controls[next].focus();';
  const old='          controls[next].focus({preventScroll:true});';
  const previous=source.replace(current,old);
  assert.notEqual(previous,source);
  assert.doesNotThrow(()=>assertR2AReviewScope(previous,source));
  for(const changed of [
    previous,
    source.replace(current,'          controls[next].scrollIntoView();'),
    source.replace('event.shiftKey ?','false ?'),
    source.replace('if (!isActive()) { event.preventDefault(); return; }','if (false) { event.preventDefault(); return; }'),
    source.replace('const U3C1_SCOPED_UI_ENABLED = false;','const U3C1_SCOPED_UI_ENABLED = true;'),
    source.replace('    function FlagDialogShell(', '    function FlagDialogShell(/* unrelated */'),
  ]){
    assert.notEqual(changed,source);
    assert.throws(()=>assertR2AReviewScope(previous,changed));
  }
});

test('R3 admits only preference archive/recovery changes and protects unrelated application and save code',()=>{
  const helper=readFileSync(new URL('../../js/kg-quiz-save.js',import.meta.url),'utf8');
  const edited=source.replace('    const preferenceMemory = new Map();','    const preferenceMemory = new Map(); /* R3 review */');
  const editedHelper=helper.replace('// F2E2d: account-wide, versioned preference events.','// F2E2d: account-wide, versioned preference events. /* R3 review */');
  assert.notEqual(edited,source);assert.notEqual(editedHelper,helper);
  assert.doesNotThrow(()=>assertR3ReviewScope(source,edited,helper,editedHelper));
  for(const marker of ['    function PreferenceRecoveryPanel({ flow }) {','    function AudioControls() {',
    '    function AuthProvider({ children }) {','    function useLearnerAccess(user) {','    function FlagDialogShell(',
    '          controls[next].focus();','const U3C1_SCOPED_UI_ENABLED = false;']){
    const changed=edited.replace(marker,marker+' /* out of scope */');
    assert.notEqual(changed,edited,marker);
    assert.throws(()=>assertR3ReviewScope(source,changed,helper,editedHelper));
  }
  for(const marker of ['// F2E2e: immutable authored flag selections','const PREFIX=','root.KGRatingSave=']){
    const changed=editedHelper.replace(marker,marker+' /* out of scope */');
    assert.notEqual(changed,editedHelper,marker);
    assert.throws(()=>assertR3ReviewScope(source,edited,helper,changed));
  }
});

test('R2B admits only both dialog entry focus calls and rejects partial or ambiguous changes',()=>{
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
  let previous=source;
  for(const [oldLine,newLine] of changes){
    assert.ok(source.includes(newLine),'Exercise the actual corrected dialog entry callback');
    previous=previous.replace(newLine,oldLine);
  }
  assert.notEqual(previous,source);
  assert.doesNotThrow(()=>assertR2BReviewScope(previous,source));
  assert.throws(()=>assertR2BReviewScope(previous,previous),'No-op must not count as the correction');
  for(const [oldLine,newLine] of changes){
    assert.throws(()=>assertR2BReviewScope(previous,source.replace(newLine,oldLine)),'Partial correction must fail closed');
    assert.throws(()=>assertR2BReviewScope(previous,source.replace(newLine,'')),'Missing corrected callback must fail closed');
    assert.throws(()=>assertR2BReviewScope(previous,source+'\n'+newLine),'Duplicate corrected callback must fail closed');
    assert.throws(()=>assertR2BReviewScope(previous.replace(oldLine,''),source),'Missing baseline callback must fail closed');
    assert.throws(()=>assertR2BReviewScope(previous+'\n'+oldLine,source),'Duplicate baseline callback must fail closed');
  }
  for(const [before,after] of [
    ['          controls[next].focus();','          controls[next].focus({preventScroll:true});'],
    ['          target.focus({preventScroll:true});','          target.focus();'],
    ['queueMicrotask(() => { if (active(next)) focus(next); });','queueMicrotask(() => { focus(next); });'],
    ['if (composing.current ||','if (false ||'],
    ['const U3C1_SCOPED_UI_ENABLED = false;','const U3C1_SCOPED_UI_ENABLED = true;'],
    ['    function AuthProvider({ children }) {','    function AuthProvider({ children }) { /* outside R2B */'],
    ['    const preferenceMemory = new Map();','    const preferenceMemory = new Map(); /* outside R2B */'],
    ['    function useFlagSubmission(', '    function useFlagSubmission(/* outside R2B */'],
    ['const requestRestricted=async','const requestRestricted= /* outside R2B */ async'],
  ]){
    const changed=source.replace(before,after);
    assert.notEqual(changed,source,'Exercise a real protected boundary: '+before);
    assert.throws(()=>assertR2BReviewScope(previous,changed));
  }
});

const r3aHelper=readFileSync(new URL('../../js/kg-quiz-save.js',import.meta.url),'utf8');
const r3aFirst='// F2E2d: account-wide, versioned preference events.';
const r3aLast='// F2E2e: immutable authored flag selections';
const r3aChange=(before,after)=>{
  const start=r3aHelper.indexOf(r3aFirst),end=r3aHelper.indexOf(r3aLast);
  const preference=r3aHelper.slice(start,end),changed=preference.replace(before,after);
  assert.notEqual(changed,preference,'Exercise actual preference source: '+before);
  return r3aHelper.slice(0,start)+changed+r3aHelper.slice(end);
};

test('R3A admits bounded preference storage changes and only the exact completion-prefix export',()=>{
  const key="  const archiveKey=e=>ARCHIVE+e.ownerId+':'+e.eventId;";
  const edited=r3aChange(key,key+' /* reviewed storage ordering */');
  assert.doesNotThrow(()=>assertR3AReviewScope(source,source,r3aHelper,edited));
  const oldExport='    storagePrefix:PREFIX,archivePrefix:ARCHIVE};';
  const newExport='    storagePrefix:PREFIX,archivePrefix:ARCHIVE,completionPrefix:COMPLETE};';
  const previous=r3aHelper.replace(newExport,oldExport);
  assert.ok(previous.includes(oldExport));
  const completed=previous.replace(oldExport,newExport);
  assert.notEqual(completed,previous);
  assert.doesNotThrow(()=>assertR3AReviewScope(source,source,previous,completed));
  for(const badExport of [
    '',newExport+'\n'+newExport,newExport+'\n'+oldExport,
    newExport.replace('completionPrefix:COMPLETE','completionPrefix:ARCHIVE'),
    newExport.replace('storagePrefix:PREFIX','storagePrefix:COMPLETE'),
  ])assert.throws(()=>assertR3AReviewScope(source,source,previous,previous.replace(oldExport,badExport)));
});

test('R3A rejects missing duplicate or reordered preference storage boundaries',()=>{
  for(const marker of [r3aFirst,r3aLast,'  function validate(e){',
    "  const key=e=>PREFIX+e.ownerId+':'+e.eventId;",'  function createStore(',
    "  const rpcError=e=>['40001','23505'].includes(e?.code)\n",
    '  root.KGPreferenceSave={createStore,parseState,read,save,validate,typingKey,instant,\n']){
    const changed=marker===r3aLast?r3aHelper.replace(marker,'/* missing boundary */'):r3aChange(marker,'/* missing boundary */');
    assert.notEqual(changed,r3aHelper);
    assert.throws(()=>assertR3AReviewScope(source,source,r3aHelper,changed));
    const duplicate=marker===r3aLast?r3aHelper.replace(marker,marker+'\n'+marker):r3aChange(marker,marker+'\n'+marker);
    assert.throws(()=>assertR3AReviewScope(source,source,r3aHelper,duplicate));
  }
  const key="  const key=e=>PREFIX+e.ownerId+':'+e.eventId;";
  const start=r3aHelper.indexOf(r3aFirst),end=r3aHelper.indexOf(r3aLast);
  const preference=r3aHelper.slice(start,end).replace(key,'').replace('  function validate(e){',key+'\n  function validate(e){');
  const moved=r3aHelper.slice(0,start)+preference+r3aHelper.slice(end);
  assert.throws(()=>assertR3AReviewScope(source,source,r3aHelper,moved),'Validation cannot be absorbed into the storage exception');
});

test('R3A protects provenance validation remote save protocols helper neighbors and all consumers',()=>{
  for(const marker of [
    "  const PREFIX='kg-chart-preference-recovery-v1:',ARCHIVE='kg-chart-preference-archive-v1:';",
    '  const target=x=>obj(x)&&uuid(x.ownerId)&&version(x.revision)&&x.revision>0;',
    '  function instant(value){','  function patchValid(p,checkFuture=true){',
    '  function parseState(data,t,checkFuture=true){','  function validate(e){',
    '  function checkScope(o,t){','  async function owner(o,t){',
    '    await owner(o,t);guard();let result,thrown;',
    '  function receipt(data,e){','  function matchesEvent(current,e){',
    '  async function perform(o,e){','  function save(o,e){',
  ]){
    const edited=r3aChange(marker,marker+' /* outside R3A */');
    assert.throws(()=>assertR3AReviewScope(source,source,r3aHelper,edited));
  }
  for(const marker of ['root.KGRatingSave=','root.KGLevelState=',
    "  const PREFIX='kg-chart-flag-recovery-v1:',ACK='kg-chart-flag-receipt-v1:',DONE='kg-chart-flag-complete-v1:';"]){
    const edited=r3aHelper.replace(marker,marker+' /* outside R3A */');
    assert.notEqual(edited,r3aHelper);
    assert.throws(()=>assertR3AReviewScope(source,source,r3aHelper,edited));
  }
  for(const marker of ['    const preferenceMemory = new Map();','    function PreferenceRecoveryPanel({ flow }) {',
    '    function AuthProvider({ children }) {','    function useLearnerAccess(user) {',
    '    function FlagDialogShell(','          controls[next].focus();','const U3C1_SCOPED_UI_ENABLED = false;']){
    const edited=source.replace(marker,marker+' /* outside R3A */');
    assert.notEqual(edited,source);
    assert.throws(()=>assertR3AReviewScope(source,edited,r3aHelper,r3aHelper));
  }
});


const r4aCheck=after=>assertR4AReviewScope(source,after,r3aHelper,r3aHelper);
test('R4A accepts only its merged checkpoint, bounded new helpers and reviewed existing callsites',()=>{
  assert.doesNotThrow(()=>r4aCheck(r4aSource));
  for(const marker of [
    '    const KGStudyActivityContext = React.createContext(null);',
    '      const holds = new Set();',
    '        const lease = {};',
    '      const studyFrame = React.useRef(null), studySerial = React.useRef(0);',
  ]){
    const changed=r4aSource.replace(marker,marker+' /* reviewed new continuity helper */');
    assert.notEqual(changed,r4aSource,marker);
    assert.doesNotThrow(()=>r4aCheck(changed));
  }
  assert.throws(()=>assertR4AReviewScope(source+'\n',r4aSource,r3aHelper,r3aHelper),
    'A different baseline cannot inherit the R4A exception');
  assert.throws(()=>r4aCheck(source),'The old source alone is not the implemented correction');
});

test('R4A new helper boundaries fail closed when missing, duplicated, reordered or moved over protected source',()=>{
  const bounds=[
    ['    // R4A: a retained study tree is presentation, never an authorization cache.\n','    function useLearnerAccess(user) {'],
    ['      // R4A: retain the opening order and editor state while verification\n','      let rootState = null, revision = 0, redirecting = false;'],
    ['      const hold = () => {\n','      const add = entry => {'],
    ['      // R4A: keep only captured word/typing presentation through verification.\n','      const screen = (() => {'],
  ];
  for(const [first,last] of bounds){
    for(const marker of [first,last]){
      assert.ok(r4aSource.includes(marker));
      assert.throws(()=>r4aCheck(r4aSource.replace(marker,'/* missing R4A boundary */')));
      assert.throws(()=>r4aCheck(r4aSource+'\n'+marker));
    }
    const moved=r4aSource.replace(first,'').replace(last,last+'\n'+first);
    assert.throws(()=>r4aCheck(moved),'Reordering continuity boundaries must not hide existing source');
  }
  const moved=r4aSource.replace(bounds[0][0],'').replace('    function AuthProvider({ children }) {',
    bounds[0][0]+'    function AuthProvider({ children }) {');
  assert.throws(()=>r4aCheck(moved),'The study helper cannot absorb the R1 authentication provider');
});

test('R4A preserves R1 authority, R2 focus and queue, R4B groups, F4 navigation and mutation payloads',()=>{
  for(const [before,after] of [
    ['const U3C1_SCOPED_UI_ENABLED = false;','const U3C1_SCOPED_UI_ENABLED = true;'],
    ['    function AuthProvider({ children }) {','    function AuthProvider({ children }) { /* unauthorized */'],
    ['    function AuthGate({ children }) {','    function AuthGate({ children }) { /* unauthorized */'],
    ['const current = call => !stopped && call === sequence && isCurrentAuth(owner, authGeneration);',
      'const current = call => !stopped && call === sequence;'],
    ['    function useSentenceTopicAccess(user, languageCode, policy) {','    function useSentenceTopicAccess(user, languageCode, policy) { /* R4B */'],
    ['    function Header({','    function Header(/* F4 */{'],
    ['onViewChange={view => { if (window.KGLearnerAccess.canView(policy, view)) setActiveView(view); }}',
      'onViewChange={view => { setActiveView(view); }}'],
    ["onGoQuiz={window.KGLearnerAccess.canView(policy, 'quiz') ? () => setActiveView('quiz') : null}",
      "onGoQuiz={() => setActiveView('quiz')}"],
    ['          controls[next].focus();','          controls[next].focus({preventScroll:true});'],
    ['      const focusInside=()=>((busy || cancelButton.current?.disabled)?dialog.current:cancelButton.current)?.focus();',
      '      const focusInside=()=>dialog.current?.focus();'],
    ['        (close || dialog.current)?.focus();','        (close || dialog.current)?.focus({preventScroll:true});'],
    ['        queue.push(entry);','        queue.unshift(entry);'],
    ['if (composing.current ||','if (false ||'],
    ['quizSaveStore.start({ ownerId: user.id, languageCode, kind, session, colourMode,',
      'quizSaveStore.start({ ownerId: "other", languageCode, kind, session, colourMode,'],
    ['const sealed = { ...draft, sealed: true };','const sealed = { ...draft, id: crypto.randomUUID(), sealed: true };'],
    ['quizSaveStore.append(draftRef.current, answer, seconds)','quizSaveStore.append(draftRef.current, answer, 0)'],
    ['    const preferenceMemory = new Map();','    const preferenceMemory = new Map(); /* archive mutation */'],
    ['    function SentenceQuizView(','    function SentenceQuizView(/* outside R4A */'],
    ['    function SpeakView(','    function SpeakView(/* outside R4A */'],
    ['    function ColourQuizView(','    function ColourQuizView(/* outside R4A */'],
  ]){
    const changed=r4aSource.replace(before,after);
    assert.notEqual(changed,r4aSource,'Exercise a real protected source boundary: '+before);
    assert.throws(()=>r4aCheck(changed));
  }
});

test('R4A requires exact current authority fences while preserving the entire save helper',()=>{
  for(const [before,after] of [
    ['getAccess: () => canStudy(activityTicket) ? accessRef.current : null', 'getAccess: () => accessRef.current'],
    ['if (!canStudy() || !draft?.answers.length) return;', 'if (!draft?.answers.length) return;'],
    ['const capturedPolicy = study?.policy || accessRef.current;', 'const capturedPolicy = accessRef.current;'],
    ['if (!canStudy() || kgModalOpen()) return;', 'if (kgModalOpen()) return;'],
    ['getScope: () => current(token) && (!study || study.current(activityTicket)) ?', 'getScope: () => current(token) ?'],
    ['if (study && !study.current() || !restricted || isEmoji || !media?.ownerId || !item?.id ||',
      'if (!restricted || isEmoji || !media?.ownerId || !item?.id ||'],
  ]){
    const changed=r4aSource.replace(before,after);
    assert.notEqual(changed,r4aSource,before);
    assert.throws(()=>r4aCheck(changed));
  }
  for(const marker of ['root.KGRatingSave=','root.KGLevelState=',
    "  const PREFIX='kg-chart-preference-recovery-v1:',ARCHIVE='kg-chart-preference-archive-v1:';",
    '  root.KGPreferenceSave={createStore,parseState,read,save,validate,typingKey,instant,']){
    const changed=r3aHelper.replace(marker,marker+' /* outside R4A */');
    assert.notEqual(changed,r3aHelper,marker);
    assert.throws(()=>assertR4AReviewScope(source,r4aSource,r3aHelper,changed));
  }
});

test('R4A file boundary excludes runtime, helpers, workflows, dependencies, schema and separate phase files',()=>{
  assert.doesNotThrow(()=>assertR4AReviewFiles([
    'index.html','tools/tests/u4b2b3d-quiz-ui-browser.mjs',
    'offline/tests/typing-topic.test.mjs',
    'tools/check-f1-review-scope.mjs','tools/tests/u4b2b3d-review-scope.test.mjs',
    'docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',
  ]));
  for(const path of ['offline/runtime.js','offline/sw.js','js/kg-quiz-save.js','js/kg-audio.js',
    'js/kg-learner-access.js','js/kg-sentence-access.js','.github/workflows/kg-dual-edition.yml',
    'package.json','package-lock.json','sql/new-migration.sql','supabase/functions/test/index.ts',
    'docs/R4A-PERMISSION-REFRESH-CONTINUITY.md','docs/R4B.md'])
    assert.throws(()=>assertR4AReviewFiles(['index.html',path]),path);
});


test('R4A adapts the legacy extracted typing fixture without weakening any topic or storage assertions',()=>{
  const path='offline/tests/typing-topic.test.mjs';
  const before=execFileSync('git',['show','a7a4f307a669566a0be5b6c61cb2facfbdf3ac63:'+path],
    {cwd:new URL('../..',import.meta.url),encoding:'utf8'});
  const after=readFileSync(new URL('../../'+path,import.meta.url),'utf8');
  assert.doesNotThrow(()=>assertR4ATypingFixtureScope(before,after));
  for(const [first,last] of [
    ['    useLayoutEffect(){},\n',''],
    ['    KGStudyActivityContext:null,\n','    KGStudyActivityContext:{current:()=>true},\n'],
    ["    assert.equal(p.begun.length,1);","    assert.equal(p.begun.length,0);"],
    ["    assert.equal(p.begun[0].time_spent_seconds,0);",''],
  ]){
    const changed=after.replace(first,last);assert.notEqual(changed,after,first);
    assert.throws(()=>assertR4ATypingFixtureScope(before,changed));
  }
  assert.throws(()=>assertR4ATypingFixtureScope(before,after+'\n    useLayoutEffect(){},\n'));
  assert.throws(()=>assertR4ATypingFixtureScope(before,after+'\n    KGStudyActivityContext:null,\n'));
});

const r4bCheck=after=>assertR4BReviewScope(r4aSource,after,r3aHelper,r3aHelper);
test('R4B accepts only the merged R4A baseline and independently reviewed final source',()=>{
  assert.doesNotThrow(()=>r4bCheck(r4bSource));
  assert.throws(()=>assertR4BReviewScope(r4aSource+'\n',r4bSource,r3aHelper,r3aHelper),
    'A different checkpoint cannot inherit the R4B source exception');
  assert.throws(()=>r4bCheck(r4aSource),'The unchanged baseline does not implement R4B');
  assert.throws(()=>r4bCheck(r4bSource+'\n'),'The complete reviewed source pin covers every byte');
});

test('R4B preserves authentication, prior corrections, F4 navigation and every save payload',()=>{
  for(const [before,after] of [
    ['const U3C1_SCOPED_UI_ENABLED = false;','const U3C1_SCOPED_UI_ENABLED = true;'],
    ['    function AuthProvider({ children }) {','    function AuthProvider({ children }) { /* changed */'],
    ['    function AuthGate({ children }) {','    function AuthGate({ children }) { /* changed */'],
    ['    function useLearnerAccess(user) {','    function useLearnerAccess(user) { /* changed */'],
    ['    function Header({','    function Header(/* F4 */{'],
    ['onViewChange={view => { if (window.KGLearnerAccess.canView(policy, view)) setActiveView(view); }}',
      'onViewChange={view => { setActiveView(view); }}'],
    ["onGoQuiz={window.KGLearnerAccess.canView(policy, 'quiz') ? () => setActiveView('quiz') : null}",
      "onGoQuiz={() => setActiveView('quiz')}"],
    ['          controls[next].focus();','          controls[next].focus({preventScroll:true});'],
    ['        queue.push(entry);','        queue.unshift(entry);'],
    ['    const preferenceMemory = new Map();','    const preferenceMemory = new Map(); /* changed */'],
    ['quizSaveStore.start({ ownerId: user.id, languageCode, kind, session, colourMode,',
      'quizSaveStore.start({ ownerId: "other", languageCode, kind, session, colourMode,'],
    ['const sealed = { ...draft, sealed: true };','const sealed = { ...draft, id: crypto.randomUUID(), sealed: true };'],
    ['quizSaveStore.append(draftRef.current, answer, seconds)','quizSaveStore.append(draftRef.current, answer, 0)'],
    ['    function WordQuizView(','    function WordQuizView(/* changed */'],
    ['    function TypingView(','    function TypingView(/* changed */'],
    ['    function ColourQuizView(','    function ColourQuizView(/* changed */'],
    ['    function SayItView(','    function SayItView(/* changed */'],
  ]){
    const changed=r4bSource.replace(before,after);
    assert.notEqual(changed,r4bSource,'Exercise a real protected source boundary: '+before);
    assert.throws(()=>r4bCheck(changed));
  }
});

test('R4B pins group authority, mapping equivalence, suspension and late recording fences',()=>{
  for(const [before,after] of [
    ['Object.entries(scope?.groupTopics || {})','(scope?.groups || []).map(group => [group])'],
    ['          ++groupEpoch.current;','          /* refresh epoch omitted */'],
    ['const current = attempt => !cancelled && attempt === request && isCurrentAuth(user.id, authGeneration);',
      'const current = attempt => !cancelled && attempt === request;'],
    ['&& (!value.sentenceScope || value.sentenceScope.isCurrent());',';'],
    ["const sentencePending = U3C1_SCOPED_UI_ENABLED && policy?.state === 'restricted' && !!selectedLanguage &&",
      "const sentencePending = U3C1_SCOPED_UI_ENABLED && policy?.state === 'restricted' &&"],
    ["(window.KGLearnerAccess.canFeature(policy, 'quiz.sentences') || window.KGLearnerAccess.canFeature(policy, 'quiz.speak')) &&",
      'true &&'],
    ['        if (sentencePending) return;','        /* allow pending fallback */'],
    ['sentenceStudy && sentenceReady && oldFrame.sentenceKey !== sentenceKey ||',
      'false ||'],
    ['if (obsoleteFrame) oldFrame.lease.valid = false;','if (obsoleteFrame) oldFrame.lease.valid = true;'],
    ['          if (!canStudy(ticket)) return;','          /* old listen callback allowed */'],
    ['if (!canStudy() || recordedLines.current.has(line.id)) return;',
      'if (recordedLines.current.has(line.id)) return;'],
    ['const seconds = () => Math.max(0, Math.round((studyNow() - startedAt.current) / 1000));',
      'const seconds = () => Math.max(0, Math.round((Date.now() - startedAt.current) / 1000));'],
    ['if (activity && !current(attempt)) { hold(attempt); return; }',
      '/* permit obsolete conversion or assessment callback */'],
    ['if (!alive.current || activity && !current(attempt)) { stream.getTracks().forEach(t => t.stop()); return; }',
      'if (!alive.current) { stream.getTracks().forEach(t => t.stop()); return; }'],
    ['if (!activity || !current() || !owns(saved) || !saved.blob || saved.submitted) return;',
      'if (!activity || !saved?.blob) return;'],
  ]){
    const changed=r4bSource.replace(before,after);
    assert.notEqual(changed,r4bSource,'Exercise an actual R4B fence: '+before);
    assert.throws(()=>r4bCheck(changed));
  }
});

test('R4B leaves save, recovery, archive and retry helper protocols byte-identical',()=>{
  for(const marker of ['root.KGRatingSave=','root.KGLevelState=',
    "  const PREFIX='kg-chart-preference-recovery-v1:',ARCHIVE='kg-chart-preference-archive-v1:';",
    '  root.KGPreferenceSave={createStore,parseState,read,save,validate,typingKey,instant,']){
    const changed=r3aHelper.replace(marker,marker+' /* changed */');
    assert.notEqual(changed,r3aHelper,marker);
    assert.throws(()=>assertR4BReviewScope(r4aSource,r4bSource,r3aHelper,changed));
  }
});

test('R4B file scope excludes offline data, helpers, workflows, dependencies, SQL and separate phases',()=>{
  assert.doesNotThrow(()=>assertR4BReviewFiles([
    'index.html','tools/tests/u4b2b3d-quiz-ui-browser.mjs',
    'tools/check-f1-review-scope.mjs','tools/tests/u4b2b3d-review-scope.test.mjs',
    'docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',
  ]));
  for(const path of ['offline/runtime.js','offline/sw.js','offline/tests/typing-topic.test.mjs',
    'js/kg-quiz-save.js','js/kg-audio.js','js/kg-learner-access.js','js/kg-sentence-access.js',
    '.github/workflows/kg-dual-edition.yml','package.json','package-lock.json',
    'sql/new-migration.sql','supabase/functions/test/index.ts','docs/R4B.md','docs/F4.md'])
    assert.throws(()=>assertR4BReviewFiles(['index.html',path]),path);
});

test('F4 admits only the exact reviewed navigation changes from merged R4B',()=>{
  assert.doesNotThrow(()=>assertF4ReviewScope(r4bSource,f4Source));
  assert.throws(()=>assertF4ReviewScope(r4bSource+'\n',f4Source));
  assert.throws(()=>assertF4ReviewScope(r4bSource,r4bSource));
  for(const [before,after] of [["      // Pending group verification is not a revocation of the saved Quiz view.","      // F4: navigation shares the rendered scope, but rechecks live authority\n      // at activation in case a refresh has already invalidated the old button.\n      const canNavigateView = view => (!U3C1_SCOPED_UI_ENABLED || access.isCurrent(policy)) &&\n        window.KGLearnerAccess.canView(policy, view, sentenceAccess.isCurrent() ? sentenceAccess : null);\n      // Pending group verification is not a revocation of the saved Quiz view."],["activeView={selectedView} onViewChange={view => { if (window.KGLearnerAccess.canView(policy, view)) setActiveView(view); }}","activeView={selectedView} onViewChange={view => { if (canNavigateView(view)) setActiveView(view); }}"],["onGoQuiz={window.KGLearnerAccess.canView(policy, 'quiz') ? () => setActiveView('quiz') : null}","onGoQuiz={canNavigateView('quiz') ? () => { if (canNavigateView('quiz')) setActiveView('quiz'); } : null}"]]){
    const changed=f4Source.replace(after,()=>before);
    assert.notEqual(changed,f4Source);
    assert.throws(()=>assertF4ReviewScope(r4bSource,changed));
  }
});
test('F4 rejects removal of current authority, broadening of feature grants, activation and unrelated source changes',()=>{
  for(const [before,after] of [
    ['const canNavigateView = view => (!U3C1_SCOPED_UI_ENABLED || access.isCurrent(policy)) &&',
      'const canNavigateView = view => true &&'],
    ['view, sentenceAccess.isCurrent() ? sentenceAccess : null);','view, sentenceAccess);'],
    ["if (canNavigateView('quiz')) setActiveView('quiz');","setActiveView('quiz');"],
    ['const U3C1_SCOPED_UI_ENABLED = false;','const U3C1_SCOPED_UI_ENABLED = true;'],
    ['function AuthProvider({ children }) {','function AuthProvider({ children }) { /* outside F4 */'],
    ['function useSentenceTopicAccess(user, languageCode, policy) {','function useSentenceTopicAccess(user, languageCode, policy) { /* outside F4 */'],
    ['function SentenceQuizView({','function SentenceQuizView(/* outside F4 */{'],
  ]){
    const changed=f4Source.replace(before,()=>after);
    assert.notEqual(changed,f4Source,before);
    assert.throws(()=>assertF4ReviewScope(r4bSource,changed),before);
  }
});
test('F4 file boundary preserves every access/save helper, offline runtime, dependency, workflow and SQL file',()=>{
  assert.doesNotThrow(()=>assertF4ReviewFiles([
    'index.html','tools/tests/u4b2b3d-quiz-ui-browser.mjs','tools/check-f1-review-scope.mjs',
    'tools/tests/u4b2b3d-review-scope.test.mjs','docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',
  ]));
  for(const path of ['js/kg-quiz-save.js','js/kg-learner-access.js','js/kg-sentence-access.js','js/kg-audio.js',
    'offline/runtime.js','offline/tests/typing-topic.test.mjs','package-lock.json','package.json',
    '.github/workflows/kg-dual-edition.yml','sql/example.sql','docs/F7.md'])
    assert.throws(()=>assertF4ReviewFiles(['index.html',path]),path);
});

test('R4C permits only the exact catalog confirmation and topic-selection correction on merged F4',()=>{
  assert.doesNotThrow(()=>assertR4CReviewScope(f4Source,r4cSource,r4bSource));
  assert.throws(()=>assertR4CReviewScope(f4Source+'\n',r4cSource,r4bSource));
  assert.throws(()=>assertR4CReviewScope(f4Source,f4Source,r4bSource));
  assert.throws(()=>assertR4CReviewScope(f4Source,r4cSource,r4bSource+'\n'));
});
test('R4C rejects removal of any confirmation gate, obsolete authority or unrelated source change',()=>{
  for(const [before,after] of [
    ['setConfirmed(!error && Array.isArray(data));','setConfirmed(true);'],
    ['topicsConfirmed && vocabularyConfirmed && priv.loaded && !priv.error &&','topicsConfirmed && vocabularyConfirmed &&'],
    ['!path.loading && !path.error && rules.loaded);','rules.loaded);'],
    ['!topicSelectionReady || !access.isCurrent(policy) || !activeTopicVisible','!topicSelectionReady'],
    ['!topicSelectionReady || !access.isCurrent(policy))) return;','!topicSelectionReady)) return;'],
    ['activeTopic && (!scopedTopicSelection || activeTopicVisible)','activeTopic'],
    ['access.isCurrent(policy) && visibleTopics.some(t => t.id === id)','true'],
    ['const U3C1_SCOPED_UI_ENABLED = false;','const U3C1_SCOPED_UI_ENABLED = true;'],
    ['function AuthProvider({ children }) {','function AuthProvider({ children }) { /* outside R4C */'],
    ['function SentenceQuizView({','function SentenceQuizView(/* outside R4C */{'],
    ['if (canNavigateView(view)) setActiveView(view);','setActiveView(view);'],
  ]){
    const changed=r4cSource.replace(before,()=>after);
    assert.notEqual(changed,r4cSource,before);
    assert.throws(()=>assertR4CReviewScope(f4Source,changed,r4bSource),before);
  }
});
test('R4C file scope is limited to the five reviewed files',()=>{
  assert.doesNotThrow(()=>assertR4CReviewFiles([
    'index.html','tools/tests/u4b2b3d-quiz-ui-browser.mjs','tools/check-f1-review-scope.mjs',
    'tools/tests/u4b2b3d-review-scope.test.mjs','docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',
  ]));
  for(const path of ['js/kg-quiz-save.js','js/kg-audio.js','js/kg-learner-access.js','js/kg-sentence-access.js',
    'offline/runtime.js','offline/tests/typing-topic.test.mjs','package.json','package-lock.json',
    '.github/workflows/kg-dual-edition.yml','sql/example.sql','docs/F7.md'])
    assert.throws(()=>assertR4CReviewFiles(['index.html',path]),path);
});


// F2E2f proves only its new exact source boundaries. Old phase fixtures above
// keep rejecting pronunciation changes; none of their assertions are relaxed.
test('F2E2f admits pronunciation consumers and exact wiring from merged F7B only',()=>{
  assert.doesNotThrow(()=>assertF2E2fReviewScope(r4cSource,pronunciationSource));
  assert.throws(()=>assertF2E2fReviewScope(r4cSource+'\n',pronunciationSource));
  assert.throws(()=>assertF2E2fReviewScope(r4cSource,r4cSource));
  for(const marker of ['    function usePronunciationRecovery(', '    function PronounceCheck(',
    '    function usePronunciationHistory(']){
    const changed=pronunciationSource.replace(marker,marker+'/* bounded pronunciation change */');
    assert.notEqual(changed,pronunciationSource);
    assert.doesNotThrow(()=>assertF2E2fReviewScope(r4cSource,changed));
  }
});

test('F2E2f preserves auth, prior save consumers, media conversion, score presentation and activation',()=>{
  for(const [before,after] of [
    ['const U3C1_SCOPED_UI_ENABLED = false;','const U3C1_SCOPED_UI_ENABLED = true;'],
    ['    function AuthProvider({ children }) {','    function AuthProvider({ children }) { /* changed */'],
    ['    function useLearnerAccess(user) {','    function useLearnerAccess(user) { /* changed */'],
    ['    function useSentenceTopicAccess(','    function useSentenceTopicAccess(/* changed */'],
    ['    function Header({','    function Header(/* changed */{'],
    ['    function WordQuizView(','    function WordQuizView(/* changed */'],
    ['    function TypingView(','    function TypingView(/* changed */'],
    ['    function SpeakView(','    function SpeakView(/* changed */'],
    ['    function SayItView(','    function SayItView(/* changed */'],
    ['    function useFlagSubmission(','    function useFlagSubmission(/* changed */'],
    ['    function usePersonalPreferences(','    function usePersonalPreferences(/* changed */'],
    ['    function useUserRatings(','    function useUserRatings(/* changed */'],
    ['    function useLearningPath(','    function useLearningPath(/* changed */'],
    ['const PRON_MAX_SECONDS = 15;','const PRON_MAX_SECONDS = 30;'],
    ['const PRON_SUGGEST_RIGHT = 70;','const PRON_SUGGEST_RIGHT = 30;'],
    ['    async function recordingToWav16k(','    async function recordingToWav16k(/* changed */'],
    ['    async function checkPronunciation(','    async function checkPronunciation(/* changed */'],
    ['    function PronResult(','    function PronResult(/* changed */'],
    ['    function PronunciationCard(','    function PronunciationCard(/* changed */'],
  ]){
    const changed=pronunciationSource.replace(before,after);
    assert.notEqual(changed,pronunciationSource,before);
    assert.throws(()=>assertF2E2fReviewScope(r4cSource,changed),before);
  }
});

test('F2E2f integration boundaries reject missing duplicate moved and partial wiring',()=>{
  for(const marker of [
    '    // F2E2f — exact pronunciation recovery, separate from quiz results and the installed outbox.\n',
    '    // 🎙️ button + recording + checking + card. Hidden when signed out or the browser can\'t record.\n',
    '    function PronounceCheck(', '    function usePronunciationHistory(', '    const dayKey =',
    '  <script src="./js/kg-pronunciation.js"></script>\n',
    '          isCurrent: access.isCurrent, epoch: access.epoch,\n',
    '          <PronunciationRecoveryPanel languageCode={selectedLanguage} />\n',
  ]){
    assert.ok(pronunciationSource.includes(marker));
    assert.throws(()=>assertF2E2fReviewScope(r4cSource,pronunciationSource.replace(marker,'')),marker);
    assert.throws(()=>assertF2E2fReviewScope(r4cSource,pronunciationSource+'\n'+marker),marker);
  }
  const panel='          <PronunciationRecoveryPanel languageCode={selectedLanguage} />\n';
  const moved=pronunciationSource.replace(panel,'').replace('          <PictureDownloads vocabulary=',panel+'          <PictureDownloads vocabulary=');
  assert.throws(()=>assertF2E2fReviewScope(r4cSource,moved));
});

const phaseBefore=new Map(),phaseAfter=new Map();
const readPhaseBefore=path=>{
  if(!phaseBefore.has(path))phaseBefore.set(path,execFileSync('git',['show',F2E2F_REVIEW_BASE+':'+path],
    {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024}));
  return phaseBefore.get(path);
};
const readPhaseAfter=path=>{
  if(!phaseAfter.has(path))phaseAfter.set(path,execFileSync('git',['show',F2E2G_REVIEW_BASE+':'+path],
    {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024}));
  return phaseAfter.get(path);
};
test('F2E2f packaging, real Edge entry and legacy behavior remain exact',()=>{
  assert.doesNotThrow(()=>assertF2E2fSupportingFiles(readPhaseBefore,readPhaseAfter));
  for(const path of ['js/kg-quiz-save.js','js/kg-audio.js','offline/runtime.js','offline/sw.js',
    'package-lock.json','.github/workflows/kg-dual-edition.yml',
    'tools/tests/u4b2-f2d3d2-pronunciation-assessment.sql','tools/tests/u4b2-f2d3d2-pronunciation-edge.test.mjs',
    'supabase/functions/kg-pronounce/core.ts','supabase/functions/kg-pronounce/index.ts',
    'tools/build-offline.mjs']){
    assert.throws(()=>assertF2E2fSupportingFiles(readPhaseBefore,p=>readPhaseAfter(p)+(p===path?'\n/* unreviewed mutation */\n':'')),path);
  }
  const router='supabase/functions/kg-pronounce/router.ts';
  const entry='supabase/functions/kg-pronounce/index.ts';
  assert.throws(()=>assertF2E2fSupportingFiles(readPhaseBefore,p=>p===entry?
    'globalThis.__unreviewedEntryEffect = true;\n'+readPhaseAfter(p):readPhaseAfter(p)),
    'Executable code before the entry imports must not escape the wiring guard');
  assert.throws(()=>assertF2E2fSupportingFiles(readPhaseBefore,p=>p===router?
    readPhaseAfter(p).replace('KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED = false','KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED = true'):readPhaseAfter(p)));
  const changed=JSON.parse(readPhaseAfter('package.json'));changed.dependencies.react='19.0.0';
  assert.throws(()=>assertF2E2fSupportingFiles(readPhaseBefore,p=>p==='package.json'?JSON.stringify(changed):readPhaseAfter(p)));
});

test('F2E2f CI compatibility keeps full diff logs, all triggers, tests and nonphase guards',()=>{
  for(const path of [...F2E2F_COMPAT_WORKFLOWS,'.github/workflows/kg-u4b2-backend.yml']){
    for(const mutate of [
      text=>text.replace('  pull_request:','  pull_request:\n    branches: [disabled]'),
      text=>text.replace('node --test','node --test --test-name-pattern=none'),
      text=>text+'\n# additional unreviewed workflow change\n',
    ]){
      const changed=mutate(readPhaseAfter(path));
      if(changed===readPhaseAfter(path))continue;
      assert.throws(()=>assertF2E2fSupportingFiles(readPhaseBefore,p=>p===path?changed:readPhaseAfter(p)),path);
    }
  }
});

test('F2E2f file scope cannot admit migration, dependency, auth, media, outbox or unrelated Edge edits',()=>{
  assert.doesNotThrow(()=>assertF2E2fReviewFiles(['index.html','js/kg-pronunciation.js',
    'supabase/functions/kg-pronounce/router.ts',...F2E2F_COMPAT_WORKFLOWS]));
  for(const path of ['sql/new-migration.sql','supabase/functions/kg-private-media/index.ts',
    'supabase/functions/kg-pronounce/extra.ts','offline/runtime.js','offline/sw.js',
    'js/kg-quiz-save.js','js/kg-audio.js','js/kg-learner-access.js','package-lock.json',
    '.github/workflows/kg-dual-edition.yml','tools/tests/u4b2-f2d3d2-pronunciation-assessment.sql'])
    assert.throws(()=>assertF2E2fReviewFiles(['index.html',path]),path);
});

// F2E2g: independent admin-only scope tests; earlier phase assertions remain intact.
const adminAfter=new Map();
const readAdminAfter=path=>{
  // Preserve the completed F2E2g source/CI contract at its reviewed merge.
  if(!adminAfter.has(path))adminAfter.set(path,execFileSync('git',['show','6e58acbf25cc584c292b25ed0bfad65d8f934477'+':'+path],
    {cwd:new URL('../..',import.meta.url),encoding:'utf8',maxBuffer:4*1024*1024}));
  return adminAfter.get(path);
};
// The earlier phase's immutable final tree is the administrative baseline.
const readAdminBefore=readPhaseAfter;

test('F2E2g admits only the four-control integration, new fixture and exact CI compatibility files',()=>{
  assert.doesNotThrow(()=>assertF2E2gReviewFiles([
    'kg-chart-admin.html','js/kg-admin-path-controls.js','js/kg-admin-path-ui.js',
    'tools/check-f2e2g-admin-scope.mjs','tools/check-f1-review-scope.mjs',
    'tools/tests/u4b2b3d-review-scope.test.mjs','tools/tests/u4b2b3d-admin-controls.test.mjs',
    'tools/tests/u4b2b3d-admin-ui-browser.mjs','tools/tests/u4b2-f2e2g-admin-controls.sql',
    'tools/tests/u4b2b3d-quiz-ui-browser.mjs',
    'tools/tests/u4b2-f2e2g-admin-controls.py','package.json','.github/workflows/kg-u4b2-backend.yml',
    'docs/U4B2B3D-F2E2G-ADMIN-CONTROLS.md','docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md',
    ...F2E2G_COMPAT_WORKFLOWS,
  ]));
  for(const path of ['index.html','js/kg-quiz-save.js','js/kg-audio.js','js/kg-pronunciation.js',
    'js/kg-learner-access.js','js/kg-sentence-access.js','offline/runtime.js','offline/sw.js','sw.js',
    'sql/new-admin-migration.sql','sql/kg-chart-u2-access-draft.sql',
    'supabase/functions/kg-pronounce/index.ts','supabase/functions/kg-pronounce/protocol.mjs',
    'tools/tests/u4b2-f2d3e1-bulk-authorization.sql','tools/tests/u4b2-f2d3e2-admin-path-controls.sql',
    'tools/tests/u4b2-f2e2b-topic-completion.sql',
    'tools/tests/u4b2b3d-pronunciation.test.mjs','tools/build-online.mjs','tools/build-offline.mjs',
    'package-lock.json','.github/workflows/kg-dual-edition.yml','.github/workflows/kg-u3c1-learner-access.yml',
    'docs/U4B2B3D-F2E2F-PRONUNCIATION-INTEGRATION.md','js/other-admin.js'])
    assert.throws(()=>assertF2E2gReviewFiles(['kg-chart-admin.html',path]),path);
});

test('F2E2g administrative HTML requires the exact merged baseline and finite gated wiring',()=>{
  const before=readAdminBefore('kg-chart-admin.html'),after=readAdminAfter('kg-chart-admin.html');
  assert.doesNotThrow(()=>assertF2E2gAdminHTML(before,after));
  assert.throws(()=>assertF2E2gAdminHTML(before+'\n',after));
  assert.throws(()=>assertF2E2gAdminHTML(before,before));
  assert.throws(()=>assertF2E2gAdminHTML(before,after+'\n<script>window.unreviewed=true;</script>\n'));
  const gate='const KG_ADMIN_PATH_CONTROLS_ENABLED = false;';
  assert(after.includes(gate));
  assert.throws(()=>assertF2E2gAdminHTML(before,after.replace(gate,'const KG_ADMIN_PATH_CONTROLS_ENABLED = true;')));
  assert.throws(()=>assertF2E2gAdminHTML(before,after.replace(gate,'const KG_ADMIN_PATH_CONTROLS_ENABLED = !!localStorage.adminControls;')));
});

test('F2E2g preserves legacy admin writes, rules, unrelated content controls and complete helper wiring',()=>{
  const before=readAdminBefore('kg-chart-admin.html'),after=readAdminAfter('kg-chart-admin.html');
  for(const marker of [
    "sb.from('kg_chart_topic_unlocks').upsert(add)",
    "sb.from('kg_chart_progress_resets').insert({email,language_code})",
    "sb.from('kg_chart_user_levels').upsert({email,language_code:lc,unlocked,level,updated_at:new Date().toISOString()})",
    "sb.from('kg_chart_settings').upsert({key:'admin_bypass_lock',value:v,updated_at:new Date().toISOString()})",
    "async function toggleTopicHidden(id){",'function renderLanguages(el){',
  ]) {
    assert(after.includes(marker),'Exercise actual protected admin source: '+marker);
    assert.throws(()=>assertF2E2gAdminHTML(before,after.replace(marker,marker+' /* changed */')),marker);
  }
  for(const path of ['kg-admin-path-controls.js','kg-admin-path-ui.js']) {
    const line=after.split('\n').find(line=>line.includes('<script') && line.includes(path));
    assert(line,'Both new helper script tags are required');
    assert.throws(()=>assertF2E2gAdminHTML(before,after.replace(line,'')));
    assert.throws(()=>assertF2E2gAdminHTML(before,after+'\n'+line));
  }
  for(const seam of [
    "if(KG_ADMIN_PATH_CONTROLS_ENABLED){openAdminPathControl('admin_bypass');return;}",
    "if(KG_ADMIN_PATH_CONTROLS_ENABLED){openAdminPathControl('manual_unlock',{topicId});return;}",
    "if(KG_ADMIN_PATH_CONTROLS_ENABLED){openAdminPathControl('path_reset');return;}",
    "if(KG_ADMIN_PATH_CONTROLS_ENABLED){renderVerifiedLevels(el);return;}",
    "if(KG_ADMIN_PATH_CONTROLS_ENABLED){openAdminPathControl('level_override',{email,languageCode:lc,unlocked});return;}",
  ]) {
    assert(after.includes(seam));
    assert.throws(()=>assertF2E2gAdminHTML(before,after.replace(seam,'')),seam);
    assert.throws(()=>assertF2E2gAdminHTML(before,after.replace(seam,seam.replace('return;',''))),seam);
  }
});

test('F2E2g supporting contract preserves every existing learner, offline, Edge and SQL fixture file',()=>{
  assert.doesNotThrow(()=>assertF2E2gSupportingFiles(readAdminBefore,readAdminAfter));
  for(const path of ['index.html','js/kg-quiz-save.js','js/kg-audio.js','js/kg-pronunciation.js',
    'js/kg-learner-access.js','js/kg-sentence-access.js','offline/runtime.js','offline/sw.js','sw.js',
    'supabase/functions/kg-pronounce/router.ts','supabase/functions/kg-pronounce/protocol.mjs',
    'tools/tests/u4b2-f2d3e1-bulk-authorization.sql','tools/tests/u4b2-f2d3e2-admin-path-controls.sql',
    'tools/tests/u4b2-f2e2b-topic-completion.sql','tools/tests/u4b2b3d-quiz-ui-browser.mjs',
    'tools/tests/u4b2b3d-pronunciation.test.mjs','tools/build-online.mjs','tools/build-offline.mjs',
    'package-lock.json','.github/workflows/kg-dual-edition.yml'])
    assert.throws(()=>assertF2E2gSupportingFiles(readAdminBefore,p=>readAdminAfter(p)+(p===path?'\n/* unreviewed */\n':'')),path);
  const record='docs/U4B2B3D-QUIZ-SAVE-CORRECTION.md';
  assert.throws(()=>assertF2E2gSupportingFiles(readAdminBefore,p=>p===record?readAdminAfter(p).slice(1):readAdminAfter(p)));
});

test('F2E2g browser compatibility permits only seven exact saved summaries and one direct recovered status',()=>{
  const path='tools/tests/u4b2b3d-quiz-ui-browser.mjs';
  const before=readAdminBefore(path),after=readAdminAfter(path);
  const oldLocator='pronunciationPanel(page).getByText(/Pronunciation score saved\\./).waitFor()';
  const exactLocator="pronunciationPanel(page).getByText('Pronunciation score saved. Score: 95/100.',{exact:true}).waitFor()";
  const oldRecovered="pronunciationPanel(page).getByText('Saved earlier. Your pronunciation history has the confirmed result.',{exact:true}).waitFor()";
  const exactRecovered="pronunciationPanel(page).locator(':scope > [role=\"status\"]',{hasText:/^Saved earlier\\. Your pronunciation history has the confirmed result\\.$/}).waitFor()";
  assert.equal(before.split(oldLocator).length-1,7);
  assert.equal(before.split(oldRecovered).length-1,1);
  assert.equal(after,before.replaceAll(oldLocator,exactLocator).replace(oldRecovered,exactRecovered));
  assert.doesNotThrow(()=>assertF2E2gSupportingFiles(readAdminBefore,readAdminAfter));
  for(const changed of [
    before,
    before.replace(oldLocator,exactLocator),
    after.replace(exactLocator,oldLocator),
    after.replace(exactLocator,exactLocator.replace('.waitFor()', '.first().waitFor()')),
    after.replace(exactLocator,"pronunciationPanel(page).getByText('Pronunciation score saved.',{exact:true}).waitFor()"),
    after.replace(exactRecovered,oldRecovered),
    after.replace(exactRecovered,exactRecovered.replace(':scope > ','')),
    after.replace(exactRecovered,exactRecovered.replace('.waitFor()', '.first().waitFor()')),
    after.replace(exactRecovered,exactRecovered.replace('Saved earlier','Saved now')),
    after.replace('assert.equal(db.pronunciationProviderCalls,1)','assert.equal(db.pronunciationProviderCalls,2)'),
    after+'\n// unrelated fixture change\n',
  ]) {
    assert.notEqual(changed,after,'The negative case must modify the actual browser fixture');
    assert.throws(()=>assertF2E2gSupportingFiles(readAdminBefore,p=>p===path?changed:readAdminAfter(p)));
  }
});

test('F2E2g dispatcher and frozen fixtures cannot weaken any historical scope assertion',()=>{
  const dispatcher='tools/check-f1-review-scope.mjs',tests='tools/tests/u4b2b3d-review-scope.test.mjs';
  assert.equal(readAdminAfter(dispatcher),f2e2gScopeDispatcher(readAdminBefore(dispatcher)));
  const marker='\n// F2E2g: independent admin-only scope tests; earlier phase assertions remain intact.\n';
  const prefix=readAdminAfter(tests).slice(0,readAdminAfter(tests).indexOf(marker));
  assert.equal(prefix,f2e2gHistoricalTestPrefix(readAdminBefore(tests)));
  for(const [path,from,to] of [
    [dispatcher,'export function assertF1ReviewScope(before, after) {','export function assertF1ReviewScope(before, after) { return;'],
    [dispatcher,"'No pronunciation exception for another base'","'Changed historical branch'"],
    [tests,"assert.throws(() => assertF1ReviewScope(source, edited)","assert.doesNotThrow(() => assertF1ReviewScope(source, edited)"],
    [tests,"assert.doesNotThrow(()=>assertF2E2fSupportingFiles(readPhaseBefore,readPhaseAfter));","assert.ok(true);"],
  ]) {
    const changed=readAdminAfter(path).replace(from,to);
    assert.notEqual(changed,readAdminAfter(path),'Exercise an actual earlier assertion: '+from);
    assert.throws(()=>assertF2E2gSupportingFiles(readAdminBefore,p=>p===path?changed:readAdminAfter(p)),path);
  }
});

test('F2E2g CI keeps all triggers, previous tests and filename bans outside its exact base',()=>{
  for(const path of F2E2G_COMPAT_WORKFLOWS) {
    assert.equal(readAdminAfter(path),f2e2gWorkflowCompatibility(readAdminBefore(path)));
    for(const edit of [
      value=>value.replace('  pull_request:','  pull_request:\n    branches: [disabled]'),
      value=>value.replace('--require-f2e2g','--require-f2e2f'),
      value=>value.replace('node --test','node --test --test-name-pattern=none'),
      value=>value.replace('git diff --name-only','git diff --name-only --diff-filter=A'),
      value=>value+'\n# unreviewed additional workflow change\n',
    ]) {
      const changed=edit(readAdminAfter(path));if(changed===readAdminAfter(path))continue;
      assert.throws(()=>assertF2E2gSupportingFiles(readAdminBefore,p=>p===path?changed:readAdminAfter(p)),path);
    }
  }
  const backend='.github/workflows/kg-u4b2-backend.yml';
  for(const edit of [
    value=>value.replace('  pull_request:','  pull_request:\n    paths: [never-match]'),
    value=>value.replace('      - name: Verify F2D3E2 administrative learning-path controls','      - if: false\n        name: Verify F2D3E2 administrative learning-path controls'),
    value=>value.replace('timeout 240s python3 tools/tests/u4b2-f2e2g-admin-controls.py','true # skipped admin fixture'),
  ]) {
    const changed=edit(readAdminAfter(backend));assert.notEqual(changed,readAdminAfter(backend));
    assert.throws(()=>assertF2E2gSupportingFiles(readAdminBefore,p=>p===backend?changed:readAdminAfter(p)));
  }
});

test('F2E2g required test scripts are additive and dependency pins remain exact',()=>{
  for(const edit of [
    p=>{p.scripts['test:quiz-saving']='npm run test:admin-controls';},
    p=>{p.scripts['test:quiz-saving-ui']='npm run test:admin-controls-ui';},
    p=>{p.scripts['test:admin-controls']='true';},
    p=>{delete p.scripts['test:admin-controls-ui'];},
    p=>{p.dependencies.react='19.0.0';},
  ]) {
    const changed=JSON.parse(readAdminAfter('package.json'));edit(changed);
    assert.throws(()=>assertF2E2gSupportingFiles(readAdminBefore,p=>p==='package.json'?JSON.stringify(changed):readAdminAfter(p)));
  }
});
