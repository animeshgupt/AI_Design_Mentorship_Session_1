import { createClient } from '@supabase/supabase-js';

// Server-only client — never import this in client components or pages.
// Uses the service role key which bypasses RLS; keep all Supabase calls in API routes.
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);
