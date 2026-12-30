import { useEffect, useRef, useState } from 'react';
import { apiPath, uploadApi } from './api.js';
import type { RefObject } from 'react';
import type { ParameterValues, Snapshot } from '@mografy/core';
import { ScenePlayer } from './player.js';
import type { Session } from './session.js';

/** Owns player creation, project/version loading, and externally requested seeks. */
export function useScenePlayer(stage: RefObject<HTMLDivElement | null>, snapshot: Snapshot | null, values: ParameterValues, seek: Session['seek']) {
  const [player, setPlayer] = useState<ScenePlayer | null>(null);
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const shownLook = useRef<string | undefined>(undefined);
  const started = useRef<string | undefined>(undefined);
  const messageTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const player = new ScenePlayer(stage.current!);
    setPlayer(player);
    const unlock = () => { void player.enableSound(); };
    document.addEventListener('pointerdown', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });
    return () => {
      player.dispose(); clearTimeout(messageTimer.current);
      document.removeEventListener('pointerdown', unlock); document.removeEventListener('keydown', unlock);
    };
  }, [stage]);
  const dir = snapshot?.projectDir, version = snapshot?.scene?.version, look = snapshot?.scene?.look, project = snapshot?.project;
  const spec = JSON.stringify(project);
  useEffect(() => { started.current = undefined; setError(''); setMessage(''); clearTimeout(messageTimer.current); }, [dir]);
  useEffect(() => {
    if (!player || !version || !project || !dir) return;
    let cancelled = false;
    const previous = player.version;
    // A project always opens at 0s; live edits to the same project keep the playhead where it is.
    // Opening another project: its saved thumbnail covers the stage until its film is ready.
    if (started.current !== dir) { player.pause(); player.seek(0); player.showPoster(apiPath(`projects/thumb?dir=${encodeURIComponent(dir)}`)); }
    void player.load(version, project, values, dir, look).then(() => {
      if (cancelled) return;
      setError('');
      // A project opens paused; it plays only when asked.
      if (started.current !== dir) started.current = dir;
      // A save that leaves the picture's code alone (keyframes, subtitles) is not a new version to announce.
      const sameLook = !!look && shownLook.current === look; shownLook.current = look;
      if (previous && previous !== version && !sameLook) {
        setMessage(version.slice(0, 7));
        clearTimeout(messageTimer.current);
        messageTimer.current = setTimeout(() => setMessage(''), 2600);
      }
    }, error => { if (!cancelled) { player.hidePoster(); setError(error instanceof Error ? error.message : String(error)); } });
    return () => { cancelled = true; };
  }, [player, dir, version, spec]);
  // Once the film stands still on screen, send the project list its picture; the server draws one itself when none comes.
  const wanted = snapshot?.thumbnailWanted, revision = snapshot?.revision;
  useEffect(() => {
    if (!player || !wanted || !version || !revision || !dir) return;
    let cancelled = false, timer: ReturnType<typeof setTimeout>;
    const send = async () => {
      const png = document.hidden ? null : await player.thumbnail(version);
      if (cancelled) return;
      if (!png) { timer = setTimeout(() => void send(), 1000); return; }
      await uploadApi(`thumb?version=${version}&revision=${revision}`, png, 'image/png', dir).catch(() => {});
    };
    timer = setTimeout(() => void send(), 800);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [player, wanted, version, revision, dir]);
  useEffect(() => { player?.setParams(values); }, [player, values]);
  useEffect(() => { if (seek) { player?.pause(); player?.seek(seek.t); } }, [player, seek]);
  return { player, error, message };
}
