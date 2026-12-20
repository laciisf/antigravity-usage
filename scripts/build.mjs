import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';

const distDir = path.join(root, 'dist');
const releaseDir = path.join(root, 'release');
const stageDir = path.join(releaseDir, `antigravity-usage-v${version}-win`);
const zipPath = path.join(releaseDir, `antigravity-usage-v${version}-win.zip`);

fs.mkdirSync(distDir, { recursive: true });
fs.mkdirSync(releaseDir, { recursive: true });

const css = fs.readFileSync(path.join(root, 'src/payload/styles.css'), 'utf8');
const collector = fs.readFileSync(path.join(root, 'src/payload/collector.js'), 'utf8');
const analytics = fs.readFileSync(path.join(root, 'src/payload/analytics.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'src/payload/ui.js'), 'utf8');

const bundle = `(function () {
  'use strict';
  if (window.__ANTIGRAVITY_USAGE_LOADED__) return;
  window.__ANTIGRAVITY_USAGE_LOADED__ = true;
  window.__AGU_VERSION__ = ${JSON.stringify(version)};

  const AGU_CSS = ${JSON.stringify(css)};

${collector}

${analytics}

${ui}

  function boot() {
    try {
      const collector = window.__AGU_CREATE_COLLECTOR__();
      const ui = window.__AGU_CREATE_UI__(collector, window.__AGU_ANALYTICS__);
      collector.start();
      ui.start(AGU_CSS);
      window.__ANTIGRAVITY_USAGE__ = { version: window.__AGU_VERSION__, collector, ui, analytics: window.__AGU_ANALYTICS__ };
    } catch (err) {
      console.error('[Antigravity Usage] Boot failed:', err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
`;

const bundleOut = path.join(distDir, 'antigravity-usage.bundle.js');
fs.writeFileSync(bundleOut, bundle, 'utf8');

fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });

const copyList = [
  [bundleOut, 'antigravity-usage.bundle.js'],
  [path.join(root, 'installer/patch-asar.js'), 'patch-asar.js'],
  [path.join(root, 'installer/patcher.ps1'), 'patcher.ps1'],
  [path.join(root, 'installer/Install.cmd'), 'Install.cmd'],
  [path.join(root, 'installer/Uninstall.cmd'), 'Uninstall.cmd']
];

for (const [src, destName] of copyList) {
  fs.copyFileSync(src, path.join(stageDir, destName));
}

const readmeTxt = [
  `Antigravity Usage Monitor v${version}`,
  '========================================',
  '',
  'Telepites (1 kattintas):',
  '  1. Zarja be a Google Antigravity desktop alkalmazast (a telepito is be tudja zarni).',
  '  2. Kattintson duplan az Install.cmd fajlra.',
  '  3. Inditsa el az Antigravity alkalmazast, nyissa meg a View Usage menupontot,',
  '     majd kattintson az aljan levo kek More gombra.',
  '',
  'Frissites utan:',
  '  Ha az Antigravity frissul, egyszeruen futtassa ujra az Install.cmd fajlt.',
  '',
  'Eltavolitas:',
  '  Kattintson duplan az Uninstall.cmd fajlra. Az eredeti app.asar.bak teljesen visszaall.',
  ''
].join('\r\n');

fs.writeFileSync(path.join(stageDir, 'README.txt'), readmeTxt, 'utf8');

if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
execFileSync('powershell.exe', [
  '-NoProfile',
  '-ExecutionPolicy', 'Bypass',
  '-Command',
  `Compress-Archive -Path '${stageDir}\\*' -DestinationPath '${zipPath}' -Force`
], { stdio: 'inherit' });

fs.rmSync(stageDir, { recursive: true, force: true });

const bundleKb = (Buffer.byteLength(bundle, 'utf8') / 1024).toFixed(1);
const zipKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
console.log(`Built ${bundleOut} (${bundleKb} KB)`);
console.log(`Packed ${zipPath} (${zipKb} KB)`);
