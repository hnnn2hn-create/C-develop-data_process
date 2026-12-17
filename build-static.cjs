const { copyFileSync, mkdirSync } = require('node:fs');
const { dirname, join } = require('node:path');

const files = [
  'index.html',
  'app.js',
  'style.css',
  'assets/care-notebook-logo.png',
  'assets/favicon.png'
];

for (const file of files) {
  const output = join(__dirname, 'dist', file);
  mkdirSync(dirname(output), { recursive: true });
  copyFileSync(join(__dirname, file), output);
}
