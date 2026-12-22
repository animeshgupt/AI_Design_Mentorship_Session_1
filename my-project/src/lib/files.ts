// Server-only: uploads (sheet music photos, session recordings). Each person has their own folder
// in a private bucket, and the files are only reachable through /api/files while signed in.

import { supabase } from './supabase';
import { currentPerson } from './people';

export const BUCKETS = ['SheetMusic', 'Recordings'] as const;
export type Bucket = (typeof BUCKETS)[number];

/** Saves a file in the signed-in person's folder and returns the address the app shows it from. */
export async function saveFile(bucket: Bucket, fileName: string, file: File, replace: boolean): Promise<string> {
  const person = await currentPerson();
  if (!person) throw new Error('Not signed in');
  const path = `${person.id}/${fileName}`;
  const { error } = await supabase.storage.from(bucket).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: replace });
  if (error) throw new Error(error.message);
  return `/api/files/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
}
