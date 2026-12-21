'use strict';

process.noAsar = true;

const fs = require('fs');
const crypto = require('crypto');
const vm = require('vm');

const MARK_START = '/* __AGU_PATCH_START__ */';
const MARK_END = '/* __AGU_PATCH_END__ */';

const HOOK_SNIPPET = `
${MARK_START}
try {
  const _aguFs = require('fs');
  const _aguPath = require('path');
  const _aguEl = (typeof electron_1 !== 'undefined' && electron_1 && electron_1.app) ? electron_1 : require('electron');
  const _aguBundlePath = _aguPath.join(process.resourcesPath, 'antigravity-usage.bundle.js');
  if (_aguEl && _aguEl.app) {
    const _aguDataFile = _aguPath.join(_aguEl.app.getPath('userData'), 'antigravity-usage-data.json');
    const _aguReadDisk = () => {
      try { return _aguFs.existsSync(_aguDataFile) ? _aguFs.readFileSync(_aguDataFile, 'utf8') : null; } catch (_) { return null; }
    };
    const _aguWriteDisk = (raw) => {
      if (!raw || typeof raw !== 'string') return;
      try {
        const tmp = _aguDataFile + '.tmp';
        _aguFs.writeFileSync(tmp, raw, 'utf8');
        _aguFs.renameSync(tmp, _aguDataFile);
      } catch (_) {}
    };
    const _aguWebContents = new Set();
    const _aguFlushWc = (wc) => {
      if (!wc || wc.isDestroyed()) return Promise.resolve();
      return wc.executeJavaScript('(() => { const d = window.__AGU_PENDING_SAVE__; window.__AGU_PENDING_SAVE__ = null; return d || null; })()', true)
        .then((raw) => { if (raw) _aguWriteDisk(raw); })
        .catch(() => {});
    };
    setInterval(() => {
      _aguWebContents.forEach((wc) => {
        if (wc.isDestroyed()) { _aguWebContents.delete(wc); return; }
        _aguFlushWc(wc);
      });
    }, 2500);
    _aguEl.app.on('before-quit', () => {
      _aguWebContents.forEach((wc) => _aguFlushWc(wc));
    });
    _aguEl.app.on('web-contents-created', (_ev, wc) => {
      const inject = () => {
        try {
          const url = (wc.getURL && wc.getURL()) || '';
          if (!url || url.startsWith('devtools://') || url.startsWith('about:')) return;
          const origin = (typeof constants_1 !== 'undefined' && constants_1.WINDOW_ORIGIN) ? constants_1.WINDOW_ORIGIN : '';
          const isHub = (origin && url.startsWith(origin)) ||
            url.startsWith('http://127.0.0.1:') ||
            url.startsWith('http://localhost:') ||
            url.startsWith('antigravity://') ||
            url.startsWith('vscode-file://') ||
            url.startsWith('file://');
          if (!isHub) return;
          if (!_aguFs.existsSync(_aguBundlePath)) return;
          _aguWebContents.add(wc);
          const diskRaw = _aguReadDisk();
          const seed = diskRaw ? ('window.__AGU_INITIAL_DATA__ = ' + JSON.stringify(diskRaw) + '; window.__AGU_DISK_PERSIST__ = true; ') : 'window.__AGU_DISK_PERSIST__ = true; ';
          const code = _aguFs.readFileSync(_aguBundlePath, 'utf8');
          wc.executeJavaScript(seed + code, true).catch(() => {});
        } catch (_) {}
      };
      wc.on('dom-ready', inject);
      wc.on('did-finish-load', inject);
      wc.on('destroyed', () => _aguWebContents.delete(wc));
    });
  }
} catch (_) {}
${MARK_END}
`;

function parseAsar(buf) {
  const headerSize = buf.readUInt32LE(4);
  const headerStrLen = buf.readUInt32LE(12);
  const baseOffset = 8 + headerSize;
  const header = JSON.parse(buf.slice(16, 16 + headerStrLen).toString('utf8'));
  return { header, baseOffset };
}

function encodeAsarHeader(headerObj) {
  const jsonBuf = Buffer.from(JSON.stringify(headerObj), 'utf8');
  const alignedStrLen = Math.ceil(jsonBuf.length / 4) * 4;
  const padLen = alignedStrLen - jsonBuf.length;
  const headerSize = alignedStrLen + 8;
  const out = Buffer.alloc(16 + alignedStrLen, 0);
  out.writeUInt32LE(4, 0);
  out.writeUInt32LE(headerSize, 4);
  out.writeUInt32LE(headerSize - 4, 8);
  out.writeUInt32LE(jsonBuf.length, 12);
  jsonBuf.copy(out, 16);
  if (padLen > 0) out.fill(0, 16 + jsonBuf.length, 16 + alignedStrLen);
  return out;
}

function getEntry(header, relPath) {
  let node = header;
  const parts = String(relPath || '').replace(/\\/g, '/').replace(/^\.\//, '').split('/').filter(Boolean);
  for (const part of parts) {
    if (!node || !node.files) return null;
    if (node.files[part]) {
      node = node.files[part];
    } else {
      const ci = Object.keys(node.files).find((k) => k.toLowerCase() === part.toLowerCase());
      if (!ci) return null;
      node = node.files[ci];
    }
  }
  return node && !node.files ? node : null;
}

function readEntryText(raw, baseOffset, entry) {
  if (!entry || entry.unpacked) return null;
  const off = Number(entry.offset);
  return raw.slice(baseOffset + off, baseOffset + off + entry.size).toString('utf8');
}

function resolveMainEntry(raw, header, baseOffset) {
  const candidates = [];
  let pkgInfo = null;
  const pkgEntry = getEntry(header, 'package.json');
  if (pkgEntry && !pkgEntry.unpacked) {
    try {
      const txt = readEntryText(raw, baseOffset, pkgEntry);
      const start = txt.indexOf('{');
      pkgInfo = JSON.parse(start >= 0 ? txt.slice(start) : txt);
      if (pkgInfo && typeof pkgInfo.main === 'string') {
        const clean = pkgInfo.main.replace(/\\/g, '/').replace(/^\.\//, '');
        candidates.push(clean);
        if (!/\.(c|m)?js$/i.test(clean)) {
          candidates.push(clean + '.js', clean + '/index.js');
        }
      }
    } catch (_) {}
  }

  candidates.push(
    'dist/main.js',
    'dist/main.cjs',
    'dist/index.js',
    'out/main.js',
    'build/main.js',
    'src/main.js',
    'main.js',
    'index.js'
  );

  for (const rel of candidates) {
    const entry = getEntry(header, rel);
    if (entry && !entry.unpacked) {
      return { path: rel, entry, pkgInfo };
    }
  }
  return { path: null, entry: null, pkgInfo };
}

function computeIntegrity(contentBuf) {
  const blockSize = 4 * 1024 * 1024;
  const hash = crypto.createHash('sha256').update(contentBuf).digest('hex');
  const blocks = [];
  for (let off = 0; off < contentBuf.length; off += blockSize) {
    blocks.push(crypto.createHash('sha256').update(contentBuf.slice(off, off + blockSize)).digest('hex'));
  }
  if (!blocks.length) blocks.push(hash);
  return { algorithm: 'SHA256', hash, blockSize, blocks };
}

function stripExistingHook(code) {
  const startIdx = code.indexOf(MARK_START);
  const endIdx = code.indexOf(MARK_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return (code.slice(0, startIdx) + code.slice(endIdx + MARK_END.length)).trimEnd() + '\n';
  }
  return code;
}

function main() {
  const args = process.argv.slice(2);
  const srcAsar = args[0];
  const dstAsar = args[1];
  const dryRun = args.includes('--dry-run');

  if (!srcAsar || !dstAsar) {
    console.error('Usage: patch-asar.js <source-asar> <dest-asar> [--dry-run]');
    process.exit(1);
  }

  const raw = fs.readFileSync(srcAsar);
  const { header, baseOffset } = parseAsar(raw);
  const resolved = resolveMainEntry(raw, header, baseOffset);

  if (!resolved.entry) {
    const topKeys = Object.keys((header && header.files) || {}).slice(0, 20).join(', ');
    console.error('Error: Could not find main entrypoint inside app.asar.');
    if (resolved.pkgInfo) {
      console.error(`  package.json: name=${resolved.pkgInfo.name}, version=${resolved.pkgInfo.version}, main=${resolved.pkgInfo.main}`);
    }
    console.error(`  Top-level ASAR entries: ${topKeys || '(none)'}`);
    console.error('  Note: This patcher targets the standalone Google Antigravity Desktop app.');
    process.exit(2);
  }

  const { path: entryPath, entry } = resolved;
  const oldOffset = Number(entry.offset);
  const oldBuf = raw.slice(baseOffset + oldOffset, baseOffset + oldOffset + entry.size);
  const cleanCode = stripExistingHook(oldBuf.toString('utf8'));
  const patchedCode = cleanCode + HOOK_SNIPPET;
  try {
    new vm.Script(patchedCode, { filename: entryPath });
  } catch (err) {
    console.error('Error: Patched main entrypoint failed JS syntax check:', err && err.message);
    process.exit(4);
  }
  const patchedBuf = Buffer.from(patchedCode, 'utf8');

  const dataRegion = raw.slice(baseOffset);
  const newOffset = dataRegion.length;

  entry.offset = String(newOffset);
  entry.size = patchedBuf.length;
  if (entry.integrity) {
    entry.integrity = computeIntegrity(patchedBuf);
  }

  const newHeaderBuf = encodeAsarHeader(header);
  const finalBuf = Buffer.concat([newHeaderBuf, dataRegion, patchedBuf]);

  const verify = parseAsar(finalBuf);
  const verifyEntry = getEntry(verify.header, entryPath);
  const verifySlice = finalBuf.slice(
    verify.baseOffset + Number(verifyEntry.offset),
    verify.baseOffset + Number(verifyEntry.offset) + verifyEntry.size
  ).toString('utf8');

  if (!verifySlice.includes(MARK_START) || !verifySlice.includes(MARK_END)) {
    console.error('Error: Patched ASAR self-verification failed');
    process.exit(3);
  }

  if (dryRun) {
    console.log(`DRY-RUN OK: ${entryPath} patched (${oldBuf.length} -> ${patchedBuf.length} bytes), new ASAR size ${finalBuf.length} bytes.`);
    return;
  }

  const tmpPath = dstAsar + '.tmp';
  fs.writeFileSync(tmpPath, finalBuf);
  fs.renameSync(tmpPath, dstAsar);
  console.log(`Patched ${entryPath} -> ${dstAsar} (${finalBuf.length} bytes).`);
}

main();
