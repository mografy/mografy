// The shot's layers as code, beside the picture, both ways: an edit in the code changes the layers, and whatever changes
// the layers (a drag, a card, undo, Claude) shows in the code.
import { useEffect, useRef, useState } from 'react';
import type { MotionDoc, PropKey } from '@mografy/motion/model/types.ts';
import { keyRef, trackOf } from '@mografy/motion/model/timeline.ts';
import { applyCode, codeAt, CodeError, codeNames, readCode, writeCode } from './keyframe-code.js';
import type { CodeEditor } from './code-editor.js';
import type { CodeFilm } from './keyframe-code.js';
import { useT } from './i18n.js';
import type { Keyframes } from './useKeyframes.js';

const TYPED = 250, FOLLOW = 60;
const propOf = (word: string) => (word === 'turn' ? 'filmTime' : word) as PropKey;

export function CodePane({ k, doc, title, onSeek }: { k: Keyframes; doc: MotionDoc; title: string; onSeek(t: number): void }) {
  const t = useT(), box = useRef<HTMLDivElement>(null), [editor, setEditor] = useState<CodeEditor | null>(null), [problem, setProblem] = useState('');
  /** The document the text says, and what reading that text gave. */
  const said = useRef<{ doc: MotionDoc; film: CodeFilm | null }>({ doc, film: null }), typing = useRef(false), fromCode = useRef(false), missed = useRef(false);
  const timers = useRef<{ typed?: ReturnType<typeof setTimeout>; follow?: ReturnType<typeof setTimeout> }>({});
  const now = useRef({ k, doc, editor, t, onSeek }); now.current = { k, doc, editor, t, onSeek };

  const mark = (show: boolean) => {
    const { k, doc, editor } = now.current, { film } = said.current; if (!editor || !film) return;
    const label = k.layer ? codeNames(doc).get(k.layer) : undefined, layer = label ? film.all.get(label) : undefined;
    // A layer just added is picked before the code has it: it is shown once it is there.
    missed.current = show && !!label && !layer;
    const keys = layer ? Object.entries(layer.props).flatMap(([word, p]) => (p.keys ?? []).filter((_, i) => { const at = trackOf(doc, k.layer!, propOf(word))?.[i]; return at && k.keys.has(keyRef(k.layer!, propOf(word), at.t)); })) : [];
    editor.mark(layer ?? null, keys, show);
  };
  const follow = () => {
    const { doc, editor } = now.current; if (!editor || (typing.current && editor.focused()) || said.current.doc === doc) return;
    clearTimeout(timers.current.typed); typing.current = false;
    const text = writeCode(doc); editor.follow(text); said.current = { doc, film: readCode(text) }; editor.flag(null); setProblem(''); mark(missed.current);
  };
  /** Typed text becomes layers once it reads; until then the mistake is marked and the picture stays. */
  const apply = () => {
    const { k, doc, editor, t } = now.current; if (!editor) return;
    clearTimeout(timers.current.typed);
    try {
      const film = readCode(editor.text()), next = applyCode(doc, film);
      typing.current = false; editor.flag(null); setProblem('');
      if (!next) { said.current = { doc, film }; mark(false); return; }
      said.current = { doc: k.edit(d => { Object.assign(d, next); }) ?? next, film };
    } catch (error) {
      if (!(error instanceof CodeError)) throw error;
      const message = (t.kfProblem[error.problem] ?? t.kfProblem.syntax!)(error.about);
      editor.flag({ from: error.from, to: error.to, message }); setProblem(message);
    }
  };
  const place = (at: number) => {
    const { k, doc, onSeek } = now.current, { film } = said.current; if (typing.current || !film) return;
    const found = codeAt(film, at), id = found ? [...codeNames(doc)].find(([, label]) => label === found.label)?.[0] : undefined; if (!found || !id) return;
    fromCode.current = true; if (k.layer !== id) k.pick(id);
    const prop = found.prop ? propOf(found.prop) : undefined, key = prop && found.key !== undefined ? trackOf(doc, id, prop)?.[found.key] : undefined;
    k.setKeys(new Set(key ? [keyRef(id, prop!, key.t)] : [])); if (key) onSeek(k.film(key.t));
  };
  const calls = useRef({ apply, place }); calls.current = { apply, place };

  useEffect(() => {
    let open: CodeEditor | undefined, gone = false;
    void import('./code-editor.js').then(({ openCode }) => {
      if (gone || !box.current) return;
      const { doc, t } = now.current, text = writeCode(doc);
      said.current = { doc, film: readCode(text) };
      open = openCode(box.current, text, { label: t.kfCodeOf(title), phrases: t.kfFind,
        onEdit: () => { typing.current = true; clearTimeout(timers.current.typed); timers.current.typed = setTimeout(() => calls.current.apply(), TYPED); }, onPlace: at => calls.current.place(at) });
      setEditor(open);
    });
    const { current: waiting } = timers;
    return () => { gone = true; if (typing.current) calls.current.apply(); clearTimeout(waiting.typed); clearTimeout(waiting.follow); open?.close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A drag changes the document on every move: the code keeps up a few times a second.
  useEffect(() => {
    if (said.current.doc === doc || timers.current.follow) return;
    timers.current.follow = setTimeout(() => { delete timers.current.follow; follow(); }, FOLLOW);
  });
  useEffect(() => { const show = !fromCode.current; fromCode.current = false; mark(show); }, [editor, k.layer, k.keys]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="kf-code">
    <div className="kf-code-box" ref={box} onKeyDown={e => e.stopPropagation()}>{editor ? null : <p>{t.kfCodeLoading}</p>}</div>
    {problem ? <p className="kf-problem" role="status">{problem}</p> : null}
  </div>;
}
