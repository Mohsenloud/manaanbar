import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { execFile } from 'child_process';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { promisify } from 'util';
import { DATA_DIR } from '../config';

const execFileAsync = promisify(execFile);

export type TinyAsrLang = 'fa' | 'en';

export interface TinyAsrSystemStatus {
  available: boolean;
  binaryReady: boolean;
  ffmpegReady: boolean;
  modelReady: boolean;
  vadReady: boolean;
  binaryPath: string;
  modelPath: string;
  vadPath: string;
  modelSizeBytes: number;
  vadSizeBytes: number;
  downloading: boolean;
  modelFileName: 'en-fa.tzf';
}

const TINYASR_MODEL_URL =
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-fa.tzf.gz';
const TINYASR_VAD_URL =
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz';
const ALLOWED_TINYASR_URLS = new Set([TINYASR_MODEL_URL, TINYASR_VAD_URL]);

const MAX_MODEL_DOWNLOAD_BYTES = 120 * 1024 * 1024; // 120 MB safety ceiling

let activeDownloadPromise: Promise<TinyAsrSystemStatus> | null = null;
let ffmpegCheckCache: { ok: boolean; checkedAt: number } | null = null;

export function getTinyAsrPaths(): {
  binaryPath: string;
  modelsDir: string;
  modelPath: string;
  vadPath: string;
} {
  const binaryPath = String(process.env.TINYASR_BIN || '/usr/local/bin/tinyasr-cli').trim();
  const defaultModelsDir = path.resolve(DATA_DIR, 'models');
  const modelPath = path.resolve(
    String(process.env.TINYASR_MODEL_PATH || path.join(defaultModelsDir, 'en-fa.tzf')).trim()
  );
  const modelsDir = path.dirname(modelPath);
  const vadPath = path.resolve(
    String(process.env.TINYASR_VAD_PATH || path.join(modelsDir, 'silero_vad.onnx')).trim()
  );
  return { binaryPath, modelsDir, modelPath, vadPath };
}

function getFileSizeIfExists(filePath: string): number {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() && stat.size > 0 ? stat.size : 0;
  } catch {
    return 0;
  }
}

function isExecutableFile(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    const stat = fs.statSync(filePath);
    return stat.isFile();
  } catch {
    return false;
  }
}

async function isFfmpegAvailable(): Promise<boolean> {
  const now = Date.now();
  if (ffmpegCheckCache && now - ffmpegCheckCache.checkedAt < 60_000) {
    return ffmpegCheckCache.ok;
  }
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    ffmpegCheckCache = { ok: true, checkedAt: now };
    return true;
  } catch {
    ffmpegCheckCache = { ok: false, checkedAt: now };
    return false;
  }
}

export async function getTinyAsrStatus(): Promise<TinyAsrSystemStatus> {
  const { binaryPath, modelPath, vadPath } = getTinyAsrPaths();
  const binaryReady = isExecutableFile(binaryPath);
  const ffmpegReady = await isFfmpegAvailable();
  const modelSizeBytes = getFileSizeIfExists(modelPath);
  const vadSizeBytes = getFileSizeIfExists(vadPath);
  const modelReady = modelSizeBytes > 1_000_000;
  const vadReady = vadSizeBytes > 100_000;

  return {
    available: binaryReady && ffmpegReady && modelReady && vadReady,
    binaryReady,
    ffmpegReady,
    modelReady,
    vadReady,
    binaryPath,
    modelPath,
    vadPath,
    modelSizeBytes,
    vadSizeBytes,
    downloading: Boolean(activeDownloadPromise),
    modelFileName: 'en-fa.tzf',
  };
}

function assertPathInsideDir(targetPath: string, baseDir: string): void {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('مسیر ذخیره‌سازی مدل نامعتبر است.');
  }
}

async function downloadAndGunzipFile(
  url: string,
  targetPath: string,
  baseDir: string,
  force: boolean
): Promise<void> {
  if (!ALLOWED_TINYASR_URLS.has(url)) {
    throw new Error('آدرس دانلود مدل مجاز نیست.');
  }
  assertPathInsideDir(targetPath, baseDir);

  if (!force && getFileSizeIfExists(targetPath) > 100_000) {
    return;
  }

  await fs.promises.mkdir(baseDir, { recursive: true });
  const tmpGz = `${targetPath}.${Date.now()}.tmp.gz`;
  const tmpOut = `${targetPath}.${Date.now()}.tmp`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(180_000),
    });

    if (!res.ok || !res.body) {
      throw new Error(`خطا در دانلود ${path.basename(targetPath)} (HTTP ${res.status})`);
    }

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_MODEL_DOWNLOAD_BYTES) {
      throw new Error(`حجم فایل ${path.basename(targetPath)} بیش از سقف مجاز است.`);
    }

    const nodeStream = Readable.fromWeb(res.body as any);
    let receivedBytes = 0;
    nodeStream.on('data', (chunk: Buffer) => {
      receivedBytes += chunk.length;
      if (receivedBytes > MAX_MODEL_DOWNLOAD_BYTES) {
        nodeStream.destroy(new Error('حجم دانلود از سقف مجاز فراتر رفت.'));
      }
    });

    await pipeline(nodeStream, fs.createWriteStream(tmpGz, { mode: 0o600 }));

    const gzStat = await fs.promises.stat(tmpGz);
    if (gzStat.size < 10_000) {
      throw new Error(`فایل فشرده دانلودشده ناقص است: ${path.basename(targetPath)}`);
    }

    const gunzipStream = zlib.createGunzip();
    let extractedBytes = 0;
    gunzipStream.on('data', (chunk: Buffer) => {
      extractedBytes += chunk.length;
      if (extractedBytes > MAX_MODEL_DOWNLOAD_BYTES * 2) {
        gunzipStream.destroy(new Error('حجم فایل استخراج‌شده از سقف مجاز فراتر رفت.'));
      }
    });

    await pipeline(
      fs.createReadStream(tmpGz),
      gunzipStream,
      fs.createWriteStream(tmpOut, { mode: 0o644 })
    );

    const outStat = await fs.promises.stat(tmpOut);
    if (outStat.size < 50_000) {
      throw new Error(`فایل استخراج‌شده نامعتبر است: ${path.basename(targetPath)}`);
    }

    await fs.promises.chmod(tmpOut, 0o644);
    await fs.promises.rename(tmpOut, targetPath);
  } finally {
    await fs.promises.unlink(tmpGz).catch(() => {});
    await fs.promises.unlink(tmpOut).catch(() => {});
  }
}

export async function downloadTinyAsrAssets(force = false): Promise<TinyAsrSystemStatus> {
  if (activeDownloadPromise) {
    return activeDownloadPromise;
  }

  activeDownloadPromise = (async () => {
    const { modelsDir, modelPath, vadPath } = getTinyAsrPaths();
    await fs.promises.mkdir(modelsDir, { recursive: true });
    await downloadAndGunzipFile(TINYASR_MODEL_URL, modelPath, modelsDir, force);
    await downloadAndGunzipFile(TINYASR_VAD_URL, vadPath, modelsDir, force);
    return getTinyAsrStatus();
  })().finally(() => {
    activeDownloadPromise = null;
  });

  return activeDownloadPromise;
}

function getInputExtensionFromMime(mimeType: string): string {
  const lower = String(mimeType || 'audio/ogg').toLowerCase();
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'm4a';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('flac')) return 'flac';
  return 'ogg';
}

function extractTextFromJsonNode(node: any, outWords: string[]): void {
  if (!node) return;
  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (trimmed) outWords.push(trimmed);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      extractTextFromJsonNode(item, outWords);
    }
    return;
  }
  if (typeof node === 'object') {
    if (typeof node.text === 'string' && node.text.trim()) {
      outWords.push(node.text.trim());
      return;
    }
    if (typeof node.word === 'string' && node.word.trim()) {
      outWords.push(node.word.trim());
      return;
    }
    if (Array.isArray(node.words)) {
      extractTextFromJsonNode(node.words, outWords);
      return;
    }
    if (Array.isArray(node.segments)) {
      extractTextFromJsonNode(node.segments, outWords);
    }
  }
}

export function parseTinyAsrStdout(rawStdout: string): string {
  const lines = String(rawStdout || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const tokens: string[] = [];
  for (const line of lines) {
    if (line.startsWith('[') || line.startsWith('{')) {
      try {
        const parsed = JSON.parse(line);
        extractTextFromJsonNode(parsed, tokens);
        continue;
      } catch {
        // Fallback to raw line if not valid JSON
      }
    }
    tokens.push(line);
  }

  return tokens
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function transcribeWithTinyAsr(
  audioBuffer: Buffer,
  mimeType: string,
  lang: TinyAsrLang = 'fa'
): Promise<{ transcript: string; modelUsed: string }> {
  const safeLang: TinyAsrLang = lang === 'en' ? 'en' : 'fa';
  const status = await getTinyAsrStatus();

  if (!status.binaryReady) {
    throw new Error(
      'باینری محلی TinyASR (tinyasr-cli) روی این سرور نصب نیست. لطفاً ایمیج داکر را بازسازی کنید یا موتور STT را روی «ابری» بگذارید.'
    );
  }
  if (!status.ffmpegReady) {
    throw new Error(
      'ابزار ffmpeg برای تبدیل صدا به فرمت 16kHz مورد نیاز TinyASR روی سرور نصب نیست.'
    );
  }
  if (!status.modelReady || !status.vadReady) {
    throw new Error(
      'فایل مدل محلی en-fa.tzf یا silero_vad.onnx هنوز دانلود نشده است. از «پنل مدیریت › هوش مصنوعی» دکمه دانلود مدل را بزنید.'
    );
  }

  const token = `tinyasr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ext = getInputExtensionFromMime(mimeType);
  const tmpIn = path.join(os.tmpdir(), `${token}.${ext}`);
  const tmpPcm = path.join(os.tmpdir(), `${token}.f32le`);

  try {
    await fs.promises.writeFile(tmpIn, audioBuffer);

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        tmpIn,
        '-vn',
        '-ar',
        '16000',
        '-ac',
        '1',
        '-f',
        'f32le',
        tmpPcm,
      ],
      { timeout: 25_000, maxBuffer: 2 * 1024 * 1024 }
    );

    const pcmStat = await fs.promises.stat(tmpPcm);
    if (pcmStat.size < 4 * 160) {
      throw new Error('طول فایل صوتی برای پردازش گفتار بسیار کوتاه است.');
    }

    const { stdout } = await execFileAsync(
      status.binaryPath,
      [status.modelPath, tmpPcm, safeLang, '0', status.vadPath],
      {
        timeout: 120_000,
        maxBuffer: 4 * 1024 * 1024,
        env: {
          ...process.env,
          TINYASR_THREADS: String(process.env.TINYASR_THREADS || '2'),
        },
      }
    );

    const transcript = parseTinyAsrStdout(stdout);
    if (!transcript) {
      throw new Error(
        'صدای گفتار واضحی در فایل صوتی توسط مدل محلی TinyASR تشخیص داده نشد.'
      );
    }

    return {
      transcript,
      modelUsed: `tinyasr:en-fa:${safeLang}`,
    };
  } finally {
    await fs.promises.unlink(tmpIn).catch(() => {});
    await fs.promises.unlink(tmpPcm).catch(() => {});
  }
}
