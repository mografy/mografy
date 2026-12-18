// What `mografy check` reports about a scene.
import { z } from 'zod';
import { audioSchema } from './project-schema.js';
import type { SceneMeta } from './scene-meta.js';

export type Shot = NonNullable<SceneMeta['shots']>[number];
/** Problems that need the scene's duration: shots the scene cannot reach. */
export function shotIssues(meta: Pick<SceneMeta, 'duration' | 'shots'>): string[] {
  return (meta.shots ?? []).flatMap((shot, i) => [
    ...(shot.end > meta.duration + 1e-6 ? [`Shot ${i + 1} ends at ${shot.end}s, after the scene ends (${meta.duration}s).`] : []),
    ...(shot.stop !== undefined && (shot.stop > shot.end + 1e-6 || shot.stop <= (meta.shots![i - 1]?.end ?? 0) - 1e-6) ? [`Shot ${i + 1} stops at ${shot.stop}s, outside the shot.`] : []),
  ]);
}

const round = (n: number) => Number(n.toFixed(2));
/** A storyboard shot ID at the start of a shot title: `S01 Open`. */
export const SHOT_ID = /^S(\d{2,3})(?![\w])/;
const listed = (items: string[], max = 4) => items.slice(0, max).join(', ') + (items.length > max ? ` and ${items.length - max} more` : '');
/**
 * Warnings when a film loses its storyboard labels: shots titled with their IDs (S01, S02…) in film order,
 * and a tag colour on every layer (shotColour(n) for shot Sn, FILM_COLOUR for whole-film layers).
 */
export function shotLabelIssues(meta: Pick<SceneMeta, 'shots' | 'layers'>): string[] {
  const issues: string[] = [];
  const shots = meta.shots ?? [];
  if (!shots.length) issues.push('No meta.shots: list one shot per storyboard shot, titled with its ID ("S01 Open", "S02 …"), so the timeline shows the shots and review checks each one\'s stop frame.');
  else {
    const ids = shots.map(shot => SHOT_ID.exec(shot.title ?? '')?.[1]);
    const missing = ids.flatMap((id, i) => id ? [] : [String(i + 1)]);
    if (missing.length) issues.push(`Shot${missing.length === 1 ? '' : 's'} ${listed(missing)} ${missing.length === 1 ? 'has' : 'have'} no storyboard ID: title every shot with its ID from the storyboard ("S01 Open", "S02 …").`);
    else if (ids.some((id, i) => i > 0 && Number(id) <= Number(ids[i - 1]))) issues.push(`Shot IDs run ${listed(ids.map(id => `S${id}`), 8)}: number the shots in film order, one ID per storyboard shot.`);
  }
  const bare = (meta.layers?.layers ?? []).filter(layer => !layer.colour);
  if (bare.length) issues.push(`${bare.length} layer${bare.length === 1 ? '' : 's'} without a tag colour (${listed(bare.map(layer => layer.name || layer.id))}): set colour to shotColour(n) for the layers of shot Sn and FILM_COLOUR for layers that span the film.`);
  return issues;
}

/** This many shots, all within a tenth of their mean length, read as a slideshow. */
const FLAT_RHYTHM = { shots: 4, within: 0.1 } as const;
/** A warning when every shot lasts about as long as the others: the film has one pace all the way (story.md). */
export function rhythmIssues(meta: Pick<SceneMeta, 'shots'>): string[] {
  const shots = meta.shots ?? [];
  if (shots.length < FLAT_RHYTHM.shots) return [];
  const lengths = shots.map((shot, i) => shot.end - (shots[i - 1]?.end ?? 0)), mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  if (lengths.some(length => Math.abs(length - mean) > mean * FLAT_RHYTHM.within + 1e-6)) return [];
  return [`flat-rhythm: all ${shots.length} shots last about ${Number(mean.toFixed(2))}s, so the film has one pace. Let each shot's job set its length: a quick hook, a slow reveal, steady steps, the longest hold on the moment (the Skill's story.md).`];
}

/**
 * A launch film (meta.pace 'launch'), from three product films taken apart frame by frame: 15–24 shots in 33–48 s with a
 * median of 1.6–2 s, and at least four ways to go from one shot to the next.
 */
const LAUNCH = { hold: .5, median: 2.6, twice: 2, share: .25, kinds: 3, from: 6, moment: .75 } as const;
/** Warnings for a launch film: shots that are too long, and one handoff used over and over. Other films: none. */
export function launchIssues(meta: Pick<SceneMeta, 'shots' | 'pace' | 'duration'>): string[] {
  const shots = meta.shots ?? [];
  if (meta.pace !== 'launch' || shots.length < 2) return [];
  const issues: string[] = [], lengths = shots.map((shot, i) => shot.end - (shots[i - 1]?.end ?? 0)), sorted = [...lengths].sort((a, b) => a - b), median = sorted[Math.floor((sorted.length - 1) / 2)]!;
  if (median > LAUNCH.median + 1e-6) issues.push(`slow-cutting: half of the ${shots.length} shots last ${round(median)}s or more. A launch film shows something new about every 2s: ${Math.round(meta.duration / 2.3)} shots or so in ${round(meta.duration)}s (the Skill's launch-film.md).`);
  const via = shots.slice(0, -1).map(shot => shot.via), kinds = new Map<string, number>();
  for (const v of via) if (v) kinds.set(v, (kinds.get(v) ?? 0) + 1);
  if (via.some(v => !v)) issues.push(`no-handoff: ${listed(via.flatMap((v, i) => v ? [] : [SHOT_ID.exec(shots[i]!.title ?? '')?.[0] ?? `Shot ${i + 1}`]))} ${via.filter(v => !v).length === 1 ? 'does' : 'do'} not say how the next shot comes out of it: set via in the beat table ('rise', 'lift', 'flood', 'through', 'turn', 'tuck', 'swap').`);
  const many = [...kinds].filter(([, n]) => n > Math.max(LAUNCH.twice, Math.ceil(via.length * LAUNCH.share)));
  if (many.length) issues.push(`repeated-handoff: ${many.map(([v, n]) => `'${v}' ${n} times`).join(', ')}. No kind should be more than a quarter of the film, so each change is a small surprise.`);
  if (shots.length >= LAUNCH.from && kinds.size && kinds.size < LAUNCH.kinds) issues.push(`few-handoffs: ${kinds.size === 1 ? 'one kind' : `${kinds.size} kinds`} of handoff in ${shots.length} shots. Use three to five.`);
  return issues;
}

/** A launch film at more than 30 frames a second: browsers drop frames of a picture this busy, and the film looks choppy. */
export function playbackIssues(meta: Pick<SceneMeta, 'pace'>, render?: { fps?: number | undefined }): string[] {
  if (meta.pace !== 'launch' || (render?.fps ?? 30) <= 30) return [];
  return [`heavy-playback: render.fps is ${render!.fps}. Browsers drop frames of a full-frame film this busy at ${render!.fps} fps, so it looks choppy however smooth the motion is. Export it at 30 with "samples": 16 and "shutter": 180 (the Skill's launch-film.md).`];
}

/** A shot is read once its last part is in: this long, and this much more for each item beyond three (story.md). */
const SETTLE = { hold: 1, perItem: 0.2, free: 3 } as const;
/**
 * Warnings about what the beat table says of each shot (story.md): a shot that moves on before it can be read, and a
 * moment that is not the longest shot. Only shots that carry `settle` or `job` are looked at.
 */
export function storyIssues(meta: Pick<SceneMeta, 'shots' | 'pace'>): string[] {
  const launch = meta.pace === 'launch', shots = meta.shots ?? [], issues: string[] = [];
  const starts = shots.map((_, i) => shots[i - 1]?.end ?? 0), lengths = shots.map((shot, i) => shot.end - starts[i]!);
  const name = (i: number) => SHOT_ID.exec(shots[i]!.title ?? '')?.[0] ?? `Shot ${i + 1}`;
  shots.forEach((shot, i) => {
    if (shot.settle === undefined) return;
    if (shot.settle < starts[i]! - 1e-6 || shot.settle > shot.end + 1e-6) { issues.push(`${name(i)} settles at ${shot.settle}s, outside the shot (${round(starts[i]!)}–${round(shot.end)}s): settle is film time, like end.`); return; }
    // The hold is over when the handoff into the next shot begins; the last shot has none.
    const leaves = i < shots.length - 1 ? shot.end - (shot.handoff ?? 0) / 2 : shot.end, hold = leaves - shot.settle;
    const need = (launch ? LAUNCH.hold : SETTLE.hold) + SETTLE.perItem * Math.max(0, (shot.items ?? 0) - SETTLE.free);
    if (hold < need - 1e-6) issues.push(`short-hold: ${name(i)} is all in at ${round(shot.settle)}s and ${hold > 0 ? `moves on ${round(hold)}s later` : 'is already moving on'}; ${shot.items ? `${shot.items} item${shot.items === 1 ? '' : 's'} take` : 'it takes'} ${round(need)}s to read. Show less or make the shot longer (the Skill's story.md).`);
  });
  const moments = shots.flatMap((shot, i) => shot.job === 'moment' ? [i] : []);
  // The moment of a launch film is its strongest change, not its longest shot: it must only not be rushed.
  if (moments.length && launch) {
    const sorted = [...lengths].sort((a, b) => a - b), median = sorted[Math.floor((sorted.length - 1) / 2)]!, best = moments.reduce((a, b) => lengths[b]! > lengths[a]! ? b : a);
    if (lengths[best]! < median * LAUNCH.moment - 1e-6) issues.push(`moment-rushed: the moment (${name(best)}) lasts ${round(lengths[best]!)}s, half of the shots ${round(median)}s or more. Give it at least as long as the shots round it (the Skill's launch-film.md).`);
  } else if (moments.length) {
    // With a moment in each section, the longest of them is the film's.
    const moment = moments.reduce((a, b) => lengths[b]! > lengths[a]! ? b : a), over = shots.flatMap((shot, i) => shot.job !== 'moment' && lengths[i]! >= lengths[moment]! - 1e-6 ? [i] : []);
    if (over.length) issues.push(`moment-not-longest: the moment (${name(moment)}, ${round(lengths[moment]!)}s) must be the longest shot, but ${listed(over.map(i => `${name(i)} lasts ${round(lengths[i]!)}s`))}. Shorten what is shown there (fewer words, fewer fields, a shorter sentence), never its hold, and never cut the moment (the Skill's story.md).`);
  }
  return issues;
}

/** Differences between the tempo a scene is timed to and the project's audio grid. */
export function tempoIssues(meta: Pick<SceneMeta, 'tempo'>, audio?: Pick<z.infer<typeof audioSchema>, 'bpm' | 'offset' | 'beatsPerBar'>): string[] {
  const tempo = meta.tempo;
  if (!tempo || !audio) return [];
  const issues: string[] = [];
  if (Math.abs(tempo.bpm - audio.bpm) > 1e-6) issues.push(`The scene is timed to ${tempo.bpm} BPM (meta.tempo) but the audio is set to ${audio.bpm} BPM.`);
  if (Math.abs((tempo.offset ?? 0) - (audio.offset ?? 0)) > 1e-3) issues.push(`meta.tempo.offset is ${tempo.offset ?? 0}s but audio.offset is ${audio.offset ?? 0}s.`);
  if ((tempo.beatsPerBar ?? 4) !== (audio.beatsPerBar ?? 4)) issues.push(`meta.tempo has ${tempo.beatsPerBar ?? 4} beats per bar but audio has ${audio.beatsPerBar ?? 4}.`);
  return issues;
}

/** Frame budget used by `mografy check`: slower frames make the player stutter. */
export const FRAME_BUDGET = { slowMs: 100, filters: 8 } as const;
/** One summary line and the warnings for a measured frame cost. */
export function frameCostReport(cost: import('./protocol.js').FrameCost): { summary: string; warnings: string[] } {
  const worst = cost.slowest[0], at = (t: number) => `${t.toFixed(1)}s`;
  const summary = `Frame cost at ${cost.width}×${cost.height} (${cost.canvas.toUpperCase()} canvas, ${cost.frames} frames): median ${cost.medianMs} ms`
    + (worst ? `, slowest ${worst.ms} ms at ${at(worst.time)}` : '');
  const warnings: string[] = [];
  if (worst && worst.ms > FRAME_BUDGET.slowMs)
    warnings.push(`The player will stutter at ${cost.slowest.map(s => at(s.time)).join(', ')}: limit ${FRAME_BUDGET.slowMs} ms a frame. Fix: blur layers instead of setting ctx.filter, reuse buffers, cache paths and text layout (performance reference).`);
  if (cost.maxFilters.count > FRAME_BUDGET.filters)
    warnings.push(`${cost.maxFilters.count} filters were set on the frame context in one frame (${at(cost.maxFilters.time)}). Each blurs every later draw separately: use blurLayer for groups and blurText for type.`);
  if (cost.canvasesPerFrame > 0)
    warnings.push(`renderFrame creates about ${cost.canvasesPerFrame} canvas${cost.canvasesPerFrame === 1 ? '' : 'es'} per frame. Reuse them with buffer() or layer() from @mografy/runtime.`);
  return { summary, warnings };
}
