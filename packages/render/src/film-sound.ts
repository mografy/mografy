// The sound of a delivered film. Browsers let a page make sound only after the visitor asks for it, so it starts with
// the speaker button of the element. While it plays, its clock moves the picture.
let context: AudioContext | undefined;
/** Sound is allowed; called from the visitor's click. One context for the page's films. */
function unlock() {
  context ??= new AudioContext();
  if (context.state !== 'running') void context.resume().catch(() => {});
  return context;
}

export class FilmSound {
  private buffer: AudioBuffer | undefined;
  private source: AudioBufferSourceNode | undefined;
  private from = 0;
  private startedAt = 0;
  /** `file`: an MP3 or M4A as long as the film. */
  constructor(private file: () => Uint8Array<ArrayBuffer>) {}
  async load() {
    const context = unlock();
    this.buffer ??= await context.decodeAudioData(this.file().buffer);
    // Opening the device can take longer than reading the file.
    await context.resume();
  }
  /** The film time heard now; undefined while nothing sounds. */
  get time() { return this.source && context?.state === 'running' ? Math.max(this.from, this.from + context.currentTime - this.startedAt) : undefined; }
  get ready() { return !!this.buffer && context?.state === 'running'; }
  play(t: number) {
    this.stop();
    if (!this.ready) return;
    const source = context!.createBufferSource(), level = context!.createGain(), now = context!.currentTime;
    // A cut in the middle of a wave clicks.
    level.gain.setValueAtTime(0, now); level.gain.linearRampToValueAtTime(1, now + .008);
    source.buffer = this.buffer!; source.connect(level).connect(context!.destination);
    if (t < this.buffer!.duration) source.start(now, t);
    this.source = source; this.from = t; this.startedAt = now;
  }
  stop() { try { this.source?.stop(); } catch { /* past its end */ } this.source?.disconnect(); this.source = undefined; }
}
