import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { creerApp } from './aide.ts';

let app: FastifyInstance;
beforeAll(async () => {
  const web = mkdtempSync(join(tmpdir(), 'web-'));
  mkdirSync(join(web, 'assets'));
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>PV</title>');
  writeFileSync(join(web, 'assets', 'index-abc.js'), 'console.log(1)');
  app = await creerApp({ WEB_DIST: web });
});
afterAll(async () => { await app.close(); });

describe('front compilé servi par l\'API', () => {
  it('assets avec cache immuable et bon type MIME', async () => {
    const r = await app.inject({ url: '/assets/index-abc.js' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('javascript');
    expect(r.headers['cache-control']).toContain('immutable');
  });
  it('repli sur index.html pour les routes du front, 404 JSON pour l\'API', async () => {
    const r = await app.inject({ url: '/plans/123' });
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('<title>PV</title>');
    expect(r.headers['cache-control']).toBe('no-cache');
    expect((await app.inject({ url: '/api/inexistant' })).statusCode).toBe(404);
  });
});
