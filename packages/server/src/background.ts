/**
 * Chromium work nobody is waiting for (the trial of a project opened unverified, a thumbnail the player did not send):
 * each starts some time after it was asked for, one at a time, and waits while `busy` says the project is doing
 * something a person asked for (an export, a review).
 */
export class BackgroundWork {
  private waiting = new Map<string, { at: number; run: () => Promise<unknown> }>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private closed = false;
  constructor(private busy: () => boolean, private retry = 2000) {}

  /** Run `run` after `delay` ms; a later call with the same name replaces one that has not started. */
  schedule(name: string, delay: number, run: () => Promise<unknown>) {
    if (this.closed) return;
    this.waiting.set(name, { at: Date.now() + delay, run });
    this.arm();
  }
  cancel(name: string) { this.waiting.delete(name); this.arm(); }

  private arm(least = 0) {
    clearTimeout(this.timer);
    if (this.closed || this.running || !this.waiting.size) return;
    const next = Math.min(...[...this.waiting.values()].map(w => w.at));
    this.timer = setTimeout(() => void this.step(), Math.max(least, next - Date.now()));
    this.timer.unref();
  }
  private async step() {
    if (this.busy()) return this.arm(this.retry);
    const due = [...this.waiting].filter(([, w]) => w.at <= Date.now()).sort((a, b) => a[1].at - b[1].at)[0];
    if (!due) return this.arm();
    this.waiting.delete(due[0]); this.running = true;
    try { await due[1].run(); } catch { /* background work reports its own failures */ }
    finally { this.running = false; this.arm(); }
  }
  close() { this.closed = true; clearTimeout(this.timer); this.waiting.clear(); }
}
