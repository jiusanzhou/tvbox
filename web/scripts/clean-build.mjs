import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const output = fileURLToPath(new URL('../../docs/assets/react/', import.meta.url));
fs.rmSync(output, { recursive: true, force: true });
