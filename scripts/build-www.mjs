// Copies the web app into www/ for the native iOS shell (Capacitor).
import { cpSync, rmSync, mkdirSync } from 'node:fs';
const items = ['index.html', 'manifest.webmanifest', 'css', 'icons', 'js'];
rmSync('www', { recursive: true, force: true });
mkdirSync('www');
for (const i of items) cpSync(i, `www/${i}`, { recursive: true });
console.log('www/ ready');
