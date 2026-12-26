// Stereo 16-bit WAV: brought up to just under full scale unless `louder` is off, with silence taken off the end unless it must stay `whole`.
export function wavOf([left, right]: [Float32Array, Float32Array], rate = 44100, louder = true, whole = false): ArrayBuffer {
  let last = left.length - 1, peak = 0;
  for (let at = 0; at < left.length; at++) peak = Math.max(peak, Math.abs(left[at]), Math.abs(right[at]));
  if (!whole) while (last > rate / 10 && Math.max(Math.abs(left[last]), Math.abs(right[last])) < peak * 0.0008) last--;
  const frames = last + 1, gain = louder ? (peak > 0 ? 0.94 / peak : 0) : 1, fade = whole ? 1 : Math.min(frames, Math.round(rate * 0.01)), view = new DataView(new ArrayBuffer(44 + frames * 4)), text = (at: number, word: string) => [...word].forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + frames * 4, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, frames * 4, true);
  for (let at = 0; at < frames; at++) { const level = gain * Math.min(1, (frames - at) / fade) * 32767; view.setInt16(44 + at * 4, Math.max(-32768, Math.min(32767, left[at] * level)), true); view.setInt16(46 + at * 4, Math.max(-32768, Math.min(32767, right[at] * level)), true); }
  return view.buffer as ArrayBuffer;
}
