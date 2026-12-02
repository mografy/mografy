import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMotion, writeMotion } from '../src/model/format.ts';
import { autoGlow } from '../src/model/look.ts';
import { motionClip, motionDuration } from '../src/scene.ts';

const file = {
  version: 1, name: 'Card', scene: 'motion',
  render: { fps: 60 },
  motion: { v: 1, mode: 'keyframes', canvas: { width: 1080, height: 1920, background: '#f4f1ea' }, timeline: { duration: 2, fps: 60, loop: 'pingpong' }, layers: [] },
};

test('a .mografy file is mografy.json: it reads and writes back to the same shape', () => {
  const doc = readMotion(file);
  assert.equal(doc.name, 'Card');
  const out = writeMotion(doc) as unknown as typeof file & { render: { glow?: number } };
  assert.equal(out.scene, undefined); // a .mografy file is drawn as a motion film without naming a scene
  assert.ok(out.motion);
  assert.equal(out.motion.timeline.duration, 2);
  assert.deepEqual(readMotion(out).timeline, doc.timeline);
});

test('glow defaults to none on light backgrounds and a soft glow on dark ones', () => {
  assert.equal(autoGlow('#f4f1ea'), 0);
  assert.ok(autoGlow('#101214') > 0);
  const out = writeMotion(readMotion(file)) as unknown as { render: { glow?: number } };
  assert.equal(out.render.glow, 0);
});

test('a clip plays its document for its own length, twice over when it ping-pongs', () => {
  const doc = readMotion(file);
  assert.equal(motionDuration(doc), 4);
  const clip = motionClip(file, { start: 1, x: .5, y: 0, w: .5, h: .5 });
  assert.equal(clip.length, 4);
});
