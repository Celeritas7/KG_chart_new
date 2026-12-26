// Z4A: actual App/AuthProvider/AuthGate/Chart and pinned real Supabase SDK.
// Compile in memory only. No source edits, mock identity, cloud request or SW.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {build,transform} from 'esbuild';
import {chromium} from 'playwright';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';

let input='';
for await(const chunk of process.stdin) {input+=chunk;assert.ok(input.length<32768);}
const cfg=JSON.parse(input);
input='';
assert.equal(cfg.api,'http://127.0.0.1:54321');
const claims=token=>JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
assert.equal(claims(cfg.anon).role,'anon');
assert.equal(claims(cfg.admin).role,'authenticated');
assert.ok(cfg.password.length>=20);
for(const [lang,account] of Object.entries(cfg.accounts)){
  assert.ok(['ja','my'].includes(lang)&&account.email.endsWith('@example.invalid'));
  assert.ok(Number.isSafeInteger(account.revision)&&account.revision>0);
}
assert.notEqual(cfg.accounts.ja.uid,cfg.accounts.my.uid);
const source=await readFile('index.html','utf8');
let script=source.match(/<script type="text\/babel">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script);
function one(pattern,next){
  const hits=[...script.matchAll(pattern)];
  assert.equal(hits.length,1,'Expected unique test compiler anchor');
  script=script.replace(pattern,()=>next);
}
one(/const SUPABASE_URL = '[^']+';/g,'const SUPABASE_URL = '+JSON.stringify(cfg.api)+';');
one(/const SUPABASE_ANON_KEY = '[^']+';/g,'const SUPABASE_ANON_KEY = '+JSON.stringify(cfg.anon)+';');
one(/const KG_OL2_ONLINE_CHART_ENABLED = false;/g,'const KG_OL2_ONLINE_CHART_ENABLED = true;');
const client='const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);';
assert.equal(script.split(client).length,2);
script=script.replace(client,client+'\nwindow.__z4Client = supabase;');
const compiled=(await transform(script,{loader:'jsx',target:'es2022',format:'iife'})).code;
const sdk=await build({stdin:{contents:"import {createClient} from '@supabase/supabase-js';window.supabase={createClient};",
  resolveDir:process.cwd(),loader:'js'},bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',
  define:{'process.env.NODE_ENV':'"production"'}});
assert.equal(JSON.parse(await readFile('node_modules/@supabase/supabase-js/package.json','utf8')).version,'2.99.3');
const config=source.match(/<script>\s*(tailwind\.config\s*=[\s\S]*?)<\/script>/)?.[1];
const tailwind={};runInNewContext(config,{tailwind});
const css=(await postcss([tailwindcss({...tailwind.config,content:[{raw:source,extension:'html'}]})])
  .process('@tailwind base; @tailwind components; @tailwind utilities;',{from:undefined})).css+
  [...source.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g)].map(x=>x[1]).join('\n');
const assets=new Map([
  ['/react.js',await readFile('node_modules/react/umd/react.development.js')],
  ['/react-dom.js',await readFile('node_modules/react-dom/umd/react-dom.development.js')],
  ['/sdk.js',sdk.outputFiles[0].text],['/app.js',compiled],['/app.css',css]
]);
const names=['image-store.js','image-downloads.js','kg-audio.js','kg-shared.js',
  'kg-learner-access.js','kg-sentence-access.js','kg-quiz-save.js','kg-pronunciation.js'];
for(const name of [...names,'install.js'])assets.set('/js/'+name,await readFile('js/'+name));
const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const html='<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<link rel="stylesheet" href="/app.css"></head><body><div id="root"></div>'+
    ['/react.js','/react-dom.js','/sdk.js',...names.map(n=>'/js/'+n),'/app.js','/js/install.js']
      .map(p=>'<script src="'+p+'"></script>').join('')+'</body></html>';
  const body=path==='/'?html:assets.get(path);
  if(req.method!=='GET'||body===undefined){res.writeHead(404);res.end();return;}
  const type=path==='/'?'text/html; charset=utf-8':path.endsWith('.css')?'text/css':'text/javascript';
  res.writeHead(200,{'content-type':type,'cache-control':'no-store',
    'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' "+cfg.api+"; font-src 'self' data:; object-src 'none'; base-uri 'none'; worker-src 'none'",
    'referrer-policy':'no-referrer'});res.end(body);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const api=cfg.api;
const allowedRPC=new Set(['kg_chart_is_allowed','kg_chart_u3_my_access_snapshot','kg_chart_ol2_my_chart_catalog','kg_chart_ol2_my_chart_topic']);
const requests=[],unexpected=[],errors=[],contexts=[];
let browser,stage='initialization',hold=null;
const route=p=>p.locator('[data-ol2-online-chart]');
const lesson=p=>p.locator('[data-ol2-chart-lesson]');
const lang=p=>p.locator('#ol2-chart-language'),topic=p=>p.locator('#ol2-chart-topic');
const ready=p=>p.locator('[data-ol2-state="ready"]').waitFor({timeout:20000});
const blocked=p=>p.locator('[data-ol2-state="blocked"]').waitFor({timeout:20000});
const welcome=p=>p.getByRole('heading',{name:'Welcome Back',exact:true}).waitFor({timeout:20000});
const refresh=p=>route(p).getByRole('button',{name:'Refresh access',exact:true});
const actor=p=>p.evaluate(async()=>{const x=await window.__z4Client.auth.getUser();return x.data?.user?.id??null;});
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
async function deadline(promise,message){
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),20000);})]);}
  finally{clearTimeout(timer);}
}
async function context(){
  const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
  contexts.push(c);
  await c.addInitScript(()=>{if(location.origin.startsWith('http://127.0.0.1:')){
    localStorage.setItem('z4-device-canary','retained');
    localStorage.setItem('kg_chart_language','"my"');
  }});
  await c.route('**/*',async rt=>{
    const req=rt.request(),u=new URL(req.url());
    if(u.origin===origin)return rt.continue();
    if(u.origin!==api){unexpected.push('external');return rt.abort('blockedbyclient');}
    const rpcName=u.pathname.startsWith('/rest/v1/rpc/')?u.pathname.slice('/rest/v1/rpc/'.length):null;
    const auth=u.pathname.startsWith('/auth/v1/');
    if(!auth&&!allowedRPC.has(rpcName)){unexpected.push('unreviewed API: '+u.pathname);return rt.abort('blockedbyclient');}
    requests.push({path:u.pathname,grant:u.searchParams.get('grant_type'),method:req.method()});
    if(hold&&rpcName==='kg_chart_ol2_my_chart_topic'&&req.method()==='POST'&&!hold.started){
      const ticket=hold;ticket.started=true;
      try{
        // A genuine server response is fetched before delaying delivery.
        const real=await rt.fetch({maxRedirects:0,timeout:15000});
        const value=await real.json();
        assert.equal(real.status(),200);
        assert.equal(value.owner_id,cfg.accounts.ja.uid);
        assert.equal(value.language_code,'ja');
        assert.equal(value.words[0].native_text.includes('Japanese'),true);
        ticket.fetched.resolve();
        await ticket.release.promise;
        try{await rt.fulfill({response:real});}catch{/* Request may have been cancelled on unmount. */}
        ticket.done.resolve();
      }catch(e){ticket.fetched.reject(e);ticket.done.reject(e);try{await rt.abort();}catch{}}
      return;
    }
    return rt.continue();
  });
  const p=await c.newPage();p.setDefaultTimeout(20000);
  p.on('pageerror',e=>errors.push(e.name));
  await p.goto(origin+'/');
  return {c,p};
}
async function signIn(p,account){
  await welcome(p);
  const toggle=p.getByRole('button',{name:'or use email & password',exact:true});
  if(await toggle.isVisible())await toggle.click();
  await p.getByPlaceholder('Email',{exact:true}).fill(account.email);
  await p.getByPlaceholder('Password',{exact:true}).fill(cfg.password);
  await p.getByRole('button',{name:'Sign In',exact:true}).click();
}
async function scope(p,code,{open=true}={}){
  await ready(p);
  assert.equal(await actor(p),cfg.accounts[code].uid);
  assert.deepEqual(await lang(p).locator('option').evaluateAll(xs=>xs.map(x=>x.value)),[code]);
  assert.deepEqual(await topic(p).locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['','food']);
  if(open){
    if(await topic(p).inputValue()!=='food')await topic(p).selectOption('food');
    await lesson(p).waitFor();
    const text=await lesson(p).innerText();
    const own=code==='ja'?'Japanese':'Burmese',other=code==='ja'?'Burmese':'Japanese';
    assert.ok(text.includes('Rice '+own)&&text.includes('Red '+own),'Assigned vocabulary missing');
    assert.ok(!text.includes(other)&&!text.includes('Private')&&!text.includes('Hidden'),'Foreign vocabulary rendered');
  }
  assert.equal(await route(p).locator('audio,video,img').count(),0);
  assert.equal(await route(p).getByRole('button',{name:/quiz|rating|flag|download|pronunciation|play/i}).count(),0);
  assert.equal(await p.evaluate(()=>localStorage.getItem('z4-device-canary')),'retained');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Mobile viewport overflow');
}
async function signOut(p){
  await route(p).getByRole('button',{name:'Sign out',exact:true}).click();
  await welcome(p);
  await p.waitForFunction(async()=>!(await window.__z4Client.auth.getSession()).data.session);
  assert.equal(await lesson(p).count(),0);
}
async function adminRPC(name,args){
  // Node process only; do not expose administrator bearer through a web route.
  const res=await fetch(api+'/rest/v1/rpc/'+name,{method:'POST',redirect:'error',
    headers:{apikey:cfg.anon,Authorization:'Bearer '+cfg.admin,'Content-Type':'application/json'},
    body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
  const data=await res.json();assert.equal(res.status,200,'Local admin '+name+' failed');
  return data;
}
async function transition(account,revision,dest,restore=false){
  const args={p_uid:account.uid,p_email:account.email,p_expected_revision:revision,p_to_state:dest};
  if(restore)Object.assign(args,{p_languages:['my'],p_topics:[{language_code:'my',topic_id:'food'}],p_features:['chart']});
  const receipt=await adminRPC('kg_chart_ol1b_learner_lifecycle',args);
  assert.equal(receipt.state,dest);assert.equal(receipt.revision,revision+1);return receipt.revision;
}
try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-background-networking']});
  stage='actual email login and restricted chart';
  const {p}=await context();await signIn(p,cfg.accounts.ja);await scope(p,'ja');
  assert.ok(requests.some(x=>x.path==='/auth/v1/token'&&x.grant==='password'));
  console.log('OL3A3_Z4A_LOGIN_PASS: real login and Japanese Chart');
  stage='reload and native refresh';
  await p.reload();await scope(p,'ja');
  const rotation=await p.evaluate(async()=>{
    const old=await window.__z4Client.auth.getSession();
    const next=await window.__z4Client.auth.refreshSession();
    return {ok:!next.error&&next.data?.user?.id===old.data.session?.user.id,
      rotated:!!next.data?.session&&next.data.session.refresh_token!==old.data.session.refresh_token};
  });
  assert.deepEqual(rotation,{ok:true,rotated:true});
  await scope(p,'ja');
  assert.ok(requests.some(x=>x.path==='/auth/v1/token'&&x.grant==='refresh_token'));
  console.log('OL3A3_Z4A_RELOAD_REFRESH_PASS: native session restoration and rotation');
  stage='independent browser context';
  const other=await context();await signIn(other.p,cfg.accounts.my);await scope(other.p,'my');
  await p.bringToFront();await scope(p,'ja');
  await other.c.close();
  console.log('OL3A3_Z4A_CONTEXT_PASS: independent browser sessions');
  stage='held genuine lesson and same-context account switch';
  await p.reload();await scope(p,'ja',{open:false});
  assert.equal(await lesson(p).count(),0);
  hold={started:false,fetched:deferred(),release:deferred(),done:deferred()};
  await topic(p).selectOption('food');await deadline(hold.fetched.promise,'Real Japanese topic response not fetched');
  await signOut(p);await signIn(p,cfg.accounts.my);await scope(p,'my');
  hold.release.resolve();await deadline(hold.done.promise,'Held response not released');hold=null;
  await scope(p,'my');
  console.log('OL3A3_Z4A_SWITCH_PASS: delayed real Japanese response cannot reappear after Burmese sign-in');
  stage='disable and restore';
  let rev=await transition(cfg.accounts.my,cfg.accounts.my.revision,'disabled');
  await refresh(p).click();await blocked(p);assert.equal(await lesson(p).count(),0);
  rev=await transition(cfg.accounts.my,rev,'active',true);
  await refresh(p).click();await scope(p,'my');
  stage='revocation and signout';
  await transition(cfg.accounts.my,rev,'revoked');
  await refresh(p).click();await blocked(p);
  assert.equal(await lesson(p).count(),0);assert.equal(await lang(p).count(),0);
  await signOut(p);
  await p.reload();await welcome(p);assert.equal(await route(p).count(),0);
  console.log('OL3A3_Z4A_LIFECYCLE_PASS: disable/restore/revoke, sign-out and reload');
  stage='unapproved confirmed identity';
  await signIn(p,{email:'outsider@example.invalid'});
  await p.getByText(/isn't approved for KG Chart/).waitFor();
  await p.waitForFunction(async()=>!(await window.__z4Client.auth.getSession()).data.session);
  assert.equal(await route(p).count(),0);
  console.log('OL3A3_Z4A_OUTSIDER_PASS: actual Auth login not KG admission');
  stage='Google launch route only (provider disabled)';
  // Native SDK calls the actual local authorize endpoint; no real Google
  // redirect/consent/callback is simulated or claimed. Prevent redirects.
  const google=await context();
  const seen=deferred();
  await google.c.route(api+'/auth/v1/authorize?**',async rt=>{
    try{
      const u=new URL(rt.request().url());
      assert.equal(u.searchParams.get('provider'),'google');
      assert.equal(u.searchParams.get('redirect_to'),origin+'/');
      const response=await rt.fetch({maxRedirects:0,timeout:15000});
      assert.ok([400,401,403,422].includes(response.status()),'Disabled local Google provider unexpectedly redirected');
      await rt.fulfill({response});seen.resolve();
    }catch(e){seen.reject(e);try{await rt.abort();}catch{}}
  });
  await google.p.getByRole('button',{name:'Continue with Google',exact:true}).click();
  await deadline(seen.promise,'Native Google launch request not observed');
  await google.c.close();
  console.log('OL3A3_Z4A_GOOGLE_LAUNCH_PASS: actual local authorize request and redirect target; provider disabled, real OAuth pending');
  assert.deepEqual(unexpected,[],'Unexpected browser network/API access');
  assert.deepEqual(errors,[],'Uncaught App errors');
  console.log('OL3A3_Z4A_BROWSER_PASS: native SDK, actual App, scoped browser sessions; no external request');
}catch(e){
  // Do not dump HTML, SDK responses, storage, traces or credentials.
  console.error('OL3A3_Z4A_BROWSER_FAIL stage='+stage+' type='+e.name+' message='+String(e.message)
    .replace(/eyJ[A-Za-z0-9._-]+/g,'[redacted]').replaceAll(cfg.password,'[redacted]').slice(0,800));
  process.exitCode=1;
}finally{
  hold?.release.resolve();
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
