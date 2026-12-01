// Exercise the actual administrator flag renderer and CSV boundary, with
// invented untrusted values; no service credentials or application mutations.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
const source=await readFile('kg-chart-admin.html','utf8');
const extract=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a);return source.slice(a,b);};
const escape=source.split('\n').find(l=>l.startsWith('const escH='));
assert.ok(escape);
const payload='<img src=x onerror="window.__unexpected=1">';
const fixture={id:'77000000-0000-4000-8000-000000000001',vocabulary_id:'22000000-0000-4000-8000-000000000001',
  language_code:'ja',reason:payload,notes:payload,status:'resolved',suggestion:payload,shown_devanagari:payload,
  created_at:'2026-12-01T00:00:00Z'};
const S={flags:[fixture],languages:[{code:'ja',is_active:true}],vocabulary:[],vocabTrans:[],topics:[],sentences:[],
  filters:{flagStatus:'resolved',flagReason:''}};
const ctx={S,CP:{rows:[]},loadedConverters:{},SCRIPT_RANGES:{},imgUrl:()=>'',findLeakedChars:()=>[],
  console};
const helpers=extract('const FLAG_REASONS={','async function expandFlagCard(');
const render=extract('function renderFlags(el){','async function saveFlagEdit(');
const csv=source.split('\n').find(l=>l.startsWith('const flagCsvCell='));
assert.ok(csv);
const api=runInNewContext(escape+'\n'+helpers+'\nlet expandedFlag=null;\n'+render+'\n'+csv+
  '\n({render:(id)=>{expandedFlag=id;const el={innerHTML:""};renderFlags(el);return el.innerHTML;},cell:flagCsvCell})',ctx);
test('untrusted expanded flag text and unknown reason cannot inject markup',()=>{
  const html=api.render(fixture.id);
  assert.ok(!html.includes(payload));
  assert.match(html,/&lt;img src=x onerror=&quot;window\.__unexpected=1&quot;&gt;/);
  assert.match(html,/class="flag-reason "/);
  assert.match(html,/class="tag resolved"/);
  assert.match(html,/Reopen/);
  assert.ok(!html.includes('class="flag-reason <img'));
});
test('unknown status and prototype-named reason are literal text',()=>{
  fixture.reason='constructor';fixture.status=payload;S.filters.flagStatus='';
  const html=api.render(fixture.id);
  assert.ok(!html.includes(payload));assert.match(html,/constructor/);
  assert.match(html,/class="tag "/);
});
test('formula-like report cells exported as text without changing ordinary text or JSON',()=>{
  for(const v of ['=1+1',' +SUM(A1)','-2','@SUM(A1)','\ttext','\rtext','\uFEFF=2'])assert.equal(api.cell(v),"'"+v);
  for(const v of ['日本語','शब्द','normal notes','',42,null])assert.equal(api.cell(v),v);
  assert.ok(source.includes('rows.map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,flagCsvCell(v)])))'));
  assert.ok(source.includes('JSON.stringify(rows, null, 2)'));
});
