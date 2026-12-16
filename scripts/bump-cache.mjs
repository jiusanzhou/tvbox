#!/usr/bin/env node
// Bump cache-busting ?v=<content-hash> on every static asset reference:
//  - docs/index.html   → css/js/mjs URLs
//  - docs/assets/*.mjs → relative ES module imports
// Run after any frontend change, before commit. Idempotent.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DOCS = path.join(ROOT, 'docs');
const ASSETS = path.join(DOCS, 'assets');

const hashOf = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 8);

// index.html references: ./assets/**.css|.mjs|.js
const htmlPath = path.join(DOCS, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');
html = html.replace(/(\.\/assets\/[\w./-]+\.(?:css|mjs|js))(?:\?v=\w+)?/g, (match, ref) => {
  const file = path.join(DOCS, ref.replace('./', ''));
  if (!fs.existsSync(file)) return match;
  return `${ref}?v=${hashOf(file)}`;
});
fs.writeFileSync(htmlPath, html);

// ES module imports inside docs/assets/*.mjs: from './x.mjs'
let touched = 0;
for (const entry of fs.readdirSync(ASSETS, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.mjs')) continue;
  const mjsPath = path.join(ASSETS, entry.name);
  let source = fs.readFileSync(mjsPath, 'utf8');
  const next = source.replace(/(\.\/[a-z][\w.-]*\.mjs)(?:\?v=\w+)?/g, (match, ref) => {
    const file = path.join(ASSETS, ref.replace('./', ''));
    if (!fs.existsSync(file)) return match;
    return `${ref}?v=${hashOf(file)}`;
  });
  if (next !== source) {
    fs.writeFileSync(mjsPath, next);
    touched++;
    console.log(`bumped imports in ${entry.name}`);
  }
}
console.log(`index.html references versioned; ${touched} module file(s) updated.`);
