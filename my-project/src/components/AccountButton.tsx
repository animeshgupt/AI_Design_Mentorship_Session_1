'use client';

import { UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

/** Who is signed in, and Sign out. */
export function AccountButton({ name }: { name: string }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Account" />}>
        <UserRound />
      </DialogTrigger>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
        </DialogHeader>
        <form action="/auth/signout" method="post">
          <Button type="submit" variant="outline" size="lg" className="w-full pointer-coarse:h-11">
            Sign out
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
