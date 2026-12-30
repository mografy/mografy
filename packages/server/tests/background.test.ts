import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { BackgroundWork } from '../src/background.js';

const gate = () => { let open!: () => void; const wait = new Promise<void>(done => { open = done; }); return { wait, open }; };

// The timers of background work never keep a program running; the test has to stay up until they fire.
const awake = setInterval(() => {}, 1000);
after(() => clearInterval(awake));

test('background work runs one at a time, in the order it falls due, and a failure does not stop the next', async () => {
  const log: string[] = [], first = gate(), done = gate(), work = new BackgroundWork(() => false);
  work.schedule('late', 20, async () => { log.push('late'); done.open(); });
  work.schedule('early', 0, async () => { log.push('early'); await first.wait; log.push('early end'); throw new Error('reported elsewhere'); });
  const held = setTimeout(() => first.open(), 60);
  await done.wait; clearTimeout(held); work.close();
  assert.deepEqual(log, ['early', 'early end', 'late']);
});

test('background work waits while the project is busy, is replaced by name, and can be cancelled', async () => {
  const log: string[] = [], done = gate(); let busy = true;
  const work = new BackgroundWork(() => busy, 5);
  work.schedule('trial', 0, async () => { log.push('old'); });
  work.schedule('trial', 0, async () => { log.push(busy ? 'too soon' : 'new'); });
  work.schedule('thumbnail', 0, async () => { log.push('cancelled'); });
  work.schedule('last', 40, async () => { done.open(); });
  work.cancel('thumbnail');
  const free = setTimeout(() => { busy = false; }, 25);
  await done.wait; clearTimeout(free); work.close();
  assert.deepEqual(log, ['new']);
});
