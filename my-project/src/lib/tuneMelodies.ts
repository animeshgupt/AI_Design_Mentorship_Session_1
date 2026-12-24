// Server-only: the melodies written out from your own recordings (Supabase table tune_melodies, see
// supabase/migrations/20261227_tune_melodies.sql).

import { supabase } from './supabase';
import type { MelodyNote } from './heardMelody';

export type SavedMelody = { startBar: number; notes: MelodyNote[] };

export async function fetchMelodies(youtubeId: string): Promise<SavedMelody[]> {
  const { data, error } = await supabase.from('tune_melodies').select('start_bar, notes').eq('youtube_id', youtubeId);
  if (error) throw new Error(error.message);
  return (data as { start_bar: number; notes: MelodyNote[] }[]).map(r => ({ startBar: r.start_bar, notes: r.notes }));
}

export async function saveMelody(m: { tuneId: string; youtubeId: string } & SavedMelody): Promise<void> {
  const { error } = await supabase
    .from('tune_melodies')
    .upsert(
      { tune_id: m.tuneId, youtube_id: m.youtubeId, start_bar: m.startBar, notes: m.notes, updated_at: new Date().toISOString() },
      { onConflict: 'owner,youtube_id,start_bar' }
    );
  if (error) throw new Error(error.message);
}

export async function deleteMelody(youtubeId: string, startBar: number): Promise<void> {
  const { error } = await supabase.from('tune_melodies').delete().match({ youtube_id: youtubeId, start_bar: startBar });
  if (error) throw new Error(error.message);
}
