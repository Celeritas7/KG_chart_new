// OL-2-M1 candidate only. No deployment or configuration authorized.
import {createClient} from 'npm:@supabase/supabase-js@2.99.3';
import {makeHandler} from './core.ts';
const env=(name:string)=>Deno.env.get(name);
const project=env('SUPABASE_URL')!;
Deno.serve(makeHandler({
 env,
 userClient:(auth:string)=>createClient(project,env('SUPABASE_ANON_KEY')!,{
  auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:auth}},
 }),
 adminClient:()=>createClient(project,env('SUPABASE_SERVICE_ROLE_KEY')!,{
  auth:{persistSession:false,autoRefreshToken:false},
 }),
}));
