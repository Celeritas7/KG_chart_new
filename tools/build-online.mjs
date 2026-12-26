/** Build the GitHub Pages online edition from the ONE canonical learner UI in index.html.
 *
 * The source index.html stays as it is, so local development (run-kg-chart.bat)
 * keeps working with in-browser Babel. What Pages serves is this build:
 * - the JSX is precompiled once here, so no Babel download or compile in the browser;
 * - React, ReactDOM and Supabase JS are served from this site, not unpkg;
 * - Tailwind is compiled to one stylesheet, not generated at runtime by the CDN;
 * - the startup recovery screen from offline/startup.js replaces a blank page
 *   when a script fails or opening stalls.
 * Language converters and Google Fonts are unchanged (still loaded at runtime).
 * The offline edition (build-offline.mjs) is not affected.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { transform, build } from 'esbuild';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';

const root = process.cwd();
const out = path.join(root, 'dist-online');
await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(path.join(out, 'assets'), { recursive: true });
const read = file => fs.readFile(path.join(root, file), 'utf8');
const hash = data => crypto.createHash('sha256').update(data).digest('hex').slice(0, 12);
const revision = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
// Each asset name carries its content hash, so a new index.html never pairs
// with a stale cached script or stylesheet after a deployment.
const assets = {};
async function asset(base, ext, data) {
  const name = `assets/${base}.${hash(data)}.${ext}`;
  await fs.writeFile(path.join(out, name), data);
  assets[`${base}.${ext}`] = name;
  return './' + name;
}
const replaceOnce = (text, from, to, label) => {
  const matches = typeof from === 'string' ? text.split(from).length - 1 : (text.match(new RegExp(from.source, from.flags.includes('g') ? from.flags : from.flags + 'g')) || []).length;
  if (matches !== 1) throw Error(`Online build: expected exactly one ${label} in index.html, found ${matches}. Review the source change.`);
  return text.replace(from, to);
};

// Files served as they are today.
for (const name of ['kg-chart-admin.html', 'kg-chart-review.html', 'manifest.webmanifest', 'offline.html', 'sw.js'])
  await fs.copyFile(path.join(root, name), path.join(out, name));
for (const folder of ['js', 'icons']) await fs.cp(path.join(root, folder), path.join(out, folder), { recursive: true });

const source = await read('index.html');
const appMatch = source.match(/<script type="text\/babel">([\s\S]*?)<\/script>/);
if (!appMatch || !appMatch[1].includes('ReactDOM.createRoot')) throw Error('Canonical learner app JSX not found');

// Tell the recovery screen that React mounted. AuthGate renders first for every
// visitor (owner, restricted learner, signed out); AppContent is the owner app.
let app = appMatch[1];
app = replaceOnce(app, 'function AppContent() {', 'function AppContent() { useEffect(() => window.KGStartupComplete?.(), []);', 'AppContent');
app = replaceOnce(app, 'function AuthGate({ children }) {', 'function AuthGate({ children }) { useEffect(() => window.KGStartupComplete?.(), []);', 'AuthGate');
app = (await transform(app, { loader: 'jsx', jsx: 'transform', target: 'es2020', minify: false })).code;
const appSrc = await asset('app', 'js', app);

// Same Tailwind theme as the inline tailwind.config in index.html (and the offline build).
const css = await postcss([tailwindcss({
  content: [{ raw: source, extension: 'html' }, path.join(root, 'js/*.{js,mjs}')],
  theme: { extend: {
    colors: { jade: { 50: '#f0fdf6', 100: '#dcfce9', 200: '#bbf7d4', 300: '#86efb0', 400: '#4ade83',
      500: '#22c55e', 600: '#16a34a', 700: '#15803d', 800: '#166534', 900: '#14532d' } },
    fontFamily: { display: ['Playfair Display', 'serif'], body: ['DM Sans', 'sans-serif'],
      burmese: ['Noto Sans Myanmar', 'Padauk', 'Myanmar Text', 'sans-serif'],
      devanagari: ['Noto Sans Devanagari', 'sans-serif'], japanese: ['Noto Sans JP', 'sans-serif'],
      chinese: ['Noto Sans SC', 'sans-serif'], sinhala: ['Noto Sans Sinhala', 'sans-serif'],
      tamil: ['Noto Sans Tamil', 'sans-serif'], korean: ['Noto Sans KR', 'sans-serif'],
      thai: ['Noto Sans Thai', 'sans-serif'], kannada: ['Noto Sans Kannada', 'sans-serif'],
      telugu: ['Noto Sans Telugu', 'sans-serif'] } } }
})]).process('@tailwind base; @tailwind components; @tailwind utilities;', { from: undefined });
const cssHref = await asset('app', 'css', css.css);

const reactSrc = await asset('react.production.min', 'js', await fs.readFile(path.join(root, 'node_modules/react/umd/react.production.min.js')));
const reactDomSrc = await asset('react-dom.production.min', 'js', await fs.readFile(path.join(root, 'node_modules/react-dom/umd/react-dom.production.min.js')));
const supabaseBundle = await build({ stdin: { contents: "import { createClient } from '@supabase/supabase-js'; window.supabase = { createClient };", resolveDir: root, sourcefile: 'supabase-entry.js' },
  write: false, platform: 'browser', format: 'iife', bundle: true, minify: true, target: 'es2020' });
const supabaseSrc = await asset('supabase', 'js', supabaseBundle.outputFiles[0].contents);

// Recovery screen: the offline startup script, worded for the online edition.
// Its "Repair app files" asks the offline worker to refetch its shell; the online
// worker caches no app code, so online repair removes the worker and its small
// install cache (never downloaded pictures) and reloads.
let startup = await read('offline/startup.js');
startup = replaceOnce(startup, "' Your packs and progress have not been cleared.'", "' Your saved progress and downloaded pictures are kept.'", 'recovery message');
startup += `
window.KGRepairShell=async()=>{
  if(!navigator.onLine) throw Error('Reconnect to repair app files. Your saved progress is kept.');
  const registrations=await navigator.serviceWorker?.getRegistrations?.()||[];
  await Promise.all(registrations.map(r=>r.unregister()));
  const keys=await caches.keys();
  await Promise.all(keys.filter(k=>k.startsWith('kg-chart-install-')).map(k=>caches.delete(k)));
  location.reload();
};`;

let html = source;
html = replaceOnce(html, '<script src="https://cdn.tailwindcss.com"></script>', `<link rel="stylesheet" href="${cssHref}">`, 'Tailwind CDN script');
html = replaceOnce(html, /\s*<script>\s*tailwind\.config = [\s\S]*?<\/script>/, '', 'tailwind.config script');
html = replaceOnce(html, '<script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>', `<script src="${reactSrc}"></script>`, 'React script');
html = replaceOnce(html, '<script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>', `<script src="${reactDomSrc}"></script>`, 'ReactDOM script');
html = replaceOnce(html, '<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>', '', 'Babel script');
html = replaceOnce(html, '<script src="https://unpkg.com/@supabase/supabase-js@2"></script>', `<script src="${supabaseSrc}"></script>`, 'Supabase script');
// defer keeps Babel's order: the app ran after the page finished parsing.
html = replaceOnce(html, appMatch[0], `<script defer src="${appSrc}"></script>`, 'learner app script');
// The 180px icon was a ~190 KB base64 string in every page load; serve the same file instead.
html = replaceOnce(html, /<link rel="apple-touch-icon" sizes="180x180" href="data:image\/png;base64,[^"]+">/, '<link rel="apple-touch-icon" sizes="180x180" href="./icons/apple-touch-icon.png">', 'apple-touch-icon');
html = replaceOnce(html, '<head>', '<head><script>' + startup + '</script>', '<head>');
if (/unpkg\.com|cdn\.tailwindcss\.com|babel/i.test(html)) throw Error('Online HTML still references a runtime CDN or Babel');
await fs.writeFile(path.join(out, 'index.html'), html);

// GitHub Pages: serve files as built (no Jekyll processing).
await fs.writeFile(path.join(out, '.nojekyll'), '');
await fs.writeFile(path.join(out, 'online-build.json'), JSON.stringify({
  appVersion: revision, edition: 'online', source: 'index.html', compiled: true, assets }));
console.log('Built KG Chart Online', revision, Object.values(assets).join(' '));
