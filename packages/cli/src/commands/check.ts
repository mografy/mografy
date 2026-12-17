// `mografy check`: compile and trial-render, through the running player when there is one.
import { realpath } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { frameCostReport, gateLines, launchGates, launchIssues, playbackIssues, readApiResponse, rhythmIssues, sendApi, shotIssues, shotLabelIssues, smoothnessReport, storyIssues, tempoIssues } from '@mografy/core';
import type { FrameCost, SceneInfo, Smoothness, Snapshot } from '@mografy/core';
import { Project, findServer } from '@mografy/server';
import { displayPath, requireProject } from '../paths.js';
import { exists } from '../util.js';

export async function checkProject(dir: string, motion = false) {
  await requireProject(dir);
  console.log(`Checking ${displayPath(dir)}`);
  // Every film keeps its design decisions in style.md, so later sessions keep its look (the Skill writes it).
  const component = dir.split(sep).includes('.components');
  const hasStyle = component || await exists(join(dir, 'style.md'));
  const passed = (snapshot: Snapshot & { cost?: FrameCost | undefined }) => {
    if (!snapshot.scene || snapshot.error) throw new Error(snapshot.error?.message ?? 'The scene did not publish.');
    console.log(`✓ Compiled and trial-rendered in Chromium\n  ${snapshot.scene.meta.width}×${snapshot.scene.meta.height}, ${snapshot.scene.meta.duration}s, version ${snapshot.scene.version}`);
    const { meta } = snapshot.scene;
    if (meta.shots) {
      const issues = shotIssues(meta);
      if (issues.length) throw new Error(issues.join('\n'));
      console.log(`✓ ${meta.shots.length} shot${meta.shots.length === 1 ? '' : 's'}`);
    }
    // Built-in components are single loops with no storyboard; every film carries its S01… shots and tagged layers.
    // A Mografy Motion animation is one piece made in Motion: no storyboard shots or style.md to ask for.
    const motion = !!snapshot.project?.motion;
    const labels = component || motion ? [] : [...shotLabelIssues(meta), ...rhythmIssues(meta), ...storyIssues(meta), ...launchIssues(meta), ...playbackIssues(meta, snapshot.project?.render)];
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
      return;
    }
  }
  const project = await Project.open(dir);
  try {
    if (project.snapshot().scene) await project.verify();
    passed({ ...project.snapshot(), cost: await project.measure().catch(() => undefined) });
    if (motion) printMotion(project.snapshot().scene!, project.snapshot().project?.render.fps, await project.motion());
  } finally { await project.close(); }
}

function printMotion({ meta }: SceneInfo, fps: number | undefined, result: Smoothness) {
  const { summary, warnings } = smoothnessReport(result);
  console.log(`${warnings.length ? '!' : '✓'} ${summary}${warnings.map(w => `\n! ${w}`).join('')}`);
  const gates = launchGates(meta, result, { fps });
  if (gates.applies) console.log(gates.failures.length ? `✗ Cannot be exported yet: ${gates.failures.length} check${gates.failures.length === 1 ? '' : 's'} of a launch film failed\n${gateLines(gates.failures).map(l => `  ✗ ${l}`).join('\n')}` : '✓ Passes every check of a launch film: it can be exported');
}
