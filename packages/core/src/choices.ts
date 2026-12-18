// The choice record of a launch film: the blueprints studied, why the film is what it is (what it sells, to whom, the
// moment, which section came from where) and, for a film made from a sheet, what each line suggested and what was chosen.
// Every export writes it beside the file, so a person can read why the film is what it is and ask for one shot otherwise.
import type { SceneMeta } from './scene-meta.js';

const cell = (s: string | undefined) => (s ?? '').replace(/\|/g, '/').replace(/\n/g, ' ');
/** The record as Markdown, or nothing for a film that gives neither reasoning nor choices. */
export function choiceRecord(meta: Pick<SceneMeta, 'blueprint' | 'choices' | 'reasoning' | 'shots' | 'duration'>): string | undefined {
  const r = meta.reasoning, c = meta.choices ?? [];
  if (!r && !c.length) return undefined;
  const out = [`# Choices: ${meta.blueprint ?? 'launch film'}, ${meta.duration.toFixed(1)} s`, ''];
  if (r) {
    out.push(`- **Blueprints studied**: ${r.studied.join(', ')}`, `- **What it sells**: ${r.sold}`, `- **To whom**: ${r.to}`, `- **The moment**: ${r.moment}`, '');
    if (r.sections?.length) out.push('| Section | From | Why |', '| --- | --- | --- |', ...r.sections.map(s => `| ${s.section} | ${cell(s.from)} | ${cell(s.why)} |`), '');
  }
  if (c.length) {
    const mixed = c.some(x => x.from);
    out.push('To change one shot, name it and the component, as in "S07: detail instead"; only that choice changes.', '',
      `| Shot |${mixed ? ' From |' : ''} Suggested | Chosen | Why |`, `| --- |${mixed ? ' --- |' : ''} --- | --- | --- |`,
      ...c.map(x => `| ${x.shot} |${mixed ? ` ${x.from ?? ''} |` : ''} ${x.options.length > 1 ? x.options.join(', ') : x.options[0] ?? ''} | ${x.chose}${x.options.includes(x.chose) ? '' : ' (departs)'} | ${cell(x.why)} |`), '');
  }
  return out.join('\n');
}
