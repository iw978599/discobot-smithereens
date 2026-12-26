import { DrumCore, type DrumRecordings } from '../../vendor/discobot/engine/src/drums/DrumCore';
import type { DrumInstrument, DrumSettings } from '@discobot/engine';
import { dice } from './beat';
import type { Kind, Recording } from './listen';

// Three breaks to try, played here on Discobot's own drums: nobody else's record is in them. Each is written as sixteenths,
// loud (X) or soft (x), then played a little unevenly, in a small room.
export interface Demo { id: string; name: string; kit: string; tempo: number; late: number; bars: Array<Partial<Record<DrumInstrument, string>>>; room: number; warm: number }
export const DEMOS: Demo[] = [
  { id: 'dusty', name: 'Dusty Seventies Kit', kit: 'gogodze', tempo: 96, late: 0.16, room: 0.5, warm: 2.4, bars: [
    { kick: 'X.X.......XX....', snare: '....X..x.x..X..x', closedHH: 'X.X.X.X.X.X.X.X.' },
    { kick: 'X.X.......X..X..', snare: '....X..x.x....X.', closedHH: 'X.X.X.X.X.X.X...', openHH: '..............X.' }] },
  { id: 'loose', name: 'Loose Punk Kit', kit: 'swirly', tempo: 132, late: 0.05, room: 0.8, warm: 1.6, bars: [
    { kick: 'X......X..X.....', snare: '....X.......X...', closedHH: 'X.x.X.x.X.x.X.x.' },
    { kick: 'X..X......X.....', snare: '....X.......X.xX', closedHH: 'X.x.X.x.X.x.....' }] },
  { id: 'machine', name: 'Rattling Machine', kit: 'oberheim-dmx', tempo: 110, late: 0, room: 0.2, warm: 3, bars: [
    { kick: 'X..X..X...X.....', snare: '....X.......X...', closedHH: 'x.xxX.x.x.xxX.x.', clap: '............X...' },
    { kick: 'X..X..X...X..X..', snare: '....X.......X..x', closedHH: 'x.xxX.x.x.xx....', openHH: '..............X.' }] },
];
const SOUND: DrumSettings = { volume: 0.9, tone: 0.5, extra: 1, tune: 0, humanize: 0, pan: 0 };
const LEVEL: Partial<Record<DrumInstrument, number>> = { kick: 1, snare: 0.95, clap: 0.6, closedHH: 0.5, openHH: 0.5 }, PAN: Partial<Record<DrumInstrument, number>> = { closedHH: 0.3, openHH: 0.35, snare: -0.08 };

// What was struck, in seconds from the start: also what the tests hold the listening to.
export function strikes(demo: Demo): Array<{ drum: DrumInstrument; at: number; loud: number }> {
  const chance = dice(demo.id.length * 77 + demo.tempo), every = 15 / demo.tempo, out: Array<{ drum: DrumInstrument; at: number; loud: number }> = [];
  demo.bars.forEach((bar, index) => { for (let step = 0; step < 16; step++) {
    const at = (index * 16 + step + (step % 2 ? demo.late : 0)) * every + (index + step ? (chance() - 0.4) * 0.012 * (demo.late ? 1 : 0) : 0);
    for (const [drum, row] of Object.entries(bar) as Array<[DrumInstrument, string]>) if (row[step] !== '.') out.push({ drum, at: Math.max(0, at), loud: (row[step] === 'X' ? 0.9 : 0.38) + chance() * 0.1 });
  } });
  return out.sort((a, b) => a.at - b.at);
}
export const kindOfDrum = (drum: DrumInstrument): Kind => (drum === 'kick' ? 'kick' : drum === 'closedHH' || drum === 'openHH' ? 'hat' : 'snare');

export function playDemo(demo: Demo, recordings: DrumRecordings, rate = 44100): Recording {
  const core = new DrumCore(rate), frames = Math.round(demo.bars.length * 240 / demo.tempo * rate), left = new Float32Array(frames), right = new Float32Array(frames);
  core.setCymbals(recordings);
  for (const { drum, at, loud } of strikes(demo)) core.trigger({ instrument: drum, kitId: demo.kit, time: at, velocity: loud, settings: { ...SOUND, extra: drum === 'closedHH' ? 0.55 : drum === 'openHH' ? 0.8 : SOUND.extra, volume: LEVEL[drum] ?? 0.9, pan: PAN[drum] ?? 0 } });
  for (let at = 0; at < frames; at += 128) core.process(left.subarray(at, at + 128), right.subarray(at, at + 128));
  // The room: a handful of short echoes round each other, a different set for each ear.
  let peak = 0;
  [left, right].forEach((channel, side) => {
    const lines = [1031, 1327, 1559, 1871].map(length => ({ held: new Float32Array(length + side * 41), at: 0, dull: 0 })), dry = channel.slice();
    for (let at = 0; at < frames; at++) {
      let wet = 0;
      for (const line of lines) { const out = line.held[line.at]; line.dull += (out - line.dull) * 0.45; line.held[line.at] = dry[at] + line.dull * 0.74; line.at = (line.at + 1) % line.held.length; wet += out; }
      channel[at] = Math.tanh((dry[at] + wet * 0.09 * demo.room) * demo.warm); peak = Math.max(peak, Math.abs(channel[at]));
    }
  });
  for (const channel of [left, right]) for (let at = 0; at < frames; at++) channel[at] *= 0.9 / (peak || 1);
  return { left, right, rate, name: demo.name };
}
