// The choice record of a film made from a rhythm sheet: what each line allowed, what was chosen and why. Every export
// writes it beside the file, so a person can read why the film is what it is and ask for one shot to be chosen otherwise.
import type { SceneMeta } from './scene-meta.js';

/** The record as Markdown, or nothing for a film that was not made from a sheet. */
export function choiceRecord(meta: Pick<SceneMeta, 'blueprint' | 'choices' | 'shots' | 'duration'>): string | undefined {
  if (!meta.choices?.length) return undefined;
  const rows = meta.choices.map(c => `| ${c.shot} | ${c.options.length > 1 ? c.options.join(', ') : 'fixed'} | ${c.chose} | ${(c.why ?? '').replace(/\|/g, '/')} |`);
  return [`# Choices: ${meta.blueprint ?? 'rhythm sheet'}, ${meta.duration.toFixed(1)} s`, '', 'To change one shot, name it and the component, as in "S07: detail instead"; only that choice changes.', '',
    '| Shot | Allowed | Chosen | Why |', '| --- | --- | --- | --- |', ...rows, ''].join('\n');
}
