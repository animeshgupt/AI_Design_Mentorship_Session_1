import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { authClient, SESSION_COOKIE } from '@/lib/session';

// Signs out this browser only; your other devices stay signed in
export async function POST(req: NextRequest) {
  const jar = await cookies();
  await authClient({
    getAll: () => jar.getAll(),
    setAll: list => list.forEach(c => jar.set(c.name, c.value, c.options)),
  }).auth.signOut({ scope: 'local' });
  // Even if Supabase couldn't be reached, this browser forgets the session
  for (const c of jar.getAll()) if (c.name.startsWith(SESSION_COOKIE)) jar.delete(c.name);
  return NextResponse.redirect(new URL('/login', req.nextUrl.origin), 303);
}
