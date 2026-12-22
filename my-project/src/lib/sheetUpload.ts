// Adds a sheet music image to a practice item: uploads the file, then saves its link on the item.

async function ok(res: Response) {
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(json.error || 'Upload failed');
  return json;
}

/** The uploaded image's URL. Throws when either step fails. */
export async function uploadSheetMusic(itemId: string, file: File): Promise<string> {
  const ext = file.name.split('.').pop() || 'png';
  const fileName = `${itemId}-${Date.now()}.${ext}`;
  const form = new FormData();
  form.append('file', file, fileName);
  form.append('fileName', fileName);
  const { url } = await ok(await fetch('/api/upload-sheet-music', { method: 'POST', body: form }));
  await ok(
    await fetch('/api/sheet-music', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: itemId, url }),
    })
  );
  return url;
}
