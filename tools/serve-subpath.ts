// node tools/serve-subpath.ts — serves release/static under /pet-hospital-game/ (like GitHub Pages).
// Anything outside the prefix is 404 so absolute-path bugs show up.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

const PREFIX = '/pet-hospital-game/';
const PORT = 4173;
const root = resolve(import.meta.dirname, '../release/static');
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.ico': 'image/x-icon',
};

createServer((req, res) => {
  let path: string;
  try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { return void res.writeHead(400).end(); }
  if (!path.startsWith(PREFIX)) return void res.writeHead(404).end('outside ' + PREFIX);
  let file = resolve(join(root, path.slice(PREFIX.length)));
  if (file !== root && !file.startsWith(root + sep)) return void res.writeHead(403).end();
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) file = join(file, 'index.html');
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return void res.writeHead(404).end('not found');
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`http://localhost:${PORT}${PREFIX}`));
