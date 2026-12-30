// The left rail's Keyframes panel: turning a shot into layers and going back, adding layers, and the film's shots.
// The layers themselves are on the timeline, their values under the picture, and all of it as code beside the picture.
import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowsClockwise';
import { CircleIcon } from '@phosphor-icons/react/dist/csr/Circle';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/csr/DownloadSimple';
import { FilmStripIcon } from '@phosphor-icons/react/dist/csr/FilmStrip';
import { RectangleIcon } from '@phosphor-icons/react/dist/csr/Rectangle';
import { StarIcon } from '@phosphor-icons/react/dist/csr/Star';
import { TextTIcon } from '@phosphor-icons/react/dist/csr/TextT';
import { CubeIcon } from '@phosphor-icons/react/dist/csr/Cube';
import { useState } from 'react';
import { KEYFRAME_MODELS } from '@mografy/core/browser';
import type { KeyframeModel } from '@mografy/core';
import type { FilmSource } from '@mografy/motion/model/types.ts';
import { callApi } from './api.js';
import { useSettings } from './settings.js';
import { addLayer, addModel, layerLabel } from './keyframe-doc.js';
import type { NewLayer } from './keyframe-doc.js';
import type { ScenePlayer } from './player.js';
import { useT } from './i18n.js';
import type { Keyframes } from './useKeyframes.js';

const ADD = [['text', TextTIcon], ['rect', RectangleIcon], ['ellipse', CircleIcon], ['star', StarIcon]] as const;

export function KeyframePanel({ keyframes: k, player, name, ready, onSeek }: { keyframes: Keyframes; player: ScenePlayer | null; name: string; ready: boolean; onSeek(t: number): void }) {
  const t = useT(), zh = useSettings().lang === 'zh', [loading, setLoading] = useState<KeyframeModel | null>(null), [failed, setFailed] = useState(''), { doc, shot, span } = k, title = span?.title || name;
  /** The edits still waiting are saved first, so the file holds what is on screen. */
  const download = async () => {
    await k.flush();
    const a = document.createElement('a'); a.href = k.href; a.download = `${name}-${shot}.mografy`; a.click();
  };
  const add = (kind: NewLayer) => { player?.pause(); let id = ''; k.edit(next => { id = addLayer(next, kind, t.kfNewText); }); k.pick(id); };
  const addThree = async (model: KeyframeModel) => {
    player?.pause(); setLoading(model); setFailed('');
    try {
      const known = doc?.films?.[`model-${model}`], film = known ?? await callApi<FilmSource>('keyframes/model', 'POST', { model });
      let id = ''; k.edit(next => { id = addModel(next, model, KEYFRAME_MODELS[model], film); }); k.pick(id);
    } catch (error) { setFailed((error as Error).message); }
    finally { setLoading(null); }
  };
  return <div className="keyframe-panel">
    <header><h2>{t.railTabs.keyframes}</h2>{k.on && doc && k.busy !== shot ? <div>
      <button type="button" className="icon-button" aria-label={t.kfAgain} title={`${t.kfAgain}：${t.kfAgainHint}`} disabled={!!k.busy} onClick={() => { player?.pause(); void k.make(shot!).then(ok => { if (ok) player?.draw(); }); }}><ArrowsClockwiseIcon size={16} /></button>
      <button type="button" className="icon-button" aria-label={t.kfDownload} title={t.kfDownloadHint} onClick={() => void download()}><DownloadSimpleIcon size={16} /></button>
    </div> : null}</header>
    {!k.on ? <div className="kf-status"><p>{t.kfIntro}</p><button type="button" className="kf-start" disabled={!ready} onClick={() => k.choose(true)}>{t.kfStart}</button></div> : <>
    <div className="kf-version"><span title={title}>{title}</span><button type="button" className="text-button" title={t.kfBackHint} onClick={() => k.choose(false)}>{t.kfBack}</button></div>
    {k.busy ? <div className="kf-status" role="status"><b>{t.kfMaking(title)}</b><p>{t.kfMakingHint}</p><i className="kf-progress" /></div>
      : k.error ? <div className="kf-status error" role="alert"><b>{t.kfFailed}</b><p>{k.error}</p><button type="button" onClick={k.retry}>{t.kfRetry}</button></div>
      : !doc ? <div className="kf-status" role="status"><p>{t.kfLoading}</p></div>
      : <>
        <section className="kf-add"><h3>{t.kfAdd}</h3><div>{ADD.map(([kind, Icon]) => <button type="button" key={kind} onClick={() => add(kind)}><Icon size={16} />{t.kfKinds[kind]}</button>)}</div></section>
        <section className="kf-add"><h3>{t.kfAddModel}</h3><div>{(Object.keys(KEYFRAME_MODELS) as KeyframeModel[]).map(m => <button type="button" key={m} data-model={m} disabled={!!loading} aria-busy={loading === m} onClick={() => void addThree(m)}><CubeIcon size={16} />{layerLabel(KEYFRAME_MODELS[m], zh)}</button>)}</div>
          {failed ? <p className="kf-problem" role="alert">{failed}</p> : null}</section>
      </>}
    {k.spans.length > 1 ? <section className="kf-shots"><h3>{t.kfShots}</h3><ul>{k.spans.map((s, i) => <li key={s.id}><button type="button" className={s.id === shot ? 'current' : ''} aria-current={s.id === shot} title={s.title} onClick={() => onSeek(s.start)}><FilmStripIcon size={14} /><span>{s.title || `S${String(i + 1).padStart(2, '0')}`}</span></button></li>)}</ul></section> : null}
    </>}
  </div>;
}
