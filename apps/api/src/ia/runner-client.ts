import type { FinExecution, MessageRunner, RequeteExecution } from '@pv/schemas/runner';

export type Executeur = (req: RequeteExecution, surEvenement: (e: Record<string, unknown>) => void) => Promise<FinExecution>;

const finErreur = (code: FinExecution['erreur'] extends infer E ? E extends { code: infer C } ? C : never : never, message: string): FinExecution => ({
  t: 'fin',
  ok: false,
  sortie: null,
  fichiers: {},
  sessionId: null,
  usage: { entree: 0, cache: 0, sortie: 0, raisonnement: 0 },
  erreur: { code, message },
  dureeMs: 0,
});

/** Appelle le runner (réseau Docker interne) et lit son flux NDJSON. */
export function clientRunner(url: string, token: string): { executer: Executeur; nettoyer: (espace: string) => Promise<void> } {
  const executer: Executeur = async (req, surEvenement) => {
    let rep: Response;
    try {
      rep = await fetch(`${url}/executions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(req.timeoutMs + 60_000),
      });
    } catch (e) {
      return finErreur('CODEX_ECHEC', `Runner injoignable : ${(e as Error).message}`);
    }
    if (!rep.ok || !rep.body) return finErreur('CODEX_ECHEC', `Runner : HTTP ${rep.status}`);
    const lecteur = rep.body.pipeThrough(new TextDecoderStream()).getReader();
    let tampon = '';
    let fin: FinExecution | null = null;
    try {
      for (;;) {
        const { value, done } = await lecteur.read();
        if (done) break;
        tampon += value;
        let i: number;
        while ((i = tampon.indexOf('\n')) >= 0) {
          const ligne = tampon.slice(0, i).trim();
          tampon = tampon.slice(i + 1);
          if (!ligne) continue;
          const msg = JSON.parse(ligne) as MessageRunner;
          if (msg.t === 'evenement') surEvenement(msg.e);
          else fin = msg;
        }
      }
    } catch (e) {
      return finErreur('CODEX_ECHEC', `Flux du runner interrompu : ${(e as Error).message}`);
    }
    return fin ?? finErreur('CODEX_ECHEC', 'Le runner n\'a pas renvoyé de résultat.');
  };

  const nettoyer = async (espace: string) => {
    await fetch(`${url}/espaces/${encodeURIComponent(espace)}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
  };

  return { executer, nettoyer };
}
