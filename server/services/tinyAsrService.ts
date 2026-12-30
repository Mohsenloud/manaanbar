import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { promisify } from 'util';
import zlib from 'zlib';
import { DATA_DIR } from '../config';

const execFileAsync = promisify(execFile);

export const TINYASR_MODEL_FILENAME = 'en-fa.tzf';
export const TINYASR_VAD_FILENAME = 'silero_vad.onnx';

// Strict allowlisted Hugging Face download URLs (never accepts arbitrary user URLs)
export const TINYASR_MODEL_URL =
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-fa.tzf.gz';
export const TINYASR_VAD_URL =
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz';

const MAX_MODEL_DECOMPRESSED_BYTES = 120 * 1024 * 1024; // 120MB safety cap
const MAX_VAD_DECOMPRESSED_BYTES = 25 * 1024 * 1024; // 25MB safety cap
const DOWNLOAD_TIMEOUT_MS = 180_000; // 3 minutes

export interface TinyAsrStatus {
  binaryFound: boolean;
  binaryPath: string;
  ffmpegFound: boolean;
  modelDir: string;
  modelPath: string;
  modelExists: boolean;
  modelSizeBytes: number;
  vadPath: string;
  vadExists: boolean;
  vadSizeBytes: number;
  ready: boolean;
  isDownloading: boolean;
  lastDownloadError: string;
}

let activeDownloadPromise: Promise<TinyAsrStatus> | null = null;
let lastDownloadError = '';

export function getTinyAsrModelDir(): string {
  const customDir = String(process.env.TINYASR_MODEL_DIR || '').trim();
  return customDir || path.join(DATA_DIR, 'models', 'tinyasr');
}

export function resolveTinyAsrBinaryPath(): string {
  const envPath = String(process.env.TINYASR_BIN_PATH || '').trim();
  if (envPath) return envPath;
  return '/usr/local/bin/tinyasr-cli';
}

async function checkExecutable(cmd: string, args: string[]): Promise<boolean> {
  try {
    await execFileAsync(cmd, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function findTinyAsrBinary(): Promise<{ found: boolean; binPath: string }> {
  const configured = resolveTinyAsrBinaryPath();
  if (await checkExecutable(configured, ['--check'])) {
    return { found: true, binPath: configured };
  }
  if (configured !== 'tinyasr-cli' && (await checkExecutable('tinyasr-cli', ['--check']))) {
    return { found: true, binPath: 'tinyasr-cli' };
  }
  return { found: false, binPath: configured };
}

function getFileSizeIfExists(filePath: string): number {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() ? stat.size : 0;
  } catch {
    return 0;
  }
}

export async function getTinyAsrStatus(): Promise<TinyAsrStatus> {
  const modelDir = getTinyAsrModelDir();
  const modelPath = path.join(modelDir, TINYASR_MODEL_FILENAME);
  const vadPath = path.join(modelDir, TINYASR_VAD_FILENAME);

  const [binaryCheck, ffmpegFound] = await Promise.all([
    findTinyAsrBinary(),
    checkExecutable('ffmpeg', ['-version']),
  ]);

  const modelSizeBytes = getFileSizeIfExists(modelPath);
  const vadSizeBytes = getFileSizeIfExists(vadPath);
  const modelExists = modelSizeBytes > 1_000_000; // en-fa.tzf is ~30-70MB uncompressed
  const vadExists = vadSizeBytes > 100_000; // silero_vad.onnx is ~2MB uncompressed

  return {
    binaryFound: binaryCheck.found,
    binaryPath: binaryCheck.binPath,
    ffmpegFound,
    modelDir,
    modelPath,
    modelExists,
    modelSizeBytes,
    vadPath,
    vadExists,
    vadSizeBytes,
    ready: binaryCheck.found && ffmpegFound && modelExists && vadExists,
    isDownloading: Boolean(activeDownloadPromise),
    lastDownloadError,
  };
}

async function downloadAndGunzipAtomic(
  url: string,
  destPath: string,
  maxBytes: number,
  minBytes: number
): Promise<void> {
  const tmpPath = `${destPath}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'factor-saz-tinyasr-downloader/1.0',
      },
    });

    if (!res.ok || !res.body) {
      throw new Error(`دانلود ناموفق بود (HTTP ${res.status}) از ${url}`);
    }

    const gunzip = zlib.createGunzip();
    let totalWritten = 0;
    const sizeGuard = new (await import('stream')).Transform({
      transform(chunk: Buffer, _enc, cb) {
        totalWritten += chunk.length;
        if (totalWritten > maxBytes) {
          cb(new Error(`حجم فایل پس از استخراج بیش از حد مجاز است.`));
          return;
        }
        cb(null, chunk);
      },
    });

    const nodeReadable = Readable.fromWeb(res.body as any);
    const writeStream = fs.createWriteStream(tmpPath);
    await pipeline(nodeReadable, gunzip, sizeGuard, writeStream);

    if (totalWritten < minBytes) {
      throw new Error(`فایل دانلودشده ناقص است (${totalWritten} بایت).`);
    }

    await fs.promises.rename(tmpPath, destPath);
  } catch (err) {
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function downloadTinyAsrModels(): Promise<TinyAsrStatus> {
  if (activeDownloadPromise) {
    return activeDownloadPromise;
  }

  lastDownloadError = '';
  activeDownloadPromise = (async () => {
    try {
      const modelDir = getTinyAsrModelDir();
      const modelPath = path.join(modelDir, TINYASR_MODEL_FILENAME);
      const vadPath = path.join(modelDir, TINYASR_VAD_FILENAME);

      await downloadAndGunzipAtomic(
        TINYASR_MODEL_URL,
        modelPath,
        MAX_MODEL_DECOMPRESSED_BYTES,
        5_000_000
      );
      await downloadAndGunzipAtomic(
        TINYASR_VAD_URL,
        vadPath,
        MAX_VAD_DECOMPRESSED_BYTES,
        100_000
      );
      return await getTinyAsrStatus();
    } catch (err: any) {
      lastDownloadError = String(err?.message || err || 'خطای نامشخص در دانلود مدل‌های TinyASR');
      throw new Error(lastDownloadError);
    } finally {
      activeDownloadPromise = null;
    }
  })();

  return activeDownloadPromise;
}

function getSafeExtension(mimeType: string): string {
  const lower = String(mimeType || '').toLowerCase();
  if (lower.includes('mp3') || lower.includes('mpeg')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('m4a') || lower.includes('mp4')) return 'm4a';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('flac')) return 'flac';
  return 'ogg';
}

function parseTinyAsrNdjson(stdout: string): string {
  const pieces: string[] = [];
  const lines = String(stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    try {
      const parsed = JSON.parse(line);
      if (Array.isArray(parsed)) {
        for (const seg of parsed) {
          const text = String(seg?.text || '').trim();
          if (text) pieces.push(text);
        }
      } else if (parsed && typeof parsed.text === 'string' && parsed.text.trim()) {
        pieces.push(parsed.text.trim());
      }
    } catch {
      // ignore any non-JSON diagnostic line
    }
  }

  return pieces.join(' ').replace(/\s+/g, ' ').trim();
}

export async function transcribeAudioWithTinyAsr(
  audioBuffer: Buffer,
  mimeType: string,
  options?: {
    lang?: string;
    beam?: number;
  }
): Promise<{ transcript: string; modelUsed: string; durationMs: number }> {
  const startedAt = Date.now();
  const status = await getTinyAsrStatus();

  if (!status.binaryFound) {
    throw new Error('باینری موتور TinyASR روی سرور نصب نیست. لطفاً ایمیج داکر را با فعال بودن TinyASR بسازید.');
  }
  if (!status.ffmpegFound) {
    throw new Error('ابزار ffmpeg برای تبدیل صدا به فرمت 16kHz PCM روی سرور یافت نشد.');
  }
  if (!status.modelExists || !status.vadExists) {
    throw new Error('مدل‌های TinyASR (en-fa.tzf و silero_vad.onnx) هنوز دانلود نشده‌اند.');
  }

  const rawLang = String(options?.lang || 'fa').trim().toLowerCase();
  const lang = rawLang === 'en' ? 'en' : 'fa';
  const rawBeam = Number(options?.beam || 4);
  const beam = Number.isFinite(rawBeam) ? Math.min(8, Math.max(1, Math.round(rawBeam))) : 4;

  const tempToken = `tinyasr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpIn = path.join(os.tmpdir(), `${tempToken}.${getSafeExtension(mimeType)}`);
  const tmpPcm = path.join(os.tmpdir(), `${tempToken}.f32`);

  try {
    await fs.promises.writeFile(tmpIn, audioBuffer);

    // Convert audio to exact TinyASR format: 16 kHz mono float32 little-endian in [-1, 1]
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', tmpIn, '-vn', '-ar', '16000', '-ac', '1', '-f', 'f32le', tmpPcm],
      { timeout: 25_000 }
    );

    const { stdout } = await execFileAsync(
      status.binaryPath,
      [
        '--model', status.modelPath,
        '--vad', status.vadPath,
        '--pcm', tmpPcm,
        '--lang', lang,
        '--beam', String(beam),
      ],
      {
        timeout: 90_000,
        maxBuffer: 8 * 1024 * 1024,
      }
    );

    const transcript = parseTinyAsrNdjson(stdout);
    return {
      transcript,
      modelUsed: `tinyasr:en-fa(${lang},b${beam})`,
      durationMs: Date.now() - startedAt,
    };
  } finally {
    await fs.promises.unlink(tmpIn).catch(() => {});
    await fs.promises.unlink(tmpPcm).catch(() => {});
  }
}
