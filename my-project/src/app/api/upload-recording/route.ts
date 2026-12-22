import { NextRequest, NextResponse } from 'next/server';
import { saveFile } from '@/lib/files';

export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const file = formData.get('file') as File | null;
  const fileName = formData.get('fileName') as string | null;

  if (!file || !fileName) {
    return NextResponse.json({ error: 'Missing file or fileName' }, { status: 400 });
  }

  try {
    return NextResponse.json({ url: await saveFile('Recordings', fileName, file, false) });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Upload failed' }, { status: 500 });
  }
}
