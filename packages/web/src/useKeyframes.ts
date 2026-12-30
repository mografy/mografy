// Keyframe versions of shots (the left rail's Keyframes panel): which version of the film shows, each shot's layers and keyframes, and saving their edits.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Snapshot } from '@mografy/core';
import { shotSpans } from '@mografy/runtime';
import { keyframeFile } from '@mografy/core/browser';
import { readMotion, serializeMotion, writeMotion } from '@mografy/motion/model/format.ts';
import type { MotionDoc } from '@mografy/motion/model/types.ts';
import { apiPath, callApi, projectHeaders, uploadApi } from './api.js';
import { removeLayer } from '@mografy/motion/model/doc.ts';
import { cloneDoc, deleteKeys, dropUnusedModels, parentsOf } from './keyframe-doc.js';
import type { ScenePlayer } from './player.js';
import type { Session } from './session.js';
import { ignoreKey, useKeydown } from './shortcuts.js';
import type { TimelineEditor } from './useTimeline.js';

const SAVE_AFTER = 400;
const fileUrl = (shot: string) => apiPath(`files/${keyframeFile(shot)}`);

/** `editing`: the Keyframes panel is open. The film goes on playing its keyframes when it is closed; only the editing goes away. */
export function useKeyframes(snapshot: Snapshot | null, session: Session, player: ScenePlayer | null, editor: TimelineEditor, editing: boolean) {
  const dir = snapshot?.projectDir, server = snapshot?.keyframes ?? null, meta = snapshot?.scene?.meta, version = snapshot?.scene?.version;
  const spans = useMemo(() => meta ? shotSpans(meta) : [], [meta]);
  const [on, setOn] = useState(false), active = on && editing;
  const [docs, setDocs] = useState<Record<string, MotionDoc>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [layer, setLayer] = useState<string | null>(null);
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const now = useRef({ dir, on, docs, server }); now.current = { dir, on, docs, server };
  const pending = useRef(new Map<string, MotionDoc>()), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Requests of this window on their way: the versions they publish hold nothing new for it. */
  const own = useRef(0);
  const switched = useRef<{ on: boolean; until: number } | null>(null);

  // ---------------------------------------------------------------- the shot under the playhead
  const [index, setIndex] = useState(0), [playing, setPlaying] = useState(false);
  const spansNow = useRef(spans); spansNow.current = spans;
  useEffect(() => player?.subscribe(view => {
    const list = spansNow.current, i = list.findIndex(s => view.t < s.end - 1e-6);
    setIndex(i < 0 ? Math.max(0, list.length - 1) : i); setPlaying(view.playing);
  }), [player, spans]);
  const span = spans[Math.min(index, spans.length - 1)], shot = span?.id;
  const doc = shot ? docs[shot] : undefined, made = !!shot && !!server?.shots.includes(shot);
  useEffect(() => { setLayer(null); setKeys(new Set()); }, [shot, dir, active]);

  // ---------------------------------------------------------------- what the player shows
  const show = useCallback((id: string, next: MotionDoc) => {
    const { dir } = now.current; if (!dir) return;
    now.current.docs = { ...now.current.docs, [id]: next };
    setDocs(now.current.docs);
    player?.setKeyframes(dir, { docs: { [id]: writeMotion(next) } });
  }, [player]);

  const read = useCallback(async (id: string) => {
    const from = now.current.dir, response = await fetch(fileUrl(id), { headers: projectHeaders(from), cache: 'no-store' });
    if (!response.ok) throw new Error(`${keyframeFile(id)}: ${response.status}`);
    const next = readMotion(await response.json());
    if (from === now.current.dir && !pending.current.has(id)) show(id, next);
    return next;
  }, [show]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const { dir } = now.current, list = [...pending.current]; pending.current.clear();
    for (const [id, next] of list) {
      own.current++;
      try { await uploadApi(`keyframes/save?shot=${id}&client=${session.clientId}`, new Blob([serializeMotion(next)]), 'application/json', dir); }
      catch (error) { editor.flash((error as Error).message, true, false, true); void read(id).catch(() => {}); }
      finally { own.current--; }
    }
  }, [session.clientId, editor.flash, read]);
  const put = useCallback((id: string, next: MotionDoc) => {
    show(id, next); pending.current.set(id, next);
    clearTimeout(timer.current); timer.current = setTimeout(() => void flush(), SAVE_AFTER);
  }, [show, flush]);

  // ---------------------------------------------------------------- the two versions
  const play = useCallback(async (on: boolean) => {
    const { dir } = now.current; if (!dir) return;
    switched.current = { on, until: performance.now() + 4000 };
    player?.setKeyframes(dir, { on });
    own.current++;
    try { await callApi('keyframes', 'PATCH', { on, clientId: session.clientId }, dir); }
    catch (error) { editor.flash((error as Error).message, true, false, true); }
    finally { own.current--; }
  }, [player, session.clientId, editor.flash]);
  const choose = useCallback((next: boolean) => {
    if (next === now.current.on) return;
    setOn(next); now.current.on = next; setFailed({});
    if (now.current.server?.shots.length) void flush().then(() => play(next));
  }, [flush, play]);
  // Another project, or a change made elsewhere (Claude, a second window), decides which version plays.
  useEffect(() => { pending.current.clear(); clearTimeout(timer.current); setDocs({}); setFailed({}); setOpen(new Set()); switched.current = null; setOn(false); }, [dir]);
  const served = server?.on;
  useEffect(() => {
    // While a shot is being made, the version chosen here wins (the request that follows says so to the server).
    if (served === undefined || (own.current && served !== now.current.on)) return;
    const mine = switched.current;
    if (mine && mine.on !== served && performance.now() < mine.until) return;
    switched.current = null; setOn(served); if (dir) player?.setKeyframes(dir, { on: served });
  }, [served, dir, player]);

  const make = useCallback(async (id: string) => {
    const { dir, docs } = now.current, before = docs[id];
    setBusy(id); setFailed(f => { const { [id]: _, ...rest } = f; return rest; });
    own.current++; pending.current.delete(id);
    try {
      await callApi('keyframes', 'POST', { shot: id, clientId: session.clientId }, dir);
      if (dir !== now.current.dir) return;
      const after = await read(id);
      if (before) { editor.record({ undo: () => put(id, before), redo: () => put(id, after) }); setLayer(null); setKeys(new Set()); }
      player?.setKeyframes(dir!, { on: now.current.on });
      if (!now.current.on) await play(false); else switched.current = { on: true, until: performance.now() + 4000 };
      return true;
    } catch (error) { if (dir === now.current.dir) setFailed(f => ({ ...f, [id]: (error as Error).message })); }
    finally { own.current--; setBusy(null); }
  }, [session.clientId, read, put, play, player, editor.record]);

  // A layer that is gone (deleted in the code, undone) is no longer picked.
  useEffect(() => { if (layer && doc && !doc.layers.some(l => l.id === layer)) { setLayer(null); setKeys(new Set()); } }, [doc, layer]);
  // The panel opens on the shot under the playhead: read its layers, or make them the first time.
  useEffect(() => {
    if (!active || !shot || playing || busy || docs[shot] || failed[shot]) return;
    const wait = setTimeout(() => {
      if (!made) { void make(shot); return; }
      read(shot).catch((error: Error) => setFailed(f => ({ ...f, [shot]: error.message })));
    }, 150);
    return () => clearTimeout(wait);
  }, [active, shot, playing, busy, docs, failed, made, make, read]);

  // A version published by someone else may hold other keyframes for the same code: the scene on screen stays, so it is told.
  const seen = useRef<{ dir: string | undefined; version: string | undefined }>({ dir: undefined, version: undefined });
  useEffect(() => {
    const last = seen.current; seen.current = { dir, version };
    if (last.dir !== dir || !last.version || last.version === version || own.current || pending.current.size) return;
    for (const id of now.current.server?.shots ?? []) void read(id).catch(() => {});
  }, [dir, version, read]);

  // ---------------------------------------------------------------- edits
  /** Change the open shot's document; undone with ⌘Z like everything else. */
  const edit = useCallback((change: (next: MotionDoc) => void) => {
    const before = shot ? now.current.docs[shot] : undefined; if (!before || !shot) return undefined;
    const next = cloneDoc(before); change(next); dropUnusedModels(next); put(shot, next);
    editor.record({ undo: () => put(shot, before), redo: () => put(shot, next) });
    return next;
  }, [shot, put, editor.record]);
  /** A drag: `move` always starts from the document as it was, `end` saves it as one change. */
  const drag = useCallback(() => {
    const before = shot ? now.current.docs[shot] : undefined; if (!before || !shot) return null;
    let last: MotionDoc | null = null;
    return {
      move<R>(change: (next: MotionDoc, before: MotionDoc) => R): R { const next = cloneDoc(before), result = change(next, before); last = next; show(shot, next); return result; },
      end() { const next = last; if (!next) return; put(shot, next); editor.record({ undo: () => put(shot, before), redo: () => put(shot, next) }); },
    };
  }, [shot, show, put, editor.record]);

  const pick = useCallback((id: string | null) => {
    setLayer(id); setKeys(new Set());
    const doc = shot ? now.current.docs[shot] : undefined;
    if (id && doc) setOpen(o => { const missing = [id, ...parentsOf(doc, id)].filter(p => !o.has(p)); return missing.length ? new Set([...o, ...missing]) : o; });
  }, [shot]);
  const toggleOpen = useCallback((id: string) => setOpen(o => { const next = new Set(o); if (!next.delete(id)) next.add(id); return next; }), []);
  const removeKeys = useCallback(() => { edit(next => deleteKeys(next, keys)); setKeys(new Set()); }, [edit, keys]);

  const remove = useCallback((id: string) => { edit(next => removeLayer(next, id)); setLayer(null); setKeys(new Set()); }, [edit]);
  const toggleHidden = useCallback((id: string) => edit(next => { const l = next.layers.find(x => x.id === id); if (!l) return; if (l.hidden) delete l.hidden; else l.hidden = true; }), [edit]);

  useKeydown(e => {
    if (ignoreKey(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.code === 'Delete' || e.code === 'Backspace') && (keys.size || layer) && !editor.media) { e.preventDefault(); if (keys.size) removeKeys(); else remove(layer!); }
    else if (e.key === 'Escape') { if (keys.size) setKeys(new Set()); else setLayer(null); }
  }, { enabled: active });

  /** The shot's own clock at film time `t`, and back. */
  const length = doc?.timeline.duration ?? 1, spanLength = span ? Math.max(1e-6, span.end - span.start) : 1, start = span?.start ?? 0;
  const local = useCallback((t: number) => Math.min(length, Math.max(0, (t - start) / spanLength * length)), [length, spanLength, start]);
  const film = useCallback((t: number) => start + t / length * spanLength, [length, spanLength, start]);

  return { on, active, choose, span, shot, doc, made, busy, error: shot ? failed[shot] : undefined, make, flush, retry: () => shot && setFailed({}),
    href: shot ? fileUrl(shot) : '', layer, pick, keys, setKeys, removeKeys, remove, toggleHidden, spans, open, toggleOpen, edit, drag, local, film };
}
export type Keyframes = ReturnType<typeof useKeyframes>;
