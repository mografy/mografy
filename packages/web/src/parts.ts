// Built-in components (元件) placed on the film from the left rail: the server copies the component's module into
// scenes/parts/, then the timeline file gets a part (drawn as one layer) and a segment holding that layer, so the
// component moves, trims and opens like any segment. See PART_DIR in @mografy/core and the scene wrapper in render.
import { apiPath, projectHeaders, readApiResponse } from './api.js';
import { clean } from './timeline-edit.js';
import { runOps } from './timeline-ops.js';
import type { TimelineState } from './timeline-edit.js';
import type { TimelineEditor } from './useTimeline.js';

/** The drag type a component carries onto the timeline. */
export const COMPONENT_DRAG = 'application/x-mografy-component';
/** How long a component plays when placed (its animation runs on a four-second loop). */
export const PART_LENGTH = 4;
const free = (taken: readonly string[], base: string) => { let n = 1; while (taken.includes(`${base}${n}`)) n++; return `${base}${n}`; };

/** The timeline with `component` placed at `at`: a part, and a segment named after it that holds its layer. */
export function withPart(s: TimelineState, component: string, name: string, at: number, duration: number): { state: TimelineState; id: string } {
  const parts = s.edits.parts ?? [], segments = s.edits.segments ?? [];
  const length = Math.min(PART_LENGTH, duration);
  const start = Math.max(0, Math.min(at, duration - length)), end = Math.min(duration, start + length);
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  const taken = [...parts.map(p => p.id), ...s.layers.map(l => l.id)];
  const id = free(taken, `${component}-`), segment = free(segments.map(x => x.id), 'seg');
  const part = { id, component, name, in: r(start), out: r(end) };
  return { id, state: { ...s, edits: clean({ ...s.edits, parts: [...parts, part], segments: [...segments, { id: segment, name, layers: [id], in: part.in, out: part.out }] }) } };
}

/** Copy the component into the project, then place it on the timeline. */
export async function placeComponent(editor: TimelineEditor, projectDir: string | undefined, component: string, name: string, at: number, duration: number) {
  await readApiResponse(await fetch(apiPath('parts'), { method: 'POST', headers: { 'content-type': 'application/json', ...projectHeaders(projectDir) }, body: JSON.stringify({ component }) }));
  let placed = '';
  editor.commit(s => { const r = withPart(s, component, name, at, duration); placed = r.id; return r.state; });
  return placed;
}

/** Delete part `id` with core's part_delete: its entry, its own segment and its edits go, and its layer leaves the list. */
export function deletePart(s: TimelineState, id: string): TimelineState {
  const r = runOps(s, [{ op: 'part_delete', id, confirm: true }]);
  return r.error ? s : { ...r.state, layers: r.state.layers.filter(l => l.id !== id) };
}

/** The part whose own segment `segmentId` is (the innermost segment holding it): that segment cannot be dissolved. */
export function partOfSegment(s: TimelineState, segmentId: string) {
  const segments = s.edits.segments ?? [], target = segments.find(x => x.id === segmentId);
  if (!target) return undefined;
  return (s.edits.parts ?? []).find(p => target.layers.includes(p.id) && !segments.some(x => x.parent === target.id && x.layers.includes(p.id)));
}
