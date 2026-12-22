import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { authClient, NEXT_COOKIE, safeNext } from '@/lib/session';

// Back from Google. Someone who isn't on the invite list gets no account: the database refuses to
// create it (see supabase/migrations/20261224_people.sql), and Supabase reports that as a save error.
export async function GET(req: NextRequest) {
  const { searchParams: q, origin } = req.nextUrl;
  const jar = await cookies();
  const next = safeNext(jar.get(NEXT_COOKIE)?.value);
  jar.delete({ name: NEXT_COOKIE, path: '/auth' });
  const backToLogin = (error: string) => {
    const url = new URL('/login', origin);
    url.searchParams.set('error', error);
    if (next !== '/') url.searchParams.set('next', next);
    return NextResponse.redirect(url);
  };

  const code = q.get('code');
  if (!code) {
    if (q.get('error') === 'access_denied') return backToLogin('cancelled');
    return backToLogin(/saving new user/i.test(q.get('error_description') ?? '') ? 'not-invited' : 'failed');
  }
  const flowId = q.get('sb_flow_id');
  const { error } = await authClient({
    getAll: () => jar.getAll(),
    setAll: list => list.forEach(c => jar.set(c.name, c.value, c.options)),
  }).auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
  if (error) {
    console.error('Google sign-in failed:', error.message);
    return backToLogin('failed');
  }
  return NextResponse.redirect(new URL(next, origin));
}
