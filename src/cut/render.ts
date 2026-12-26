import type { Beat, Step } from './beat';
import type { Piece, Recording } from './listen';

// Putting the pieces together. One plain function makes the whole loop, so what is saved is what was heard.

export type Stereo = [Float32Array, Float32Array];
export const loopFrames = (beat: Beat, rate: number) => Math.round(beat.steps.length * 15 * rate / beat.tempo);

export interface Struck { step: number; at: number; until: number; hit: Step; level: number }
// Every time a piece is struck in the loop, when, and when the next is. A piece may be struck a little before the loop's start.
export function struckIn(beat: Beat, rate: number): Struck[] {
  const every = 15 * rate / beat.tempo, whole = loopFrames(beat, rate), out: Struck[] = [];
  beat.steps.forEach((hit, step) => {
    if (!hit) return;
    const at = (step + (hit.late ?? 0) * beat.feel + (step % 2 ? beat.swing * 0.5 : 0)) * every, rolls = hit.rolls ?? 1;
    for (let roll = 0; roll < rolls; roll++) out.push({ step, at: Math.round(at + roll * every / rolls), until: 0, hit, level: hit.level ?? 1 });
  });
  out.sort((a, b) => a.at - b.at);
  out.forEach((one, index) => { one.until = index + 1 < out.length ? out[index + 1].at : out[0].at + whole; });
  return out;
}

// One piece, as long as it is wanted: turned round, higher or lower, and carried on past its own end if asked.
export function pieceSound(recording: Recording, piece: Piece, hit: Step, frames: number, fill: boolean): Stereo {
  const speed = 2 ** ((hit.pitch ?? 0) / 12), own = Math.max(2, piece.end - piece.start), natural = Math.floor(own / speed), length = Math.max(1, fill ? frames : Math.min(frames, natural)), out: Stereo = [new Float32Array(length), new Float32Array(length)];
  // Turned round, it ends where it would have begun, so it leads into whatever is next.
  const shown = Math.min(length, natural), turn = own * 0.55, tail = own - 1 - turn;
  for (let channel = 0; channel < 2; channel++) {
    const from = channel ? recording.right : recording.left, to = out[channel];
    for (let at = 0; at < length; at++) {
      let place = (hit.back ? shown - 1 - at : at) * speed, level = 1;
      if (hit.back && place < 0) break;
      if (place > own - 1) {
        // Past its end it goes back and forth over its own tail, fainter each time.
        const over = place - (own - 1), lap = over / tail, whole = Math.floor(lap), part = (lap - whole) * tail;
        place = whole % 2 === 0 ? own - 1 - part : turn + part; level = 0.6 ** lap;
      }
      const whole = Math.floor(place), part = place - whole, a = from[piece.start + whole] ?? 0;
      to[at] = (part ? a + ((from[piece.start + whole + 1] ?? 0) - a) * part : a) * level;
    }
  }
  return out;
}

// Where one piece runs straight into the next the join is quick, so nothing of either is lost; an end with nothing after it is softer.
const START = 12, JOIN = 64, END = 500;
function lay(into: Stereo, sound: Stereo, at: number, level: number, joined: boolean) {
  const whole = into[0].length, length = sound[0].length, out = Math.min(length, joined ? JOIN : END);
  for (let channel = 0; channel < 2; channel++) {
    const from = sound[channel], to = into[channel];
    for (let step = 0; step < length; step++) {
      const place = (((at + step) % whole) + whole) % whole;
      to[place] += from[step] * level * (step < START ? (step + 1) / START : 1) * (step >= length - out ? (length - step) / out : 1);
    }
  }
}

// An early digital sampler's roughness: fewer steps of loudness, and each held for longer.
export function crunched([left, right]: Stereo, amount: number): Stereo {
  if (amount <= 0) return [left, right];
  const bits = 2 ** (11 - 6 * amount), hold = 1 + amount * 5;
  return [left, right].map(channel => { const out = new Float32Array(channel.length); let next = 0, held = 0; for (let at = 0; at < out.length; at++) { if (at >= next) { held = Math.round(channel[at] * bits) / bits; next += hold; } out[at] = held; } return out; }) as Stereo;
}
// Brings the quiet up to the loud. It goes round twice, so the loop's start is held down by its end.
function squashed([left, right]: Stereo, amount: number, rate: number): Stereo {
  if (amount <= 0) return [left, right];
  const out: Stereo = [new Float32Array(left.length), new Float32Array(left.length)], fast = Math.exp(-1 / (0.002 * rate)), slow = Math.exp(-1 / (0.09 * rate)), above = 0.5 * 0.12 ** amount, much = 0.75 * Math.min(1, amount * 2);
  let size = 0;
  for (let round = 0; round < 2; round++) for (let at = 0; at < left.length; at++) {
    const now = Math.max(Math.abs(left[at]), Math.abs(right[at])); size = now + (size - now) * (now > size ? fast : slow);
    const gain = (size > above ? (size / above) ** -much : 1) * (1 + amount * 1.6); out[0][at] = left[at] * gain; out[1][at] = right[at] * gain;
  }
  return out;
}

export function render(recording: Recording, pieces: Piece[], beat: Beat): Stereo {
  const { rate } = recording, whole = Math.max(1, loopFrames(beat, rate)), mix: Stereo = [new Float32Array(whole), new Float32Array(whole)];
  for (const { at, until, hit, level } of struckIn(beat, rate)) {
    const piece = pieces[hit.piece]; if (!piece || until <= at) continue;
    const room = until - at, rings = beat.ring && !hit.back && (hit.rolls ?? 1) === 1;
    const sound = pieceSound(recording, piece, hit, rings ? Math.min(whole, piece.end - piece.start) * 2 : room, beat.fill && !rings);
    lay(mix, sound, at, level, !rings && sound[0].length > room - JOIN);
  }
  const done = squashed(crunched(mix, beat.crunch), beat.squash, rate);
  let peak = 0; for (const channel of done) for (const value of channel) peak = Math.max(peak, Math.abs(value));
  if (peak > 0.97) for (const channel of done) for (let at = 0; at < channel.length; at++) channel[at] *= 0.97 / peak;
  return done;
}
