// Runs the page on this computer only: node serve.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const PORT = 8787;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

const server = http.createServer((req, res) => {
  let name;
  try { name = decodeURIComponent(req.url.split('?')[0]); } catch { name = '/404'; }
  if (name.endsWith('/')) name += 'index.html';
  const file = path.join(__dirname, name);
  const type = TYPES[path.extname(file)];
  if (!file.startsWith(__dirname + path.sep) || !type || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
});
server.on('error', (e) => console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. The page may already be running at http://localhost:${PORT}` : e.message));
server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Running at ${url}\nKeep this window open. Press Ctrl+C to stop.`);
  if (process.platform === 'win32' && !process.env.NO_OPEN) exec(`start "" "${url}"`);
});
