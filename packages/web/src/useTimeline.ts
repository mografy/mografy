import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayersMeta, Snapshot, TimelineEdits } from '@mografy/core';
import { callApi } from './api.js';
import type { Session } from './session.js';
import { History, stateOf } from './timeline-edit.js';
/** A selected subtitle that is one of the scene's own (a subtitle parameter): `scene:<parameter id>`. */
export const SCENE_CAPTION = 'scene:';
/** What other parts of the editor (the transport, the panel, ⌘K) ask the timeline to do. */
export type TimelineAsk = 'caption' | 'shy' | 'keys';
/** A video or sound clip the AI placed on the film (edits.video / edits.audio), picked on the timeline. */
export interface MediaPick { kind: 'video' | 'audio'; id: string }
import type { HistoryAction } from './timeline-edit.js';
import type { TimelineState } from './timeline-edit.js';

/** Key order differs between the editor and the scene's copy of the edits, so compare canonically. */
const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical((v as Record<string, unknown>)[k])])) : v;
const same = (a: TimelineEdits, b: TimelineEdits) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/**
 * The scene's editable layers with optimistic edits: changes show on the timeline at once and are saved (debounced)
 * to the scene's timeline file, which the server compiles and trial-renders before the player shows them.
 */
export function useTimeline(snapshot: Snapshot | null, session: Session) {
  const dir = snapshot?.projectDir, meta: LayersMeta | undefined = snapshot?.scene?.meta.layers;
  const serverKey = `${dir}|${snapshot?.scene?.version ?? ''}`;
  const [local, setLocal] = useState<{ dir: string | undefined; state: TimelineState } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // The picked transition on the shots band (an index into the project's review transitions). One thing is picked
  // at a time: picking a layer, a shot, a subtitle or a transition lets go of the others, and the right panel follows.
  const [transition, setTransition] = useState<number | null>(null);
  // The picked subtitle on the subtitle row (a caption id in the timeline file).
  const [caption, setCaption] = useState<string | null>(null);
  // The picked shot on the shots band (an index into meta.shots).
  const [shot, setShot] = useState<number | null>(null);
  // The picked video or sound clip.
  const [media, setMedia] = useState<MediaPick | null>(null);
  const select = useCallback((id: string | null) => { setSelected(id); if (id) { setTransition(null); setCaption(null); setShot(null); setMedia(null); } }, []);
  const selectCaption = useCallback((id: string | null) => { setCaption(id); if (id) { setSelected(null); setTransition(null); setShot(null); setMedia(null); } }, []);
  const selectShot = useCallback((i: number | null) => { setShot(i); if (i !== null) { setSelected(null); setTransition(null); setCaption(null); setMedia(null); } }, []);
  const selectMedia = useCallback((m: MediaPick | null) => { setMedia(m); if (m) { setSelected(null); setTransition(null); setCaption(null); setShot(null); } }, []);
  // Other parts of the editor ask the timeline to act, e.g. the transport's button beside the timecode adds a subtitle.
  // A subtitle request may name where it goes (the shot panel's "add subtitle" puts it at the shot's start).
  const [ask, setAsk] = useState<{ what: TimelineAsk; n: number; at?: number | undefined; id?: string | undefined } | null>(null);
  const request = useCallback((what: TimelineAsk, at?: number) => setAsk(a => ({ what, n: (a?.n ?? 0) + 1, at })), []);
  const selectTransition = useCallback((i: number | null) => { setTransition(i); if (i !== null) { setSelected(null); setCaption(null); setShot(null); setMedia(null); } }, []);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean; undo?: boolean; save?: boolean } | null>(null);
  const history = useRef(new History());
  const pending = useRef<TimelineEdits | null>(null), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dragging = useRef(false), active = useRef(dir); active.current = dir;
  const server = useMemo(() => meta ? stateOf(meta) : null, [meta]);

  useEffect(() => { history.current.clear(); setSelected(null); setTransition(null); setCaption(null); setShot(null); setMedia(null); setLocal(null); pending.current = null; clearTimeout(timer.current); }, [dir]);
  // A new published version replaces the optimistic state once nothing is waiting to be saved.
  // After a save, keep showing it until the published version carries it: the HTTP reply can arrive before the
  // new snapshot, and syncing to the older one in between makes the layer jump back and forth.
  const awaiting = useRef<{ edits: TimelineEdits; until: number } | null>(null);
  useEffect(() => {
    if (!server || dragging.current || pending.current || saving) return;
    const wait = awaiting.current;
    if (wait && !same(server.edits, wait.edits) && performance.now() < wait.until) return;
    awaiting.current = null;
    setLocal({ dir, state: server });
  }, [serverKey, server, dir, saving]);

  const state = local?.dir === dir && local ? local.state : server;
  // `save`: the file could not be written (the toast says so); other errors are only refused edits.
  const flash = useCallback((text: string, error = false, undo = false, save = false) => { const next = { text, error, undo, save }; setToast(next); setTimeout(() => setToast(t => t === next ? null : t), error || undo ? 6000 : 2600); }, []);

  const save = useCallback((edits: TimelineEdits) => {
    pending.current = edits;
    clearTimeout(timer.current);
    const expected = dir;
    timer.current = setTimeout(() => {
      const body = pending.current; if (!body || expected !== active.current) return;
      setSaving(true);
      callApi('timeline', 'PUT', { edits: body, clientId: session.clientId }, expected)
        .then(() => { if (pending.current === body) { pending.current = null; awaiting.current = { edits: body, until: performance.now() + 4000 }; } })
        .catch((error: Error) => { if (pending.current === body) pending.current = null; if (active.current === expected) { flash(error.message, true, false, true); setLocal(null); } })
        .finally(() => setSaving(false));
    }, 250);
  }, [dir, session.clientId, flash]);

  /** Apply a change: recorded for undo and saved. */
  const commit = useCallback((change: (s: TimelineState) => TimelineState, before?: TimelineState) => {
    if (!state) return;
    const next = change(state);
    if (next === state && !before) return;
    if (same(next.edits, (before ?? state).edits)) { setLocal({ dir, state: next }); return; }
    history.current.push(before ?? state);
    setLocal({ dir, state: next });
    save(next.edits);
  }, [state, dir, save]);
  /** Show a change while dragging, without saving it. */
  const preview = useCallback((next: TimelineState) => { dragging.current = true; setLocal({ dir, state: next }); }, [dir]);
  const endDrag = useCallback((before: TimelineState) => {
    dragging.current = false;
    setLocal(current => {
      if (current && !same(current.state.edits, before.edits)) { history.current.push(before); save(current.state.edits); }
      return current;
    });
  }, [save]);
  const undo = useCallback(() => {
    if (!state) return false;
    const previous = history.current.undo(state); if (!previous) return false;
    if (!('edits' in previous)) return true;
    setLocal({ dir, state: previous }); save(previous.edits); return true;
  }, [state, dir, save]);
  const redo = useCallback(() => {
    if (!state) return false;
    const next = history.current.redo(state); if (!next) return false;
    if (!('edits' in next)) return true;
    setLocal({ dir, state: next }); save(next.edits); return true;
  }, [state, dir, save]);
  /** Record a change saved somewhere other than timeline.json, so ⌘Z undoes it in turn. */
  const record = useCallback((action: HistoryAction) => { history.current.push(action); }, []);

  const file = meta?.file ?? 'scenes/timeline.json';

  return { meta, file, server, state, selected, select, transition, selectTransition, caption: caption && (caption.startsWith(SCENE_CAPTION) || (state?.edits.captions ?? []).some(c => c.id === caption)) ? caption : null, selectCaption, shot, selectShot, media: media && (media.kind === 'video' ? state?.edits.video : state?.edits.audio)?.some(c => c.id === media.id) ? media : null, selectMedia, ask, request, commit, preview, endDrag, undo, redo, record, saving, toast, flash };
}
export type TimelineEditor = ReturnType<typeof useTimeline>;
