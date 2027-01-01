// Assemble app.css + app.js en un seul index.html. À relancer après chaque modification : node gestion/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const r = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const logo = 'data:image/webp;base64,' + readFileSync(new URL('logo.webp', import.meta.url)).toString('base64');
const js = '\n' + r('app.js').replace('%LOGO%', logo), css = r('app.css');
if (/<\/script/i.test(js)) throw new Error('app.js ne doit pas contenir de balise de fin de script');
const hash = createHash('sha256').update(js).digest('base64');
writeFileSync(new URL('index.html', import.meta.url), `<!DOCTYPE html>
<!-- Fichier généré par build.mjs : modifier app.js ou app.css -->
<html lang="fr"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src 'self' blob: data:; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#2e1c0c">
<title>Gestion du cabinet</title><link rel="icon" href="icone-192.png"><link rel="apple-touch-icon" href="icone-192.png"><link rel="manifest" href="manifest.webmanifest">
<style>
${css}</style></head><body><div id="app"></div><dialog id="dlg"></dialog><div id="print"></div>
<script>${js}</script></body></html>
`);
