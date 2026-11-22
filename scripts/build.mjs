// Bundle the app into one self-contained HTML page.
//   dist/index.html     full page (open locally or serve with GitHub Pages)
//   dist/artifact.html  the same page without <html>/<head>/<body>, for hosts that add their own skeleton
// d3, topojson-client and geographiclib load from public CDNs; everything else is inlined.

import { build } from 'esbuild';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');

const { outputFiles } = await build({
  entryPoints: [new URL('app/app.js', root).pathname],
  bundle: true, minify: true, format: 'iife', target: 'es2020',
  loader: { '.json': 'json' }, write: false, legalComments: 'none',
});
const js = outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = read('app/style.css');

const page = read('app/page.html')
  .replace('/*STYLE*/', () => css)
  .replace('/*SCRIPT*/', () => js);

const cut = page.indexOf('<div class="wrap">');
const head = page.slice(0, cut).trim(), body = page.slice(cut);
const full = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${head}
</head>
<body>
${body}</body>
</html>
`;

fs.mkdirSync(new URL('dist/', root), { recursive: true });
fs.writeFileSync(new URL('dist/artifact.html', root), page);
fs.writeFileSync(new URL('dist/index.html', root), full);
const kb = (s) => `${(Buffer.byteLength(s) / 1024).toFixed(0)} KB`;
console.log(`dist/index.html ${kb(full)} · dist/artifact.html ${kb(page)}`);
