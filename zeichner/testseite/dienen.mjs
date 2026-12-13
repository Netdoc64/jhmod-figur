// Liefert das Repo auf dem eigenen Rechner aus, damit die Testseite ihre Module laden kann:
//
//   node zeichner/testseite/dienen.mjs
//
// Nur 127.0.0.1, nur Lesen, nur Dateien dieses Repos. Kein Paket noetig.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const wurzel = fileURLToPath(new URL('../../', import.meta.url));
const port = Number(process.env.PORT) || 8750;
const arten = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

createServer(async (anfrage, antwort) => {
  const pfad = decodeURIComponent(new URL(anfrage.url, 'http://x').pathname);
  if (pfad === '/') {
    antwort.writeHead(302, { location: '/zeichner/testseite/' }).end();
    return;
  }
  const ziel = normalize(join(wurzel, pfad.endsWith('/') ? `${pfad}index.html` : pfad));
  const art = arten[extname(ziel)];
  if (anfrage.method !== 'GET' || !art || !ziel.startsWith(wurzel) || relative(wurzel, ziel).split(sep).some((t) => t.startsWith('.'))) {
    antwort.writeHead(404).end();
    return;
  }
  try {
    const inhalt = await readFile(ziel);
    antwort.writeHead(200, {
      'content-type': `${art}; charset=utf-8`,
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'",
    });
    antwort.end(inhalt);
  } catch {
    antwort.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Testseite: http://127.0.0.1:${port}/`);
});
