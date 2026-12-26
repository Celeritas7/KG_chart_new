// Private PC-only Z4B app. Use a normal browser for real consent; no automation
// of Google credentials, no browser traces, no remote server or paid API.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {build,transform} from 'esbuild';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';

// A pre-listen compilation failure must not dump source containing the local key.
const stop=()=>{console.error('OL3A3_Z4B_PAGE_STOP: private app initialization failed');process.exit(1);};
process.on('uncaughtException',stop);
process.on('unhandledRejection',stop);
const selfTest=process.argv.length===3&&process.argv[2]==='--self-test';
assert.ok(selfTest||process.argv.length===2,'No URL or key arguments accepted');
let input='';
if(!selfTest){
  for await(const chunk of process.stdin){input+=chunk;assert.ok(input.length<16384);}
}
const cfg=selfTest?{api:'http://127.0.0.1:55321',
  anon:'test.'+Buffer.from(JSON.stringify({role:'anon'})).toString('base64url')+'.invalid'}:JSON.parse(input);
input='';
assert.deepEqual(Object.keys(cfg).sort(),['anon','api']);
assert.equal(cfg.api,'http://127.0.0.1:55321');
assert.equal(JSON.parse(Buffer.from(cfg.anon.split('.')[1],'base64url').toString()).role,'anon');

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
script=script.replace(client,client+'\nwindow.__z4bClient = supabase;');
const compiled=(await transform(script,{loader:'jsx',target:'es2022',format:'iife',logLevel:'silent'})).code;
const sdk=await build({stdin:{contents:"import {createClient} from '@supabase/supabase-js';window.supabase={createClient};",
  resolveDir:process.cwd(),loader:'js'},bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',logLevel:'silent',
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

// Local diagnostic only: read actual SDK responses, return fixed labels. Never
// render, log or send an identity, token, provider credential or raw response.
function diagnostic(){
  const panel=document.createElement('details');
  panel.style.cssText='position:fixed;right:8px;bottom:8px;background:white;color:black;padding:10px;border:1px solid #999;z-index:9999;max-width:90vw';
  const summary=document.createElement('summary');summary.textContent='Local Z4B checks (private test only)';
  const result=document.createElement('div');result.setAttribute('role','status');result.textContent='NOT RUN';
  const check=document.createElement('button');check.textContent='Check session';
  const refresh=document.createElement('button');refresh.textContent='Refresh session';
  panel.append(summary,check,refresh,result);document.body.append(panel);
  const sdk=window.__z4bClient;
  const route=()=>document.querySelector('[data-ol2-online-chart]');
  const lesson=()=>document.querySelector('[data-ol2-chart-lesson]');
  const ok=(v)=>{if(!v)throw Error('Check failed');};
  async function scope(){
    const current=await sdk.auth.getSession();ok(!current.error);
    if(!current.data.session){ok(!route()&&!lesson());return 'SIGNED OUT';}
    const user=await sdk.auth.getUser();ok(!user.error);
    const u=user.data.user;
    ok(u&&u.id===current.data.session.user.id&&u.email_confirmed_at&&
      u.identities?.some(i=>i.provider==='google'&&i.identity_data?.email===u.email&&
        String(i.identity_data?.email_verified)==='true'));
    const snap=await sdk.rpc('kg_chart_u3_my_access_snapshot');
    const cat=await sdk.rpc('kg_chart_ol2_my_chart_catalog');
    if(snap.error||cat.error){
      ok(snap.error?.code==='42501'&&cat.error?.code==='42501'&&!lesson()&&
         (!route()||document.querySelector('[data-ol2-state="blocked"]')));
      return 'GOOGLE CLOSED PASS';
    }
    const s=snap.data,c=cat.data;
    const lang=s.languages?.[0],other=lang==='ja'?'my':'ja';
    ok(s.contract===1&&s.mode==='restricted'&&s.server_enforced===true&&
      ['ja','my'].includes(lang)&&s.languages.length===1&&
      JSON.stringify(s.features)===JSON.stringify(['chart'])&&s.topics?.length===1&&
      s.topics[0].language_code===lang&&s.topics[0].topic_id==='food'&&
      c.owner_id===u.id&&c.permission_revision===s.revision&&c.languages?.length===1&&c.languages[0].code===lang&&
      c.topics?.length===1&&c.topics[0].language_code===lang&&c.topics[0].topic_id==='food');
    const args={p_expected_revision:s.revision,p_language:lang,p_topic:'food'};
    const own=await sdk.rpc('kg_chart_ol2_my_chart_topic',args);
    const foreign=await sdk.rpc('kg_chart_ol2_my_chart_topic',{...args,p_language:other});
    const hidden=await sdk.rpc('kg_chart_ol2_my_chart_topic',{...args,p_topic:lang==='ja'?'hidden':'friends'});
    const raw=await sdk.from('kg_chart_languages').select('code');
    ok(!own.error&&own.data.owner_id===u.id&&own.data.language_code===lang&&
       own.data.words?.length===2&&own.data.words.every(w=>w.language_code===lang&&w.topic_id==='food')&&
       foreign.error?.code==='42501'&&hidden.error?.code==='42501'&&!raw.error&&
       raw.data.length===1&&raw.data[0].code===lang);
    const l=document.querySelector('#ol2-chart-language'),t=document.querySelector('#ol2-chart-topic');
    ok(route()&&document.querySelector('[data-ol2-state="ready"]')&&lesson()&&
       l?.options.length===1&&l.value===lang&&t?.options.length===2&&t.value==='food'&&
       !route().querySelector('audio,video,img'));
    const text=lesson().textContent;
    ok(text.includes('Rice '+(lang==='ja'?'Japanese':'Burmese'))&&
       !text.includes(lang==='ja'?'Burmese':'Japanese')&&!text.includes('Private')&&!text.includes('Hidden'));
    return 'GOOGLE CHART '+lang.toUpperCase()+' PASS';
  }
  async function execute(fn){
    check.disabled=true;refresh.disabled=true;result.textContent='CHECKING';
    try{result.textContent=await fn();}catch{result.textContent='FAIL / NOT READY';}
    finally{check.disabled=false;refresh.disabled=false;}
  }
  check.addEventListener('click',()=>execute(scope));
  refresh.addEventListener('click',()=>execute(async()=>{
    const before=await sdk.auth.getSession();ok(!before.error&&before.data.session);
    const after=await sdk.auth.refreshSession();
    ok(!after.error&&after.data.session&&after.data.session.user.id===before.data.session.user.id&&
      after.data.session.refresh_token!==before.data.session.refresh_token);
    return 'REFRESH ROTATION PASS';
  }));
}
assets.set('/diagnostic.js','('+diagnostic.toString()+')();');

const html='<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>Private local KG Chart Z4B</title><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div>'+
  ['/react.js','/react-dom.js','/sdk.js',...names.map(n=>'/js/'+n),'/app.js','/diagnostic.js']
    .map(p=>'<script src="'+p+'"></script>').join('')+'</body></html>';
const csp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "+
  "connect-src 'self' "+cfg.api+"; font-src 'self' data:; object-src 'none'; base-uri 'none'; worker-src 'none'; "+
  "frame-ancestors 'none'; form-action 'none'";
const server=createServer((req,res)=>{
  const host='127.0.0.1:'+server.address().port;
  if(req.headers.host!==host||req.method!=='GET'||!req.url?.startsWith('/')||req.url.startsWith('//')){
    res.writeHead(403);res.end();return;
  }
  // Never log URLs: OAuth error query strings or callback details may be sensitive.
  const path=new URL(req.url,'http://'+host).pathname;
  const body=path==='/'?html:path==='/__z4b-ready'?'Z4B_READY':assets.get(path);
  if(body===undefined){res.writeHead(404);res.end();return;}
  const type=path==='/'?'text/html; charset=utf-8':path==='/__z4b-ready'?'text/plain':path.endsWith('.css')?'text/css':'text/javascript';
  res.writeHead(200,{'content-type':type,'cache-control':'no-store','content-security-policy':csp,
    'referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY'});res.end(body);
});
try{
  await new Promise((resolve,reject)=>{
    server.once('error',reject);server.listen(selfTest?0:15300,'127.0.0.1',resolve);
  });
  assert.equal(server.address().address,'127.0.0.1');
  if(selfTest){
    const url='http://127.0.0.1:'+server.address().port;
    const page=await fetch(url+'/');
    assert.equal(page.status,200);
    assert.equal(page.headers.get('content-security-policy'),csp);
    assert.equal(page.headers.get('cache-control'),'no-store');
    assert.equal(page.headers.get('referrer-policy'),'no-referrer');
    assert.ok((await page.text()).includes('/diagnostic.js'));
    assert.equal((await fetch(url+'/__z4b-ready')).status,200);
    assert.equal((await fetch(url+'/missing')).status,404);
    assert.equal((await fetch(url+'/',{method:'POST'})).status,403);
    // Node HTTP client permits explicit Host; fetch may normalize it.
    const {request}=await import('node:http');
    const bad=await new Promise((resolve,reject)=>{
      const req=request(url,{headers:{Host:'untrusted.invalid'}},res=>{res.resume();resolve(res.statusCode);});
      req.on('error',reject);req.end();
    });
    assert.equal(bad,403);
    console.log('OL3A3_Z4B_PAGE_PASS: compiled reviewed app, loopback/CSP/Host/HTTP guards; no real OAuth');
    await new Promise(resolve=>server.close(resolve));
  }else console.log('OL3A3_Z4B_PAGE_READY: private local PC browser only');
}catch{
  console.error('OL3A3_Z4B_PAGE_STOP: compilation or local server failed');
  server.close();process.exitCode=1;
}
