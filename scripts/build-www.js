// Kopierar webbplatsens filer till www/, som Capacitor packar in i Android-appen.
// Kör: npm run build:www (eller npm run sync, som också uppdaterar android/).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'www');
const FILES = ['index.html', 'widget.html', 'forecast-sources.js', 'manifest.webmanifest', 'js', 'icons'];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of FILES) fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
console.log(`www/: ${FILES.join(', ')}`);
