// OL-3A2A review-only deployment entrypoint for the EXISTING kg-pronounce slug.
// Must be explicitly selected (or packaged as index.ts) after the exact inactive
// OL1B/OL2/R1A backend is installed. Never deploy the historical router for OL3.
// No deployment or environment change is authorized by this source file.
import { createClient } from 'npm:@supabase/supabase-js@2.99.3';
import { makeOL3LegacyHandler } from './ol3-legacy.ts';
const env=(key:string)=>Deno.env.get(key);
const url=env('SUPABASE_URL')!;
Deno.serve(makeOL3LegacyHandler({
 env,fetch,
 userClient:(authHeader:string)=>createClient(url,env('SUPABASE_ANON_KEY')!,{
  global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false},
 }),
 adminClient:()=>createClient(url,env('SUPABASE_SERVICE_ROLE_KEY')!,{
  auth:{persistSession:false,autoRefreshToken:false},
 }),
}));
