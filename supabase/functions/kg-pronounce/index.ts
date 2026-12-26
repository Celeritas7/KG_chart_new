// KG Chart 🎙️ pronunciation check: Supabase Edge Function. router.ts selects
// the reviewed protocol or the preserved core.ts legacy handler. Scoped routing
// stays OFF in source; this entry only wires real clients and Deno's environment.
// Secrets (Supabase → Edge Functions → Secrets): AZURE_SPEECH_KEY, AZURE_SPEECH_REGION.
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deployed with verify_jwt off: the browser's CORS preflight has no token; core.ts checks the login itself.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { makeRoutedHandler } from './router.ts';

const env = (k: string) => Deno.env.get(k);
const url = env('SUPABASE_URL')!;

Deno.serve(makeRoutedHandler({
  env,
  fetch,
  userClient: (authHeader: string) => createClient(url, env('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } }, auth: { persistSession: false },
  }),
  adminClient: () => createClient(url, env('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } }),
}));
