import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE, clearFailures, lockedFor, recordFailure, safeEqual, sessionToken } from '@/lib/auth';

const FAILURE_DELAY_MS = 1000;

function clientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
}

export async function POST(req: NextRequest) {
  const appPassword = process.env.APP_PASSWORD;
  if (!appPassword) {
    return NextResponse.json({ error: 'APP_PASSWORD is not set on the server' }, { status: 500 });
  }

  const ip = clientIp(req);
  const wait = lockedFor(ip);
  if (wait > 0) {
    const minutes = Math.ceil(wait / 60);
    return NextResponse.json(
      { error: `Too many tries. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` },
      { status: 429, headers: { 'Retry-After': String(wait) } }
    );
  }

  const body = await req.json().catch(() => ({}));
  const password = typeof body.password === 'string' ? body.password : '';

  if (!safeEqual(password, appPassword)) {
    recordFailure(ip);
    await new Promise(r => setTimeout(r, FAILURE_DELAY_MS));
    return NextResponse.json({ error: 'Incorrect password' }, { status: 401 });
  }

  clearFailures(ip);
  const res = NextResponse.json({ success: true });
  res.cookies.set(AUTH_COOKIE, await sessionToken(appPassword), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}
