import type { Stereo } from './cut/render';
import { stampOf } from './clock';

// Plays the loop, and changes it under itself: a new version takes over at the same place in the bar.
export class Engine {
  context: AudioContext | null = null;
  playing = false;
  private out: GainNode | null = null;
  private source: { node: AudioBufferSourceNode; gain: GainNode } | null = null;
  private began = 0;
  private seconds = 1;

  wake(): AudioContext {
    if (!this.context) { this.context = new AudioContext({ latencyHint: 'interactive' }); this.out = this.context.createGain(); this.out.gain.value = 0.85; this.out.connect(this.context.destination); }
    if (this.context.state !== 'running') void this.context.resume();
    return this.context;
  }
  private bufferOf([left, right]: Stereo, rate: number) { const buffer = this.context!.createBuffer(2, Math.max(1, left.length), rate); buffer.copyToChannel(left as Float32Array<ArrayBuffer>, 0); buffer.copyToChannel(right as Float32Array<ArrayBuffer>, 1); return buffer; }

  // How far through the loop what is heard now is, from 0 to 1.
  get place(): number {
    if (!this.playing || !this.context) return 0;
    const stamp = stampOf(this.context), now = stamp ? stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000 : this.context.currentTime;
    return now < this.began ? 0 : ((now - this.began) / this.seconds) % 1;
  }
  play(loop: Stereo, rate: number): void {
    const context = this.wake(), was = this.source, at = context.currentTime + 0.02, seconds = loop[0].length / rate;
    const place = this.playing ? ((at - this.began) / this.seconds) % 1 : 0, node = context.createBufferSource(), gain = context.createGain();
    node.buffer = this.bufferOf(loop, rate); node.loop = true; node.connect(gain).connect(this.out!);
    if (was) { gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(1, at + 0.008); }
    node.start(at, Math.max(0, place) * seconds); this.began = at - Math.max(0, place) * seconds; this.seconds = seconds; this.source = { node, gain }; this.playing = true;
    if (was) this.fade(was, at);
  }
  private fade({ node, gain }: { node: AudioBufferSourceNode; gain: GainNode }, at: number) { gain.gain.setValueAtTime(1, at); gain.gain.linearRampToValueAtTime(0, at + 0.008); node.stop(at + 0.02); }
  stop(): void { if (this.source) this.fade(this.source, this.context!.currentTime + 0.005); this.source = null; this.playing = false; }
  // One sound by itself, for trying a piece. The last one tried makes way.
  private trying: AudioBufferSourceNode | null = null;
  hear(sound: Stereo, rate: number): void {
    const context = this.wake(), node = context.createBufferSource(); try { this.trying?.stop(); } catch { /* it had ended */ }
    node.buffer = this.bufferOf(sound, rate); node.connect(this.out!); node.start(); this.trying = node;
  }
}
