import { cpSync, mkdirSync, rmSync, existsSync } from 'fs';
import { resolve } from 'path';

const root = resolve('.');
const www = resolve('www');
const files = [
  'index.html','app.js','db.js','printer.js','license.js','icon.png',
  'capacitor.js','bluetoothserial.js','manifest.webmanifest','sw.js'
];
const dirs = ['vendor','resources'];

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });

for (const f of files) {
  if (existsSync(resolve(root, f))) cpSync(resolve(root, f), resolve(www, f));
}
for (const d of dirs) {
  if (existsSync(resolve(root, d))) cpSync(resolve(root, d), resolve(www, d), { recursive: true });
}
console.log('www prepared');
