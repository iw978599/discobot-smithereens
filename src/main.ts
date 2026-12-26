import '@fontsource-variable/truculenta';
import '@fontsource-variable/rethink-sans';
import './style.css';
import { loadCymbals } from '@app/services/builtInWaves';
import { createZip } from '@app/utils/zip';
import { DEMOS, playDemo } from './cut/demos';
import { findHits, findPulse, piecesOf, type Kind, type Piece, type Pulse, type Recording } from './cut/listen';
import { BARS, asPlayed, dice, newBeat, nudged, resized, smash, type Beat, type Step } from './cut/beat';
import { pieceSound, render, struckIn, type Stereo } from './cut/render';
import { download, fileName, h } from './dom';
import { Engine } from './engine';
import { keep, kept } from './kept';
import { projectOf } from './project';
import { wavOf } from './wav';

const KEY = 'discobot_smithereens_v1', LONGEST = 60, NAMES: Record<Kind, string> = { kick: 'kick', snare: 'snare', hat: 'hat' }, INK: Record<Kind, string> = { kick: '#1f3f9d', snare: '#9b2a3a', hat: '#1b7a69' };
const engine = new Engine();

// ---- what is open
interface Saved { from: string; pulse: Pulse; cracks: number[]; beat: Beat; wild: number }
let recording: Recording | null = null, from = '', pulse: Pulse = { tempo: 100, start: 0, bars: 2 }, cracks: number[] = [], pieces: Piece[] = [], beat = newBeat(100), wild = 0.45, chosen = -1, crack = -1, loop: Stereo | null = null, seed = Date.now() % 100000;
const past: string[] = [], every = () => 15 * recording!.rate / pulse.tempo, endOf = () => Math.round(pulse.start + pulse.bars * 16 * every());
const saved = (): Saved => ({ from, pulse, cracks, beat, wild });
const remember = () => { const now = JSON.stringify(saved()); if (past.at(-1) !== now) past.push(now); if (past.length > 100) past.shift(); };
let storing = 0;
const store = () => { clearTimeout(storing); storing = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(saved())); } catch { /* not kept */ } }, 250); };

const named = (index: number) => { const { kind } = pieces[index], count = pieces.slice(0, index + 1).filter(piece => piece.kind === kind).length; return `${NAMES[kind]} ${count}`; };
const say = (words: string) => { note.textContent = words; };
const recut = () => { pieces = piecesOf(recording!, cracks, pulse.start, endOf()); };
const played = () => asPlayed(pieces, pulse.start, every(), pulse.bars);

// Everything that changes goes through here, so what is seen, heard and kept are always the same beat.
let waiting = 0;
function changed() { store(); if (!waiting) waiting = requestAnimationFrame(() => { waiting = 0; draw(); }); }
function draw() {
  if (!recording) return;
  loop = render(recording, pieces, beat); if (engine.playing) engine.play(loop, recording.rate);
  drawRecording(); drawBeat(); drawStep(); drawKnobs();
}
const act = (change: () => void) => { if (!recording) return; remember(); change(); changed(); };

function opened(next: Recording, source: string, was?: Saved) {
  recording = next; from = source; chosen = crack = -1; past.length = 0;
  if (was) ({ pulse, cracks, beat, wild } = was);
  else {
    const hits = findHits(next); pulse = findPulse(hits, next.left.length, next.rate); cracks = hits.map(hit => hit.at);
    recut(); beat = { ...newBeat(pulse.tempo), steps: played() };
  }
  recut(); document.documentElement.dataset.open = source; title.textContent = next.name; changed();
  say(pieces.length < 2 ? 'No separate hits were found in this one. Put cracks in it yourself with Add a Crack.' : `${pieces.length} pieces, going at ${pulse.tempo}. This is the beat as it was played: press Smash.`);
}

async function openDemo(id: string, was?: Saved) {
  const demo = DEMOS.find(item => item.id === id) ?? DEMOS[0]; say('Fetching the drums.');
  const recordings = await loadCymbals(demo.kit); opened(playDemo(demo, recordings), demo.id, was);
}
async function openData(data: ArrayBuffer, name: string, was?: Saved) {
  const bytes = data.slice(0); let sound: AudioBuffer;
  try { sound = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(data); } catch { say('That file could not be read as sound. Try a WAV or an MP3.'); return; }
  const length = Math.min(sound.length, LONGEST * sound.sampleRate); if (length < 4410) { say('That is too short to break.'); return; }
  const left = sound.getChannelData(0).slice(0, length), right = sound.numberOfChannels > 1 ? sound.getChannelData(1).slice(0, length) : left;
  opened({ left, right, rate: sound.sampleRate, name }, 'own', was); if (!was) void keep(name, bytes);
}
async function choose(file: File | undefined | null) { if (!file) return; if (file.size > 80e6) { say('That file is very large. Cut out the part with the drums first.'); return; } say('Listening to it.'); await openData(await file.arrayBuffer(), file.name.replace(/\.[^.]+$/, '')); }

// ---- the recording, with its cracks
const ratio = () => Math.min(2, devicePixelRatio || 1);
const sized = (canvas: HTMLCanvasElement) => { const { clientWidth: width, clientHeight: height } = canvas, by = ratio(); if (canvas.width !== Math.round(width * by) || canvas.height !== Math.round(height * by)) { canvas.width = Math.round(width * by); canvas.height = Math.round(height * by); } const pen = canvas.getContext('2d')!; pen.setTransform(by, 0, 0, by, 0, 0); pen.clearRect(0, 0, width, height); return { pen, width, height }; };
// The edge between two pieces, never quite straight, and always the same for the same crack.
const jag = (pen: CanvasRenderingContext2D, x: number, top: number, bottom: number, key: number, much: number, down = true) => { const chance = dice(key + 7), points = [0, 0.18, 0.37, 0.55, 0.8, 1].map((part, index) => [x + (index % 5 === 0 ? chance() - 0.5 : (chance() - 0.5) * 2) * much, top + (bottom - top) * part]); for (const [a, b] of down ? points : points.reverse()) pen.lineTo(a, b); };
function wave(pen: CanvasRenderingContext2D, sound: Float32Array, start: number, frames: number, x: number, width: number, middle: number, tall: number, back = false) {
  const columns = Math.max(1, Math.floor(width)); pen.beginPath();
  for (let column = 0; column < columns; column++) {
    const at = back ? columns - 1 - column : column, a = Math.floor(start + at / columns * frames), b = Math.max(a + 1, Math.floor(start + (at + 1) / columns * frames)), skip = Math.max(1, Math.floor((b - a) / 40)); let low = 0, high = 0;
    for (let look = a; look < b; look += skip) { const value = sound[look] ?? 0; if (value < low) low = value; if (value > high) high = value; }
    pen.rect(x + column, middle - high * tall - 0.5, 1, (high - low) * tall + 1);
  }
  pen.fill();
}
const plate = h('canvas', { class: 'plate', 'aria-hidden': 'true' }), shards = h('div', { class: 'shards', role: 'group', 'aria-label': 'Pieces of the recording' }), edges = h('div', { class: 'edges' });
const span = () => { const start = pulse.start, length = endOf() - start, spare = length * 0.02; return { left: start - spare, whole: length + spare * 2 }; };
function drawRecording() {
  const { pen, width, height } = sized(plate), { left, whole } = span(), xOf = (at: number) => (at - left) / whole * width, sound = recording!.left;
  pieces.forEach((piece, index) => {
    const a = xOf(piece.start), b = xOf(piece.end), much = Math.min(4, (b - a) / 6);
    pen.save(); pen.beginPath(); pen.moveTo(a, 0); jag(pen, a, 0, height, piece.start, much); jag(pen, b, 0, height, piece.end, much, false); pen.closePath(); pen.clip();
    pen.fillStyle = '#fbfaf5'; pen.fillRect(a - 6, 0, b - a + 12, height); pen.fillStyle = INK[piece.kind]; wave(pen, sound, piece.start, piece.end - piece.start, a, b - a, height / 2, height * 0.44); pen.restore();
    pen.beginPath(); jag(pen, a, 0, height, piece.start, much); pen.strokeStyle = index === crack ? '#16233f' : '#dfa11c'; pen.lineWidth = index === crack ? 4 : 2.5; pen.stroke();
  });
  // The buttons are kept and only told their new places, so one that is being used stays in use.
  if (shards.children.length !== pieces.length) {
    shards.replaceChildren(...pieces.map((_, index) => h('button', { onClick: () => pressPiece(index) }, String(index + 1))));
    edges.replaceChildren(...pieces.map((_, index) => h('button', { class: 'edge', role: 'slider', 'aria-label': index ? `Crack before piece ${index + 1}` : 'Start of the loop', 'aria-valuemin': 0, 'data-edge': index })));
  }
  pieces.forEach((piece, index) => {
    const shard = shards.children[index] as HTMLElement, edge = edges.children[index] as HTMLElement, a = xOf(piece.start) / width * 100, seconds = piece.start / recording!.rate;
    shard.style.left = edge.style.left = `${a}%`; shard.style.width = `${xOf(piece.end) / width * 100 - a}%`; shard.title = named(index); shard.setAttribute('aria-label', `Piece ${index + 1}, ${named(index)}`); shard.classList.toggle('here', chosen >= 0 && beat.steps[chosen]?.piece === index);
    edge.setAttribute('aria-valuenow', String(Math.round(seconds * 1000))); edge.setAttribute('aria-valuetext', `${seconds.toFixed(3)} seconds`); edge.setAttribute('aria-valuemax', String(Math.round(recording!.left.length / recording!.rate * 1000)));
  });
  mend.disabled = crack < 1; undo.disabled = !past.length;
}
// It stops a little short of where it would be too close to its neighbour to count.
// Moving a crack moves only that one; moving the first moves where the loop begins, and the rest stay in the recording.
function moveCrack(index: number, to: number) {
  const { rate } = recording!, gap = Math.ceil(0.021 * rate), before = index ? pieces[index - 1].start + gap : 0, after = pieces[index].end - gap, at = Math.round(Math.max(before, Math.min(after, to))), was = pieces[index].start;
  if (index) cracks = cracks.map(one => (one === was ? at : one)); else pulse = { ...pulse, start: at };
  const kinds = pieces.map(piece => piece.kind); recut(); if (pieces.length === kinds.length) pieces.forEach((piece, place) => { if (place !== index && place !== index - 1) piece.kind = kinds[place]; });
}
edges.addEventListener('pointerdown', event => {
  const edge = (event.target as HTMLElement).closest<HTMLElement>('[data-edge]'); if (!edge || !recording) return; event.preventDefault(); edge.focus({ preventScroll: true });
  const index = Number(edge.dataset.edge), box = plate.getBoundingClientRect(), { whole } = span(), first = event.clientX, was = pieces[index].start; let moved = false; crack = index;
  const move = (now: PointerEvent) => { if (!moved && Math.abs(now.clientX - first) < 3) return; if (!moved) { remember(); moved = true; } moveCrack(index, was + (now.clientX - first) / box.width * whole); changed(); };
  const done = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', done); removeEventListener('pointercancel', done); changed(); if (!moved && index) say('Drag this crack or use the arrow keys, or take it away with Mend.'); };
  addEventListener('pointermove', move); addEventListener('pointerup', done); addEventListener('pointercancel', done);
});
edges.addEventListener('focusin', event => { const index = Number((event.target as HTMLElement).dataset.edge); if (crack !== index) { crack = index; mend.disabled = crack < 1; } });
edges.addEventListener('keydown', event => {
  const index = Number((event.target as HTMLElement).dataset.edge), by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0; if (Number.isNaN(index)) return;
  if (by) { event.preventDefault(); act(() => moveCrack(index, pieces[index].start + by * (event.shiftKey ? 0.02 : 0.002) * recording!.rate)); }
  if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); mendCrack(); }
});
// The steps name pieces by number, so when a crack is made or mended they are renumbered.
const renumber = (to: (piece: number) => number) => { beat.steps = beat.steps.map(step => (step ? { ...step, piece: Math.min(pieces.length - 1, to(step.piece)) } : null)); };
function mendCrack() { if (crack < 1) return; const gone = crack; act(() => { cracks = cracks.filter(at => at !== pieces[gone].start); recut(); renumber(piece => (piece >= gone ? piece - 1 : piece)); crack = -1; }); say('Mended.'); }
let adding = false;
function crackAt(at: number) { const index = pieces.findIndex(piece => at > piece.start + 0.02 * recording!.rate && at < piece.end - 0.02 * recording!.rate); adding = false; if (index < 0) { say('That is too close to another crack.'); changed(); return; } act(() => { cracks = [...cracks, Math.round(at)].sort((a, b) => a - b); recut(); renumber(piece => (piece > index ? piece + 1 : piece)); crack = index + 1; }); say('Cracked. Drag the crack to move it.'); }

shards.addEventListener('click', event => { if (!adding || !recording) return; event.stopPropagation(); const box = plate.getBoundingClientRect(), { left, whole } = span(); if (event.detail === 0) { const index = [...shards.children].indexOf((event.target as HTMLElement).closest('button')!); crackAt((pieces[index].start + pieces[index].end) / 2); } else crackAt(left + (event.clientX - box.left) / box.width * whole); }, true);
function pressPiece(index: number) {
  const piece = pieces[index];
  if (chosen >= 0) { act(() => { const was = beat.steps[chosen]; beat.steps[chosen] = { ...(was ?? {}), piece: index, late: was?.piece === index ? was.late : undefined }; }); if (engine.playing) return; }
  engine.hear(pieceSound(recording!, piece, { piece: index }, piece.end - piece.start, false), recording!.rate);
}

// ---- the new beat
const rows = h('div', { class: 'rows', role: 'group', 'aria-label': 'The new beat' });
function drawBeat() {
  const bars = beat.steps.length / 16, struck = struckIn(beat, recording!.rate), each = 15 * recording!.rate / beat.tempo;
  if (rows.children.length !== bars) rows.replaceChildren(...Array.from({ length: bars }, (_, bar) => h('div', { class: 'row' }, h('canvas', { 'aria-hidden': 'true' }), h('div', { class: 'steps' }, ...Array.from({ length: 16 }, (_, place) => h('button', { 'data-step': bar * 16 + place, onClick: () => pressStep(bar * 16 + place) }))), h('i', { class: 'head' }))));
  beat.steps.forEach((hit, step) => { const button = rows.querySelector<HTMLElement>(`[data-step="${step}"]`)!; button.className = `${step === chosen ? 'chosen ' : ''}${hit ? 'full' : ''}${step % 4 === 0 ? ' beat' : ''}`; button.setAttribute('aria-pressed', String(step === chosen)); button.setAttribute('aria-label', `Step ${step + 1}, ${hit ? `${named(hit.piece)}${hit.back ? ', backwards' : ''}${hit.rolls ? `, ${hit.rolls} times` : ''}${hit.pitch ? `, ${hit.pitch > 0 ? 'up' : 'down'} ${Math.abs(hit.pitch)}` : ''}` : 'empty'}`); });
  [...rows.children].forEach((row, bar) => {
    const { pen, width, height } = sized(row.querySelector('canvas')!), cell = width / 16; pen.font = "600 12px 'Rethink Sans Variable', sans-serif";
    struck.forEach((one, index) => {
      const { hit, at, step } = one, piece = pieces[hit.piece]; if (!piece || one.until <= at) return;
      const natural = (piece.end - piece.start) / 2 ** ((hit.pitch ?? 0) / 12), long = Math.min(one.until - at, beat.fill ? one.until - at : natural), x0 = at / each * cell - bar * width, x1 = x0 + long / each * cell; if (x1 < 0 || x0 > width) return;
      const much = Math.min(4, (x1 - x0) / 6), key = step * 31 + index, faint = 0.45 + 0.55 * Math.min(1, one.level);
      pen.save(); pen.beginPath(); pen.moveTo(x0 + 1, 3); jag(pen, x0 + 1, 3, height - 3, key, much); jag(pen, x1 - 1, 3, height - 3, key + 1000, much, false); pen.closePath(); pen.globalAlpha = faint; pen.fillStyle = INK[piece.kind]; pen.fill(); pen.clip();
      const shown = Math.min(long, natural) * 2 ** ((hit.pitch ?? 0) / 12), wide = (x1 - x0) * Math.min(1, natural / long); pen.globalAlpha = 1; pen.fillStyle = 'rgba(251,250,245,.9)'; wave(pen, recording!.left, piece.start, shown, x0, wide, height / 2 + 5, height * 0.34 * Math.min(1, one.level), hit.back);
      if ((!index || struck[index - 1].step !== step) && x1 - x0 > 15) { const words = `${hit.piece + 1}${hit.back ? ' ◂' : ''}`; pen.fillText(words, x0 + 6, 16); }
      pen.restore();
    });
  });
}
function pressStep(step: number) { if (!recording) return; chosen = chosen === step ? -1 : step; changed(); const hit = beat.steps[step]; if (chosen >= 0 && hit && !engine.playing) { const piece = pieces[hit.piece]; engine.hear(pieceSound(recording, piece, hit, piece.end - piece.start, false), recording.rate); } }
rows.addEventListener('keydown', event => {
  const step = Number((event.target as HTMLElement).dataset.step); if (Number.isNaN(step)) return;
  const to = { ArrowRight: step + 1, ArrowLeft: step - 1, ArrowDown: step + 16, ArrowUp: step - 16 }[event.key];
  if (to !== undefined) { event.preventDefault(); rows.querySelector<HTMLElement>(`[data-step="${(to + beat.steps.length) % beat.steps.length}"]`)?.focus(); }
  if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); act(() => { beat.steps[step] = null; }); }
});

// ---- controls
type Slide = { row: HTMLElement; show: (value: number) => void };
function slide(name: string, min: number, max: number, step: number, words: (value: number) => string, set: (value: number) => void): Slide {
  let holding = false; const id = name.toLowerCase().replace(/\W+/g, '-'), out = h('output', { for: id }), input = h('input', { id, type: 'range', min, max, step, onInput: () => { if (!holding) { remember(); holding = true; } const value = Number(input.value); out.textContent = words(value); set(value); changed(); }, onChange: () => { holding = false; } });
  return { row: h('div', { class: 'slide' }, h('label', { for: id }, name), input, out), show: value => { input.value = String(value); out.textContent = words(value); } };
}
const percent = (value: number) => `${Math.round(value * 100)}%`, change = (part: Partial<Step>) => { const hit = beat.steps[chosen]; if (hit) beat.steps[chosen] = { ...hit, ...part }; };
const pitch = slide('Pitch', -12, 12, 1, value => (value ? `${value > 0 ? 'up' : 'down'} ${Math.abs(value)}` : 'as it is'), value => change({ pitch: value || undefined })), loud = slide('Loudness', 0.1, 1, 0.05, percent, value => change({ level: value >= 1 ? undefined : value }));
const back = h('button', { onClick: () => act(() => change({ back: beat.steps[chosen]?.back ? undefined : true })) }, 'Backwards'), rolls = h('div', { class: 'choice', role: 'group', 'aria-label': 'Times it is struck' }, ...[1, 2, 3, 4].map(count => h('button', { 'data-rolls': count, onClick: () => act(() => change({ rolls: count > 1 ? count : undefined })) }, count === 1 ? 'Once' : `${count}×`))), off = h('button', { onClick: () => act(() => { beat.steps[chosen] = null; }) }, 'Take It Out');
const stepWords = h('p', { class: 'hint' }), stepTools = h('div', { class: 'tools' }, back, rolls, pitch.row, loud.row, off), stepBox = h('div', { class: 'step-box' }, stepWords, stepTools);
function drawStep() {
  const hit = chosen >= 0 ? beat.steps[chosen] : null; stepTools.hidden = !hit;
  stepWords.textContent = chosen < 0 ? 'Press a step to change it.' : hit ? `Step ${chosen + 1} is ${named(hit.piece)}. Press any piece of the recording to put that here instead.` : `Step ${chosen + 1} is empty. Press a piece of the recording to put it here.`;
  if (!hit) return;
  back.setAttribute('aria-pressed', String(Boolean(hit.back))); pitch.show(hit.pitch ?? 0); loud.show(hit.level ?? 1); for (const button of rolls.children) button.setAttribute('aria-pressed', String(Number((button as HTMLElement).dataset.rolls) === (hit.rolls ?? 1)));
}
const tempo = slide('Tempo', 60, 200, 0.5, value => String(Math.round(value * 10) / 10), value => { beat.tempo = value; }), wildness = slide('Wildness', 0.05, 1, 0.05, percent, value => { wild = value; }), feel = slide('Played feel', 0, 1, 0.05, percent, value => { beat.feel = value; }), swing = slide('Swing', 0, 1, 0.05, percent, value => { beat.swing = value; }), crunch = slide('Crunch', 0, 1, 0.05, percent, value => { beat.crunch = value; }), squash = slide('Squash', 0, 1, 0.05, percent, value => { beat.squash = value; });
const ring = h('button', { onClick: () => act(() => { beat.ring = !beat.ring; }) }, 'Let Pieces Ring'), fill = h('button', { onClick: () => act(() => { beat.fill = !beat.fill; }) }, 'Fill the Gaps');
const lengths = h('div', { class: 'choice', role: 'group', 'aria-label': 'Length of the new beat' }, ...BARS.map(bars => h('button', { 'data-bars': bars, onClick: () => act(() => { beat.steps = resized(beat.steps, bars); chosen = -1; }) }, bars === 1 ? '1 bar' : `${bars} bars`)));
const taken = h('div', { class: 'choice', role: 'group', 'aria-label': 'Bars taken from the recording' }, ...BARS.map(bars => h('button', { 'data-bars': bars, onClick: () => retake({ ...pulse, bars }) }, bars === 1 ? '1 bar' : `${bars} bars`)));
// A different stretch of the recording, or a different idea of its speed, is a new set of pieces.
function retake(next: Pulse) { act(() => { pulse = next; recut(); beat = { ...beat, tempo: Math.max(60, Math.min(200, next.tempo)), steps: played() }; chosen = crack = -1; }); say(`${pieces.length} pieces, going at ${pulse.tempo}.`); }
const speed = h('input', { type: 'number', min: 40, max: 240, step: 0.1, 'aria-label': 'Tempo of the recording', onChange: () => { const value = Number(speed.value); if (value >= 40 && value <= 240) retake({ ...pulse, tempo: value }); else changed(); } });
const mend = h('button', { onClick: mendCrack }, 'Mend'), add = h('button', { onClick: () => { adding = !adding; say(adding ? 'Press the recording where you want it to crack.' : ''); changed(); } }, 'Add a Crack');
function drawKnobs() {
  tempo.show(beat.tempo); wildness.show(wild); feel.show(beat.feel); swing.show(beat.swing); crunch.show(beat.crunch); squash.show(beat.squash); ring.setAttribute('aria-pressed', String(beat.ring)); fill.setAttribute('aria-pressed', String(beat.fill)); add.setAttribute('aria-pressed', String(adding)); if (document.activeElement !== speed) speed.value = String(pulse.tempo);
  for (const button of lengths.children) button.setAttribute('aria-pressed', String(Number((button as HTMLElement).dataset.bars) * 16 === beat.steps.length));
  for (const button of taken.children) { const bars = Number((button as HTMLElement).dataset.bars); button.setAttribute('aria-pressed', String(bars === pulse.bars)); (button as HTMLButtonElement).disabled = bars > 1 && pulse.start + (bars * 16 - 2) * every() > recording!.left.length; }
  for (const button of sources.querySelectorAll<HTMLElement>('[data-demo]')) button.setAttribute('aria-pressed', String(button.dataset.demo === from));
}

const play = h('button', { class: 'play', onClick: () => toggle() }, 'Play');
function toggle() { if (!recording || !loop) return; if (engine.playing) engine.stop(); else engine.play(loop, recording.rate); play.textContent = engine.playing ? 'Stop' : 'Play'; play.setAttribute('aria-pressed', String(engine.playing)); if (engine.playing) requestAnimationFrame(run); }
const doSmash = () => { act(() => { beat.steps = smash(resized(played(), Math.max(pulse.bars, beat.steps.length / 16)), pieces, wild, beat.steps.length / 16, dice(seed = (seed * 48271 + 11) % 2147483647)); chosen = -1; }); say('Not that one? Press Smash again, or Undo to go back.'); smashButton.classList.remove('hit'); void smashButton.offsetWidth; smashButton.classList.add('hit'); if (!engine.playing) toggle(); };
const smashButton = h('button', { class: 'smash', onClick: doSmash }, 'Smash');
const undo = h('button', { onClick: () => { const was = past.pop(); if (!was) return; ({ pulse, cracks, beat, wild } = JSON.parse(was) as Saved); recut(); if (chosen >= beat.steps.length) chosen = -1; crack = -1; changed(); } }, 'Undo');
function run() { const place = engine.place * beat.steps.length / 16; [...rows.children].forEach((row, bar) => { const head = row.querySelector<HTMLElement>('.head')!, here = engine.playing && Math.floor(place) === bar; head.style.opacity = here ? '1' : '0'; if (here) head.style.left = `${(place - bar) * 100}%`; }); if (engine.playing) requestAnimationFrame(run); }

// ---- where a recording comes from, and where the beat goes
const file = h('input', { type: 'file', accept: 'audio/*,.wav,.mp3,.flac,.ogg,.m4a', id: 'file', class: 'away', onChange: () => { void choose(file.files?.[0]); file.value = ''; } });
let recorder: MediaRecorder | null = null;
const record = h('button', { onClick: async () => {
  if (recorder) { recorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }), parts: Blob[] = [], mine = recorder = new MediaRecorder(stream); if (engine.playing) toggle();
    mine.ondataavailable = event => parts.push(event.data); mine.onstop = () => { recorder = null; record.textContent = 'Record Something'; for (const track of stream.getTracks()) track.stop(); void new Blob(parts).arrayBuffer().then(data => openData(data, 'My recording')); };
    mine.start(); record.textContent = 'Stop Recording'; say('Drum on the table, beatbox, anything with hits in it. Then stop.'); setTimeout(() => { if (recorder === mine) mine.stop(); }, 30000);
  } catch { recorder = null; say('This browser was not allowed to listen.'); }
} }, 'Record Something');
const sources = h('div', { class: 'sources', role: 'group', 'aria-label': 'What to break' }, ...DEMOS.map(demo => h('button', { 'data-demo': demo.id, onClick: () => { void openDemo(demo.id).catch(() => say('The drums could not be fetched. Try again in a moment.')); } }, demo.name)), h('label', { for: 'file', class: 'button' }, 'Your Own File'), file, record);
const title = h('h2'), note = h('p', { class: 'note', role: 'status' });
const saveBeat = () => { if (loop && recording) download(new Blob([wavOf(loop, recording.rate, true, true)], { type: 'audio/wav' }), `${fileName(recording.name)} smashed ${Math.round(beat.tempo)}.wav`); };
const savePieces = () => { if (!recording) return; const entries = pieces.map((piece, index) => ({ name: `${String(index + 1).padStart(2, '0')} ${named(index)}.wav`, data: new Uint8Array(wavOf(pieceSound(recording!, piece, { piece: index }, piece.end - piece.start, false), recording!.rate, false)) })); download(new Blob([createZip(entries) as BlobPart], { type: 'application/zip' }), `${fileName(recording.name)} pieces.zip`); };
const saveProject = async () => { if (!recording) return; const { file, left } = await projectOf(recording, pieces, beat, `${recording.name} smashed`); download(new Blob([JSON.stringify(file)], { type: 'application/json' }), `${fileName(recording.name)} smashed.json`); say(`In Discobot, open the Project menu, then Import, and choose this file.${left ? ` Discobot has sixteen drum rows, so the ${left} least used sounds are left out.` : ''}`); };

document.getElementById('app')!.append(
  h('header', {}, h('h1', {}, 'Smithereens'), h('p', {}, 'Break a drum recording into pieces and put them back together as a new beat.')), sources,
  h('main', {},
    h('section', { class: 'recording', 'aria-label': 'The recording' }, h('div', { class: 'head-row' }, title, taken, h('label', { class: 'speed' }, 'Goes at', speed), add, mend), h('div', { class: 'plate-box' }, plate, shards, edges)),
    h('div', { class: 'bar' }, play, smashButton, wildness.row, undo, h('button', { onClick: () => act(() => { beat.steps = played(); chosen = -1; }) }, 'As It Was Played')), note,
    h('section', { class: 'beat', 'aria-label': 'The beat' }, h('div', { class: 'head-row' }, h('h2', {}, 'New beat'), lengths, h('button', { onClick: () => act(() => { beat.steps = nudged(beat.steps, -1); }) }, 'Earlier'), h('button', { onClick: () => act(() => { beat.steps = nudged(beat.steps, 1); }) }, 'Later'), h('button', { onClick: () => act(() => { beat.steps = beat.steps.map(() => null); }) }, 'Clear')), rows, stepBox),
    h('section', { class: 'knobs', 'aria-label': 'Sound' }, tempo.row, swing.row, feel.row, crunch.row, squash.row, h('div', { class: 'pair' }, ring, fill)),
    h('section', { class: 'out', 'aria-label': 'Take it away' }, h('button', { onClick: saveBeat }, 'Save the Beat'), h('button', { onClick: savePieces }, 'Save the Pieces'), h('button', { onClick: () => void saveProject() }, 'Save as a Discobot Project'))),
  h('footer', {}, 'Nothing you open or record leaves this device. One of the things around ', h('a', { href: 'https://iw978599.github.io/discobot/' }, 'Discobot'), '. ', h('a', { href: 'https://github.com/iw978599/discobot-smithereens' }, 'Source')));
addEventListener('dragover', event => { event.preventDefault(); document.documentElement.classList.add('over'); }); addEventListener('dragleave', event => { if (!event.relatedTarget) document.documentElement.classList.remove('over'); });
addEventListener('drop', event => { event.preventDefault(); document.documentElement.classList.remove('over'); void choose(event.dataTransfer?.files[0]); });
addEventListener('keydown', event => { const inside = event.target as HTMLElement; if (event.key === ' ' && !/^(INPUT|BUTTON|SELECT|A)$/.test(inside.tagName)) { event.preventDefault(); toggle(); } if (event.key === 'z' && (event.ctrlKey || event.metaKey) && inside.tagName !== 'INPUT') { event.preventDefault(); undo.click(); } });
addEventListener('resize', () => { if (recording) { drawRecording(); drawBeat(); } });
void document.fonts.ready.then(() => { if (recording) drawBeat(); });

function readSaved(): Saved | undefined {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null, number = (value: unknown, low: number, high: number) => typeof value === 'number' && value >= low && value <= high;
    if (!was || typeof was.from !== 'string' || !number(was.pulse?.tempo, 40, 240) || !number(was.pulse.start, 0, 1e8) || !BARS.includes(was.pulse.bars) || !Array.isArray(was.cracks) || !was.cracks.every(at => number(at, 0, 1e8)) || !BARS.includes(was.beat?.steps?.length / 16) || !number(was.beat.tempo, 60, 200) || !number(was.wild, 0, 1)) return undefined;
    return { ...was, beat: { ...newBeat(was.beat.tempo), ...was.beat, steps: was.beat.steps.map(step => (step && Number.isInteger(step.piece) && step.piece >= 0 ? step : null)) } };
  } catch { return undefined; }
}
const begin = async () => { const was = readSaved(); if (was?.from === 'own') { const mine = await kept(); if (mine) { await openData(mine.data, mine.name, was); if (recording) return; } } await openDemo(was && was.from !== 'own' ? was.from : DEMOS[0].id, was && was.from !== 'own' ? was : undefined); };
void begin().catch(() => say('The drums could not be fetched. Open a file of your own, or try again in a moment.')).finally(() => { document.documentElement.dataset.ready = 'true'; });
