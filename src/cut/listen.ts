// Hearing where the hits are in a recording of drums, what each one is, and how fast it goes.

export interface Recording { left: Float32Array; right: Float32Array; rate: number; name: string }
export type Kind = 'kick' | 'snare' | 'hat';
// A piece runs from one crack to the next, in frames of the recording.
export interface Piece { start: number; end: number; kind: Kind }
export interface Hit { at: number; strength: number }
export interface Pulse { tempo: number; start: number; bars: number }

const SIZE = 1024, HOP = 256;
export const monoOf = (recording: Recording) => { const out = new Float32Array(recording.left.length); for (let at = 0; at < out.length; at++) out[at] = (recording.left[at] + recording.right[at]) / 2; return out; };

// The size of each of SIZE / 2 frequencies in a windowed stretch of sound.
const window_ = Float32Array.from({ length: SIZE }, (_, at) => 0.5 - 0.5 * Math.cos(2 * Math.PI * at / SIZE));
const turnRe = Float32Array.from({ length: SIZE / 2 }, (_, at) => Math.cos(2 * Math.PI * at / SIZE)), turnIm = Float32Array.from({ length: SIZE / 2 }, (_, at) => -Math.sin(2 * Math.PI * at / SIZE));
const flipped = Uint16Array.from({ length: SIZE }, (_, at) => { let out = 0; for (let bit = 1, to = SIZE >> 1; to; bit <<= 1, to >>= 1) if (at & bit) out |= to; return out; });
const re = new Float32Array(SIZE), im = new Float32Array(SIZE);
export function spectrum(sound: Float32Array, from: number, out: Float32Array): void {
  for (let at = 0; at < SIZE; at++) { re[flipped[at]] = (sound[from + at] ?? 0) * window_[at]; }
  im.fill(0);
  for (let half = 1; half < SIZE; half *= 2) {
    const skip = SIZE / (half * 2);
    for (let group = 0; group < SIZE; group += half * 2) for (let at = 0; at < half; at++) {
      const a = group + at, b = a + half, c = turnRe[at * skip], s = turnIm[at * skip], x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
  for (let bin = 0; bin < SIZE / 2; bin++) out[bin] = Math.hypot(re[bin], im[bin]);
}

// How much louder the sound gets at each moment, over all its frequencies: high where something is struck.
function rises(sound: Float32Array): Float32Array {
  const count = Math.max(0, Math.ceil(sound.length / HOP)), out = new Float32Array(count);
  let now = new Float32Array(SIZE / 2), last = new Float32Array(SIZE / 2);
  for (let frame = 0; frame < count; frame++) {
    spectrum(sound, frame * HOP - SIZE / 2, now);
    let sum = 0;
    for (let bin = 1; bin < SIZE / 2; bin++) { now[bin] = Math.log1p(40 * now[bin] / SIZE); const up = now[bin] - last[bin]; if (up > 0) sum += up; }
    out[frame] = sum; [now, last] = [last, now];
  }
  return out;
}

export function findHits(recording: Recording, eager = 0.5): Hit[] {
  const sound = monoOf(recording), { rate } = recording, rise = rises(sound), found: Hit[] = [];
  let most = 0; for (const value of rise) most = Math.max(most, value);
  if (most < 0.5) return [];
  const near = Math.round(0.03 * rate / HOP), around = Math.round(0.12 * rate / HOP), apart = 0.05 * rate, floor = most * (0.3 - 0.26 * eager);
  for (let frame = 0; frame < rise.length; frame++) {
    const value = rise[frame]; if (value < floor) continue;
    let top = true, sum = 0, count = 0;
    for (let at = Math.max(0, frame - near); at <= Math.min(rise.length - 1, frame + near); at++) if (rise[at] > value || (rise[at] === value && at < frame)) { top = false; break; }
    if (!top) continue;
    for (let at = Math.max(0, frame - around); at <= Math.min(rise.length - 1, frame + around); at++) { sum += rise[at]; count++; }
    if (value < 1.6 * sum / count) continue;
    const at = startOf(sound, frame * HOP, rate);
    if (found.length && at - found[found.length - 1].at < apart) continue;
    found.push({ at, strength: value / most });
  }
  return found;
}

// The frame a hit begins on: where the sound first climbs clear of what was going on just before.
function startOf(sound: Float32Array, near: number, rate: number): number {
  const from = Math.max(0, near - Math.round(0.02 * rate)), to = Math.min(sound.length - 1, near + Math.round(0.02 * rate)), span = Math.round(0.001 * rate);
  // Only what changes quickly counts, so a kick still booming does not hide a hat.
  const size = (at: number) => { let most = 0; for (let step = 0; step < span; step++) most = Math.max(most, Math.abs((sound[at + step] ?? 0) - (sound[at + step - 1] ?? 0))); return most; };
  let before = 0, peak = 0;
  for (let at = from; at < from + 4 * span; at += span) before = Math.max(before, size(at));
  for (let at = from; at < to; at += span) peak = Math.max(peak, size(at));
  if (from === 0 && before > peak * 0.3) before = 0;
  const bar = before + (peak - before) * 0.12, quiet = before * 1.15 + peak * 0.012;
  for (let at = from; at < to; at++) if (Math.abs(sound[at] - (at ? sound[at - 1] : 0)) > bar) {
    // Then back to where that climb set out from, which for a soft hit is well before it is loud.
    let first = at; while (first - span > from && size(first - span) > quiet) first -= span;
    while (first < at && Math.abs(sound[first] - (first ? sound[first - 1] : 0)) <= quiet) first++;
    return Math.max(0, first - 8);
  }
  return near;
}

// ---- how fast it goes

// How well hits fall on a grid of so many frames, whatever moment it starts from: 1 is dead on.
function onGrid(hits: Hit[], every: number): number {
  let x = 0, y = 0, all = 0;
  for (const { at, strength } of hits) { const turn = 2 * Math.PI * at / every; x += strength * Math.cos(turn); y += strength * Math.sin(turn); all += strength; }
  return all ? Math.hypot(x, y) / all : 0;
}
// How much one stretch of so many frames is like the next.
function repeats(hits: Hit[], every: number, slack: number): number {
  let same = 0, all = 0;
  for (const a of hits) { let best = 0, counted = false; for (const b of hits) { if (b.at > a.at) counted ||= b.at >= a.at + every - slack; const off = Math.abs(b.at - a.at - every); if (off < slack) best = Math.max(best, (1 - off / slack) * Math.min(a.strength, b.strength)); } if (counted) { same += best; all += a.strength; } }
  return all ? same / all : 0;
}

export function findPulse(hits: Hit[], length: number, rate: number): Pulse {
  if (hits.length < 3) return { tempo: 100, start: hits[0]?.at ?? 0, bars: 1 };
  const strongest = Math.max(...hits.map(hit => hit.strength)), start = hits.find(hit => hit.strength > strongest * 0.3)!.at;
  // Ten seconds are plenty, and a drummer drifts over more.
  const heard = hits.filter(hit => hit.at >= start && hit.at < start + 10 * rate);
  const score = (tempo: number) => {
    const beat = 60 * rate / tempo, usual = Math.exp(-0.5 * (Math.log2(tempo / 108) / 0.55) ** 2), whole = (length - start) / (beat * 4), near = Math.abs(whole - Math.round(whole));
    const loop = Math.round(whole) >= 1 && near * beat * 4 < beat / 4 && [1, 2, 4, 8].includes(Math.round(whole)) ? 0.25 : 0;
    return (onGrid(heard, beat / 4) * 1.2 + 0.4 * onGrid(heard, beat / 2) + 0.5 * repeats(heard, beat, beat / 10) + 0.4 * repeats(heard, beat * 2, beat / 10) + 0.5 * repeats(heard, beat * 4, beat / 10) + loop) * (0.4 + 0.6 * usual);
  };
  let best = 100, top = -1;
  for (let tempo = 60; tempo < 190; tempo *= 1.0025) { const value = score(tempo); if (value > top) { top = value; best = tempo; } }
  // Then the exact figure, from how the hits fall on the sixteenths alone.
  let exact = best, tight = -1;
  for (let tempo = best * 0.992; tempo < best * 1.008; tempo *= 1.0002) { const value = onGrid(heard, 15 * rate / tempo); if (value > tight) { tight = value; exact = tempo; } }
  const bar = 240 * rate / exact, fits = [2, 1].find(bars => start + bars * bar <= length + bar / 8) ?? 1;
  return { tempo: Math.round(exact * 10) / 10, start, bars: fits };
}

// ---- what each piece is

const bins = new Float32Array(SIZE / 2), before = new Float32Array(SIZE / 2);
// By where most of the sound is, once what was already ringing has been taken off.
interface Colour { low: number; high: number; top: number; power: number }
function colourOf(sound: Float32Array, start: number, rate: number): Colour {
  if (start > SIZE) spectrum(sound, start - Math.round(SIZE * 1.17), before); else before.fill(0);
  // The very first click of a hit is bright whatever was struck, so it is left out.
  spectrum(sound, start + Math.round(0.003 * rate), bins);
  let low = 0, high = 0, top = 0, power = 1e-9;
  for (let bin = 1; bin < SIZE / 2; bin++) { const hz = bin * rate / SIZE, now = Math.max(0, bins[bin] - before[bin] * 1.1) ** 2; power += now; if (hz < 500) low += now; else if (hz > 2500) high += now; if (hz > 6000) top += now; }
  return { low: low / power, high: high / power, top: top / power, power };
}
// A kick has nearly nothing high in it. A hat is bright, brightest at the very top, and weak beside the drums; a snare is everything else.
const kindOf = ({ low, high, top, power }: Colour, loudest: number): Kind => (low > 0.8 && high < 0.012 ? 'kick' : top > high / 2 && (high > 0.6 || (high > 0.12 && power < loudest * 0.12)) ? 'hat' : 'snare');

// A loop's pieces: a crack at its start, and at every hit inside it.
export function piecesOf(recording: Recording, cracks: number[], start: number, end: number): Piece[] {
  const sound = monoOf(recording), cuts = [start, ...cracks.filter(at => at > start + 0.02 * recording.rate && at < end - 0.02 * recording.rate).sort((a, b) => a - b), end];
  const colours = cuts.slice(0, -1).map(at => colourOf(sound, at, recording.rate)), loudest = Math.max(...colours.map(one => one.power));
  return colours.map((colour, index) => ({ start: cuts[index], end: cuts[index + 1], kind: kindOf(colour, loudest) }));
}
