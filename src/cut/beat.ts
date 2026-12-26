import type { Kind, Piece } from './listen';

// A beat is a row of sixteenths, each empty or holding a piece of the recording. One piece is heard at a time.
export interface Step { piece: number; back?: boolean; pitch?: number; rolls?: number; level?: number; late?: number }
export interface Beat {
  steps: Array<Step | null>;
  tempo: number;
  // 1 keeps each piece as early or late as it was played; 0 puts it on the grid
  feel: number;
  swing: number;
  crunch: number;
  squash: number;
  // whether a piece rings on under the next, and whether a gap after a short one is filled with more of it
  ring: boolean;
  fill: boolean;
}
export const newBeat = (tempo: number): Beat => ({ steps: [], tempo, feel: 1, swing: 0, crunch: 0, squash: 0.25, ring: false, fill: false });
export const BARS = [1, 2, 4];

// The pieces where they were played, and how far each was from its sixteenth, in sixteenths.
export function asPlayed(pieces: Piece[], start: number, every: number, bars: number): Array<Step | null> {
  const steps: Array<Step | null> = Array(bars * 16).fill(null);
  pieces.forEach((piece, index) => {
    const at = (piece.start - start) / every; let step = Math.round(at);
    if (step < steps.length && steps[step] && !steps[step + 1] && at > step) step++;
    if (step < steps.length && !steps[step]) steps[step] = { piece: index, late: Math.max(-0.5, Math.min(0.98, at - step)) };
  });
  return steps;
}

export function dice(seed: number) { let state = seed >>> 0 || 1; return () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// A new beat out of the same pieces. What makes a beat hold up is left standing: a kick to begin with, and a snare on the
// second and fourth beats. `wild` is how much of the rest is thrown about, from 0 to 1.
export function smash(played: Array<Step | null>, pieces: Piece[], wild: number, bars: number, chance: () => number): Array<Step | null> {
  const of = (kind: Kind) => pieces.flatMap((piece, index) => (piece.kind === kind ? [index] : [])), any = pieces.map((_, index) => index);
  const pick = (list: number[]) => list[Math.floor(chance() * list.length)], some = (kind: Kind) => { const list = of(kind); return pick(list.length ? list : any); };
  const steps: Array<Step | null> = Array.from({ length: bars * 16 }, (_, at) => { const was = played[at % played.length]; return was ? { ...was } : null; });
  if (!pieces.length || wild <= 0) return steps;
  for (let at = 0; at < steps.length; at++) {
    const place = at % 16, was = steps[at];
    if (place === 0) { if (!was || pieces[was.piece].kind !== 'kick' || chance() < wild * 0.6) steps[at] = { piece: some('kick') }; continue; }
    if (place === 4 || place === 12) { if (chance() < wild * 0.12) steps[at] = null; else if (!was || pieces[was.piece].kind !== 'snare' || chance() < wild * 0.6) steps[at] = { piece: some('snare') }; continue; }
    if (chance() > wild * 0.85) continue;
    const beat = place % 4 === 0, half = place % 2 === 0, turn = chance();
    if (turn > (beat ? 0.9 : half ? 0.72 : 0.5)) { steps[at] = null; continue; }
    const kind: Kind = chance() < (half ? 0.4 : 0.2) ? 'kick' : chance() < 0.3 ? 'snare' : 'hat';
    steps[at] = { piece: some(kind), ...(kind === 'snare' && !beat ? { level: 0.6 } : {}) };
    const trick = chance();
    if (trick < wild * 0.14) steps[at]!.rolls = chance() < 0.6 ? 2 : 4;
    else if (trick < wild * 0.24) steps[at]!.back = true;
    else if (trick < wild * 0.34) steps[at]!.pitch = pick([-5, -3, 3, 5, 7]);
  }
  return steps;
}
export const nudged = (steps: Array<Step | null>, by: 1 | -1) => (by > 0 ? [...steps.slice(-1), ...steps.slice(0, -1)] : [...steps.slice(1), ...steps.slice(0, 1)]);
// A beat made longer goes round again; a shorter one keeps its beginning.
export const resized = (steps: Array<Step | null>, bars: number) => Array.from({ length: bars * 16 }, (_, at) => { const was = steps[at % steps.length]; return was ? { ...was } : null; });
