import { useEffect, useMemo, useRef } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: false });

let compteur = 0;

/** Rendu Markdown assaini (DOMPurify) : aucun script ni gestionnaire d'événement ne passe. Mermaid chargé à la demande. */
export function Markdown({ source, className = '' }: { source: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => {
    // Retire le frontmatter YAML de l'affichage, puis le présente dans un bloc discret.
    let texte = source;
    let entete = '';
    const m = texte.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    if (m) {
      entete = m[1];
      texte = texte.slice(m[0].length);
    }
    const brut = marked.parse(texte, { async: false }) as string;
    const propre = DOMPurify.sanitize(brut, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input', 'iframe'], FORBID_ATTR: ['style'] });
    const blocEntete = entete ? `<dl class="frontmatter">${DOMPurify.sanitize(entete.split('\n').map((l) => { const i = l.indexOf(':'); return i > 0 ? `<dt>${escape(l.slice(0, i))}</dt><dd>${escape(l.slice(i + 1).trim())}</dd>` : ''; }).join(''))}</dl>` : '';
    return blocEntete + propre;
  }, [source]);

  useEffect(() => {
    const blocs = ref.current?.querySelectorAll<HTMLElement>('pre > code.language-mermaid');
    if (!blocs?.length) return;
    let annule = false;
    void import('mermaid').then(async ({ default: mermaid }) => {
      const sombre = window.matchMedia('(prefers-color-scheme: dark)').matches;
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: sombre ? 'dark' : 'neutral', fontFamily: 'inherit' });
      for (const code of blocs) {
        if (annule) return;
        try {
          const { svg } = await mermaid.render(`mermaid-${++compteur}`, code.textContent ?? '');
          const div = document.createElement('div');
          div.className = 'mermaid-rendu';
          div.innerHTML = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ['foreignObject'] });
          code.parentElement?.replaceWith(div);
        } catch {
          /* on garde le code source */
        }
      }
    });
    return () => {
      annule = true;
    };
  }, [html]);

  return <div ref={ref} className={`markdown ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

function escape(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
