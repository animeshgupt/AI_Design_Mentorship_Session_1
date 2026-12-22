import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { safeNext } from '@/lib/session';
import { cn } from '@/lib/utils';

const ERRORS: Record<string, string> = {
  'not-invited': "That Google account isn't on the invite list. Try the one you were invited with.",
  cancelled: 'Sign-in was cancelled.',
  failed: "Couldn't sign you in. Try again.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; error?: string | string[] }> }) {
  const { next, error } = await searchParams;
  const message = typeof error === 'string' ? (ERRORS[error] ?? ERRORS.failed) : null;
  const to = safeNext(typeof next === 'string' ? next : null);
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1>Blue Bridge</h1>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {message && (
            <p className="text-sm text-destructive" role="alert">
              {message}
            </p>
          )}
          {/* A plain link: it leaves for Google, so Next must not prefetch it */}
          <a href={`/auth/google${to === '/' ? '' : `?next=${encodeURIComponent(to)}`}`} className={cn(buttonVariants({ size: 'lg' }), 'w-full pointer-coarse:h-11')}>
            Continue with Google
          </a>
        </CardContent>
      </Card>
    </div>
  );
}
