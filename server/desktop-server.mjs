/** Serves the built app and the AI gateway from one local address, for the installed desktop app. */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { createOffisMiddleware } from './llm-gateway.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

export function startDesktopServer({ distDir, env, port, labStatusBase }) {
  const root = path.resolve(distDir);
  const gateway = createOffisMiddleware({ env, labStatusBase });
  const server = createServer((req, res) => gateway(req, res, async () => {
    try {
      const name = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(root, name === '/' ? 'index.html' : name);
      if (!file.startsWith(root + path.sep)) throw new Error('outside the app folder');
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': `${TYPES[path.extname(file)] ?? 'application/octet-stream'}; charset=utf-8` });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  }));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
