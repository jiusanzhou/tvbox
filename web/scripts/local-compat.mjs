import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const indexPath = fileURLToPath(new URL('../../docs/index.html', import.meta.url));
const html = fs.readFileSync(indexPath, 'utf8')
  .replaceAll('"/tvbox/assets/react/', '"./assets/react/')
  .replace('href="/tvbox/manifest.webmanifest"', 'href="./manifest.webmanifest"');
fs.writeFileSync(indexPath, html);
