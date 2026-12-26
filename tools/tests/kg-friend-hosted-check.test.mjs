import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const html = readFileSync('index.html', 'utf8');
const snippet = html.split('// BEGIN KG FRIEND HOSTED CHECK (inactive online release only)')[1].split('// END KG FRIEND HOSTED CHECK')[0];
const sandbox = { atob, AbortController, setTimeout, clearTimeout, Date };
vm.createContext(sandbox);
vm.runInContext(snippet + '\nthis.run = kgFriendHostedCheck;', sandbox);
const base = 'https://example.invalid', uid = 'fictional', sid = 'fictional-session';
function token(role = 'kg_chart_fasttrack_guest', sessionId = sid) {
  return 'e30.' + Buffer.from(JSON.stringify({role,sub:uid,session_id:sessionId,iss:base+'/auth/v1',exp:Math.floor(Date.now()/1000)+600})).toString('base64url') + '.fictional';
}
const initial = {user:{id:uid},access_token:token(),refresh_token:'old'};
function fixture(options={}) {
  let active=true, current=initial, refreshes=0;
  const next={user:{id:uid},access_token:token(options.role,options.sid),refresh_token:options.noRotation?'old':'new'};
  const u={id:uid,email:'learner@example.invalid',email_confirmed_at:'fixture',app_metadata:{provider:options.provider||'google'}};
  const sb={auth:{
    getUser:async()=>({data:{user:u}}),
    getSession:async()=>({data:{session:current}}),
    refreshSession:async({refresh_token})=>{
      assert.equal(refresh_token,'old');refreshes++;current=next;
      if(options.cancel)active=false;
      return {data:{session:next}};
    }
  }};
  let calls=[];
  const request=async(url,init)=>{
    assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
    assert.equal(init.headers.Authorization,'Bearer '+current.access_token);
    assert.equal(init.headers.apikey,'fictional-public-key');
    const path=url.slice(base.length+'/rest/v1/'.length);
    calls.push(path);
    if(path.includes('kg_chart_is_allowed'))return {ok:true,status:200,json:async()=>options.admitted===true};
    if(options.badDirect && path.includes('kg_chart_vocabulary'))return {ok:true,status:200,json:async()=>{throw Error('unexpected success body must not be consumed')}};
    if(options.missing && path.includes('kg_chart_ol2_my_chart_catalog'))return {ok:false,status:404,json:async()=>({code:'PGRST202'})};
    return {ok:false,status:403,json:async()=>({code:'42501'})};
  };
  return {run:()=>sandbox.run(sb,initial,()=>active,request,base,'fictional-public-key'),calls,refreshes:()=>refreshes};
}
test('Google role, real denial contract and rotated same-subject session required twice',async()=>{
  const f=fixture(),r=await f.run();
  assert.equal(r.pass,true);assert.equal(f.refreshes(),1);assert.equal(f.calls.length,14);
});
for(const [name,options,stage] of [
  ['legacy role after refresh',{role:'authenticated'},'refresh'],
  ['changed session',{sid:'other'},'refresh'],
  ['no rotation',{noRotation:true},'refresh'],
  ['changed account generation',{cancel:true},'refresh'],
  ['not Google',{provider:'email'},'identity'],
  ['unexpected admission',{admitted:true},'admission'],
  ['table accessible even when empty',{badDirect:true},'direct-api-denial'],
  ['missing RPC not a denial',{missing:true},'chart-denial']
]){
  test(name,async()=>{const r=await fixture(options).run();assert.equal(r.pass,false);assert.equal(r.stage,stage);});
}
test('only Chart, media, navigation, audio preferences, word reports, optional word quiz and existing-operator administration are released; inactive verification remains online-only',()=>{
  assert.match(html,/!window\.KGOffline && !KG_OL2_ONLINE_CHART_ENABLED &&\s*\(a\.guestJob/);
  for(const flag of ['CHART','MEDIA','PATH','RATING','AUDIO_PREFS','FLAGS','QUIZ','PICTURE_QUIZ'])
    assert.ok(html.includes('const KG_OL2_ONLINE_'+flag+'_ENABLED = '+(['CHART','MEDIA','PATH','AUDIO_PREFS','FLAGS','QUIZ'].includes(flag)?'true':'false')+';'));
  const admin=readFileSync('kg-chart-admin.html','utf8');
  for(const flag of ['KG_OL2_ONLINE_REVIEW_ENABLED','KG_OL2_ONLINE_PUBLISH_ENABLED','KG_OL2_ONLINE_REPLACE_ENABLED','KG_OL2_ONLINE_LIFECYCLE_ENABLED'])
    assert.ok(admin.includes('const '+flag+' = true;'));
  for(const flag of ['KG_OLR1B_ENROLLMENT_ENABLED','KG_ADMIN_PATH_CONTROLS_ENABLED'])
    assert.ok(admin.includes('const '+flag+' = false;'));
  assert.ok(html.includes('const U3C1_SCOPED_UI_ENABLED = false;'));
  assert.ok(readFileSync('offline/runtime.js','utf8').includes('const U3D1_OFFLINE_ACCESS_ENABLED = false;'));
});
