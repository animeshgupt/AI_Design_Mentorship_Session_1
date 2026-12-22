import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { authClient, NEXT_COOKIE, safeNext } from '@/lib/session';

// "Continue with Google": off to Google, which sends you back to /auth/callback
export async function GET(req: NextRequest) {
  const jar = await cookies();
  const { data, error } = await authClient({
    getAll: () => jar.getAll(),
    setAll: list => list.forEach(c => jar.set(c.name, c.value, c.options)),
  }).auth.signInWithOAuth({
    provider: 'google',
    // Always ask which account, so a shared iPad doesn't sign in whoever used it last
    options: { redirectTo: new URL('/auth/callback', req.nextUrl.origin).href, queryParams: { prompt: 'select_account' }, skipBrowserRedirect: true },
  });
  if (error || !data.url) return NextResponse.redirect(new URL('/login?error=failed', req.nextUrl.origin));
  jar.set(NEXT_COOKIE, safeNext(req.nextUrl.searchParams.get('next')), { httpOnly: true, sameSite: 'lax', path: '/auth', maxAge: 600 });
  return NextResponse.redirect(data.url);
}
