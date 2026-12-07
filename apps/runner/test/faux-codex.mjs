#!/usr/bin/env node
// Faux binaire « codex » pour tester le runner : lit le prompt sur stdin et se comporte selon son contenu.
import { writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const o = args[args.indexOf('-o') + 1];
let prompt = '';
process.stdin.on('data', (d) => (prompt += d));
process.stdin.on('end', async () => {
  const ev = (e) => console.log(JSON.stringify(e));
  ev({ type: 'thread.started', thread_id: '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000' });
  ev({ type: 'turn.started' });
  if (prompt.includes('DORMIR')) await new Promise((r) => setTimeout(r, 10_000));
  if (prompt.includes('LIMITE')) {
    ev({ type: 'error', message: "You've hit your usage limit. Try again in 3 hours." });
    process.exit(1);
  }
  ev({ type: 'item.completed', item: { type: 'command_execution', command: 'env', aggregated_output: JSON.stringify(process.env), exit_code: 0 } });
  writeFileSync('planning.json', '{"ok":1}');
  writeFileSync(o, JSON.stringify({ statut: 'ok', resume: 'fait', explication: '', assouplissements: [], args }));
  ev({ type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 7, reasoning_output_tokens: 3 } });
});
