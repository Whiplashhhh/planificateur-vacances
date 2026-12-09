/** En-tête YAML du SKILL.md (frontmatter), présenté comme une fiche plutôt qu'en texte brut. */
export interface Entete {
  name: string;
  description: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
}

export const sansEntete = (source: string) => source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');

export function EnteteSkill({ entete }: { entete: Entete }) {
  return (
    <dl className="fiche-entete">
      <div><dt>name</dt><dd><code>{entete.name}</code></dd></div>
      <div className="large"><dt>description</dt><dd>{entete.description} <span className="tres-petit muet">({entete.description.length}/1024)</span></dd></div>
      {entete.license && <div><dt>license</dt><dd>{entete.license}</dd></div>}
      {entete.compatibility && <div className="large"><dt>compatibility</dt><dd>{entete.compatibility}</dd></div>}
      {entete.metadata && <div className="large"><dt>metadata</dt><dd>{Object.entries(entete.metadata).map(([k, v]) => <span key={k} className="meta"><code>{k}</code> {v}</span>)}</dd></div>}
    </dl>
  );
}
