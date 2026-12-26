import test from 'node:test';
import {createLessonPractice} from '../../js/kg-ol2-card-practice.mjs';
function practiceCases(create,check){
  const owner='11000000-0000-4000-8000-000000000001',other='22000000-0000-4000-8000-000000000002';
  const make=()=>{
    const topic={language_code:'ja',topic_id:'food'};
    const env={contract:1,mode:'restricted',server_enforced:true,owner_id:owner,permission_revision:17};
    const words=[
      {...topic,id:'33000000-0000-4000-8000-000000000001',native_text:'りんご',english_text:'Apple',devanagari:'ringo',pinyin:null},
      {...topic,id:'33000000-0000-4000-8000-000000000002',native_text:'水',english_text:'Water',devanagari:null,pinyin:'mizu'},
      {...topic,id:'33000000-0000-4000-8000-000000000003',native_text:' ',english_text:'Missing',devanagari:null,pinyin:null}
    ];
    return {state:'ready',loading:false,cardsAllowed:true,owner,generation:4,language:'ja',topic:'food',
      catalog:{...env,topics:[topic]},lesson:{...env,language_code:'ja',topic:{...topic},words}};
  };
  const ok=()=>true,assert=(v,msg)=>{if(!v)throw Error(msg||'assertion failed');};
  check('native front, English answer and navigation',()=>{
    const s=create(make(),ok),a=s.read();assert(a.face==='native'&&a.text==='りんご'&&a.hint==='ringo'&&a.count===2&&!a.flipped&&!a.hasPrevious&&a.hasNext&&!JSON.stringify(a).includes('Apple'));
    const b=s.flip();assert(b.face==='english'&&b.text==='Apple'&&b.hint===''&&b.flipped);
    const c=s.move(1);assert(c.position===2&&c.text==='水'&&c.hint==='mizu'&&!c.flipped&&!c.hasNext&&c.hasPrevious);
    assert(s.move(1).position===2&&s.move(99).position===2&&s.move(Symbol()).position===2&&s.move(-1).position===1);
    s.flip();assert(!s.restart().flipped&&s.read().position===1);
  });
  check('English-first hides native until flip',()=>{const s=create(make(),ok,'english-to-native'),a=s.read();assert(a.text==='Apple'&&a.hint===''&&!JSON.stringify(a).includes('りんご')&&s.flip().text==='りんご');});
  check('empty and all-incomplete lesson',()=>{for(const words of [[],make().lesson.words.slice(2)]){const v=make();v.lesson.words=words;const s=create(v,ok);assert(s.read().kind==='empty'&&s.flip().count===0&&s.move(1).count===0);}});
  check('explicit grant required',()=>{for(const cardsAllowed of [false,undefined,1,'true'])assert(create({...make(),cardsAllowed},ok)===null);});
  check('invalid direction or unavailable current check',()=>{assert(create(make(),ok,'wrong')===null&&create(make(),null)===null&&create(make(),()=>false)===null&&create(make(),()=>{throw Error('offline')})===null);});
  for(const [name,mutate] of Object.entries({
    loading:v=>{v.loading=true;},blocked:v=>{v.state='blocked';},'cross-owner':v=>{v.lesson.owner_id=other;},
    'wrong revision':v=>{v.lesson.permission_revision=18;},'missing catalog lesson':v=>{v.catalog.topics=[];},
    'cross-topic word':v=>{v.lesson.words[0].topic_id='animals';},'cross-language word':v=>{v.lesson.words[0].language_code='my';},
    'duplicate identity':v=>{v.lesson.words[1].id=v.lesson.words[0].id;},'invalid hint':v=>{v.lesson.words[0].pinyin={};},
    'sparse words':v=>{delete v.lesson.words[0];}
  }))check('reject '+name,()=>{const v=make();mutate(v);assert(create(v,ok)===null);});
  for(const [name,mutate] of Object.entries({
    'grant removed':v=>{v.cardsAllowed=false;},'account changed':v=>{v.owner=other;},'generation changed':v=>{v.generation++;},
    'lesson switched':v=>{v.topic='animals';},'revision changed':v=>{v.catalog.permission_revision++;},
    'word replaced':v=>{v.lesson.words[0]={...v.lesson.words[0]};},'lesson replaced':v=>{v.lesson={...v.lesson};},
    'word changed':v=>{v.lesson.words[0].english_text='Changed';},'loading started':v=>{v.loading=true;}
  }))check('permanent invalidation: '+name,()=>{const v=make(),s=create(v,ok);mutate(v);assert(s.flip()===null&&s.read()===null&&s.move(1)===null&&s.restart()===null);});
  check('controller invalidation cannot be revived',()=>{const v=make();let live=true;const s=create(v,()=>live);live=false;assert(s.read()===null);live=true;assert(s.read()===null&&s.flip()===null);});
  check('close idempotent and immutable snapshots',()=>{const s=create(make(),ok);assert(Object.isFrozen(s)&&Object.isFrozen(s.read()));s.close();s.close();assert(s.read()===null&&s.flip()===null);});
}
practiceCases(createLessonPractice,(name,fn)=>test(name,fn));
