export function generateWindowsBridgeScript(): string {
  return `// Video Auto Design — Trình điều khiển cục bộ Windows 10/11 (Auto-Connect & GPU FFmpeg)
// Chạy tự động ngầm qua VideoAutoDesign-Setup.exe hoặc thủ công: node bebros-windows-bridge.mjs

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 47821;
const HOST = '127.0.0.1';

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.avi', '.m4v', '.webm']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const PRESET_DIR =
  process.platform === 'win32'
    ? path.join(LOCAL_APP_DATA, 'VideoAutoDesign', 'saved-studio-preset')
    : path.join(os.tmpdir(), 'bebros-saved-studio-preset');
const SAVED_ASSETS_DIR = path.join(PRESET_DIR, 'assets');
const PRESET_FILE = path.join(PRESET_DIR, 'workspace-preset.json');
const THEME_ASSETS_DIR = path.join(os.tmpdir(), 'bebros-theme-assets');
const OFFLINE_APP_DIR = path.join(__dirname, 'app');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.m4v': 'video/mp4',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function isImagePath(p) {
  return IMAGE_EXTS.has(path.extname(String(p || '')).toLowerCase());
}

function getCapCutDraftsRoot() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = [
    path.join(localAppData, 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft'),
    path.join(os.homedir(), 'Documents', 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft'),
    'D:\\\\CapCut Drafts',
    'E:\\\\CapCut Drafts',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function resolveBinaryPath(toolName) {
  const exeName = process.platform === 'win32' ? \`\${toolName}.exe\` : toolName;
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = [
    path.join(__dirname, 'runtime', 'ffmpeg', 'bin', exeName),
    path.join(__dirname, 'runtime', 'ffmpeg', exeName),
    path.join(localAppData, 'VideoAutoDesign', 'runtime', 'ffmpeg', 'bin', exeName),
    path.join('C:', 'ffmpeg', 'bin', exeName),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return toolName;
}

let cachedEnvInfo = null;
let cachedEnvAt = 0;

async function detectEnvironmentInfo(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedEnvInfo && now - cachedEnvAt < 30000) {
    return cachedEnvInfo;
  }
  const ffmpegBin = resolveBinaryPath('ffmpeg');
  const ffprobeBin = resolveBinaryPath('ffprobe');

  let ffmpegDetected = false;
  let ffprobeDetected = false;
  const gpuEncoders = [];

  try {
    const { stdout } = await execFileAsync(ffmpegBin, ['-hide_banner', '-encoders'], {
      windowsHide: true,
      timeout: 5000,
    });
    ffmpegDetected = true;
    const candidates = ['h264_nvenc', 'h264_qsv', 'h264_amf', 'hevc_nvenc', 'hevc_qsv', 'hevc_amf'];
    for (const enc of candidates) {
      if (stdout.includes(enc)) gpuEncoders.push(enc);
    }
  } catch {
    try {
      await execFileAsync(ffmpegBin, ['-version'], { windowsHide: true, timeout: 4000 });
      ffmpegDetected = true;
    } catch {
      ffmpegDetected = false;
    }
  }

  try {
    await execFileAsync(ffprobeBin, ['-version'], { windowsHide: true, timeout: 4000 });
    ffprobeDetected = true;
  } catch {
    ffprobeDetected = false;
  }

  const autoStartEnabled = fs.existsSync(path.join(__dirname, 'Chay_Bridge_An.vbs'));
  const hasOfflineApp = fs.existsSync(path.join(OFFLINE_APP_DIR, 'index.html'));

  cachedEnvInfo = {
    ffmpegBin,
    ffprobeBin,
    ffmpegDetected,
    ffprobeDetected,
    gpuEncoders,
    autoStartEnabled,
    offlineAppUrl: hasOfflineApp ? \`http://\${HOST}:\${PORT}/\` : '',
  };
  cachedEnvAt = now;
  return cachedEnvInfo;
}

async function probeVideo(filePath, ffprobeBin) {
  const bin = ffprobeBin || resolveBinaryPath('ffprobe');
  try {
    const { stdout } = await execFileAsync(
      bin,
      [
        '-v', 'error',
        '-show_entries', 'stream=codec_type,width,height,duration:format=duration',
        '-of', 'json',
        filePath,
      ],
      { windowsHide: true }
    );
    const parsed = JSON.parse(stdout);
    const streams = parsed.streams || [];
    const vStream = streams.find((s) => s.codec_type === 'video') || {};
    const hasAudio = streams.some((s) => s.codec_type === 'audio');
    const fmtDuration = Number(parsed.format?.duration || 0);
    const vDuration = Number(vStream.duration || 0);
    const duration = fmtDuration > 0 ? fmtDuration : vDuration;
    const videoDurationSec =
      Number.isFinite(vDuration) && vDuration > 0.1
        ? vDuration
        : Number.isFinite(duration)
        ? duration
        : 0;
    return {
      durationSec: Number.isFinite(duration) ? duration : 0,
      videoDurationSec,
      videoWidth: Number(vStream.width || 1280),
      videoHeight: Number(vStream.height || 720),
      hasAudio,
    };
  } catch {
    return { durationSec: 0, videoDurationSec: 0, videoWidth: 1280, videoHeight: 720, hasAudio: false };
  }
}

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function escapeDrawtext(text) {
  return String(text || '')
    .replace(/\\\\/g, '\\\\\\\\')
    .replace(/:/g, '\\\\:')
    .replace(/'/g, '')
    .replace(/\\r?\\n/g, ' ');
}

function escapeFilterPath(p) {
  return String(p || '')
    .replace(/\\\\/g, '/')
    .replace(/:/g, '\\\\:')
    .replace(/'/g, "\\\\'");
}

let cachedFontEntries = null;
function getSystemFontEntries() {
  if (cachedFontEntries) return cachedFontEntries;
  const entries = [];
  const winDir = process.env.WINDIR || 'C:\\\\Windows';
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const dirs = [
    path.join(winDir, 'Fonts'),
    path.join(localAppData, 'Microsoft', 'Windows', 'Fonts'),
    '/usr/share/fonts',
  ];
  const scanDir = (dir, depth = 0) => {
    if (depth > 3 || !dir || !fs.existsSync(dir)) return;
    try {
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, item.name);
        if (item.isDirectory()) {
          scanDir(fullPath, depth + 1);
        } else if (/\\.(ttf|otf)$/i.test(item.name)) {
          entries.push({
            fileName: item.name,
            lower: item.name.toLowerCase(),
            norm: item.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
            fullPath,
          });
        }
      }
    } catch {}
  };
  for (const d of dirs) scanDir(d);
  cachedFontEntries = entries;
  return entries;
}

function normalizeWeightNumber(weightMode) {
  if (typeof weightMode === 'number' && Number.isFinite(weightMode)) return weightMode;
  if (weightMode === 'double_bold') return 900;
  if (weightMode === 'bold') return 700;
  if (weightMode === 'normal') return 400;
  return 400;
}

function findMatchingFontFile(familyKey, weightNum, isItalic) {
  const entries = getSystemFontEntries();
  if (entries.length === 0) return null;

  const aliases = {
    montserrat: ['montserrat'],
    plusjakartasans: ['plusjakartasans', 'jakarta'],
    bevietnampro: ['bevietnampro', 'bevietnam'],
    oswald: ['oswald'],
    roboto: ['roboto'],
    segoeui: ['segoeui', 'seguibl', 'seguisb', 'segoeuib', 'segoeuiz', 'segoeuii', 'segoeuil'],
    arial: ['arial', 'ariblk', 'arialbd', 'arialbi', 'ariali'],
    tahoma: ['tahoma', 'tahomabd'],
    verdana: ['verdana', 'verdanab', 'verdanaz', 'verdanai'],
    timesnewroman: ['times', 'timesbd', 'timesbi', 'timesi'],
    calibri: ['calibri', 'calibrib', 'calibriz', 'calibrii'],
    impact: ['impact'],
    consolas: ['consola', 'consolab', 'consolaz', 'consolai'],
  };

  const tokens = aliases[familyKey] || [familyKey];
  const matches = entries.filter((e) => tokens.some((tk) => tk && e.norm.includes(tk)));
  if (matches.length === 0) return null;

  let best = null;
  let bestScore = -1e9;
  for (const m of matches) {
    const n = m.norm;
    let score = 0;
    const hasItalic = /(italic|oblique|[a-z](bi|i|z)\\.(ttf|otf)$)/i.test(m.lower);
    if (isItalic) score += hasItalic ? 60 : -20;
    else score += hasItalic ? -80 : 25;

    const isBlack = /(black|blk|heavy|extrabold|xbold)/i.test(n);
    const isBold = (/(bold|bd\\.)/i.test(m.lower) || /uib\\.(ttf|otf)$/i.test(m.lower)) && !/semibold|demibold/i.test(n);
    const isSemi = /(semibold|demibold|medium|med)/i.test(n) || /(sb|semib)\\.(ttf|otf)$/i.test(m.lower);
    const isLight = /(light|thin)/i.test(n) || /(sl|uil)\\.(ttf|otf)$/i.test(m.lower);

    if (weightNum >= 850) {
      if (isBlack) score += 100;
      else if (isBold) score += 70;
      else if (isSemi) score += 45;
      else if (!isLight) score += 15;
    } else if (weightNum >= 650) {
      if (isBold) score += 100;
      else if (isSemi) score += 65;
      else if (isBlack) score += 50;
      else if (!isLight) score += 20;
    } else if (weightNum >= 500) {
      if (isSemi) score += 90;
      else if (isBold) score += 60;
      else if (!isLight && !isBlack) score += 40;
    } else {
      if (!isBlack && !isBold && !isSemi && !isLight) score += 90;
      else if (/regular|normal|book/i.test(n)) score += 100;
      else if (isLight) score += 30;
    }

    if (m.lower.endsWith('.ttf')) score += 5;
    if (score > bestScore) {
      bestScore = score;
      best = m.fullPath;
    }
  }
  return best;
}

function resolveWindowsFontOption(fontFamily, weightMode, isItalic) {
  const familyKey = String(fontFamily || 'Montserrat').toLowerCase().replace(/[^a-z0-9]/g, '');
  const weightNum = normalizeWeightNumber(weightMode);
  const tryFamilies = [familyKey, 'segoeui', 'arial', 'tahoma', 'dejavusans'];
  for (const fk of tryFamilies) {
    const found = findMatchingFontFile(fk, weightNum, Boolean(isItalic));
    if (found) {
      return \`fontfile='\${escapeFilterPath(found)}'\`;
    }
  }
  const allFonts = getSystemFontEntries();
  if (allFonts.length > 0) {
    return \`fontfile='\${escapeFilterPath(allFonts[0].fullPath)}'\`;
  }
  const safeFamily = escapeDrawtext(fontFamily || 'Sans').replace(/\\\\:/g, ' ');
  return \`font='\${safeFamily}'\`;
}

function resolveWindowSec(item, perfDur) {
  const safePerf = Math.max(1, perfDur || 10);
  if (item.isContinuousSpan || item.anchorMode === 'full') {
    return { start: 0, end: safePerf, full: true };
  }
  const dur = Math.max(0.2, Number(item.overlayDurationSec ?? item.durationSec ?? 3));
  if (item.anchorMode === 'end') {
    const tailGap = Math.max(0, Number(item.startSec || 0));
    const end = Math.max(dur, safePerf - tailGap);
    const start = Math.max(0, end - dur);
    return { start, end, full: false };
  }
  const start = Math.max(0, Number(item.startSec || 0));
  return { start, end: start + dur, full: false };
}

// Bảng CRC32 + Bộ tạo file PNG thuần Node.js (không cần thư viện ngoài) để tạo mặt nạ vùng tách nền cho FFmpeg
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const len = data.length;
  const out = Buffer.allocUnsafe(len + 12);
  out.writeUInt32BE(len, 0);
  out.write(type, 4, 4, 'ascii');
  if (len > 0) data.copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + len));
  out.writeUInt32BE(crc, 8 + len);
  return out;
}

function computeRegionKeyWeight(u, v, regionKey) {
  const mode = regionKey?.mode || 'full';
  const zones = Array.isArray(regionKey?.zones) ? regionKey.zones : [];
  if (mode === 'full' || zones.length === 0) {
    return mode === 'key_zone_only' ? 0 : 1;
  }
  const feather = Math.max(0.004, Number(regionKey.featherPct ?? 4) / 100);
  let maxKey = 0;
  let maxProtect = 0;
  for (const z of zones) {
    const cx = Number(z.xPct ?? 50) / 100;
    const cy = Number(z.yPct ?? 50) / 100;
    const hw = Math.max(0.01, Number(z.widthPct ?? 40) / 200);
    const hh = Math.max(0.01, Number(z.heightPct ?? 40) / 200);
    const dx = Math.abs(u - cx) / hw;
    const dy = Math.abs(v - cy) / hh;
    const dist = z.shape === 'ellipse' ? Math.hypot(dx, dy) : Math.max(dx, dy);
    const edge0 = 1.0 + feather;
    const edge1 = 1.0 - feather;
    const t = Math.max(0, Math.min(1, (dist - edge0) / (edge1 - edge0)));
    const inside = t * t * (3 - 2 * t);
    if (z.kind === 'protect') {
      if (inside > maxProtect) maxProtect = inside;
    } else {
      if (inside > maxKey) maxKey = inside;
    }
  }
  if (mode === 'key_zone_only') return maxKey;
  if (mode === 'protect_motion_zone') return 1 - maxProtect;
  return Math.max(0, Math.min(1, maxKey * (1 - maxProtect)));
}

function writeRegionMaskPng(outPath, width, height, regionKey) {
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  const rowStride = 1 + w * 3;
  const raw = Buffer.allocUnsafe(rowStride * h);
  for (let py = 0; py < h; py++) {
    const rowOff = py * rowStride;
    raw[rowOff] = 0;
    const vNorm = (py + 0.5) / h;
    for (let px = 0; px < w; px++) {
      const kw = computeRegionKeyWeight((px + 0.5) / w, vNorm, regionKey);
      const val = Math.max(0, Math.min(255, Math.round(kw * 255)));
      const pOff = rowOff + 1 + px * 3;
      raw[pOff] = val;
      raw[pOff + 1] = val;
      raw[pOff + 2] = val;
    }
  }
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB color type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idatData = zlib.deflateSync(raw, { level: 3 });
  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const pngBuf = Buffer.concat([
    pngSig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idatData),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(outPath, pngBuf);
}

function hexToFfmpegColor(hex) {
  const clean = String(hex || '#00C828').replace('#', '').replace(/[^0-9a-fA-F]/g, '');
  if (clean.length === 6) return \`0x\${clean.toUpperCase()}\`;
  return '0x00C828';
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Asset-Name',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 50 * 1024 * 1024) reject(new Error('Payload quá lớn'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function readBinaryBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      chunks.push(chunk);
      total += chunk.length;
      if (total > 350 * 1024 * 1024) reject(new Error('Tệp vượt quá 350MB'));
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function serveOfflineAppStatic(reqUrl, res) {
  if (!fs.existsSync(path.join(OFFLINE_APP_DIR, 'index.html'))) {
    return false;
  }
  const parsed = new URL(reqUrl, \`http://\${HOST}:\${PORT}\`);
  let relPath = decodeURIComponent(parsed.pathname || '/');
  if (relPath === '/' || relPath === '') relPath = '/index.html';
  const safePath = path.normalize(relPath).replace(/^(\\.\\.[/\\\\])+/, '');
  let targetFile = path.join(OFFLINE_APP_DIR, safePath);
  if (!targetFile.startsWith(OFFLINE_APP_DIR) || !fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
    targetFile = path.join(OFFLINE_APP_DIR, 'index.html');
  }
  const ext = path.extname(targetFile).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': fs.statSync(targetFile).size,
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
  });
  fs.createReadStream(targetFile).pipe(res);
  return true;
}

function pickEncoderCandidates(safeCodec, gpuEncoders) {
  const candidates = [];
  if (safeCodec === 'h265') {
    if (gpuEncoders.includes('hevc_nvenc')) {
      candidates.push({ name: 'hevc_nvenc', args: ['-c:v', 'hevc_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '22', '-b:v', '0', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'] });
    }
    if (gpuEncoders.includes('hevc_qsv')) {
      candidates.push({ name: 'hevc_qsv', args: ['-c:v', 'hevc_qsv', '-preset', 'veryfast', '-global_quality', '22', '-tag:v', 'hvc1', '-pix_fmt', 'nv12'] });
    }
    if (gpuEncoders.includes('hevc_amf')) {
      candidates.push({ name: 'hevc_amf', args: ['-c:v', 'hevc_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', '22', '-qp_p', '22', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'] });
    }
    candidates.push({ name: 'libx265', args: ['-c:v', 'libx265', '-preset', 'veryfast', '-crf', '22', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'] });
    return candidates;
  }
  if (safeCodec === 'vp9') {
    candidates.push({ name: 'libvpx-vp9', args: ['-c:v', 'libvpx-vp9', '-crf', '28', '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '4', '-row-mt', '1', '-pix_fmt', 'yuv420p'] });
    return candidates;
  }
  if (gpuEncoders.includes('h264_nvenc')) {
    candidates.push({ name: 'h264_nvenc', args: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'hq', '-rc', 'vbr', '-cq', '19', '-b:v', '0', '-profile:v', 'high', '-pix_fmt', 'yuv420p'] });
  }
  if (gpuEncoders.includes('h264_qsv')) {
    candidates.push({ name: 'h264_qsv', args: ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '20', '-pix_fmt', 'nv12'] });
  }
  if (gpuEncoders.includes('h264_amf')) {
    candidates.push({ name: 'h264_amf', args: ['-c:v', 'h264_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', '19', '-qp_p', '19', '-pix_fmt', 'yuv420p'] });
  }
  candidates.push({ name: 'libx264', args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-profile:v', 'high', '-level', '4.2', '-pix_fmt', 'yuv420p'] });
  return candidates;
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    sendJson(res, 200, { ok: true });
    return;
  }

  try {
    if (req.method === 'GET' && req.url === '/health') {
      const capcutDraftsRoot = getCapCutDraftsRoot();
      const env = await detectEnvironmentInfo();
      sendJson(res, 200, {
        connected: true,
        version: '2.0.1',
        platform: process.platform,
        capcutDetected: Boolean(capcutDraftsRoot),
        capcutDraftsRoot: capcutDraftsRoot || '',
        ffmpegDetected: env.ffmpegDetected,
        ffprobeDetected: env.ffprobeDetected,
        ffmpegPath: env.ffmpegBin,
        gpuEncoders: env.gpuEncoders,
        autoStartEnabled: env.autoStartEnabled,
        offlineAppUrl: env.offlineAppUrl,
      });
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/api/download-output')) {
      const u = new URL(req.url, \`http://\${HOST}:\${PORT}\`);
      const filePath = u.searchParams.get('path') || '';
      if (!filePath || !fs.existsSync(filePath)) {
        sendJson(res, 404, { ok: false, error: 'Không tìm thấy file đầu ra.' });
        return;
      }
      const outExt = path.extname(filePath).toLowerCase();
      const contentType =
        outExt === '.webm'
          ? 'video/webm'
          : outExt === '.mkv'
          ? 'video/x-matroska'
          : outExt === '.mov'
          ? 'video/quicktime'
          : 'video/mp4';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': fs.statSync(filePath).size,
        'Access-Control-Allow-Origin': '*',
      });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/api/theme-asset')) {
      const u = new URL(req.url, \`http://\${HOST}:\${PORT}\`);
      const rawPath = u.searchParams.get('path') || '';
      const resolved = rawPath ? path.resolve(rawPath) : '';
      const allowedRoots = [path.resolve(SAVED_ASSETS_DIR), path.resolve(THEME_ASSETS_DIR)];
      const isAllowed =
        resolved &&
        allowedRoots.some((root) => resolved === root || resolved.startsWith(root + path.sep));
      if (!isAllowed || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
        sendJson(res, 404, { ok: false, error: 'Không tìm thấy tệp tư liệu trên máy.' });
        return;
      }
      const stat = fs.statSync(resolved);
      const ext = path.extname(resolved).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        const match = /bytes=(\\d+)-(\\d*)/.exec(rangeHeader);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
          if (start >= 0 && start <= end && end < stat.size) {
            res.writeHead(206, {
              'Content-Type': contentType,
              'Content-Range': \`bytes \${start}-\${end}/\${stat.size}\`,
              'Accept-Ranges': 'bytes',
              'Content-Length': end - start + 1,
              'Access-Control-Allow-Origin': '*',
              'Cache-Control': 'public, max-age=86400',
            });
            fs.createReadStream(resolved, { start, end }).pipe(res);
            return;
          }
        }
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=86400',
      });
      fs.createReadStream(resolved).pipe(res);
      return;
    }

    if (req.method === 'GET' && req.url === '/api/workspace-preset') {
      if (!fs.existsSync(PRESET_FILE)) {
        sendJson(res, 200, { ok: true, exists: false });
        return;
      }
      try {
        const preset = JSON.parse(fs.readFileSync(PRESET_FILE, 'utf8'));
        const verifyAsset = (cfg) => {
          if (!cfg || typeof cfg !== 'object') return cfg;
          let lp = typeof cfg.localWindowsPath === 'string' ? cfg.localWindowsPath : '';
          if (lp && !fs.existsSync(lp)) {
            const byName = path.join(SAVED_ASSETS_DIR, path.basename(lp));
            lp = fs.existsSync(byName) ? byName : '';
          }
          const next = { ...cfg };
          if (lp) {
            next.localWindowsPath = lp;
            next.assetUrl = \`http://\${HOST}:\${PORT}/api/theme-asset?path=\${encodeURIComponent(lp)}\`;
          } else {
            delete next.localWindowsPath;
            if (typeof next.assetUrl === 'string' && next.assetUrl.startsWith('blob:')) {
              delete next.assetUrl;
            }
          }
          return next;
        };
        if (preset?.mapping?.studioTheme) {
          const st = preset.mapping.studioTheme;
          st.intro = verifyAsset(st.intro);
          st.outro = verifyAsset(st.outro);
          st.logoOverlay = verifyAsset(st.logoOverlay);
          st.popupGraphic = verifyAsset(st.popupGraphic);
          if (Array.isArray(st.extraLayers)) {
            st.extraLayers = st.extraLayers.map((l) => verifyAsset(l));
          }
        }
        sendJson(res, 200, { ok: true, exists: true, preset });
      } catch {
        sendJson(res, 200, { ok: true, exists: false });
      }
      return;
    }

    if (req.method === 'POST' && req.url === '/api/workspace-preset') {
      if (!fs.existsSync(PRESET_DIR)) {
        fs.mkdirSync(PRESET_DIR, { recursive: true });
      }
      const body = await readJsonBody(req);
      const stripBlob = (cfg) => {
        if (!cfg || typeof cfg !== 'object') return cfg;
        const copy = { ...cfg };
        if (typeof copy.assetUrl === 'string' && copy.assetUrl.startsWith('blob:')) {
          delete copy.assetUrl;
        }
        return copy;
      };
      if (body?.mapping?.studioTheme) {
        const st = body.mapping.studioTheme;
        st.intro = stripBlob(st.intro);
        st.outro = stripBlob(st.outro);
        st.logoOverlay = stripBlob(st.logoOverlay);
        st.popupGraphic = stripBlob(st.popupGraphic);
        if (Array.isArray(st.extraLayers)) {
          st.extraLayers = st.extraLayers.map((l) => stripBlob(l));
        }
      }
      const tmpFile = PRESET_FILE + '.tmp';
      fs.writeFileSync(tmpFile, JSON.stringify(body, null, 2), 'utf8');
      fs.renameSync(tmpFile, PRESET_FILE);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'POST' && req.url === '/api/upload-theme-asset') {
      if (!fs.existsSync(SAVED_ASSETS_DIR)) {
        fs.mkdirSync(SAVED_ASSETS_DIR, { recursive: true });
      }
      const rawName = decodeURIComponent(String(req.headers['x-asset-name'] || 'asset.mov'));
      const safeName = rawName.replace(/[<>:"/\\\\|?*]/g, '_');
      const buf = await readBinaryBody(req);
      const targetPath = path.join(SAVED_ASSETS_DIR, \`\${buf.length}_\${safeName}\`);
      if (!fs.existsSync(targetPath)) {
        fs.writeFileSync(targetPath, buf);
      }
      sendJson(res, 200, { ok: true, localPath: targetPath });
      return;
    }

    if (req.method === 'POST' && req.url === '/api/scan-videos') {
      const env = await detectEnvironmentInfo();
      const body = await readJsonBody(req);
      const sourceFolder = body.sourceFolder;
      if (!sourceFolder || !fs.existsSync(sourceFolder)) {
        sendJson(res, 404, { ok: false, error: \`Không tìm thấy thư mục: \${sourceFolder}\` });
        return;
      }
      const entries = fs.readdirSync(sourceFolder, { withFileTypes: true });
      const files = [];
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (!VIDEO_EXTS.has(ext)) continue;
        const fullPath = path.join(sourceFolder, entry.name);
        const stat = fs.statSync(fullPath);
        const info = await probeVideo(fullPath, env.ffprobeBin);
        files.push({
          fileName: entry.name,
          filePath: fullPath,
          fileSizeBytes: stat.size,
          durationSec: info.durationSec,
          videoWidth: info.videoWidth,
          videoHeight: info.videoHeight,
        });
      }
      sendJson(res, 200, { ok: true, files });
      return;
    }

    if (req.method === 'POST' && req.url === '/api/process-contestant') {
      const env = await detectEnvironmentInfo();
      const body = await readJsonBody(req);
      const {
        baseName,
        sourceVideoPath,
        outputFolder,
        windowsTemplatePath,
        canvasWidth = 1280,
        canvasHeight = 720,
        exportFormat = 'mp4',
        exportCodec = 'h264',
        exportResolution = '720p',
        exportFps = 30,
        draftContentJson,
        draftMetaJson,
        overlayLayers = [],
        studioOverlays = [],
        extraTextLayers = [],
        popupConfig,
        blurredBackgroundEnabled = true,
        blurAmount = 24,
        blurBrightness = 0.65,
        blurScale = 1.12,
        foregroundScalePct = 100,
        introLocalPath,
        outroLocalPath,
        fallbackTopLine,
        fallbackBottomLine,
        popupStartSec = 2,
        popupDurationSec = 6,
        popupFontSize = 32,
        popupTextColor = '#FFFFFF',
      } = body;

      if (!fs.existsSync(sourceVideoPath)) {
        sendJson(res, 200, { ok: false, error: \`Không thấy video nguồn: \${sourceVideoPath}\` });
        return;
      }

      if (!fs.existsSync(outputFolder)) {
        fs.mkdirSync(outputFolder, { recursive: true });
      }

      const draftsRoot = getCapCutDraftsRoot() || path.join(os.tmpdir(), 'bebros-capcut-drafts');
      const safeProjectName = \`\${baseName}_\${Date.now()}\`.replace(/[<>:"/\\\\|?*]/g, '_');
      const clonedProjectDir = path.join(draftsRoot, safeProjectName);

      if (windowsTemplatePath && fs.existsSync(windowsTemplatePath)) {
        copyDirRecursive(windowsTemplatePath, clonedProjectDir);
      } else {
        fs.mkdirSync(clonedProjectDir, { recursive: true });
      }

      fs.writeFileSync(path.join(clonedProjectDir, 'draft_content.json'), draftContentJson, 'utf8');
      fs.writeFileSync(path.join(clonedProjectDir, 'draft_meta_info.json'), draftMetaJson, 'utf8');

      const allowedFormats = new Set(['mp4', 'mov', 'mkv', 'webm']);
      const safeFormat = allowedFormats.has(String(exportFormat)) ? String(exportFormat) : 'mp4';
      const allowedCodecs = new Set(['h264', 'h265', 'vp9']);
      let safeCodec = allowedCodecs.has(String(exportCodec)) ? String(exportCodec) : 'h264';
      if (safeFormat === 'webm') safeCodec = 'vp9';
      else if (safeFormat === 'mov' && safeCodec === 'vp9') safeCodec = 'h264';

      const targetFps = [24, 25, 30, 50, 60].includes(Number(exportFps)) ? Number(exportFps) : 30;
      const shortSide = exportResolution === '1080p' ? 1080 : exportResolution === '480p' ? 480 : 720;

      const outW = canvasWidth >= canvasHeight ? Math.round((shortSide * canvasWidth) / canvasHeight / 2) * 2 : shortSide;
      const outH = canvasWidth >= canvasHeight ? shortSide : Math.round((shortSide * canvasHeight) / canvasWidth / 2) * 2;
      const outputMp4Path = path.join(outputFolder, \`\${baseName}.\${safeFormat}\`);

      const sourceProbed = await probeVideo(sourceVideoPath, env.ffprobeBin);
      const perfDuration = Math.max(1, sourceProbed.durationSec || 10);

      const resolveTemplateFile = (relOrFull) => {
        if (!relOrFull) return null;
        if (fs.existsSync(relOrFull)) return relOrFull;
        const pSaved = path.join(SAVED_ASSETS_DIR, path.basename(relOrFull));
        if (fs.existsSync(pSaved)) return pSaved;
        const p1 = path.join(clonedProjectDir, relOrFull);
        if (fs.existsSync(p1)) return p1;
        if (windowsTemplatePath) {
          const p2 = path.join(windowsTemplatePath, relOrFull);
          if (fs.existsSync(p2)) return p2;
        }
        return null;
      };

      const resolvedIntroPath = resolveTemplateFile(introLocalPath);
      const resolvedOutroPath = resolveTemplateFile(outroLocalPath);
      const introIsImg = resolvedIntroPath ? isImagePath(resolvedIntroPath) : false;
      const outroIsImg = resolvedOutroPath ? isImagePath(resolvedOutroPath) : false;
      const introProbed = resolvedIntroPath
        ? introIsImg
          ? { durationSec: 3, videoDurationSec: 3, hasAudio: false }
          : await probeVideo(resolvedIntroPath, env.ffprobeBin)
        : null;
      const outroProbed = resolvedOutroPath
        ? outroIsImg
          ? { durationSec: 4, videoDurationSec: 4, hasAudio: false }
          : await probeVideo(resolvedOutroPath, env.ffprobeBin)
        : null;

      const tempMaskFiles = [];
      const ffArgs = ['-y', '-fflags', '+genpts', '-i', sourceVideoPath];
      let nextIdx = 1;

      const mediaOverlayInputs = [];
      for (const layer of overlayLayers) {
        if (layer.kind === 'media' && layer.assetRelativePath) {
          const fullAssetPath = resolveTemplateFile(layer.assetRelativePath);
          if (fullAssetPath) {
            if (isImagePath(fullAssetPath)) {
              ffArgs.push('-framerate', String(targetFps), '-loop', '1');
            } else {
              ffArgs.push('-fflags', '+genpts');
            }
            mediaOverlayInputs.push({ inputIndex: nextIdx++, fullAssetPath, layer });
            ffArgs.push('-i', fullAssetPath);
          }
        }
      }

      // Các lớp .MOV tách nền / .PNG (hỗ trợ cả tách nền theo vùng bảo vệ chuyển động)
      const studioOverlayInputs = [];
      for (const st of studioOverlays) {
        const resolved = resolveTemplateFile(st.localPath);
        if (!resolved) continue;
        const imgAsset = st.mediaType === 'image' || isImagePath(resolved);
        const isLoopedVideo = Boolean(st.loopOverlay && !imgAsset);
        if (imgAsset) {
          ffArgs.push('-framerate', String(targetFps), '-loop', '1');
        } else {
          ffArgs.push('-fflags', '+genpts');
          if (isLoopedVideo) {
            ffArgs.push('-stream_loop', '-1');
          }
        }
        const ovIdx = nextIdx++;
        ffArgs.push('-i', resolved);

        let maskIdx = -1;
        let maskW = outW;
        const targetH = Math.max(32, Math.round((outH * (st.scale || 1)) / 2) * 2);
        const rk = st.regionKey;
        const hasRegionMask =
          (st.alphaMode === 'chroma_green' || st.alphaMode === 'luma_black') &&
          rk &&
          rk.mode &&
          rk.mode !== 'full';

        if (hasRegionMask) {
          const probedOv = imgAsset
            ? { videoWidth: outW, videoHeight: outH }
            : await probeVideo(resolved, env.ffprobeBin);
          const srcW = Math.max(2, probedOv.videoWidth || outW);
          const srcH = Math.max(2, probedOv.videoHeight || outH);
          maskW = Math.max(32, Math.round((targetH * srcW) / srcH / 2) * 2);

          if (!fs.existsSync(THEME_ASSETS_DIR)) {
            fs.mkdirSync(THEME_ASSETS_DIR, { recursive: true });
          }
          const maskPath = path.join(THEME_ASSETS_DIR, \`mask_\${Date.now()}_\${ovIdx}.png\`);
          writeRegionMaskPng(maskPath, maskW, targetH, rk);
          tempMaskFiles.push(maskPath);

          maskIdx = nextIdx++;
          ffArgs.push('-framerate', String(targetFps), '-loop', '1', '-t', String(Math.ceil(perfDuration + 3)), '-i', maskPath);
        }

        studioOverlayInputs.push({ inputIndex: ovIdx, maskIdx, maskW, targetH, st, isLoopedVideo });
      }

      let introInputIndex = -1;
      if (resolvedIntroPath) {
        introInputIndex = nextIdx++;
        if (introIsImg) {
          ffArgs.push('-framerate', String(targetFps), '-loop', '1', '-t', String(introProbed.durationSec || 3));
        } else {
          ffArgs.push('-fflags', '+genpts');
        }
        ffArgs.push('-i', resolvedIntroPath);
      }

      let outroInputIndex = -1;
      if (resolvedOutroPath) {
        outroInputIndex = nextIdx++;
        if (outroIsImg) {
          ffArgs.push('-framerate', String(targetFps), '-loop', '1', '-t', String(outroProbed.durationSec || 4));
        } else {
          ffArgs.push('-fflags', '+genpts');
        }
        ffArgs.push('-i', resolvedOutroPath);
      }

      const smallBlurW = Math.max(2, Math.round(Number(blurAmount) * 0.28));
      const safeBright = Number(blurBrightness ?? 0.65) - 1;
      const safeBlurScale = Math.max(1.0, Math.min(1.6, Number(blurScale ?? 1.12)));
      const smallW = Math.round((320 * safeBlurScale) / 2) * 2;
      const smallH = Math.round((180 * safeBlurScale) / 2) * 2;

      const bgChain = blurredBackgroundEnabled
        ? \`[0:v]fps=\${targetFps}:round=near,settb=expr=1/\${targetFps},setpts=PTS-STARTPTS,split=2[vsrc_bg][vsrc_fg];[vsrc_bg]scale=\${smallW}:\${smallH}:force_original_aspect_ratio=increase,crop=320:180,boxblur=\${smallBlurW}:2,scale=\${outW}:\${outH}:flags=bilinear,eq=brightness=\${safeBright.toFixed(2)}[bg];\`
        : \`[0:v]fps=\${targetFps}:round=near,settb=expr=1/\${targetFps},setpts=PTS-STARTPTS[vsrc_fg];color=c=black:s=\${outW}x\${outH}:r=\${targetFps},settb=expr=1/\${targetFps}[bg];\`;

      const fgPct = Math.max(55, Math.min(100, Number(foregroundScalePct ?? 100))) / 100;
      const fgBoxW = Math.round((outW * fgPct) / 2) * 2;
      const fgBoxH = Math.round((outH * fgPct) / 2) * 2;
      const fgChain = \`[vsrc_fg]scale=\${fgBoxW}:\${fgBoxH}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2:shortest=1\`;
      let currentStream = 'vbase0';
      let filterComplex = \`\${bgChain}\${fgChain}[\${currentStream}]\`;

      mediaOverlayInputs.forEach((item, idx) => {
        const nextStream = \`vm\${idx}\`;
        const cxExpr = \`(W/2+(\${item.layer.transformX || 0}*W/2)-w/2)\`;
        const cyExpr = \`(H/2-(\${item.layer.transformY || 0}*H/2)-h/2)\`;
        const enableExpr = item.layer.isContinuousSpan
          ? ''
          : \`:enable='between(t,\${item.layer.startSec},\${item.layer.startSec + item.layer.durationSec})'\`;
        filterComplex += \`;[\${item.inputIndex}:v]fps=\${targetFps}:round=near,settb=expr=1/\${targetFps},format=rgba,scale=iw*\${item.layer.scaleX || 1}:ih*\${item.layer.scaleY || 1},setpts=PTS-STARTPTS[ov\${idx}];[\${currentStream}][ov\${idx}]overlay=x='\${cxExpr}':y='\${cyExpr}':shortest=0:eof_action=pass\${enableExpr}[\${nextStream}]\`;
        currentStream = nextStream;
      });

      studioOverlayInputs.forEach((item, idx) => {
        const { st, isLoopedVideo, maskIdx, maskW, targetH } = item;
        const win = resolveWindowSec(st, perfDuration);
        const nextStream = \`vst\${idx}\`;
        const basePts = isLoopedVideo ? \`N/(\${targetFps}*TB)\` : 'PTS-STARTPTS';
        const timelineShift = !win.full && win.start > 0 ? \`setpts=PTS+\${win.start}/TB\` : 'setpts=PTS';
        const xExpr = \`(W*\${(st.xPct || 50) / 100}-w/2)\`;
        const yExpr = \`(H*\${(st.yPct || 50) / 100}-h/2)\`;
        const enableExpr = win.full ? '' : \`:enable='between(t,\${win.start},\${win.end})'\`;
        const safeOp = Math.max(0, Math.min(1, Number(st.opacity ?? 1)));
        const opFilter = safeOp < 0.99 ? \`,colorchannelmixer=aa=\${safeOp}\` : '';
        const rk = st.regionKey || {};
        const sim = Math.max(0.04, Math.min(0.65, Number(rk.similarity ?? 0.25)));
        const smooth = Math.max(0.01, Math.min(0.4, Number(rk.smoothness ?? 0.12)));

        if (maskIdx >= 0) {
          const ffKeyColor = hexToFfmpegColor(rk.keyColorHex);
          const keyFilter =
            st.alphaMode === 'luma_black'
              ? \`format=rgba,lumakey=threshold=\${Math.min(0.45, Math.max(0.03, sim * 0.42)).toFixed(3)}:tolerance=\${Math.min(0.45, Math.max(0.05, smooth)).toFixed(3)}:softness=0.2\`
              : \`format=yuva420p,chromakey=color=\${ffKeyColor}:similarity=\${sim.toFixed(3)}:blend=\${smooth.toFixed(3)},format=rgba,despill=type=green:mix=0.55:expand=0\`;

          filterComplex += \`;[\${item.inputIndex}:v]fps=\${targetFps}:round=near,settb=expr=1/\${targetFps},scale=\${maskW}:\${targetH},setsar=1,setpts=\${basePts},split=2[ovor\${idx}][ovtk\${idx}];[ovor\${idx}]format=rgba[ovora\${idx}];[ovtk\${idx}]\${keyFilter}[ovkd\${idx}];[\${maskIdx}:v]fps=\${targetFps}:round=near,settb=expr=1/\${targetFps},format=gray,negate,setpts=PTS-STARTPTS[invm\${idx}];[ovora\${idx}][invm\${idx}]alphamerge[ovpr\${idx}];[ovkd\${idx}][ovpr\${idx}]overlay=0:0:shortest=1:eof_action=pass\${opFilter},\${timelineShift}[stov\${idx}];[\${currentStream}][stov\${idx}]overlay=x='\${xExpr}':y='\${yExpr}':shortest=0:eof_action=pass\${enableExpr}[\${nextStream}]\`;
        } else if (st.alphaMode === 'luma_black') {
          const shiftOnly = !win.full && win.start > 0 ? \`,setpts=\${basePts}+\${win.start}/TB\` : \`,setpts=\${basePts}\`;
          filterComplex += \`;[\${currentStream}]split=2[bbase\${idx}][btmp\${idx}];[bbase\${idx}]format=rgb24,settb=expr=1/\${targetFps}[bbase_rgb\${idx}];[btmp\${idx}]format=rgb24,settb=expr=1/\${targetFps},lutrgb=r=0:g=0:b=0[blk\${idx}];[\${item.inputIndex}:v]fps=\${targetFps}:round=near,settb=expr=1/\${targetFps},scale=-2:\${targetH},format=rgb24,colorlevels=rimin=0.05:gimin=0.05:bimin=0.05\${shiftOnly}[stov\${idx}];[blk\${idx}][stov\${idx}]overlay=x='\${xExpr}':y='\${yExpr}':shortest=0:eof_action=pass:format=rgb\${enableExpr}[scrov\${idx}];[bbase_rgb\${idx}][scrov\${idx}]blend=all_mode=screen:all_opacity=\${safeOp}\${enableExpr},format=yuv420p,settb=expr=1/\${targetFps}[\${nextStream}]\`;
        } else if (st.alphaMode === 'chroma_green') {
          const ffKeyColor = hexToFfmpegColor(rk.keyColorHex);
          const shiftOnly = !win.full && win.start > 0 ? \`,setpts=\${basePts}+\${win.start}/TB\` : \`,setpts=\${basePts}\`;
          filterComplex += \`;[\${item.inputIndex}:v]fps=\${targetFps}:round=near,settb=expr=1/\${targetFps},scale=-2:\${targetH},format=yuva420p,chromakey=color=\${ffKeyColor}:similarity=\${sim.toFixed(3)}:blend=\${smooth.toFixed(3)},format=rgba,despill=type=green:mix=0.55:expand=0\${opFilter}\${shiftOnly}[stov\${idx}];[\${currentStream}][stov\${idx}]overlay=x='\${xExpr}':y='\${yExpr}':shortest=0:eof_action=pass\${enableExpr}[\${nextStream}]\`;
        } else {
          const shiftOnly = !win.full && win.start > 0 ? \`,setpts=\${basePts}+\${win.start}/TB\` : \`,setpts=\${basePts}\`;
          filterComplex += \`;[\${item.inputIndex}:v]fps=\${targetFps}:round=near,settb=expr=1/\${targetFps},scale=-2:\${targetH},format=rgba\${opFilter}\${shiftOnly}[stov\${idx}];[\${currentStream}][stov\${idx}]overlay=x='\${xExpr}':y='\${yExpr}':shortest=0:eof_action=pass\${enableExpr}[\${nextStream}]\`;
        }
        currentStream = nextStream;
      });

      const writeTempDrawtextFile = (rawText) => {
        if (!fs.existsSync(THEME_ASSETS_DIR)) {
          fs.mkdirSync(THEME_ASSETS_DIR, { recursive: true });
        }
        const cleaned = String(rawText ?? '').replace(/[\\r\\n]+$/g, '');
        const txtPath = path.join(THEME_ASSETS_DIR, \`txt_\${Date.now()}_\${tempMaskFiles.length + 1}.txt\`);
        fs.writeFileSync(txtPath, cleaned, 'utf8');
        tempMaskFiles.push(txtPath);
        return txtPath;
      };

      const textLayers = overlayLayers.filter((l) => l.kind === 'text' && l.text);
      if (textLayers.length > 0) {
        const drawFilters = textLayers.map((tl) => {
          const rawFs = tl.fontSize || 28;
          const fsPx = Math.max(14, Math.round((rawFs <= 18 ? rawFs * 2.6 : rawFs) * (outW / canvasWidth)));
          const xExpr = \`(w/2+(\${tl.transformX || 0}*w/2)-text_w/2)\`;
          const yExpr = \`(h/2-(\${tl.transformY || 0}*h/2)-text_h/2)\`;
          const enableExpr = tl.isContinuousSpan
            ? ''
            : \`:enable='between(t,\${tl.startSec},\${tl.startSec + tl.durationSec})'\`;
          const fontOpt = resolveWindowsFontOption('Montserrat', 700, false);
          const txtFile = writeTempDrawtextFile(tl.text);
          return \`drawtext=\${fontOpt}:textfile='\${escapeFilterPath(txtFile)}':expansion=none:fontsize=\${fsPx}:fontcolor=\${tl.textColor || '#FFFFFF'}:x='\${xExpr}':y='\${yExpr}'\${enableExpr}\`;
        });
        filterComplex += \`;[\${currentStream}]\${drawFilters.join(',')}[vmain_txt]\`;
        currentStream = 'vmain_txt';
      } else if (fallbackTopLine || fallbackBottomLine) {
        const pc = popupConfig || {};
        const pStart = Number(pc.startSec ?? popupStartSec ?? 2);
        const pDur = Math.max(0.5, Number(pc.durationSec ?? popupDurationSec ?? 6));
        const pEnd = pStart + pDur;
        const rawIn = pc.enterAnimation && pc.enterAnimation !== 'none' ? Math.max(0.1, Number(pc.enterDurationSec ?? 0.4)) : 0.01;
        const rawOut = pc.exitAnimation && pc.exitAnimation !== 'none' ? Math.max(0.1, Number(pc.exitDurationSec ?? 0.3)) : 0.01;
        const eIn = Math.min(rawIn, pDur * 0.45);
        const eOut = Math.min(rawOut, pDur * 0.45);
        const ratio = outW / canvasWidth;
        const topFs = Math.max(14, Math.round((pc.fontSize || popupFontSize || 34) * ratio));
        const botFs = Math.max(11, Math.round((pc.subFontSize || Math.round(topFs * 0.62)) * ratio));
        const xPct = Number(pc.xPct ?? 8) / 100;
        const yPct = Number(pc.yPct ?? 82) / 100;
        const align = pc.textAlign || 'left';
        const showBox = pc.showBackgroundBox !== false;

        const xExpr =
          align === 'center'
            ? \`(w*\${xPct}-text_w/2)\`
            : align === 'right'
            ? \`(w*\${xPct}-text_w)\`
            : \`(w*\${xPct})\`;
        const topY = \`(h*\${yPct}-\${Math.round((topFs + botFs) * 0.5)})\`;
        const botY = \`(h*\${yPct}+\${Math.round(topFs * 0.62)})\`;
        const alphaExpr = \`if(lt(t,\${pStart}),0,if(lt(t,\${pStart + eIn}),(t-\${pStart})/\${eIn},if(lt(t,\${pEnd - eOut}),1,if(lt(t,\${pEnd}),(\${pEnd}-t)/\${eOut},0))))\`;
        const enableExpr = \`:enable='between(t,\${pStart},\${pEnd})'\`;
        const boxParams = showBox ? ':box=1:boxcolor=black@0.68:boxborderw=10' : '';
        const shadowParams = pc.textShadowEnabled !== false ? ':shadowcolor=black@0.55:shadowx=2:shadowy=2' : '';

        const topWeightMode = pc.topBoldWeight ?? (pc.topBold !== false ? 700 : 400);
        const botWeightMode = pc.bottomBoldWeight ?? (pc.bottomBold ? 700 : 400);
        const topFontOpt = resolveWindowsFontOption(pc.fontFamily || 'Montserrat', topWeightMode, Boolean(pc.topItalic));
        const botFontOpt = resolveWindowsFontOption(pc.fontFamily || 'Montserrat', botWeightMode, Boolean(pc.bottomItalic));
        const topColor = pc.textColor || popupTextColor || '#FFFFFF';
        const botColor = pc.subTextColor || '#E2E8F0';

        const filters = [];
        if (fallbackTopLine) {
          const topTxtFile = writeTempDrawtextFile(fallbackTopLine);
          filters.push(\`drawtext=\${topFontOpt}:textfile='\${escapeFilterPath(topTxtFile)}':expansion=none:fontsize=\${topFs}:fontcolor=\${topColor}:alpha='\${alphaExpr}'\${shadowParams}\${boxParams}:x='\${xExpr}':y='\${topY}'\${enableExpr}\`);
        }
        if (fallbackBottomLine) {
          const botTxtFile = writeTempDrawtextFile(fallbackBottomLine);
          filters.push(\`drawtext=\${botFontOpt}:textfile='\${escapeFilterPath(botTxtFile)}':expansion=none:fontsize=\${botFs}:fontcolor=\${botColor}:alpha='\${alphaExpr}'\${shadowParams}\${boxParams}:x='\${xExpr}':y='\${botY}'\${enableExpr}\`);
        }
        filterComplex += \`;[\${currentStream}]\${filters.join(',')}[vmain_txt]\`;
        currentStream = 'vmain_txt';
      }

      const activeExtraTexts = (extraTextLayers || []).filter((t) => t.enabled && t.resolvedText);
      if (activeExtraTexts.length > 0) {
        const ratio = outW / canvasWidth;
        const extraDrawFilters = activeExtraTexts.map((tl) => {
          const win = resolveWindowSec(tl, perfDuration);
          const fs = Math.max(12, Math.round((tl.fontSize || 24) * ratio));
          const xPct = Number(tl.xPct ?? 50) / 100;
          const yPct = Number(tl.yPct ?? 12) / 100;
          const xExpr = tl.textAlign === 'left' ? \`(w*\${xPct})\` : tl.textAlign === 'right' ? \`(w*\${xPct}-text_w)\` : \`(w*\${xPct}-text_w/2)\`;
          const yExpr = \`(h*\${yPct}-text_h/2)\`;
          const enableExpr = win.full ? '' : \`:enable='between(t,\${win.start},\${win.end})'\`;
          const boxParams = tl.showBackgroundBox ? ':box=1:boxcolor=black@0.65:boxborderw=8' : '';
          const shadowParams = tl.textShadowEnabled !== false ? ':shadowcolor=black@0.55:shadowx=2:shadowy=2' : '';
          const fontOpt = resolveWindowsFontOption(tl.fontFamily || 'Montserrat', tl.boldWeight ?? 700, Boolean(tl.italic));
          const col = tl.textColor || '#FFFFFF';
          const extraTxtFile = writeTempDrawtextFile(tl.resolvedText);
          return \`drawtext=\${fontOpt}:textfile='\${escapeFilterPath(extraTxtFile)}':expansion=none:fontsize=\${fs}:fontcolor=\${col}\${shadowParams}\${boxParams}:x='\${xExpr}':y='\${yExpr}'\${enableExpr}\`;
        });
        filterComplex += \`;[\${currentStream}]\${extraDrawFilters.join(',')}[vmain_raw]\`;
      } else {
        filterComplex += \`;[\${currentStream}]null[vmain_raw]\`;
      }

      const needConcat = introInputIndex >= 0 || outroInputIndex >= 0;
      const mainSegDur = Number((sourceProbed.videoDurationSec || sourceProbed.durationSec || 0).toFixed(3));
      let mapVideo = '[vmain_out]';
      let mapAudio = '';

      if (needConcat) {
        const mDur = Math.max(1, mainSegDur || 5);
        filterComplex += \`;[vmain_raw]setsar=1,fps=\${targetFps}:round=near,settb=AVTB,format=yuv420p,trim=duration=\${mDur},setpts=PTS-STARTPTS[vmain]\`;
        if (sourceProbed.hasAudio) {
          filterComplex += \`;[0:a]aresample=48000:async=1:min_hard_comp=0.100:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=\${mDur},atrim=0:\${mDur},asetpts=PTS-STARTPTS[amain]\`;
        } else {
          filterComplex += \`;aevalsrc=0:s=48000:c=stereo:d=\${mDur}[amain]\`;
        }

        const concatPairs = [];
        if (introInputIndex >= 0) {
          const iDur = Math.max(0.5, Number((introProbed?.videoDurationSec || introProbed?.durationSec || 3).toFixed(3)));
          filterComplex += \`;[\${introInputIndex}:v]scale=\${outW}:\${outH}:force_original_aspect_ratio=decrease,pad=\${outW}:\${outH}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=\${targetFps}:round=near,settb=AVTB,format=yuv420p,trim=duration=\${iDur},setpts=PTS-STARTPTS[vintro]\`;
          if (introProbed?.hasAudio) {
            filterComplex += \`;[\${introInputIndex}:a]aresample=48000:async=1:min_hard_comp=0.100:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=\${iDur},atrim=0:\${iDur},asetpts=PTS-STARTPTS[aintro]\`;
          } else {
            filterComplex += \`;aevalsrc=0:s=48000:c=stereo:d=\${iDur}[aintro]\`;
          }
          concatPairs.push('[vintro][aintro]');
        }

        concatPairs.push('[vmain][amain]');

        if (outroInputIndex >= 0) {
          const oDur = Math.max(0.5, Number((outroProbed?.videoDurationSec || outroProbed?.durationSec || 4).toFixed(3)));
          filterComplex += \`;[\${outroInputIndex}:v]scale=\${outW}:\${outH}:force_original_aspect_ratio=decrease,pad=\${outW}:\${outH}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=\${targetFps}:round=near,settb=AVTB,format=yuv420p,trim=duration=\${oDur},setpts=PTS-STARTPTS[voutro]\`;
          if (outroProbed?.hasAudio) {
            filterComplex += \`;[\${outroInputIndex}:a]aresample=48000:async=1:min_hard_comp=0.100:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=\${oDur},atrim=0:\${oDur},asetpts=PTS-STARTPTS[aoutro]\`;
          } else {
            filterComplex += \`;aevalsrc=0:s=48000:c=stereo:d=\${oDur}[aoutro]\`;
          }
          concatPairs.push('[voutro][aoutro]');
        }

        filterComplex += \`;\${concatPairs.join('')}concat=n=\${concatPairs.length}:v=1:a=1[vfinal][afinal]\`;
        mapVideo = '[vfinal]';
        mapAudio = '[afinal]';
      } else {
        const trimV = mainSegDur > 0.2 ? \`,trim=duration=\${mainSegDur}\` : '';
        filterComplex += \`;[vmain_raw]setsar=1,fps=\${targetFps}:round=near,settb=AVTB,format=yuv420p\${trimV},setpts=PTS-STARTPTS[vmain_out]\`;
        if (sourceProbed.hasAudio) {
          const lockA = mainSegDur > 0.2 ? \`,apad=whole_dur=\${mainSegDur},atrim=0:\${mainSegDur}\` : '';
          filterComplex += \`;[0:a]aresample=48000:async=1:min_hard_comp=0.100:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo\${lockA},asetpts=PTS-STARTPTS[amain_out]\`;
          mapAudio = '[amain_out]';
        }
      }

      const audioArgs = [];
      if (mapAudio) {
        if (safeFormat === 'webm' || (safeCodec === 'vp9' && safeFormat === 'mkv')) {
          audioArgs.push('-map', mapAudio, '-c:a', 'libopus', '-b:a', '192k');
        } else {
          audioArgs.push('-map', mapAudio, '-c:a', 'aac', '-b:a', '192k');
        }
      }

      if (!fs.existsSync(THEME_ASSETS_DIR)) {
        fs.mkdirSync(THEME_ASSETS_DIR, { recursive: true });
      }
      const fcScriptPath = path.join(THEME_ASSETS_DIR, \`fc_\${Date.now()}_\${Math.random().toString(36).slice(2, 6)}.ffscript\`);
      fs.writeFileSync(fcScriptPath, filterComplex, 'utf8');
      tempMaskFiles.push(fcScriptPath);

      const encoderCandidates = pickEncoderCandidates(safeCodec, env.gpuEncoders);
      let encodeSucceeded = false;
      let lastErr = null;

      try {
        for (const enc of encoderCandidates) {
          for (const syncFlag of ['-fps_mode', '-vsync']) {
            const runArgs = [
              ...ffArgs,
              '-filter_complex_threads', '0',
              '-filter_complex_script', fcScriptPath,
              '-map', mapVideo,
              ...audioArgs,
              ...enc.args,
              '-threads', '0',
              '-max_muxing_queue_size', '2048',
              '-r', String(targetFps),
              '-g', String(targetFps * 2),
              syncFlag, 'cfr',
              ...(safeFormat === 'mp4' || safeFormat === 'mov' ? ['-movflags', '+faststart'] : []),
              outputMp4Path,
            ];
            try {
              await execFileAsync(env.ffmpegBin, runArgs, { windowsHide: true, maxBuffer: 25 * 1024 * 1024 });
              encodeSucceeded = true;
              break;
            } catch (ffErr) {
              lastErr = ffErr;
              const msg = String(ffErr?.stderr || ffErr?.message || '');
              // Nếu lỗi không phải do -fps_mode thì chuyển sang encoder kế tiếp (vd GPU -> CPU libx264)
              if (syncFlag === '-fps_mode' && (msg.includes('fps_mode') || msg.includes('Unrecognized option'))) {
                continue;
              }
              break;
            }
          }
          if (encodeSucceeded) break;
        }
      } finally {
        for (const mPath of tempMaskFiles) {
          try { fs.unlinkSync(mPath); } catch {}
        }
      }

      if (!encodeSucceeded) {
        const stderrLines = String(lastErr?.stderr || lastErr?.message || '')
          .split(/\\r?\\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('configuration:') && !l.startsWith('lib') && !l.startsWith('built with'));
        const tailMsg = stderrLines.slice(-8).join(' | ') || lastErr?.message || 'Không rõ lỗi';
        sendJson(res, 200, {
          ok: false,
          keptProjectCopyPath: clonedProjectDir,
          error: \`Lỗi xuất video FFmpeg: \${tailMsg}\`,
        });
        return;
      }

      if (!fs.existsSync(outputMp4Path) || fs.statSync(outputMp4Path).size < 1024) {
        sendJson(res, 200, {
          ok: false,
          keptProjectCopyPath: clonedProjectDir,
          error: 'File MP4 đầu ra không tồn tại hoặc bị rỗng.',
        });
        return;
      }

      const targetDurationSec =
        (introProbed?.durationSec || 0) +
        (sourceProbed.durationSec || 0) +
        (outroProbed?.durationSec || 0);
      const probed = await probeVideo(outputMp4Path, env.ffprobeBin);
      if (probed.durationSec <= 0.5) {
        sendJson(res, 200, {
          ok: false,
          keptProjectCopyPath: clonedProjectDir,
          error: 'Không đọc được thời lượng file MP4 sau khi xuất.',
        });
        return;
      }

      const allowedDiff = Math.max(2.5, targetDurationSec * 0.03);
      if (targetDurationSec > 1 && Math.abs(probed.durationSec - targetDurationSec) > allowedDiff) {
        sendJson(res, 200, {
          ok: false,
          keptProjectCopyPath: clonedProjectDir,
          error: \`Thời lượng đầu ra (\${probed.durationSec.toFixed(1)}s) không khớp Intro + Nguồn + Outro (\${targetDurationSec.toFixed(1)}s).\`,
        });
        return;
      }

      try {
        fs.rmSync(clonedProjectDir, { recursive: true, force: true });
      } catch {}

      sendJson(res, 200, {
        ok: true,
        outputFilePath: outputMp4Path,
        verifiedDurationSec: probed.durationSec,
        verifiedPlayable: true,
      });
      return;
    }

    if (req.method === 'GET' && serveOfflineAppStatic(req.url || '/', res)) {
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Endpoint không tồn tại' });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(\`[Video Auto Design Bridge v2] Dang chay tai http://\${HOST}:\${PORT}\`);
  console.log(\`[Video Auto Design Bridge v2] CapCut Drafts: \${getCapCutDraftsRoot() || 'Chua tim thay'}\`);
});
`;
}

export function generateWindowsBatchLauncher(): string {
  return `@echo off
chcp 65001 >nul
title Video Auto Design - Windows Bridge
set "APP_DIR=%~dp0"
set "NODE_EXE=node"
if exist "%APP_DIR%runtime\\node\\node.exe" set "NODE_EXE=%APP_DIR%runtime\\node\\node.exe"
"%NODE_EXE%" "%APP_DIR%bebros-windows-bridge.mjs"
pause
`;
}

export function generateWindowsHiddenBridgeVbs(): string {
  return `Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
nodeExe = appDir & "\\runtime\\node\\node.exe"
If Not fso.FileExists(nodeExe) Then
  nodeExe = "node"
End If
bridgeScript = appDir & "\\bebros-windows-bridge.mjs"
shell.CurrentDirectory = appDir
shell.Run Chr(34) & nodeExe & Chr(34) & " " & Chr(34) & bridgeScript & Chr(34), 0, False
`;
}

export function generateWindowsAppLauncherBatch(appUrl: string): string {
  const safeUrl = (appUrl || 'http://127.0.0.1:47821/').replace(/"/g, '');
  return `@echo off
chcp 65001 >nul
set "APP_DIR=%LOCALAPPDATA%\\VideoAutoDesign"
if not exist "%APP_DIR%\\bebros-windows-bridge.mjs" set "APP_DIR=%~dp0"

set "TARGET_URL=${safeUrl}"
if exist "%APP_DIR%\\app\\index.html" set "TARGET_URL=http://127.0.0.1:47821/"

powershell -NoProfile -Command "try { $null = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:47821/health' -TimeoutSec 1; exit 0 } catch { exit 1 }" >nul 2>nul
if %errorlevel% neq 0 (
  if exist "%APP_DIR%\\Chay_Bridge_An.vbs" (
    wscript.exe //B "%APP_DIR%\\Chay_Bridge_An.vbs"
  ) else (
    start "Video Auto Design Bridge" /min cmd /c "node ""%APP_DIR%\\bebros-windows-bridge.mjs"""
  )
  timeout /t 1 /nobreak >nul
)

set "EDGE_EXE="
if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" set "EDGE_EXE=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"
if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" set "EDGE_EXE=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"

set "CHROME_EXE="
if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "CHROME_EXE=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"
if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" set "CHROME_EXE=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"
if exist "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" set "CHROME_EXE=%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"

if defined EDGE_EXE (
  start "" "%EDGE_EXE%" --app="%TARGET_URL%" --user-data-dir="%APP_DIR%\\EdgeProfile"
  exit /b 0
)
if defined CHROME_EXE (
  start "" "%CHROME_EXE%" --app="%TARGET_URL%" --user-data-dir="%APP_DIR%\\ChromeProfile"
  exit /b 0
)

start "" "%TARGET_URL%"
exit /b 0
`;
}

export function generateWindowsInstallPowerShell(appUrl: string): string {
  const safeUrl = (appUrl || 'http://127.0.0.1:47821/').replace(/'/g, "''");
  return `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  VIDEO AUTO DESIGN - CAI DAT TU DONG (OFFLINE + AUTO BRIDGE)" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host ""

$installDir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'VideoAutoDesign'
if (!(Test-Path $installDir)) { New-Item -ItemType Directory -Path $installDir -Force | Out-Null }

# 1. Tim file .exe dang chay de giai nen goi ZIP tich hop ben trong
$exePath = $env:VIDEO_AUTO_EXE_PATH
if ([string]::IsNullOrWhiteSpace($exePath) -or !(Test-Path $exePath)) {
  $candidates = @(
    (Get-ChildItem -Path (Get-Location) -Filter "*VideoAutoDesign*.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName),
    (Join-Path ([Environment]::GetFolderPath('UserProfile')) "Downloads\\VideoAutoDesign-Setup.exe")
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path $c)) { $exePath = $c; break }
  }
}

if ($exePath -and (Test-Path $exePath)) {
  Write-Host "[1/5] Dang giai nen he thong vao $installDir ..."
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $extractedDirect = $false
  try {
    $zip = [System.IO.Compression.ZipFile]::OpenRead($exePath)
    foreach ($entry in $zip.Entries) {
      if ([string]::IsNullOrEmpty($entry.Name)) { continue }
      $destPath = Join-Path $installDir ($entry.FullName -replace '/', '\\')
      $destParent = Split-Path -Parent $destPath
      if (!(Test-Path $destParent)) { New-Item -ItemType Directory -Path $destParent -Force | Out-Null }
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destPath, $true)
    }
    $zip.Dispose()
    $extractedDirect = $true
  } catch {
    $extractedDirect = $false
  }

  if (-not $extractedDirect) {
    $bytes = [System.IO.File]::ReadAllBytes($exePath)
    $zipOffset = -1
    for ($i = 0; $i -le $bytes.Length - 4; $i++) {
      if ($bytes[$i] -eq 0x50 -and $bytes[$i+1] -eq 0x4B -and $bytes[$i+2] -eq 0x03 -and $bytes[$i+3] -eq 0x04) {
        $zipOffset = $i; break
      }
    }
    if ($zipOffset -ge 0) {
      $tempZip = Join-Path $env:TEMP ("vad_pkg_" + [Guid]::NewGuid().ToString("N") + ".zip")
      $fsOut = [System.IO.File]::OpenWrite($tempZip)
      $fsOut.Write($bytes, $zipOffset, $bytes.Length - $zipOffset)
      $fsOut.Close()
      $zip = [System.IO.Compression.ZipFile]::OpenRead($tempZip)
      foreach ($entry in $zip.Entries) {
        if ([string]::IsNullOrEmpty($entry.Name)) { continue }
        $destPath = Join-Path $installDir ($entry.FullName -replace '/', '\\')
        $destParent = Split-Path -Parent $destPath
        if (!(Test-Path $destParent)) { New-Item -ItemType Directory -Path $destParent -Force | Out-Null }
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destPath, $true)
      }
      $zip.Dispose()
      Remove-Item $tempZip -Force -ErrorAction SilentlyContinue
    }
  }
}

# 1b. Neu giai nen tu goi .zip thi chep thu muc app/ di kem vao $installDir\app
$localAppSrc = if ($PSScriptRoot) { Join-Path $PSScriptRoot "app" } else { Join-Path (Get-Location) "app" }
if (Test-Path (Join-Path $localAppSrc "index.html")) {
  $localAppDest = Join-Path $installDir "app"
  Write-Host "  -> Dang chep giao dien Offline vao $localAppDest ..."
  Copy-Item -Path $localAppSrc -Destination $installDir -Recurse -Force
}

# Go chan Zone.Identifier neu tep duoc tai tu Internet
Get-ChildItem -Path $installDir -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue

# 2. Tu dong kiem tra / cai dat Node.js portable neu may chua co
Write-Host "[2/5] Dang kiem tra Node.js runtime..."
$nodeBin = $null
$localNode = Join-Path $installDir "runtime\\node\\node.exe"
if (Test-Path $localNode) {
  $nodeBin = $localNode
} elseif (Get-Command node -ErrorAction SilentlyContinue) {
  $nodeBin = (Get-Command node).Source
} else {
  Write-Host "  -> Chua co Node.js. Dang tai Node.js portable LTS tu dong..." -ForegroundColor Yellow
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $nodeZip = Join-Path $env:TEMP "vad_node_portable.zip"
    Invoke-WebRequest -Uri "https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip" -OutFile $nodeZip -UseBasicParsing
    $nodeExtract = Join-Path $installDir "runtime"
    if (!(Test-Path $nodeExtract)) { New-Item -ItemType Directory -Path $nodeExtract -Force | Out-Null }
    Expand-Archive -Path $nodeZip -DestinationPath $nodeExtract -Force
    $extractedDir = Get-ChildItem -Path $nodeExtract -Directory -Filter "node-*" | Select-Object -First 1
    $targetNodeDir = Join-Path $nodeExtract "node"
    if (Test-Path $targetNodeDir) { Remove-Item $targetNodeDir -Recurse -Force }
    if ($extractedDir) { Rename-Item -Path $extractedDir.FullName -NewName "node" -Force }
    Remove-Item $nodeZip -Force -ErrorAction SilentlyContinue
    if (Test-Path $localNode) { $nodeBin = $localNode }
  } catch {
    Write-Host "  -> Thu cai qua winget..." -ForegroundColor Yellow
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    }
  }
}

# 3. Tu dong kiem tra / cai dat FFmpeg & FFprobe portable
Write-Host "[3/5] Dang kiem tra FFmpeg & FFprobe (GPU/CPU)..."
$localFf = Join-Path $installDir "runtime\\ffmpeg\\bin\\ffmpeg.exe"
if (!(Test-Path $localFf) -and !(Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  Write-Host "  -> Chua co FFmpeg. Dang tai goi FFmpeg Essentials tu dong..." -ForegroundColor Yellow
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $ffZip = Join-Path $env:TEMP "vad_ffmpeg_portable.zip"
    Invoke-WebRequest -Uri "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip" -OutFile $ffZip -UseBasicParsing
    $ffExtract = Join-Path $installDir "runtime"
    if (!(Test-Path $ffExtract)) { New-Item -ItemType Directory -Path $ffExtract -Force | Out-Null }
    Expand-Archive -Path $ffZip -DestinationPath $ffExtract -Force
    $extractedFf = Get-ChildItem -Path $ffExtract -Directory -Filter "ffmpeg-*" | Select-Object -First 1
    $targetFfDir = Join-Path $ffExtract "ffmpeg"
    if (Test-Path $targetFfDir) { Remove-Item $targetFfDir -Recurse -Force }
    if ($extractedFf) { Rename-Item -Path $extractedFf.FullName -NewName "ffmpeg" -Force }
    Remove-Item $ffZip -Force -ErrorAction SilentlyContinue
  } catch {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      winget install -e --id Gyan.FFmpeg --accept-package-agreements --accept-source-agreements
    }
  }
}

# 4. Dang ky Tu dong chay ngam Bridge khi mo Windows + giao thuc bebros:// + Shortcut
Write-Host "[4/5] Dang cau hinh tu dong ket noi Bridge & Shortcut Windows..."
$vbsPath = Join-Path $installDir "Chay_Bridge_An.vbs"
$runReg = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"
if (!(Test-Path $runReg)) { New-Item -Path $runReg -Force | Out-Null }
Set-ItemProperty -Path $runReg -Name "VideoAutoDesignBridge" -Value ("wscript.exe //B \`"" + $vbsPath + "\`"")

$protoReg = "HKCU:\\Software\\Classes\\bebros"
New-Item -Path "$protoReg\\shell\\open\\command" -Force | Out-Null
Set-ItemProperty -Path $protoReg -Name "(default)" -Value "URL:Video Auto Design Bridge Protocol"
Set-ItemProperty -Path $protoReg -Name "URL Protocol" -Value ""
Set-ItemProperty -Path "$protoReg\\shell\\open\\command" -Name "(default)" -Value ("wscript.exe //B \`"" + $vbsPath + "\`"")

$ws = New-Object -ComObject WScript.Shell
$launchBat = Join-Path $installDir "Mo_Video_Auto_Design_App.bat"
$desktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) "Video Auto Design.lnk"
$startLnk = Join-Path ([Environment]::GetFolderPath('Programs')) "Video Auto Design.lnk"
foreach ($lnk in @($desktopLnk, $startLnk)) {
  $sc = $ws.CreateShortcut($lnk)
  $sc.TargetPath = $launchBat
  $sc.WorkingDirectory = $installDir
  $sc.WindowStyle = 7
  $sc.Description = "Video Auto Design - Xuat video hang loat Offline & Auto Bridge"
  $sc.Save()
}

# 5. Khoi dong ngam Bridge va mo ung dung ngay
Write-Host "[5/5] Dang khoi dong Bridge tu dong va mo Video Auto Design..." -ForegroundColor Green
Start-Process -FilePath "wscript.exe" -ArgumentList "//B", "\`"$vbsPath\`""
Start-Sleep -Seconds 2

$hasLocalApp = Test-Path (Join-Path $installDir "app\\index.html")
$openUrl = if ($hasLocalApp) { "http://127.0.0.1:47821/" } else { '${safeUrl}' }

Start-Process -FilePath $launchBat -WindowStyle Minimized
Write-Host ""
Write-Host "HOAN TAT! Video Auto Design da duoc cai dat va se tu dong ket noi Bridge moi lan mo may." -ForegroundColor Green
`;
}

export function generateWindowsOneClickInstallerBatch(appUrl: string): string {
  const safeUrl = (appUrl || 'http://127.0.0.1:47821/').replace(/"/g, '');
  return `@echo off
chcp 65001 >nul
title Cai Dat Video Auto Design - Windows Offline App
echo ===================================================================
echo   CAI DAT VIDEO AUTO DESIGN THANH APP WINDOWS (TU DONG KET NOI)
echo ===================================================================
echo.

set "SRC_DIR=%~dp0"
set "INSTALL_DIR=%LOCALAPPDATA%\\VideoAutoDesign"
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"

copy /y "%SRC_DIR%bebros-windows-bridge.mjs" "%INSTALL_DIR%\\bebros-windows-bridge.mjs" >nul
copy /y "%SRC_DIR%Chay_Trinh_Dieu_Khien.bat" "%INSTALL_DIR%\\Chay_Trinh_Dieu_Khien.bat" >nul
copy /y "%SRC_DIR%Mo_Video_Auto_Design_App.bat" "%INSTALL_DIR%\\Mo_Video_Auto_Design_App.bat" >nul
if exist "%SRC_DIR%Chay_Bridge_An.vbs" copy /y "%SRC_DIR%Chay_Bridge_An.vbs" "%INSTALL_DIR%\\Chay_Bridge_An.vbs" >nul
if exist "%SRC_DIR%app\\index.html" (
  if not exist "%INSTALL_DIR%\\app" mkdir "%INSTALL_DIR%\\app"
  xcopy /e /i /y "%SRC_DIR%app" "%INSTALL_DIR%\\app" >nul
)
if exist "%SRC_DIR%install.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%SRC_DIR%install.ps1"
  exit /b 0
)

start "" "${safeUrl}"
exit /b 0
`;
}

export function generateWindowsOfflineReadme(appUrl: string): string {
  return `VIDEO AUTO DESIGN — HƯỚNG DẪN CÀI ĐẶT & TỰ ĐỘNG KẾT NỐI
============================================================

CÁCH 1 — TẢI FILE .EXE CHUẨN TỪ GITHUB RELEASES (KHUYÊN DÙNG):
1. Đẩy mã nguồn lên GitHub hoặc mở mục GitHub Releases của kho dự án.
2. GitHub Actions tự động biên dịch file cài đặt chuẩn NSIS: VideoAutoDesign-Setup.exe (tích hợp sẵn Offline App + Node.js + FFmpeg).
3. Bấm đúp VideoAutoDesign-Setup.exe để cài đặt tự động.

CÁCH 2 — CÀI TỪ GÓI .ZIP TRỰC TIẾP:
1. Giải nén toàn bộ tệp trong gói .zip vào một thư mục.
2. Bấm đúp tệp Cai_Dat_App_Windows.bat.
3. Hệ thống tự sao chép toàn bộ giao diện Offline + Trình điều khiển vào %LOCALAPPDATA%\\VideoAutoDesign, tự tải Node.js & FFmpeg nếu thiếu, bật chạy ngầm khi mở máy và tạo Shortcut "Video Auto Design" ngoài Desktop.
4. Truy cập ứng dụng ngay cả khi mất mạng tại http://127.0.0.1:47821/ hoặc ${appUrl}.
`;
}
