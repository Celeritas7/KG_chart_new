import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// This exact prior presentation is a test-only adapter, not a released route.
// Existing transport, recovery, lifecycle and parser regression scenarios use
// their original controls against the CURRENT controller. The new shared-UI
// suite compiles the actual released HTML without this adapter.
const snapshot=JSON.parse(await readFile(new URL('./fixtures/ol2-pre-shared-ui.json',import.meta.url),'utf8'));
assert.equal(snapshot.base,'0aeb94fc09994057876ab84624a5cbb78d941ab6');
export function historicalReaderSource(source){
  function replaceSection(start,end,replacement,includeEnd=false){
    const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
    assert.ok(a>=0&&b>a,'Historical presentation boundary '+start);
    source=source.slice(0,a)+replacement+source.slice(b+(includeEnd?end.length:0));
  }
  const marker='    // Restricted presentation slots use only current-view verified media.\n';
  assert.equal(source.split(marker).length,2);
  source=source.replace(marker,snapshot.media+marker);
  replaceSection('    // Restricted learner presentation helpers.\n','    // End restricted learner presentation helpers.\n',snapshot.helper,true);
  replaceSection("      if (view?.state === 'legacy') return <AppContent />;\n",'    // End OL-2 online Chart reader.',snapshot.render.replace("const prefPlayback=activePrefs?.phase==='ready' && activePrefs.baseline.muted===false;","const prefPlayback=activePrefs?.phase==='ready';"));
  assert.ok(snapshot.render.includes("const prefPlayback=activePrefs?.phase==='ready' && activePrefs.baseline.muted===false;"),'Historical preference anchor');
  return source;
}
