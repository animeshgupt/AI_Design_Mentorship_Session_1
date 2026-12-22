import { NextResponse, type NextRequest } from 'next/server';
import { BUCKETS, type Bucket } from '@/lib/files';
import { supabase } from '@/lib/supabase';

// Opens one of your own uploads through a link that works for a minute. Someone else's file answers
// the same as one that doesn't exist: storage's rules only show you your own folder.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ bucket: string; path: string[] }> }) {
  const { bucket, path } = await params;
  if (!BUCKETS.includes(bucket as Bucket)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path.join('/'), 60);
  if (error || !data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.redirect(data.signedUrl, { headers: { 'Cache-Control': 'private, no-store' } });
}
