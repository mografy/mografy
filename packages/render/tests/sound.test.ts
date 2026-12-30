import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ffmpegPath, runFfmpeg } from '../src/ffmpeg.js';
import { timelineSound } from '../src/timeline-video.js';

test('a sound with one channel is as loud in the film as in the player; two channels stay as they are', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mografy-mono-')), peak = async (file: string) => Number(/max_volume: (-?[\d.]+) dB/.exec(await new Promise<string>(done => execFile(ffmpegPath(), ['-i', file, '-af', 'volumedetect', '-f', 'null', '-'], (_e, _o, err) => done(err))))![1]);
  for (const channels of [1, 2]) {
    await runFfmpeg(['-f', 'lavfi', '-i', 'sine=440:duration=1', '-ac', String(channels), '-y', join(dir, 'tone.wav')]);
    const mixed = await timelineSound(dir, [{ file: 'tone.wav', from: 0, to: 1, start: .5, volume: 1 }], dir, 2);
    assert.ok(Math.abs(await peak(mixed!) - await peak(join(dir, 'tone.wav'))) < .2, `${channels} channels`);
  }
});
