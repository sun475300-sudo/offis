import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDesktopServer } from '../desktop-server.mjs';

let dir, server, port;
// Raw paths: fetch() would tidy "/../" before it is ever sent.
const get = rawPath => new Promise((resolve, reject) => {
  request({ host: '127.0.0.1', port, path: rawPath }, res => {
    let body = '';
    res.on('data', chunk => { body += chunk; }).on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
  }).on('error', reject).end();
});

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'offis-'));
  await mkdir(path.join(dir, 'dist', 'assets'), { recursive: true });
  await writeFile(path.join(dir, 'dist', 'index.html'), '<!doctype html>app');
  await writeFile(path.join(dir, 'dist', 'assets', 'a.js'), 'export {}');
  await writeFile(path.join(dir, '.env'), 'OPENAI_API_KEY=do-not-serve');
  server = await startDesktopServer({ distDir: path.join(dir, 'dist'), env: {}, port: 0 });
  port = server.address().port;
});
afterAll(async () => { server.close(); await rm(dir, { recursive: true }); });

describe('desktop server', () => {
  it('serves the app and the gateway from the same address', async () => {
    expect(await get('/')).toMatchObject({ status: 200, type: 'text/html; charset=utf-8', body: '<!doctype html>app' });
    expect((await get('/assets/a.js?v=1')).type).toBe('text/javascript; charset=utf-8');
    expect(JSON.parse((await get('/api/offis/status')).body)).toMatchObject({ configured: false });
  });

  it.each(['/../.env', '/%2e%2e/.env', '/assets/../../.env', '/..%2f.env', '/..%5c.env', '/%', '/missing.js'])('answers 404 for %s', async rawPath => {
    expect(await get(rawPath)).toMatchObject({ status: 404, body: '' });
  });
});
