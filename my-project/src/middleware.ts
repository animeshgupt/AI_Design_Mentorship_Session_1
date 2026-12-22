import { NextRequest, NextResponse } from 'next/server';
import { authClient, safeEqual } from '@/lib/session';

const PUBLIC_PATHS = ['/login', '/auth/google', '/auth/callback'];

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (PUBLIC_PATHS.includes(pathname) || pathname.startsWith('/_next') || pathname === '/favicon.ico') {
    return NextResponse.next();
  }

  // Vercel's cron (the Thursday weekly review) has no session: it sends CRON_SECRET instead
  const secret = process.env.CRON_SECRET;
  if (pathname.startsWith('/api/cron/') && secret && safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
    return NextResponse.next();
  }

  // Checks the session and renews it when it's about to run out. A renewed session goes both to
  // the page or route behind this (on the request) and to the browser (on the response).
  let renewed: Parameters<Parameters<typeof authClient>[0]['setAll']> | null = null;
  const auth = authClient({
    getAll: () => req.cookies.getAll(),
    setAll: (list, headers) => {
      list.forEach(c => req.cookies.set(c.name, c.value));
      renewed = [list, headers];
    },
  }).auth;
  const { data } = await auth.getClaims();

  const withSession = (res: NextResponse) => {
    if (renewed) {
      const [list, headers] = renewed;
      list.forEach(c => res.cookies.set(c.name, c.value, c.options));
      Object.entries(headers).forEach(([k, v]) => res.headers.set(k, v));
    }
    return res;
  };

  if (data?.claims) return withSession(NextResponse.next({ request: req }));
  if (pathname.startsWith('/api')) return withSession(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));

  const loginUrl = new URL('/login', req.url);
  // Keep the query too (?view=tunes&tune=…), so you land on the screen you asked for
  loginUrl.searchParams.set('next', pathname + search);
  return withSession(NextResponse.redirect(loginUrl));
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
