// Server-only: who a request or a scheduled job is for. player() (player.ts) reads it from here,
// so two people's requests running at the same moment can't mix up alto and tenor.

import { AsyncLocalStorage } from 'node:async_hooks';
import { NextResponse } from 'next/server';
import { currentPerson } from './people';
import { readPlayerFrom, type Player } from './player';

const store = new AsyncLocalStorage<Player>();
readPlayerFrom(() => store.getStore());

export const asPlayer = <T>(p: Player, work: () => Promise<T>): Promise<T> => store.run(p, work);

/** Wrap every API route that names keys, writes notes, plans or asks Claude (tests/player.test.ts checks). */
export function withPlayer<A extends unknown[]>(handler: (...args: A) => Promise<Response>): (...args: A) => Promise<Response> {
  return async (...args) => {
    let person;
    try {
      person = await currentPerson();
    } catch (err) {
      console.error('Reading the profile failed:', err);
      return NextResponse.json({ error: "Couldn't read your profile. Try again." }, { status: 500 });
    }
    if (!person?.instrument) return NextResponse.json({ error: 'Set up your profile first.' }, { status: 403 });
    return asPlayer({ ...person, instrument: person.instrument }, () => handler(...args));
  };
}
