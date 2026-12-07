import { useCallback, useEffect, useMemo, useState } from 'react';
import { get, messageErreur, patch, post, put } from '../api.ts';
import { useToast } from '../composants/Toasts.tsx';
import { Alerte, Bouton, Modale, dateRelative } from '../composants/ui.tsx';

interface Invitation { id: number; indice: string; note: string; cree_le: string; utilise_le: string | null; revoque_le: string | null; utilisePar: string | null }
interface Compte { id: number; pseudo: string; identifiant: string; role: string; actif: boolean; cree_le: string; derniere_connexion: string | null; appelsAujourdhui: number; plans: number }
interface Appel { id: number; pseudo: string; user_id: number; planTitre: string | null; type: string; statut: string; modele: string; debut: string; duree_ms: number | null; tokens_entree: number; tokens_cache: number; tokens_sortie: number; tokens_raisonnement: number; relance_num: number; code_erreur: string | null }
interface Stats { depuis: string; jours: number; lignes: { jour: string; pseudo: string; n: number }[]; parStatut: { statut: string; n: number }[] }
interface Reglages { quotaUtilisateur: number; quotaGlobal: number; maxSimultaneGlobal: number; maxSimultaneUtilisateur: number }

const ONGLETS = [['invitations', 'Invitations'], ['comptes', 'Comptes'], ['journal', 'Journal IA'], ['quotas', 'Quotas']] as const;
const STATUTS: Record<string, string> = { succes: 'Succès', echec: 'Échec', quota: 'Quota dépassé', timeout: 'Délai dépassé', limite_abonnement: 'Limite abonnement', en_cours: 'En cours' };
const TYPES: Record<string, string> = { questions: 'Questions', formalisation: 'Formalisation', generation: 'Génération', relance: 'Relance', lecon: 'Leçon', edition_skill: 'Correction du skill' };
const COULEURS = ['#4352c9', '#e8643c', '#18794e', '#9a5b00', '#8e2fa6', '#0f6e78'];
const nb = (n: number) => n.toLocaleString('fr-FR');

function Graphique({ stats }: { stats: Stats }) {
  const jours = useMemo(() => {
    const out: string[] = [];
    const d = new Date(`${stats.depuis}T12:00:00`);
    for (let i = 0; i < stats.jours; i++) { out.push(d.toISOString().slice(0, 10)); d.setDate(d.getDate() + 1); }
    return out;
  }, [stats]);
  const personnes = [...new Set(stats.lignes.map((l) => l.pseudo))];
  const max = Math.max(1, ...jours.map((j) => stats.lignes.filter((l) => l.jour === j).reduce((s, l) => s + l.n, 0)));
  const H = 140;
  const L = 100 / jours.length;
  return (
    <figure className="graphique">
      <figcaption className="petit muet">Appels à Codex par jour et par compte ({stats.jours} derniers jours)</figcaption>
      <svg viewBox={`0 0 100 ${H + 18}`} preserveAspectRatio="none" role="img" aria-label="Histogramme des appels par jour">
        {[0.5, 1].map((f) => <line key={f} x1="0" x2="100" y1={H - H * f} y2={H - H * f} className="grille" />)}
        {jours.map((j, i) => {
          let y = H;
          return (
            <g key={j}>
              {personnes.map((p, k) => {
                const n = stats.lignes.find((l) => l.jour === j && l.pseudo === p)?.n ?? 0;
                const h = (n / max) * (H - 6);
                y -= h;
                return n ? <rect key={p} x={i * L + L * 0.18} width={L * 0.64} y={y} height={h} fill={COULEURS[k % COULEURS.length]} rx="0.6"><title>{`${p} · ${j} : ${n}`}</title></rect> : null;
              })}
            </g>
          );
        })}
      </svg>
      <div className="rangee tres-petit" style={{ justifyContent: 'space-between' }}><span>{jours[0]?.slice(5).split('-').reverse().join('/')}</span><span>max {max}/jour</span><span>{jours.at(-1)?.slice(5).split('-').reverse().join('/')}</span></div>
      <div className="rangee tres-petit">{personnes.map((p, k) => <span key={p} className="rangee" style={{ '--g': '5px' } as React.CSSProperties}><span className="puce" style={{ background: COULEURS[k % COULEURS.length] }} />{p}</span>)}</div>
    </figure>
  );
}

export function Admin() {
  const toast = useToast();
  const [onglet, setOnglet] = useState<(typeof ONGLETS)[number][0]>('invitations');
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [comptes, setComptes] = useState<Compte[]>([]);
  const [appels, setAppels] = useState<Appel[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [reglages, setReglages] = useState<Reglages | null>(null);
  const [note, setNote] = useState('');
  const [nouveauCode, setNouveauCode] = useState<string | null>(null);
  const [filtres, setFiltres] = useState({ user: '', du: '', au: '', statut: '' });

  const charger = useCallback(async () => {
    try {
      if (onglet === 'invitations') setInvitations(await get('/api/admin/invitations'));
      if (onglet === 'comptes') setComptes(await get('/api/admin/utilisateurs'));
      if (onglet === 'journal') {
        const q = new URLSearchParams(Object.entries(filtres).filter(([, v]) => v));
        setAppels(await get(`/api/admin/appels?${q}`));
        setStats(await get('/api/admin/stats?jours=14'));
        if (!comptes.length) setComptes(await get('/api/admin/utilisateurs'));
      }
      if (onglet === 'quotas') setReglages(await get('/api/admin/reglages'));
    } catch (e) {
      toast(messageErreur(e), 'erreur');
    }
  }, [onglet, filtres, toast]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void charger();
  }, [charger]);

  const total = appels.reduce((s, a) => s + a.tokens_entree + a.tokens_sortie, 0);

  return (
    <div className="conteneur page">
      <h1>Administration</h1>
      <div className="segmente onglets" role="tablist" aria-label="Sections">
        {ONGLETS.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={onglet === k} aria-pressed={onglet === k} onClick={() => setOnglet(k)}>{l}</button>)}
      </div>

      {onglet === 'invitations' && (
        <section className="pile" style={{ '--g': '16px', marginTop: 20 } as React.CSSProperties}>
          <form className="carte rangee" onSubmit={async (e) => { e.preventDefault(); try { const r = await post<{ code: string }>('/api/admin/invitations', { note }); setNouveauCode(r.code); setNote(''); void charger(); } catch (err) { toast(messageErreur(err), 'erreur'); } }}>
            <label className="champ" style={{ flex: 1, minWidth: 220 }}><span className="etiquette">Note (pour qui ?)</span><input className="saisie" value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : pour le prof" /></label>
            <Bouton type="submit" variante="primaire" style={{ alignSelf: 'flex-end' }}>Générer un code</Bouton>
          </form>
          <div className="carte tableau-defilant">
            <table className="tableau">
              <thead><tr><th>Code</th><th>Note</th><th>Créé</th><th>État</th><th /></tr></thead>
              <tbody>
                {invitations.map((i) => (
                  <tr key={i.id}>
                    <td><code>…{i.indice}</code></td>
                    <td>{i.note || <span className="muet">—</span>}</td>
                    <td>{dateRelative(i.cree_le)}</td>
                    <td>{i.utilisePar ? <span className="badge badge-accepte">Utilisé par {i.utilisePar}</span> : i.revoque_le ? <span className="badge badge-erreur">Révoqué</span> : <span className="badge badge-questions">Disponible</span>}</td>
                    <td>{!i.utilisePar && !i.revoque_le && <Bouton taille="petit" variante="danger" onClick={async () => { await post(`/api/admin/invitations/${i.id}/revoquer`); void charger(); }}>Révoquer</Bouton>}</td>
                  </tr>
                ))}
                {!invitations.length && <tr><td colSpan={5} className="muet centre">Aucun code pour l'instant.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {onglet === 'comptes' && (
        <section className="carte tableau-defilant" style={{ marginTop: 20 }}>
          <table className="tableau">
            <thead><tr><th>Compte</th><th>Rôle</th><th>Créé</th><th>Dernière connexion</th><th>Plannings</th><th>IA aujourd'hui</th><th>Actif</th></tr></thead>
            <tbody>
              {comptes.map((c) => (
                <tr key={c.id} className={c.actif ? '' : 'inactif'}>
                  <td><strong>{c.pseudo}</strong><div className="tres-petit muet">@{c.identifiant}</div></td>
                  <td>{c.role === 'admin' ? 'Admin' : 'Membre'}</td>
                  <td>{dateRelative(c.cree_le)}</td>
                  <td>{c.derniere_connexion ? dateRelative(c.derniere_connexion) : '—'}</td>
                  <td>{c.plans}</td>
                  <td>{c.appelsAujourdhui}</td>
                  <td>
                    <label className="interrupteur">
                      <input type="checkbox" checked={c.actif} disabled={c.role === 'admin'} onChange={async (e) => { try { await patch(`/api/admin/utilisateurs/${c.id}`, { actif: e.target.checked }); void charger(); } catch (err) { toast(messageErreur(err), 'erreur'); } }} aria-label={`Compte de ${c.pseudo} actif`} />
                      <span>{c.actif ? 'Oui' : 'Non'}</span>
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {onglet === 'journal' && (
        <section className="pile" style={{ '--g': '16px', marginTop: 20 } as React.CSSProperties}>
          <div className="grille-admin">
            <div className="carte">{stats ? <Graphique stats={stats} /> : null}</div>
            <div className="carte pile" style={{ '--g': '8px' } as React.CSSProperties}>
              <h3 style={{ margin: 0 }}>Sur 14 jours</h3>
              {stats?.parStatut.map((s) => <div key={s.statut} className="rangee petit"><span>{STATUTS[s.statut] ?? s.statut}</span><span className="espace" /><strong>{s.n}</strong></div>)}
              <div className="rangee petit muet"><span>Tokens (liste affichée)</span><span className="espace" /><span>{nb(total)}</span></div>
            </div>
          </div>
          <div className="rangee carte filtres">
            <label className="mini-champ">Compte<select className="saisie" value={filtres.user} onChange={(e) => setFiltres({ ...filtres, user: e.target.value })}><option value="">Tous</option>{comptes.map((c) => <option key={c.id} value={c.id}>{c.pseudo}</option>)}</select></label>
            <label className="mini-champ">Du<input type="date" className="saisie" value={filtres.du} onChange={(e) => setFiltres({ ...filtres, du: e.target.value })} /></label>
            <label className="mini-champ">Au<input type="date" className="saisie" value={filtres.au} onChange={(e) => setFiltres({ ...filtres, au: e.target.value })} /></label>
            <label className="mini-champ">Statut<select className="saisie" value={filtres.statut} onChange={(e) => setFiltres({ ...filtres, statut: e.target.value })}><option value="">Tous</option>{Object.entries(STATUTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          </div>
          <div className="carte tableau-defilant">
            <table className="tableau dense">
              <thead><tr><th>Date</th><th>Compte</th><th>Type</th><th>Statut</th><th>Durée</th><th title="entrée (dont cache) / sortie (dont raisonnement)">Tokens</th><th>Planning</th></tr></thead>
              <tbody>
                {appels.map((a) => (
                  <tr key={a.id}>
                    <td>{new Date(a.debut).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                    <td>{a.pseudo}</td>
                    <td>{TYPES[a.type] ?? a.type}{a.relance_num ? ` n° ${a.relance_num}` : ''}</td>
                    <td><span className={`badge badge-${a.statut === 'succes' ? 'accepte' : a.statut === 'en_cours' ? 'generation' : a.statut === 'quota' || a.statut === 'limite_abonnement' ? 'propose' : 'erreur'}`} title={a.code_erreur ?? ''}>{STATUTS[a.statut] ?? a.statut}</span></td>
                    <td>{a.duree_ms !== null ? `${(a.duree_ms / 1000).toFixed(1)} s` : '—'}</td>
                    <td className="tres-petit">{nb(a.tokens_entree)} ({nb(a.tokens_cache)}) / {nb(a.tokens_sortie)} ({nb(a.tokens_raisonnement)})</td>
                    <td className="tres-petit">{a.planTitre ?? '—'}</td>
                  </tr>
                ))}
                {!appels.length && <tr><td colSpan={7} className="muet centre">Aucun appel.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {onglet === 'quotas' && reglages && (
        <section className="pile" style={{ '--g': '16px', marginTop: 20, maxWidth: 640 } as React.CSSProperties}>
          <form className="carte pile" onSubmit={async (e) => { e.preventDefault(); try { setReglages(await put('/api/admin/reglages', reglages)); toast('Quotas enregistrés'); } catch (err) { toast(messageErreur(err), 'erreur'); } }}>
            {([
              ['quotaUtilisateur', 'Actions IA par compte et par jour', 'Toutes comptent, relances comprises.'],
              ['quotaGlobal', 'Actions IA par jour pour toute l\'appli', ''],
              ['maxSimultaneGlobal', 'Générations simultanées (total)', 'Au-delà : file d\'attente.'],
              ['maxSimultaneUtilisateur', 'Générations simultanées par compte', ''],
            ] as const).map(([k, l, a]) => (
              <label key={k} className="champ"><span className="etiquette">{l}</span>
                <input type="number" min={1} className="saisie court" value={reglages[k]} onChange={(e) => setReglages({ ...reglages, [k]: Number(e.target.value) })} />
                {a && <span className="aide">{a}</span>}
              </label>
            ))}
            <p className="aide">Remise à zéro chaque jour à minuit, heure de Paris.</p>
            <Bouton type="submit" variante="primaire" style={{ alignSelf: 'flex-start' }}>Enregistrer</Bouton>
          </form>
          <div className="carte pile">
            <h3 style={{ margin: 0 }}>Skill</h3>
            <p className="petit muet" style={{ margin: 0 }}>Télécharge la méthode de l'IA et les corrections actives, pour reverser une amélioration dans le dépôt Git à la main.</p>
            <a className="btn" href="/api/admin/skill/export" download style={{ alignSelf: 'flex-start' }}>📦 Exporter le skill actif (.zip)</a>
          </div>
        </section>
      )}

      {nouveauCode && (
        <Modale titre="Nouveau code d'invitation" onFermer={() => setNouveauCode(null)}>
          <Alerte type="attention">Copie-le maintenant : il ne sera plus jamais affiché (seul son empreinte est conservée).</Alerte>
          <div className="code-invitation" aria-label="Code d'invitation">{nouveauCode}</div>
          <div className="rangee" style={{ justifyContent: 'flex-end' }}>
            <Bouton onClick={() => { void navigator.clipboard?.writeText(nouveauCode); toast('Code copié'); }}>Copier</Bouton>
            <Bouton variante="primaire" onClick={() => setNouveauCode(null)}>C'est noté</Bouton>
          </div>
        </Modale>
      )}
    </div>
  );
}
