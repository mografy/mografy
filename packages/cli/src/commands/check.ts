// `mografy check`: compile and trial-render, through the running player when there is one.
import { readdir, readFile, realpath } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { frameCostReport, gateLines, launchGates, launchIssues, playbackIssues, readApiResponse, rhythmIssues, sendApi, shotIssues, shotLabelIssues, smoothnessReport, storyIssues, tempoIssues } from '@mografy/core';
import type { FrameCost, SceneInfo, SceneMeta, Smoothness, Snapshot } from '@mografy/core';
import { Project, findServer } from '@mografy/server';
import { displayPath, requireProject } from '../paths.js';
import { clipNotes } from '../motion-file.js';
import { exists } from '../util.js';

export async function checkProject(dir: string, motion = false) {
  const scan = motion;
  await requireProject(dir);
  console.log(`Checking ${displayPath(dir)}`);
  // Every film keeps its design decisions in style.md, so later sessions keep its look (the Skill writes it).
  const component = dir.split(sep).includes('.components');
  const hasStyle = component || await exists(join(dir, 'style.md'));
  const notes = await clipNotes(dir);
  let seen: SceneMeta | undefined;
  const passed = (snapshot: Snapshot & { cost?: FrameCost | undefined }) => {
    if (!snapshot.scene || snapshot.error) throw new Error(snapshot.error?.message ?? 'The scene did not publish.');
    console.log(`✓ Compiled and trial-rendered in Chromium\n  ${snapshot.scene.meta.width}×${snapshot.scene.meta.height}, ${snapshot.scene.meta.duration}s, version ${snapshot.scene.version}`);
    const { meta } = snapshot.scene; seen = meta;
    if (meta.shots) {
      const issues = shotIssues(meta);
      if (issues.length) throw new Error(issues.join('\n'));
      console.log(`✓ ${meta.shots.length} shot${meta.shots.length === 1 ? '' : 's'}`);
    }
    // Built-in components are single loops with no storyboard; every film carries its S01… shots and tagged layers.
    // A Mografy Motion animation is one piece made in Motion: no storyboard shots or style.md to ask for.
    const motion = !!snapshot.project?.motion;
    // With --motion a launch film's gates say pace, handoffs, the moment and playback once, with their limits: not here too.
    const gated = scan && meta.pace === 'launch', said = /^(slow-cutting|repeated-handoff|heavy-playback|moment-rushed):/;
    const labels = component || motion ? [] : [...shotLabelIssues(meta), ...rhythmIssues(meta), ...storyIssues(meta), ...launchIssues(meta), ...playbackIssues(meta, snapshot.project?.render)].filter(l => !gated || !said.test(l));
    if (labels.length) console.log(labels.map(issue => `! ${issue}`).join('\n'));
    if (meta.tempo) {
      const issues = tempoIssues(meta, snapshot.project?.audio);
      if (issues.length) console.log(issues.map(issue => `! ${issue}`).join('\n') + '\n  Change meta.tempo or the audio settings so the picture and the music share one grid.');
      else console.log(`✓ Timed to ${meta.tempo.bpm} BPM${snapshot.project?.audio ? ', matching the audio' : ' (no audio yet)'}`);
    }
    if (snapshot.cost) {
      const { summary, warnings } = frameCostReport(snapshot.cost);
      console.log(`${warnings.length ? '!' : '✓'} ${summary}${warnings.map(w => `\n! ${w}`).join('')}`);
    }
    for (const n of notes) console.log(`! ${n}`);
    if (!hasStyle && !motion) console.log('! No style.md: write the film\'s idea, design system and motion decisions to style.md (see the Skill\'s taste.md), so later changes keep this look.');
  };
  // A running player already owns this project: ask it, so the check uses its queue and Chromium
  // and the player shows the same result, instead of starting a second Chromium beside it.
  const running = await findServer(dir);
  if (running) {
    const identity = await realpath(resolve(dir));
    const response = await sendApi(running.url, 'check', 'POST', undefined, identity);
    if (response.status !== 409) {
      const now = await readApiResponse<Snapshot>(response); passed(now);
      if (motion) printMotion(now.scene!, now.project?.render.fps, await readApiResponse<Smoothness>(await sendApi(running.url, 'check/motion', 'POST', undefined, identity)));
      await alike(dir, seen); return;
    }
  }
  const project = await Project.open(dir);
  try {
    if (project.snapshot().scene) await project.verify();
    passed({ ...project.snapshot(), cost: await project.measure().catch(() => undefined) });
    if (motion) printMotion(project.snapshot().scene!, project.snapshot().project?.render.fps, await project.motion());
  } finally { await project.close(); }
  await alike(dir, seen);
  if (seen?.pace === 'launch' && !seen.reasoning) console.log('! No choice record: give the film its reasoning (blueprints studied, what it sells, to whom, the moment; for a mixed film which section came from where): `meta.reasoning`, or the third argument of sheetTable. The export writes it beside the file.');
}

/** Another film beside this one, from the same sheet, with most of the same components in the same places: say so (a warning, never a stop). */
async function alike(dir: string, meta: SceneMeta | undefined) {
  if (!meta?.choices?.length || !meta.blueprint) return;
  const mine = meta.choices.map(c => c.chose), parent = resolve(dir, '..'), self = resolve(dir);
  for (const name of await readdir(parent).catch(() => [] as string[])) {
    const other = join(parent, name); if (other === self) continue;
    for (const file of (await readdir(join(other, 'renders')).catch(() => [] as string[])).filter(f => f.endsWith('.choices.md'))) {
      const text = await readFile(join(other, 'renders', file), 'utf8').catch(() => ''); if (!text.startsWith(`# Choices: ${meta.blueprint},`)) continue;
      const theirs = text.split('\n').filter(l => /^\| S\d+ \|/.test(l)).map(l => { const c = l.split('|'); return c[c.length - 3]!.replace('(departs)', '').trim(); }), same = mine.filter((k, i) => theirs[i] === k).length;
      if (same / mine.length > .6) { console.log(`! Like ${name}: ${same} of ${mine.length} shots of ${meta.blueprint} chose the same component. Where a line allows it, choose another, so the two films do not look alike.`); return; }
    }
  }
}

function printMotion({ meta }: SceneInfo, fps: number | undefined, result: Smoothness) {
  const { summary, warnings } = smoothnessReport(result, { gated: meta.pace === 'launch' });
  console.log(`${warnings.length ? '!' : '✓'} ${summary}${warnings.map(w => `\n! ${w}`).join('')}`);
  const gates = launchGates(meta, result, { fps });
  if (gates.applies) console.log(gates.failures.length ? `✗ Cannot be exported yet: ${gates.failures.length} check${gates.failures.length === 1 ? '' : 's'} of a launch film failed\n${gateLines(gates.failures).map(l => `  ✗ ${l}`).join('\n')}` : '✓ Passes every check of a launch film: it can be exported');
  if (gates.advice?.length) console.log(`! Suggestions (not a stop):\n${gateLines(gates.advice).map(l => `  · ${l}`).join('\n')}`);
}
