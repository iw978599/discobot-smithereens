import { DEFAULT_DRUM_FX, DEFAULT_EFFECTS_LOOP, DEFAULT_PARAMS, createDefaultDrumState } from '@app/studio/studioState';
import { toBase64 } from '@app/services/projectSamples';
import type { DrumRow, DrumState, DrumTrack } from '@discobot/engine';
import type { Beat, Step } from './cut/beat';
import type { Kind, Piece, Recording } from './cut/listen';
import { crunched, pieceSound, struckIn, type Stereo } from './cut/render';
import { wavOf } from './wav';

// The beat as a Discobot project: each piece it uses is a sample on a drum row of its own, and the steps are the beat's.

const HOMES: Record<Kind, DrumRow[]> = { kick: ['kick', 'snare2'], snare: ['snare', 'clap'], hat: ['closedHH', 'ride'] };
const REST: DrumRow[] = ['extra1', 'extra2', 'extra3', 'extra4', 'extra5', 'extra6', 'extra7', 'extra8', 'ride', 'crash', 'clap', 'snare2', 'openHH', 'closedHH', 'snare', 'kick'];
const same = (hit: Step) => `${hit.piece} ${hit.back ? 'back' : ''} ${hit.pitch ?? 0}`;

export interface Used { key: string; piece: number; hit: Step; name: string; frames: number; times: number }
// The different sounds a beat needs: a piece turned round or tuned is another sound. Each is as long as its longest turn.
export function soundsIn(beat: Beat, pieces: Piece[], rate: number): Used[] {
  const found = new Map<string, Used>(), counts: Record<Kind, number> = { kick: 0, snare: 0, hat: 0 }, names = pieces.map(piece => `${piece.kind[0].toUpperCase()}${piece.kind.slice(1)} ${++counts[piece.kind]}`);
  for (const { at, until, hit } of struckIn(beat, rate)) {
    if (!pieces[hit.piece]) continue;
    const key = same(hit), was = found.get(key), frames = beat.ring && !hit.back ? pieces[hit.piece].end - pieces[hit.piece].start : until - at + 100;
    if (was) { was.frames = Math.max(was.frames, frames); was.times++; } else found.set(key, { key, piece: hit.piece, hit, frames, times: 1, name: `${names[hit.piece]}${hit.back ? ' backwards' : ''}${hit.pitch ? ` ${hit.pitch > 0 ? 'up' : 'down'} ${Math.abs(hit.pitch)}` : ''}` });
  }
  return [...found.values()];
}
const faded = ([left, right]: Stereo): Stereo => { const end = Math.min(300, left.length >> 1); for (const channel of [left, right]) for (let at = 0; at < end; at++) channel[channel.length - 1 - at] *= at / end; return [left, right]; };

export async function projectOf(recording: Recording, pieces: Piece[], beat: Beat, name: string): Promise<{ file: unknown; left: number }> {
  const all = soundsIn(beat, pieces, recording.rate).sort((a, b) => b.times - a.times), kept = all.slice(0, 16), rows = new Map<string, DrumRow>(), taken = new Set<DrumRow>();
  for (const used of kept) { const row = [...HOMES[pieces[used.piece].kind], ...REST].find(item => !taken.has(item))!; taken.add(row); rows.set(used.key, row); }
  const count = beat.steps.length, empty = (): DrumTrack => ({ steps: Array(count).fill(false), stepVelocities: Array(count).fill(0.8), settings: { volume: 0.9, tone: 0.5, extra: 1, tune: 0, humanize: 0, pan: 0 } });
  const drums = createDefaultDrumState() as DrumState, samples: Array<{ id: string; name: string; type: string; data: string }> = [];
  for (const row of Object.keys(drums) as DrumRow[]) drums[row] = { ...drums[row]!, ...empty() };
  for (const used of kept) {
    const row = rows.get(used.key)!, id = crypto.randomUUID(), sound = crunched(faded(pieceSound(recording, pieces[used.piece], used.hit, used.frames, beat.fill && !beat.ring)), beat.crunch);
    samples.push({ id, name: `${used.name}.wav`, type: 'audio/wav', data: await toBase64(new Uint8Array(wavOf(sound, recording.rate, false))) });
    drums[row] = { ...empty(), sampleId: id };
  }
  beat.steps.forEach((hit, step) => {
    const row = hit && rows.get(same(hit)); if (!row) return;
    const track = drums[row]!; track.steps[step] = true; track.stepVelocities![step] = Math.min(1, hit.level ?? 1);
    if ((hit.rolls ?? 1) > 1) (track.stepRatchets ??= Array(count).fill(1))[step] = hit.rolls!;
  });
  const pattern = { id: 'blank', name: 'Blank', steps: Array.from({ length: 16 }, () => ({ active: false, velocity: 0.7 })), bars: 1 };
  return { left: all.length - kept.length, file: { format: 'discobot-project', formatVersion: 1, project: {
    version: 1, revision: 0, savedPatterns: [], name, tempo: Math.round(beat.tempo * 10) / 10, drumSwing: beat.swing * 0.5, drumMasterVolume: 1, drumState: drums, effectsLoop: DEFAULT_EFFECTS_LOOP, drumFx: DEFAULT_DRUM_FX,
    synths: [{ synthId: 1, pattern, patterns: [pattern], synthParams: DEFAULT_PARAMS, synthModelId: 'generic', synthModelParams: {} }], scenes: [], song: { entries: [], loop: false } }, samples } };
}
