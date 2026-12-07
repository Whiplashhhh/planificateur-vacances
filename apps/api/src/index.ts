import { chargerConfig } from './config.ts';
import { construireApp } from './app.ts';

const config = chargerConfig();
const app = await construireApp(config);

const arreter = async (signal: string) => {
  app.log.info({ signal }, 'arrêt');
  await app.close();
  process.exit(0);
};
process.on('SIGTERM', () => void arreter('SIGTERM'));
process.on('SIGINT', () => void arreter('SIGINT'));

await app.listen({ port: config.PORT, host: config.HOST });
