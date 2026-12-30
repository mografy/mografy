// The code beside the picture: CodeMirror, loaded the first time the code is shown.
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import type { CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { setDiagnostics } from '@codemirror/lint';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { Annotation, EditorState, StateEffect, StateField, Transaction } from '@codemirror/state';
import type { Text } from '@codemirror/state';
import { Decoration, drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, WidgetType } from '@codemirror/view';
import { tags as tag } from '@lezer/highlight';
import { CODE_EASES, CODE_PROPS, CODE_WORDS, textChange } from './keyframe-code.js';

const colours = HighlightStyle.define([
  { tag: [tag.keyword, tag.moduleKeyword, tag.definitionKeyword], color: '#7fb4ff' }, { tag: tag.string, color: '#8fd6a5' }, { tag: [tag.number, tag.bool], color: '#f3b27a' }, { tag: tag.comment, color: '#8a949a' },
  { tag: [tag.function(tag.variableName), tag.variableName], color: '#5fdccd' }, { tag: [tag.propertyName, tag.definition(tag.propertyName)], color: '#c9d3d9' }, { tag: tag.invalid, color: '#ff8269' },
]);
const look = EditorView.theme({
  '&': { height: '100%', fontSize: '12.5px', background: 'transparent', color: 'var(--text)' }, '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "PingFang TC", "Noto Sans TC", monospace', lineHeight: '1.7' }, '.cm-content': { padding: '8px 0 40px' },
  '.cm-gutters': { background: 'var(--ui)', color: 'var(--faint)', border: '0' }, '.cm-activeLine': { background: '#ffffff08' }, '.cm-activeLineGutter': { background: 'transparent', color: 'var(--text)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { background: '#1f5a66 !important' }, '.cm-cursor': { borderLeftColor: 'var(--signal)', borderLeftWidth: '2px' }, '.cm-selectionMatch': { background: '#ffffff1a' }, '&.cm-focused .cm-matchingBracket': { background: '#ffffff1f' },
  '.cm-tooltip': { border: '1px solid var(--line)', borderRadius: '8px', background: 'var(--ui-raised)', color: 'var(--text)', overflow: 'hidden' }, '.cm-tooltip-autocomplete ul li': { padding: '3px 10px !important' }, '.cm-tooltip-autocomplete ul li[aria-selected]': { background: 'var(--ui-hover)', color: 'var(--text)' },
  '.cm-diagnostic-error': { borderLeft: '3px solid var(--error)', padding: '6px 10px', fontFamily: 'inherit' }, '.cm-foldPlaceholder': { background: 'var(--ui-hover)', border: '0', color: 'var(--muted)', padding: '0 6px' },
  '.cm-panels': { background: 'var(--ui-raised)', color: 'inherit' }, '.cm-panel.cm-search': { padding: '8px 30px 8px 10px' }, '.cm-textfield': { background: 'var(--canvas)', border: '1px solid var(--line)', borderRadius: '6px', color: 'inherit' }, '.cm-button': { background: 'var(--ui-hover)', backgroundImage: 'none', border: '0', borderRadius: '6px', color: 'inherit' },
  '.kf-code-layer': { background: 'color-mix(in srgb, var(--signal) 9%, transparent)' }, '.kf-code-key': { background: 'color-mix(in srgb, var(--signal) 38%, transparent)', borderRadius: '3px' },
  '.kf-code-swatch': { display: 'inline-block', width: '10px', height: '10px', marginRight: '5px', borderRadius: '3px', boxShadow: 'inset 0 0 0 1px #ffffff40', verticalAlign: '-1px' }, '.kf-code-more': { color: 'var(--faint)' },
}, { dark: true });

/** Changes made here to follow the document: not typing, and not in this editor's own undo. */
const following = Annotation.define<boolean>();
class Swatch extends WidgetType {
  constructor(readonly colour: string) { super(); }
  override eq(other: Swatch) { return other.colour === this.colour; }
  toDOM() { const el = document.createElement('span'); el.className = 'kf-code-swatch'; el.style.background = this.colour; return el; }
}
class More extends WidgetType { override eq() { return true; } toDOM() { const el = document.createElement('span'); el.className = 'kf-code-more'; el.textContent = '…'; return el; } }
const LONG = 60;
/** A colour gets its swatch; the rest of a long outline is not worth the lines it would take. */
const dress = (doc: Text) => Decoration.set([...doc.toString().matchAll(/'(#[0-9a-f]{3,8})'|\bd: '([^'\n]*)'|\[[\d.]+, '(M[^'\n]*)'/gi)].flatMap(m => {
  if (m[1]) return [Decoration.widget({ widget: new Swatch(m[1]), side: -1 }).range(m.index)];
  const path = m[2] ?? m[3] ?? ''; if (path.length <= LONG) return [];
  const end = m.index + m[0].length - 1; return [Decoration.replace({ widget: new More() }).range(end - path.length + 28, end)];
}), true);
const dressed = StateField.define({ create: s => dress(s.doc), update: (v, tr) => tr.docChanged ? dress(tr.newDoc) : v, provide: f => [EditorView.decorations.from(f), EditorView.atomicRanges.of(view => view.state.field(f))] });
const setMarks = StateEffect.define<ReturnType<typeof Decoration.set>>();
const marks = StateField.define({ create: () => Decoration.none, update(v, tr) { v = v.map(tr.changes); for (const e of tr.effects) if (e.is(setMarks)) v = e.value; return v; }, provide: f => EditorView.decorations.from(f) });

const list = (words: readonly string[], type: string) => words.map(label => ({ label, type }));
const EASES = list(CODE_EASES, 'enum'), PROPS = list(CODE_PROPS, 'property'), WORDS = list(CODE_WORDS, 'function');
const complete = (c: CompletionContext) => {
  const quoted = c.matchBefore(/'\w*/); if (quoted) return /\[[^[\]]*,[^[\]]*,\s*$/.test(c.state.sliceDoc(Math.max(0, quoted.from - 80), quoted.from)) ? { from: quoted.from + 1, options: EASES, validFor: /^\w*$/ } : null;
  const word = c.matchBefore(/\w+/); if (!word) return null;
  const before = c.state.sliceDoc(Math.max(0, word.from - 80), word.from);
  return /[{,]\s*$/.test(before) && !/\[[^\]]*$/.test(before) && !/\),\s*$/.test(before) ? { from: word.from, options: PROPS, validFor: /^\w*$/ } : /[[,:]\s*$/.test(before) ? { from: word.from, options: WORDS, validFor: /^\w*$/ } : null;
};

export interface CodeEditor {
  text(): string; focused(): boolean;
  /** Follow the document: the smallest change, the caret and the scroll stay. */
  follow(text: string): void;
  /** The picked layer's lines and the picked keyframes; `show` scrolls to the first when it is out of sight. */
  mark(layer: { from: number; to: number } | null, keys: { from: number; to: number }[], show: boolean): void;
  flag(problem: { from: number; to: number; message: string } | null): void;
  close(): void;
}
export function openCode(parent: HTMLElement, text: string, options: { label: string; phrases: Record<string, string>; onEdit(): void; onPlace(at: number): void }): CodeEditor {
  const view = new EditorView({ parent, state: EditorState.create({ doc: text, extensions: [
    lineNumbers(), foldGutter(), history(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(), autocompletion({ override: [complete] }), highlightActiveLine(), highlightActiveLineGutter(), highlightSelectionMatches(), search({ top: true }),
    keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
    javascript({ typescript: true }), syntaxHighlighting(colours), look, EditorState.phrases.of(options.phrases), EditorState.tabSize.of(2), EditorView.lineWrapping, dressed, marks,
    EditorView.contentAttributes.of({ 'aria-label': options.label }),
    EditorView.updateListener.of(u => {
      if (u.transactions.some(tr => tr.annotation(following))) return;
      if (u.docChanged) options.onEdit();
      else if (u.selectionSet && u.transactions.some(tr => tr.isUserEvent('select'))) options.onPlace(u.state.selection.main.head);
    }),
  ] }) });
  const size = (r: { from: number; to: number }) => ({ from: Math.min(r.from, view.state.doc.length), to: Math.min(r.to, view.state.doc.length) });
  return {
    text: () => view.state.doc.toString(), focused: () => view.hasFocus, close: () => view.destroy(),
    follow(next) { const changes = textChange(view.state.doc.toString(), next); if (changes) view.dispatch({ changes, annotations: [following.of(true), Transaction.addToHistory.of(false)] }); },
    mark(layer, keys, show) {
      const { doc } = view.state, ranges = [];
      if (layer) { const { from, to } = size(layer), last = doc.lineAt(to).number; for (let n = doc.lineAt(from).number; n <= last; n++) ranges.push(Decoration.line({ class: 'kf-code-layer' }).range(doc.line(n).from)); }
      for (const k of keys.map(size)) if (k.to > k.from) ranges.push(Decoration.mark({ class: 'kf-code-key' }).range(k.from, k.to));
      const at = keys[0] ?? layer, seen = view.visibleRanges.some(r => at && at.from >= r.from && at.from <= r.to) && !!at && (() => { const c = view.coordsAtPos(size(at).from), box = view.scrollDOM.getBoundingClientRect(); return !!c && c.top >= box.top && c.bottom <= box.bottom; })();
      view.dispatch({ effects: [setMarks.of(Decoration.set(ranges, true)), ...(show && at && !seen ? [EditorView.scrollIntoView(size(at).from, { y: 'start', yMargin: 40 })] : [])] });
    },
    flag(problem) { view.dispatch(setDiagnostics(view.state, problem ? [{ ...size(problem), severity: 'error', message: problem.message }] : [])); },
  };
}
