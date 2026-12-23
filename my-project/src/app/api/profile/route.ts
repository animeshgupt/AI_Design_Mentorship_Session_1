import { NextResponse, type NextRequest } from 'next/server';
import { readProfile, saveProfile, type Profile } from '@/lib/people';

// Your name, instrument and lesson: filled in at first sign-in, changed from the account button.
export async function PUT(req: NextRequest) {
  let profile: Profile;
  try {
    profile = readProfile(await req.json());
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
  try {
    await saveProfile(profile);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Saving the profile failed:', err);
    return NextResponse.json({ error: "Couldn't save. Try again." }, { status: 500 });
  }
}
