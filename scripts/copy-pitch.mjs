// Puts the pitch video next to the built UI so the site serves it at /pitch.mp4.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(root, 'pitch', 'cite-before-act-pitch.mp4');
if (fs.existsSync(from)) fs.copyFileSync(from, path.join(root, 'web', 'dist', 'pitch.mp4'));
else console.warn('pitch video not found; /pitch.mp4 will not be served');
