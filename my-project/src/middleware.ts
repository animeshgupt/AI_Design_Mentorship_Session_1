import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE, isValidSession, safeEqual } from '@/lib/auth';

const PUBLIC_PATHS = ['/login', '/api/login'];

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (PUBLIC_PATHS.some(p => pathname.startsWith(p)) || pathname.startsWith('/_next') || pathname === '/favicon.ico') {
    return NextResponse.next();
  }

  // Vercel's cron (the Thursday weekly review) has no login cookie: it sends CRON_SECRET instead
  const secret = process.env.CRON_SECRET;
  if (pathname.startsWith('/api/cron/') && secret && safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
    return NextResponse.next();
  }

  const authed = await isValidSession(req.cookies.get(AUTH_COOKIE)?.value, process.env.APP_PASSWORD);
  if (authed) return NextResponse.next();

  if (pathname.startsWith('/api')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const loginUrl = new URL('/login', req.url);
  // Keep the query too (?view=tunes&tune=…), so you land on the screen you asked for
  loginUrl.searchParams.set('next', pathname + search);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
