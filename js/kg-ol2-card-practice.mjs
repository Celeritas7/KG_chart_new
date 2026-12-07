// Inactive OL2 Cards foundation: not imported by the live app.
// Only use a view published by the verified restricted controller with an explicit cards grant.
// The currentness callback must synchronously check exact live view, auth and reachability.
// This helper does not decide server authorization. No rating, media, persistence or network.
export function createLessonPractice(view, isCurrent, direction='native-to-english') {
  const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
  const text=v=>typeof v==='string'&&v.trim().length>0;
  const envelope=(v,owner,revision)=>v?.contract===1&&v.mode==='restricted'&&v.server_enforced===true&&v.owner_id===owner&&v.permission_revision===revision;
  if(!['native-to-english','english-to-native'].includes(direction)||typeof isCurrent!=='function'||!view)return null;
  const {owner,generation,language,topic}=view;
  const revision=view.catalog?.permission_revision;
  const validWord=w=>uuid(w?.id)&&w.language_code===language&&w.topic_id===topic&&
    typeof w.native_text==='string'&&typeof w.english_text==='string'&&
    (w.devanagari===null||typeof w.devanagari==='string')&&(w.pinyin===null||typeof w.pinyin==='string');
  const values=w=>[w.id,w.language_code,w.topic_id,w.native_text,w.english_text,w.devanagari,w.pinyin];
  const same=(a,b)=>a.every((v,i)=>v===b[i]);
  const validView=v=>v?.state==='ready'&&v.loading===false&&v.cardsAllowed===true&&
    uuid(owner)&&Number.isSafeInteger(generation)&&generation>=0&&Number.isSafeInteger(revision)&&revision>=1&&
    text(language)&&text(topic)&&v.owner===owner&&v.generation===generation&&v.language===language&&v.topic===topic&&
    envelope(v.catalog,owner,revision)&&envelope(v.lesson,owner,revision)&&
    Array.isArray(v.catalog.topics)&&v.catalog.topics.some(t=>t?.language_code===language&&t.topic_id===topic)&&
    v.lesson.language_code===language&&v.lesson.topic?.language_code===language&&v.lesson.topic?.topic_id===topic&&
    Array.isArray(v.lesson.words)&&v.lesson.words.length<=2000;
  if(!validView(view)||!Array.from(view.lesson.words).every(validWord)||new Set(view.lesson.words.map(w=>w.id)).size!==view.lesson.words.length)return null;
  let binding={catalog:view.catalog,lesson:view.lesson,words:view.lesson.words,
    originals:view.lesson.words.map(w=>({word:w,values:values(w)}))};
  let deck=binding.originals.filter(({word:w})=>text(w.native_text)&&text(w.english_text));
  let index=0,flipped=false;
  const close=()=>{binding=null;deck=[];index=0;flipped=false;view=null;isCurrent=null;};
  const live=()=>{
    if(!binding)return false;
    try{
      if(isCurrent(view)!==true||!validView(view)||view.catalog!==binding.catalog||
        view.lesson!==binding.lesson||view.lesson.words!==binding.words||
        binding.words.length!==binding.originals.length||
        !binding.originals.every(({word,values:original},i)=>binding.words[i]===word&&validWord(word)&&same(original,values(word)))){
        close();return false;
      }
      return true;
    }catch{close();return false;}
  };
  const snapshot=()=>{
    if(!live())return null;
    if(!deck.length)return Object.freeze({kind:'empty',direction,count:0});
    const {word:w}=deck[index],native=(direction==='native-to-english')!==flipped;
    const hint=native?(w.devanagari&&w.devanagari!==w.native_text?w.devanagari:w.pinyin||''):'';
    return Object.freeze({kind:'card',direction,position:index+1,count:deck.length,flipped,
      face:native?'native':'english',text:native?w.native_text:w.english_text,hint,
      hasPrevious:index>0,hasNext:index+1<deck.length});
  };
  if(!live())return null;
  return Object.freeze({
    read:snapshot,
    flip:()=>{if(!live())return null;if(deck.length)flipped=!flipped;return snapshot();},
    move:delta=>{if(!live())return null;if(delta!==1&&delta!==-1)return snapshot();const next=index+delta;
      if(next>=0&&next<deck.length){index=next;flipped=false;}return snapshot();},
    restart:()=>{if(!live())return null;index=0;flipped=false;return snapshot();},close
  });
}
