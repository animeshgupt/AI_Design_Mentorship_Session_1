'use client';

// Safari sometimes opens Google's reply twice at once. One copy signs you in and the other, which
// may be the one on screen, fails because the reply is already used. So look again for a moment
// before saying it failed: the sign-in page sends you on if you turn out to be signed in.

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

export function SignInFailed({ message }: { message: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  useEffect(() => {
    const timers = [setTimeout(() => router.refresh(), 700), setTimeout(() => router.refresh(), 2000), setTimeout(() => setSure(true), 3000)];
    return () => timers.forEach(clearTimeout);
  }, [router]);
  return sure ? (
    <p className="text-sm text-destructive" role="alert">
      {message}
    </p>
  ) : (
    <p className="text-sm text-muted-foreground" role="status">
      Signing in…
    </p>
  );
}
