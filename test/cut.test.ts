import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWaveBundle } from '@app/services/builtInWaves';
import { DEFAULT_DRUM_FX, DEFAULT_EFFECTS_LOOP, DEFAULT_PARAMS, createDefaultDrumState } from '@app/studio/studioState';
import { localService } from '@app/services/localService';
import { readEmbeddedSamples } from '@app/services/projectSamples';
import type { DrumRecordings } from '../vendor/discobot/engine/src/drums/DrumCore';
import { DEMOS, kindOfDrum, playDemo, strikes } from '../src/cut/demos';
import { findHits, findPulse, piecesOf, type Recording } from '../src/cut/listen';
import { asPlayed, dice, newBeat, nudged, resized, smash } from '../src/cut/beat';
import { loopFrames, pieceSound, render, struckIn } from '../src/cut/render';
import { projectOf, soundsIn } from '../src/project';

const recordings: DrumRecordings = {};
for (const file of ['waves.bin', 'sounds/kit-gogodze.bin', 'sounds/kit-swirly.bin']) { const bytes = readFileSync(`vendor/discobot/ui/public/${file}`); for (const [id, wave] of parseWaveBundle(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)) if (/^(kit|gogodze|swirly)-/.test(id)) recordings[id] = wave; }
const open = (recording: Recording, bars?: number) => {
  const hits = findHits(recording), pulse = findPulse(hits, recording.left.length, recording.rate), every = 15 * recording.rate / pulse.tempo, count = bars ?? pulse.bars, end = Math.round(pulse.start + count * 16 * every), pieces = piecesOf(recording, hits.map(hit => hit.at), pulse.start, end);
  return { hits, pulse, every, pieces, beat: { ...newBeat(pulse.tempo), squash: 0, steps: asPlayed(pieces, pulse.start, every, count) } };
};
const demos = DEMOS.map(demo => ({ demo, recording: playDemo(demo, recordings) }));
const energy = (sound: Float32Array) => { let sum = 0; for (const value of sound) sum += value * value; return sum; };

for (const { demo, recording } of demos) test(`${demo.name}: its hits, tempo and drums are found`, () => {
  const { hits, pulse, pieces } = open(recording), moments: Array<{ at: number; drums: string[]; loud: number }> = [];
  for (const { drum, at, loud } of strikes(demo)) { const last = moments.at(-1); if (last && at - last.at < 0.03) { last.drums.push(drum); last.loud = Math.max(last.loud, loud); } else moments.push({ at, drums: [drum], loud }); }
  assert.ok(Math.abs(pulse.tempo - demo.tempo) < demo.tempo * 0.006, `tempo ${pulse.tempo}`); assert.equal(pulse.bars, 2); assert.ok(pulse.start < 0.01 * recording.rate, `start ${pulse.start}`);
  const near = (at: number) => hits.find(hit => Math.abs(hit.at / recording.rate - at) < 0.02);
  const missed = moments.filter(moment => !near(moment.at)), made = hits.filter(hit => !moments.some(moment => Math.abs(hit.at / recording.rate - moment.at) < 0.02));
  assert.ok(missed.filter(one => one.loud > 0.8).length <= 1, `missed ${JSON.stringify(missed)}`); assert.ok(missed.length <= moments.length * 0.12, `missed ${missed.length} of ${moments.length}`); assert.ok(made.length <= 1, `made up ${made.map(hit => (hit.at / recording.rate).toFixed(3))}`);
  let right = 0, all = 0; const wrong: string[] = [];
  for (const moment of moments) { const piece = pieces.find(one => Math.abs(one.start / recording.rate - moment.at) < 0.02); if (!piece) continue; all++; const kinds = moment.drums.map(drum => kindOfDrum(drum as any)), want = kinds.includes('snare') ? 'snare' : kinds.includes('kick') ? 'kick' : 'hat'; if (piece.kind === want) right++; else wrong.push(`${moment.at.toFixed(2)} ${want} heard as ${piece.kind}`); }
  assert.ok(right >= all * 0.85, `${right} of ${all}: ${wrong.join(', ')}`);
});

test('left as it was played, a beat is the recording', () => {
  for (const { recording } of demos) {
    const { pieces, beat, pulse } = open(recording), made = render(recording, pieces, beat), off = Float32Array.from(made[0], (value, at) => value - (recording.left[pulse.start + at] ?? 0));
    assert.ok(10 * Math.log10(energy(off) / energy(made[0])) < -25, `${recording.name}: ${10 * Math.log10(energy(off) / energy(made[0]))} dB`);
  }
});
test('a new tempo moves the pieces and leaves their pitch alone', () => {
  const { recording } = demos[0], { pieces, beat } = open(recording), fast = { ...beat, tempo: 140, feel: 0 };
  assert.equal(loopFrames(fast, 44100), Math.round(32 * 15 * 44100 / 140));
  const hits = findHits({ left: render(recording, pieces, fast)[0], right: render(recording, pieces, fast)[1], rate: 44100, name: '' }), every = 15 * 44100 / 140;
  for (const hit of hits) { const step = hit.at / every; assert.ok(Math.abs(step - Math.round(step)) < 0.12, String(step)); }
});
test('a piece can be turned round, tuned, rolled, filled and left ringing', () => {
  const { recording } = demos[0], { pieces } = open(recording), piece = pieces[0], own = piece.end - piece.start;
  const plain = pieceSound(recording, piece, { piece: 0 }, own, false)[0], back = pieceSound(recording, piece, { piece: 0, back: true }, own, false)[0];
  assert.deepEqual([...back].reverse(), [...plain]);
  assert.equal(pieceSound(recording, piece, { piece: 0, pitch: 12 }, own * 3, false)[0].length, Math.floor(own / 2));
  const filled = pieceSound(recording, piece, { piece: 0 }, own * 3, true)[0]; assert.equal(filled.length, own * 3); assert.ok(energy(filled.subarray(own)) > 0); assert.deepEqual([...filled.subarray(0, own - 2)], [...plain.subarray(0, own - 2)]);
  for (let at = 1; at < filled.length; at++) assert.ok(Math.abs(filled[at] - filled[at - 1]) < 0.8);
  const alone = { ...newBeat(120), squash: 0, steps: Array(16).fill(null) }; alone.steps[0] = { piece: 0, rolls: 4 };
  assert.deepEqual(struckIn(alone, 48000).map(one => [one.at, one.until]), [[0, 1500], [1500, 3000], [3000, 4500], [4500, 96000]]);
  for (const ring of [false, true]) for (const fill of [false, true]) for (const value of render(recording, pieces, { ...alone, ring, fill, crunch: 1, squash: 1 })[0]) assert.ok(Number.isFinite(value) && Math.abs(value) <= 0.971);
});
test('smashing keeps a kick first and snares where they hold the beat up, and is never the same twice', () => {
  const { recording } = demos[0], { pieces, beat } = open(recording);
  assert.deepEqual(smash(beat.steps, pieces, 0, 2, dice(1)).map(step => step?.piece), beat.steps.map(step => step?.piece));
  let snares = 0; const seen = new Set<string>();
  for (let seed = 1; seed <= 60; seed++) { const steps = smash(beat.steps, pieces, 0.6, 2, dice(seed)); assert.equal(pieces[steps[0]!.piece].kind, 'kick'); for (const at of [4, 12, 20, 28]) if (steps[at] && pieces[steps[at]!.piece].kind === 'snare') snares++; seen.add(JSON.stringify(steps)); assert.ok(steps.filter(Boolean).length > 8); }
  assert.ok(snares > 200, String(snares)); assert.equal(seen.size, 60);
  assert.deepEqual(nudged(nudged(beat.steps, 1), -1), beat.steps); assert.equal(resized(beat.steps, 4).length, 64); assert.deepEqual(resized(beat.steps, 4).slice(32), beat.steps);
  assert.doesNotThrow(() => smash(Array(16).fill(null), [], 1, 1, dice(2)));
});
test('silence, one hit and noise are taken calmly', () => {
  const quiet: Recording = { left: new Float32Array(44100), right: new Float32Array(44100), rate: 44100, name: '' }; assert.deepEqual(findHits(quiet), []); assert.ok(open(quiet).pieces.length === 1);
  const one = { ...quiet, left: Float32Array.from({ length: 44100 }, (_, at) => (at > 20000 ? Math.exp(-(at - 20000) / 4000) * Math.sin(at / 9) : 0)) }; assert.equal(findHits(one).length, 1);
  const chance = dice(5), hiss = Float32Array.from({ length: 88200 }, () => chance() - 0.5); assert.ok(open({ left: hiss, right: hiss, rate: 44100, name: '' }).pieces.length < 30);
});
test('Discobot takes the beat as a project, with its samples', async () => {
  localService.setDefaults({ synthParams: DEFAULT_PARAMS, drumState: createDefaultDrumState(), effectsLoop: DEFAULT_EFFECTS_LOOP, drumFx: DEFAULT_DRUM_FX });
  for (const { recording } of demos) {
    const { pieces, beat } = open(recording); beat.steps = smash(beat.steps, pieces, 0.5, 2, dice(9)); beat.steps[2] = { piece: 0, back: true, rolls: 2, level: 0.5 };
    const { file, left } = await projectOf(recording, pieces, beat, 'A beat'), text = JSON.parse(JSON.stringify(file)), read = localService.readProjectFile(text);
    assert.ok(read.ok, JSON.stringify(read)); const drums = read.project.drumState as any, { samples, dropped } = await readEmbeddedSamples(text);
    assert.equal(dropped, 0); assert.equal(samples.length, Math.min(16, soundsIn(beat, pieces, recording.rate).length)); assert.equal(read.project.tempo, beat.tempo);
    const struck = beat.steps.flatMap((step, at) => (step ? [at] : [])), kept = struck.filter(at => Object.values(drums).some((track: any) => track.steps[at])); assert.equal(kept.length >= struck.length - left * 4, true); if (!left) assert.deepEqual(kept, struck);
    const turned = Object.values(drums).find((track: any) => track.steps[2]) as any; if (turned) { assert.equal(turned.stepRatchets[2], 2); assert.equal(turned.stepVelocities[2], 0.5); }
    for (const at of struck) assert.ok(Object.values(drums).filter((track: any) => track.steps[at]).length <= 1);
  }
});
