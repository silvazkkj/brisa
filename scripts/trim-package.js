/**
 * Brisa — Enxugamento do pacote Windows (v1.0.5, item 9c).
 *
 * Roda DEPOIS do `npm run pack` (electron-builder --win --dir) e ANTES
 * do makensis: remove de dist/win-unpacked o que o Brisa não usa.
 *
 *  - locales/*.pak: o Chromium empacota ~100 idiomas (~49 MB). O Brisa
 *    é pt-BR e cai para en-US quando falta um locale — então ficam só
 *    en-US.pak (fallback do Chromium) e pt-BR.pak (o idioma do usuário:
 *    sem ele, os menus internos do Chromium — ex.: clique direito numa
 *    página — ficariam em inglês). A interface do Brisa em si é pt-BR,
 *    feita pelo próprio app, não pelo Chromium.
 *  - Arquivos .map e outros mortos, se houver.
 *
 * Uso: node scripts/trim-package.js [--dir dist/win-unpacked]
 * Saída: JSON com o antes/depois em bytes (o relatório da versão usa
 * esses números).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const KEEP_LOCALES = new Set(['en-US.pak', 'pt-BR.pak']);

function dirSize(dir) {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) total += dirSize(p);
      else {
        try { total += fs.statSync(p).size; } catch { /* ignora */ }
      }
    }
  } catch { /* ignora */ }
  return total;
}

function main() {
  const root = process.argv[2] || path.join(__dirname, '..', 'dist', 'win-unpacked');
  const unpacked = path.resolve(root);
  const report = { dir: unpacked, before: 0, after: 0, removed: [] };
  report.before = dirSize(unpacked);

  const localesDir = path.join(unpacked, 'locales');
  if (fs.existsSync(localesDir)) {
    for (const file of fs.readdirSync(localesDir)) {
      if (!file.endsWith('.pak')) continue;
      if (KEEP_LOCALES.has(file)) continue;
      const p = path.join(localesDir, file);
      try {
        const size = fs.statSync(p).size;
        fs.rmSync(p, { force: true });
        report.removed.push({ file: 'locales/' + file, bytes: size });
      } catch { /* ignora */ }
    }
  }

  // Arquivos .map mortos dentro do pacote (não deveriam existir, mas se
  // algum build os deixar, saem).
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(p); continue; }
      if (entry.name.endsWith('.map')) {
        try {
          const size = fs.statSync(p).size;
          fs.rmSync(p, { force: true });
          report.removed.push({ file: path.relative(unpacked, p), bytes: size });
        } catch { /* ignora */ }
      }
    }
  };
  try { walk(unpacked); } catch { /* ignora */ }

  report.after = dirSize(unpacked);
  report.saved = report.before - report.after;
  console.log(JSON.stringify(report, null, 2));
  return report;
}

if (require.main === module) main();

module.exports = { main, KEEP_LOCALES };
