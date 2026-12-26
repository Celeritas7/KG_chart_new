#!/usr/bin/env node
// Emit SQL for the disposable PostgreSQL fixture. All source text, UUIDs,
// hashes and copy receipts are fictional. No network or credentials are used.
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildPlan,PROJECT,BUCKET,TOPICS,EXT} from '../kg-prepare-restricted-media.mjs';
import {stageSql,publishSql,disableSql} from '../kg-restricted-media-sql.mjs';

const literal=value=>"'"+String(value).replaceAll("'","''")+"'";
const registry='kg_chart_ol1b_private.online_chart_media';
const verifiedAt='2026-01-02T00:00:00Z';
const originalText="  तांदूळ e\u0301 O'Brien; SELECT 'fictional'; \\  ";
const changedText=originalText+'changed';

function fixture(native_text=originalText) {
  const word={word_id:'20000000-0000-0000-0000-000000000001',topic_id:'food',
    english_text:'Rice',native_text,image_filename:'fictional-rice.png'};
  const snapshot={project_ref:PROJECT,language:'mr',topics:TOPICS,words:[word]};
  const plan=buildPlan(snapshot,{lang:'mr',m:[],f:[]});
  const assets=plan.candidates.map((asset,index)=>{
    const asset_id='e2040000-0000-0000-0000-'+String(index+1).padStart(12,'0');
    const mime_type=asset.kind==='image'?'image/png':'audio/mpeg';
    return {...asset,asset_id,mime_type,byte_size:11,sha256_hex:'a'.repeat(64),
      file:'objects/'+asset_id+EXT[mime_type],
      target:{bucket:BUCKET,path:'protected/'+asset_id+EXT[mime_type]}};
  });
  const manifest={contract:1,project_ref:PROJECT,bucket:BUCKET,language_code:'mr',topics:TOPICS,
    source_word_count:1,ready_for_copy:true,assets,visuals:[],unavailable:[]};
  const receipts=assets.map(asset=>({asset_id:asset.asset_id,target_path:asset.target.path,
    mime_type:asset.mime_type,byte_size:asset.byte_size,sha256_hex:asset.sha256_hex,
    verified_at:verifiedAt,verification_receipt_sha256:'b'.repeat(64)}));
  return {snapshot,manifest,receipts};
}

const guard=`DO $fixture$ BEGIN
 IF current_database()<>'kg_ol1a_fixture' OR current_user<>'postgres'
 OR (SELECT count(*) FROM auth.users)<>9
 OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT LIKE '%@example.invalid')
 OR EXISTS(SELECT FROM kg_chart_ol1b_private.learners)
 THEN RAISE EXCEPTION 'Disposable fictional media SQL fixture required'; END IF;
END $fixture$;
SET standard_conforming_strings=on;
`;

function assertion(manifest,state) {
  const expected=manifest.assets.map(a=>({asset_id:a.asset_id,word_id:a.word_id,
    language_code:a.language_code,topic_id:a.topic_id,kind:a.kind,voice:a.voice,
    expected_source:a.expected_source,mime_type:a.mime_type,
    byte_size:state==='staged'?null:a.byte_size,sha256_hex:state==='staged'?null:a.sha256_hex,
    verified_at:state==='staged'?null:verifiedAt,
    verification_receipt_sha256:state==='staged'?null:'b'.repeat(64)}));
  return guard+`DO $assert$ BEGIN
 IF (SELECT count(*) FROM ${registry})<>3
 OR EXISTS(SELECT FROM ${registry} WHERE state<>${literal(state)})
 OR EXISTS(SELECT FROM jsonb_to_recordset(${literal(JSON.stringify(expected))}::jsonb)
  AS e(asset_id uuid,word_id uuid,language_code text,topic_id text,kind text,voice text,
    expected_source text,mime_type text,byte_size integer,sha256_hex text,
    verified_at timestamptz,verification_receipt_sha256 text)
  LEFT JOIN ${registry} r ON r.asset_id=e.asset_id
  WHERE r.asset_id IS NULL OR
   (r.word_id,r.language_code,r.topic_id,r.kind,r.voice,r.expected_source,r.mime_type,
    r.byte_size,r.sha256_hex,r.verified_at,r.verification_receipt_sha256)
   IS DISTINCT FROM
   (e.word_id,e.language_code,e.topic_id,e.kind,e.voice,e.expected_source,e.mime_type,
    e.byte_size,e.sha256_hex,e.verified_at,e.verification_receipt_sha256))
 THEN RAISE EXCEPTION 'Unexpected ${state} registry identity, count or retained proof'; END IF;
END $assert$;
`;
}

export function fixtureScripts() {
  const {snapshot,manifest,receipts}=fixture(),changed=fixture(changedText);
  const mutate=text=>guard+`UPDATE public.kg_chart_vocabulary_translations
SET native_text=${literal(text)} WHERE vocabulary_id='20000000-0000-0000-0000-000000000001' AND language_code='mr';
`;
  return {
    'fixture.sql':guard+`DO $empty$ BEGIN
 IF EXISTS(SELECT FROM ${registry})
 OR EXISTS(SELECT FROM public.kg_chart_languages WHERE code='mr')
 THEN RAISE EXCEPTION 'Fresh media source fixture required'; END IF;
END $empty$;
INSERT INTO public.kg_chart_languages(code,name_english,name_native) VALUES('mr','Marathi','मराठी');
INSERT INTO public.kg_chart_topic_translations(topic_id,language_code,title_native)
VALUES('food','mr','Fictional Marathi food');
UPDATE public.kg_chart_vocabulary SET image_filename='fictional-rice.png'
WHERE id='20000000-0000-0000-0000-000000000001';
INSERT INTO public.kg_chart_vocabulary_translations(vocabulary_id,language_code,native_text)
VALUES('20000000-0000-0000-0000-000000000001','mr',${literal(originalText)});
`,
    'stage.sql':stageSql(manifest,snapshot),
    'publish.sql':publishSql(manifest,snapshot,receipts),
    // The current source will match this new preparation, but the existing
    // staged rows still bind the old text. Publication must refuse repointing.
    'publish-identity-mismatch.sql':publishSql(changed.manifest,changed.snapshot,changed.receipts),
    'disable.sql':disableSql(manifest),
    'assert-staged.sql':assertion(manifest,'staged'),
    'assert-verified.sql':assertion(manifest,'verified'),
    'assert-disabled.sql':assertion(manifest,'disabled'),
    'change-source.sql':mutate(changedText),
    'restore-source.sql':mutate(originalText),
  };
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    if(process.argv.length!==3) throw Error('Usage: node kg-restricted-media-sql-integration.mjs OUTPUT_DIRECTORY');
    const directory=resolve(process.argv[2]),scripts=fixtureScripts();
    await mkdir(directory);
    await Promise.all(Object.entries(scripts).map(([name,sql])=>writeFile(resolve(directory,name),sql,{flag:'wx'})));
    console.log(JSON.stringify({fixture_only:true,files:Object.keys(scripts),hosted_changes:0}));
  } catch(error) {console.error(error.message);process.exitCode=1;}
}
