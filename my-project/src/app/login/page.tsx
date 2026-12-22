import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Google_Sans } from 'next/font/google';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SignInFailed } from '@/components/SignInFailed';
import { currentPerson } from '@/lib/people';
import { accessTokenFrom, safeNext } from '@/lib/session';
import { cn } from '@/lib/utils';

// Google's rules for this button (developers.google.com/identity/branding-guidelines, checked
// 2026-12-22): its colours for light and dark, Google Sans Medium 14/20, the G in its own colours at
// its own size, 12px before it, 10px after it and 12px after the text. Don't restyle it to match the app.
const googleSans = Google_Sans({ subsets: ['latin'], weight: '500' });
const GOOGLE_G = 'https://www.gstatic.com/images/branding/googleg_gradient/svg/googleg_gradient_standard_48px.svg';

const ERRORS: Record<string, string> = {
  'not-invited': "That Google account isn't on the invite list. Try the one you were invited with.",
  cancelled: 'Sign-in was cancelled.',
  failed: "Couldn't sign you in. Try again.",
};

/** Signed in with an account here. An old or made-up session counts as no. */
async function signedIn(): Promise<boolean> {
  const jar = await cookies();
  if (!(await accessTokenFrom(name => jar.get(name)?.value))) return false;
  return currentPerson().then(Boolean, () => false);
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; error?: string | string[] }> }) {
  const { next, error } = await searchParams;
  const message = typeof error === 'string' ? (ERRORS[error] ?? ERRORS.failed) : null;
  const to = safeNext(typeof next === 'string' ? next : null);
  // Only after a failure: the middleware sends people here without one, so this can't loop
  if (error === 'failed' && (await signedIn())) redirect(to);
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1>Blue Bridge</h1>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {message === ERRORS.failed && <SignInFailed message={message} />}
          {message && message !== ERRORS.failed && (
            <p className="text-sm text-destructive" role="alert">
              {message}
            </p>
          )}
          {/* A plain link: it leaves for Google, so Next must not prefetch it */}
          <a
            href={`/auth/google${to === '/' ? '' : `?next=${encodeURIComponent(to)}`}`}
            className={cn(
              googleSans.className,
              'flex h-10 w-full items-center justify-center gap-2.5 rounded-control border border-[#747775] bg-white px-3 text-sm/5 font-medium text-[#1f1f1f] outline-none hover:bg-[#f7f8f8] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card pointer-coarse:h-11 dark:border-[#8e918f] dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#1f1f20]'
            )}
          >
            {/* Google's own file, so the logo is always the current one */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={GOOGLE_G} alt="" width={20} height={20} />
            Sign in with Google
          </a>
        </CardContent>
      </Card>
    </div>
  );
}
