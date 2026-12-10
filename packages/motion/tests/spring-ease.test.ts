import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APPLE_SPRINGS, easeFn, isPhysicalSpring, overshootOf, upgradeSprings } from '../src/model/ease.ts';
import { sampleTimeline } from '../src/model/timeline.ts';
import { blankDoc, layer } from '../src/model/doc.ts';
import type { Ease } from '../src/model/types.ts';

test('an adjustable spring is a spring, not a straight line', () => {
  const smooth = easeFn({ spring: { bounce: 0 } }), bouncy = easeFn({ spring: { bounce: 0.3 } });
  assert.equal(smooth(0), 0); assert.equal(smooth(1), 1);
  // Linear would be 0.25 at a quarter of the way; a spring is far ahead by then.
  assert.ok(smooth(0.25) > 0.5, `smooth at 0.25 is ${smooth(0.25)}`);
  // Bounce 0.3 swings past the target (SwiftUI .bouncy), bounce 0 never does.
  let peak = 0, peak0 = 0;
  for (let p = 0; p <= 1; p += 0.01) { peak = Math.max(peak, bouncy(p)); peak0 = Math.max(peak0, smooth(p)); }
  assert.ok(peak > 1.03, `bouncy peaks at ${peak}`); assert.ok(peak0 <= 1 + 1e-9);
  assert.ok(Math.abs(peak - 1 - overshootOf(0.3)) < 0.02);
});

test("Apple's springs by name draw like their bounce, also when a duration is given", () => {
  for (const [name, b] of [['springSmooth', APPLE_SPRINGS.smooth.bounce], ['springSnappy', APPLE_SPRINGS.snappy.bounce], ['springBouncy', APPLE_SPRINGS.bouncy.bounce]] as const) {
    const byName = easeFn(name as unknown as Ease), byBounce = easeFn({ spring: { bounce: b } });
    for (const p of [0.1, 0.3, 0.6]) assert.ok(Math.abs(byName(p) - byBounce(p)) < 1e-9, name);
  }
  const withDuration = easeFn({ spring: { bounce: 0.15, duration: 0.5 } });
  assert.ok(Math.abs(withDuration(0.3) - easeFn({ spring: { bounce: 0.15 } })(0.3)) < 1e-9);
  assert.ok(isPhysicalSpring({ spring: { bounce: 0.2 } })); assert.ok(!isPhysicalSpring('spring'));
});

test('a keyframe with a spring ease is sampled along the spring', () => {
  const d = blankDoc('S', 100, 100), l = layer('rect', 'Box', { x: 0, y: 0, w: 10, h: 10 });
  d.layers.push(l);
  d.timeline.tracks[l.id] = { x: [{ t: 0, v: 0, ease: { spring: { bounce: 0 } } }, { t: 1, v: 100, ease: 'linear' }] };
  const x = sampleTimeline(d, 0.25)[l.id]!.x;
  assert.ok(x > 50, `x at 0.25 s is ${x}, linear would be 25`);
});

test('springs saved before Apple\'s bounce are converted once', () => {
  const raw = { timeline: { tracks: { a: { x: [{ t: 0, v: 0, ease: { spring: { bounce: 0.5 } } }] } } } } as Record<string, unknown>;
  assert.equal(upgradeSprings(raw, true), true);
  assert.equal(((raw.timeline as any).tracks.a.x[0].ease.spring.bounce), 0.4);
  assert.equal(raw.springs, 'apple');
  assert.equal(upgradeSprings(raw, true), false);
});
