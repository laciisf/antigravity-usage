'use strict';

process.noAsar = true;

const fs = require('fs');
const crypto = require('crypto');

const MARK_START = '/* __AGU_PATCH_START__ */';
const MARK_END = '/* __AGU_PATCH_END__ */';

const HOOK_SNIPPET = `
${MARK_START}
try {
  const _aguFs = require('fs');
  const _aguPath = require('path');
  const _aguBundlePath = _aguPath.join(process.resourcesPath, 'antigravity-usage.bundle.js');
  if (typeof electron_1 !== 'undefined' && electron_1.app) {
    electron_1.app.on('web-contents-created', (_ev, wc) => {
      const inject = () => {
        try {
          const url = (wc.getURL && wc.getURL()) || '';
          if (!url || url.startsWith('devtools://') || url.startsWith('about:')) return;
          const origin = (typeof constants_1 !== 'undefined' && constants_1.WINDOW_ORIGIN) ? constants_1.WINDOW_ORIGIN : '';
          const isHub = (origin && url.startsWith(origin)) ||
            url.startsWith('http://127.0.0.1:') ||
            url.startsWith('http://localhost:') ||
            url.startsWith('antigravity://');
          if (!isHub) return;
          if (!_aguFs.existsSync(_aguBundlePath)) return;
          const code = _aguFs.readFileSync(_aguBundlePath, 'utf8');
          wc.executeJavaScript(code, true).catch(() => {});
        } catch (_) {}
      };
      wc.on('dom-ready', inject);
      wc.on('did-finish-load', inject);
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
  for (const part of relPath.split('/')) {
    if (!node || !node.files || !node.files[part]) return null;
    node = node.files[part];
  }
  return node;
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
  const entry = getEntry(header, 'dist/main.js');
  if (!entry || entry.unpacked) {
    console.error('Error: dist/main.js not found inside app.asar');
    process.exit(2);
  }

  const oldOffset = Number(entry.offset);
  const oldBuf = raw.slice(baseOffset + oldOffset, baseOffset + oldOffset + entry.size);
  const cleanCode = stripExistingHook(oldBuf.toString('utf8'));
  const patchedCode = cleanCode + HOOK_SNIPPET;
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
  const verifyEntry = getEntry(verify.header, 'dist/main.js');
  const verifySlice = finalBuf.slice(
    verify.baseOffset + Number(verifyEntry.offset),
    verify.baseOffset + Number(verifyEntry.offset) + verifyEntry.size
  ).toString('utf8');

  if (!verifySlice.includes(MARK_START) || !verifySlice.includes(MARK_END)) {
    console.error('Error: Patched ASAR self-verification failed');
    process.exit(3);
  }

  if (dryRun) {
    console.log(`DRY-RUN OK: dist/main.js patched (${oldBuf.length} -> ${patchedBuf.length} bytes), new ASAR size ${finalBuf.length} bytes.`);
    return;
  }

  const tmpPath = dstAsar + '.tmp';
  fs.writeFileSync(tmpPath, finalBuf);
  fs.renameSync(tmpPath, dstAsar);
  console.log(`Patched ASAR written to ${dstAsar} (${finalBuf.length} bytes).`);
}

main();
