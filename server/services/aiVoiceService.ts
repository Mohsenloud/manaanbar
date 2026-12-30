import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { assertSafeOutboundUrlResolved } from '../utils/netAndDates';
import { getTinyAsrStatus, transcribeAudioWithTinyAsr } from './tinyAsrService';

const execFileAsync = promisify(execFile);

export const GEMINI_DEFAULT_EXTRACTION_MODEL = 'gemini-4-hydrogen';
export const GEMINI_TRANSCRIPTION_MODEL = 'gemini-3.5-transcribe';
export const MAX_VOICE_AUDIO_BYTES = 15 * 1024 * 1024; // 15MB safety cap
export const MAX_INVOICE_MEDIA_BYTES = 10 * 1024 * 1024; // 10MB safety cap for invoice photo/PDF
const VOICE_DEDUP_TTL_MS = 10 * 60 * 1000; // 10 minutes deduplication window

export interface AiVoiceRunLog {
  id: string;
  timestamp: string;
  source: 'telegram_voice' | 'telegram_photo' | 'telegram_text' | 'studio_test';
  provider: string;
  model: string;
  transcriptionModel?: string;
  durationMs: number;
  status: 'success' | 'error';
  itemCount: number;
  matchedCount: number;
  sender?: string;
  transcriptPreview?: string;
  error?: string;
}

const recentAiVoiceLogs: AiVoiceRunLog[] = [];
const processedTelegramUpdates = new Map<string, number>();

export function recordAiVoiceLog(entry: Omit<AiVoiceRunLog, 'id' | 'timestamp'>) {
  recentAiVoiceLogs.unshift({
    id: `vlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (recentAiVoiceLogs.length > 25) {
    recentAiVoiceLogs.length = 25;
  }
}

export function getRecentAiVoiceLogs(limit = 10): AiVoiceRunLog[] {
  return recentAiVoiceLogs.slice(0, limit);
}

export function isDuplicateTelegramVoiceUpdate(key: string): boolean {
  const now = Date.now();
  // Prune stale entries
  if (processedTelegramUpdates.size > 500) {
    for (const [k, ts] of processedTelegramUpdates.entries()) {
      if (now - ts > VOICE_DEDUP_TTL_MS) {
        processedTelegramUpdates.delete(k);
      }
    }
  }
  const existing = processedTelegramUpdates.get(key);
  if (existing && now - existing < VOICE_DEDUP_TTL_MS) {
    return true;
  }
  processedTelegramUpdates.set(key, now);
  return false;
}

export function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Audio transcription (gemini-3.5-transcribe) requires v1beta when using @google/genai >= 3.x
function createGeminiAudioClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function resolveGeminiExtractionModel(rawModel?: string): string {
  const cleaned = String(rawModel || '').trim();
  if (!cleaned) return GEMINI_DEFAULT_EXTRACTION_MODEL;
  const lower = cleaned.toLowerCase();
  // Transparently migrate deprecated / legacy default models to active Gemini 4 Hydrogen
  if (
    lower.startsWith('gemini-1.') ||
    lower.startsWith('gemini-2.0') ||
    lower === 'gemini-2.5-flash' ||
    lower === 'gemini-pro' ||
    lower === 'gemini-flash'
  ) {
    return GEMINI_DEFAULT_EXTRACTION_MODEL;
  }
  return cleaned;
}

export function supportsThinkingConfig(modelName: string): boolean {
  const lower = modelName.toLowerCase();
  return lower.startsWith('gemini-4') || lower.startsWith('gemini-3');
}

export function formatAiErrorPersian(err: any): string {
  const status = err?.status || err?.statusCode || err?.code;
  const rawMsg = String(err?.message || err || '');
  const lower = rawMsg.toLowerCase();

  if (status === 401 || lower.includes('api key not valid') || lower.includes('invalid api key') || lower.includes('unauthorized')) {
    return 'کلید API هوش مصنوعی نامعتبر است. لطفاً کلید را بررسی و مجدداً ذخیره کنید.';
  }
  if (status === 403 || lower.includes('permission') || lower.includes('forbidden')) {
    return 'دسترسی کلید API به این مدل یا سرویس مجاز نیست (خطای ۴۰۳).';
  }
  if (status === 404 || lower.includes('not found')) {
    return 'مدل هوش مصنوعی انتخاب‌شده در دسترس نیست. لطفاً مدل پیشنهادی gemini-4-hydrogen را انتخاب کنید.';
  }
  if (status === 429 || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return 'سقف درخواست لحظه‌ای یا سهمیه API هوش مصنوعی تکمیل شده است. لطفاً چند لحظه بعد دوباره تلاش کنید.';
  }
  if (lower.includes('timeout') || lower.includes('aborted') || lower.includes('etimedout')) {
    return 'زمان انتظار پاسخ از سرور هوش مصنوعی به پایان رسید. لطفاً اتصال اینترنت سرور را بررسی کنید.';
  }
  if (lower.includes('fetch failed') || lower.includes('econnrefused') || lower.includes('enotfound')) {
    return 'امکان برقراری ارتباط شبکه با سرور هوش مصنوعی وجود ندارد (بررسی DNS یا پروکسی سرور).';
  }
  return rawMsg || 'خطای غیرمنتظره در ارتباط با سرویس هوش مصنوعی.';
}

export async function withAiRetry<T>(operation: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (err: any) {
      lastError = err;
      const status = err?.status || err?.statusCode;
      const msg = String(err?.message || '').toLowerCase();
      const isTransient =
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        msg.includes('rate') ||
        msg.includes('overloaded') ||
        msg.includes('unavailable') ||
        msg.includes('timeout') ||
        msg.includes('econnreset');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      const backoffMs = 600 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
  throw lastError;
}

export function toAsciiDigits(input: string): string {
  return String(input || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

function normalizePersianForMatch(text: string): string {
  return toAsciiDigits(String(text || ''))
    .replace(/[يیى]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[ةۀ]/g, 'ه')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[\u064B-\u065F\u0670\u200C]/g, ' ')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUnitPersian(unit?: string): string {
  const norm = normalizePersianForMatch(unit || '');
  if (!norm) return 'عدد';
  if (['عدد', 'دونه', 'دانه', 'تعداد', 'تا'].includes(norm)) return 'عدد';
  if (['پاکت', 'کیسه', 'گونی'].includes(norm)) return norm === 'گونی' ? 'گونی' : norm;
  if (['کیلو', 'کیلوگرم', 'کگ', 'kg'].includes(norm)) return 'کیلوگرم';
  if (['گرم', 'gr', 'g'].includes(norm)) return 'گرم';
  if (['تن', 'ton'].includes(norm)) return 'تن';
  if (['متر', 'مترمربع', 'متر مربع', 'm'].includes(norm)) return norm.includes('مربع') ? 'متر مربع' : 'متر';
  if (['شاخه', 'بندیل', 'رول', 'حلقه', 'کارتن', 'بسته', 'جعبه', 'لیتر', 'گالن', 'سطل', 'ورق', 'تخته', 'جفت', 'دست', 'ست'].includes(norm)) {
    return norm;
  }
  return String(unit || 'عدد').trim();
}

function scoreProductSimilarity(queryRaw: string, product: any): number {
  const query = normalizePersianForMatch(queryRaw);
  if (!query) return 0;
  const prodName = normalizePersianForMatch(product?.name || '');
  const prodCode = normalizePersianForMatch(product?.code || '');
  const prodCat = normalizePersianForMatch(product?.category || '');

  if (prodCode && (query === prodCode || query.includes(prodCode))) return 1.0;
  if (prodName && query === prodName) return 1.0;
  if (prodName && (prodName.includes(query) || query.includes(prodName))) {
    const ratio = Math.min(query.length, prodName.length) / Math.max(query.length, prodName.length);
    return 0.72 + ratio * 0.25;
  }

  const queryTokens = query.split(' ').filter((t) => t.length >= 2);
  const nameTokens = prodName.split(' ').filter((t) => t.length >= 2);
  if (queryTokens.length === 0 || nameTokens.length === 0) return 0;

  let matchedTokens = 0;
  for (const qt of queryTokens) {
    if (nameTokens.some((nt) => nt === qt || nt.includes(qt) || qt.includes(nt))) {
      matchedTokens += 1;
    } else if (prodCat && prodCat.includes(qt)) {
      matchedTokens += 0.35;
    }
  }
  const precision = matchedTokens / queryTokens.length;
  const recall = matchedTokens / nameTokens.length;
  if (precision + recall === 0) return 0;
  return (2 * precision * recall) / (precision + recall);
}

function rankProductsForTranscript(transcript: string, existingProducts: any[], limit = 120): any[] {
  const all = Array.isArray(existingProducts) ? existingProducts.filter((p) => p && p.id && p.name) : [];
  if (all.length <= limit) return all;

  const normTranscript = normalizePersianForMatch(transcript);
  if (!normTranscript) return all.slice(0, limit);

  const transcriptTokens = new Set(normTranscript.split(' ').filter((t) => t.length >= 2));

  const scored = all.map((p, idx) => {
    const pName = normalizePersianForMatch(p.name);
    const pCode = normalizePersianForMatch(p.code || '');
    let score = 0;
    if (pCode && normTranscript.includes(pCode)) score += 10;
    if (pName && normTranscript.includes(pName)) score += 8;
    const pTokens = pName.split(' ').filter((t) => t.length >= 2);
    for (const pt of pTokens) {
      if (transcriptTokens.has(pt)) {
        score += 2.5;
      } else {
        for (const tt of transcriptTokens) {
          if (tt.length >= 3 && (pt.includes(tt) || tt.includes(pt))) {
            score += 1;
            break;
          }
        }
      }
    }
    return { p, score, idx };
  });

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
  return scored.slice(0, limit).map((s) => s.p);
}

function matchItemToCatalogProduct(
  item: { productName: string; matchedProductId?: string },
  existingProducts: any[],
  autoMatchEnabled: boolean
): { product: any | null; confidence: 'exact' | 'fuzzy' | 'unmatched' } {
  if (!autoMatchEnabled || !Array.isArray(existingProducts) || existingProducts.length === 0) {
    return { product: null, confidence: 'unmatched' };
  }

  if (item.matchedProductId) {
    const byId = existingProducts.find((p) => p && p.id === item.matchedProductId);
    if (byId) return { product: byId, confidence: 'exact' };
  }

  const rawName = String(item.productName || '').trim();
  if (!rawName) return { product: null, confidence: 'unmatched' };

  const normName = normalizePersianForMatch(rawName);
  const exact = existingProducts.find(
    (p) =>
      p &&
      (normalizePersianForMatch(p.name) === normName ||
        (p.code && normalizePersianForMatch(p.code) === normName))
  );
  if (exact) return { product: exact, confidence: 'exact' };

  let bestProduct: any = null;
  let bestScore = 0;
  for (const p of existingProducts) {
    const score = scoreProductSimilarity(rawName, p);
    if (score > bestScore) {
      bestScore = score;
      bestProduct = p;
    }
  }

  if (bestProduct && bestScore >= 0.62) {
    return { product: bestProduct, confidence: bestScore >= 0.9 ? 'exact' : 'fuzzy' };
  }

  return { product: null, confidence: 'unmatched' };
}

function getAudioFilenameForMime(mimeType: string): string {
  const lower = String(mimeType || 'audio/ogg').toLowerCase();
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'voice.mp3';
  if (lower.includes('wav')) return 'voice.wav';
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'voice.m4a';
  if (lower.includes('webm')) return 'voice.webm';
  if (lower.includes('flac')) return 'voice.flac';
  return 'voice.ogg';
}

async function convertAudioBufferToMp3(
  audioBuffer: Buffer,
  mimeType: string
): Promise<{ buffer: Buffer; mimeType: string; format: 'mp3' | 'wav' | 'ogg' | 'm4a' | 'webm' | 'flac' }> {
  const lower = String(mimeType || 'audio/ogg').toLowerCase();
  if (lower.includes('mpeg') || lower.includes('mp3')) {
    return { buffer: audioBuffer, mimeType: 'audio/mp3', format: 'mp3' };
  }
  if (lower.includes('wav')) {
    return { buffer: audioBuffer, mimeType: 'audio/wav', format: 'wav' };
  }

  const inputExt = getAudioFilenameForMime(lower).split('.').pop() || 'ogg';
  const tempToken = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tmpIn = path.join(os.tmpdir(), `${tempToken}.${inputExt}`);
  const tmpOut = path.join(os.tmpdir(), `${tempToken}.mp3`);

  try {
    await fs.promises.writeFile(tmpIn, audioBuffer);
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      tmpIn,
      '-vn',
      '-ar',
      '16000',
      '-ac',
      '1',
      '-b:a',
      '64k',
      '-f',
      'mp3',
      tmpOut,
    ], { timeout: 15000 });
    const mp3Buffer = await fs.promises.readFile(tmpOut);
    if (mp3Buffer.length > 0) {
      return { buffer: mp3Buffer, mimeType: 'audio/mp3', format: 'mp3' };
    }
  } catch (ffmpegErr: any) {
    console.warn('[AI Voice] ffmpeg mp3 transcode fallback to original buffer:', ffmpegErr?.message);
  } finally {
    fs.promises.unlink(tmpIn).catch(() => {});
    fs.promises.unlink(tmpOut).catch(() => {});
  }

  const fallbackFormat = lower.includes('m4a') || lower.includes('mp4')
    ? 'm4a'
    : lower.includes('webm')
    ? 'webm'
    : lower.includes('flac')
    ? 'flac'
    : 'ogg';
  const cleanFallbackMime = String(mimeType || 'audio/ogg').split(';')[0].trim() || 'audio/ogg';
  return { buffer: audioBuffer, mimeType: cleanFallbackMime, format: fallbackFormat };
}

function extractInteractionOutputText(interaction: any): string {
  const direct = String(interaction?.output_text || '').trim();
  if (direct) return direct;
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const collected: string[] = [];
  for (const step of steps) {
    if (!step) continue;
    if (typeof step.text === 'string' && step.text.trim()) {
      collected.push(step.text.trim());
    }
    const contentList = Array.isArray(step.content) ? step.content : [];
    for (const part of contentList) {
      if (part && part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
        collected.push(part.text.trim());
      }
    }
  }
  return collected.join('\n').trim();
}

async function transcribeAudioWithGemini(
  audioBase64: string,
  audioMimeType: string,
  apiKey: string,
  customPrompt?: string
): Promise<{ transcript: string; modelUsed: string; lastError?: string; noSpeechDetected?: boolean }> {
  const transcribePrompt = [
    'متن این پیام صوتی فارسی کارگاهی/انبارداری را با دقت بالا و دقیقاً مطابق گفتار پیاده‌سازی کن.',
    'نام کالاها، اعداد، سایزها، قیمت‌ها و واحدها (پاکت، کیسه، شاخه، متر، کیلو، عدد و...) را با دقت کامل بنویس. فقط متن رونویسی‌شده را برگردان.',
    customPrompt ? `راهنمای اصطلاحات کارگاه: ${customPrompt}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  let lastError = '';
  let hadCompletedResponse = false;
  const audioAi = createGeminiAudioClient(apiKey);
  try {
    const interaction = await withAiRetry(
      () =>
        audioAi.interactions.create({
          model: GEMINI_TRANSCRIPTION_MODEL,
          input: [
            { type: 'audio', data: audioBase64, mime_type: audioMimeType },
            { type: 'text', text: transcribePrompt },
          ],
          store: false,
        }),
      1
    );
    hadCompletedResponse = true;
    const text = extractInteractionOutputText(interaction);
    if (text) {
      return { transcript: text, modelUsed: GEMINI_TRANSCRIPTION_MODEL };
    }
  } catch (err: any) {
    lastError = String(err?.message || err || '');
    console.warn(`[AI Voice] ${GEMINI_TRANSCRIPTION_MODEL} failed:`, lastError);
  }

  const ai = createGeminiClient(apiKey);
  // Prefer fast healthy gemini-helium first, then gemini-4-hydrogen
  for (const fallbackModel of ['gemini-helium', 'gemini-4-hydrogen']) {
    try {
      const interaction = await withAiRetry(
        () =>
          ai.interactions.create({
            model: fallbackModel,
            input: [
              { type: 'audio', data: audioBase64, mime_type: audioMimeType },
              { type: 'text', text: transcribePrompt },
            ],
            ...(supportsThinkingConfig(fallbackModel)
              ? { generation_config: { thinking_level: 'low' as any } }
              : {}),
            store: false,
          }),
        1
      );
      hadCompletedResponse = true;
      const text = extractInteractionOutputText(interaction);
      if (text && !/^(no[_\s-]*speech|empty|none|صدا(یی)?\s*(نیست|تشخیص داده نشد))$/i.test(text)) {
        return { transcript: text, modelUsed: fallbackModel };
      }
    } catch (err: any) {
      lastError = String(err?.message || err || '');
      console.warn(`[AI Voice] ${fallbackModel} transcription fallback failed:`, lastError);
    }
  }

  return {
    transcript: '',
    modelUsed: '',
    lastError,
    noSpeechDetected: hadCompletedResponse && !lastError,
  };
}

export function parseJsonSafely(rawText: string): any {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error('پاسخ ساختاریافته معتبر از هوش مصنوعی دریافت نشد.');
  }
}

export function parseAllowedChatIds(raw?: string): Set<string> {
  const set = new Set<string>();
  if (!raw) return set;
  String(raw)
    .replace(/\u2212/g, '-')
    .split(/[\s,،;\n]+/)
    .map((s) => toAsciiDigits(s).trim().toLowerCase())
    .filter(Boolean)
    .forEach((id) => set.add(id));
  return set;
}

const VOICE_EXTRACTION_INTERACTION_SCHEMA = {
  type: 'object',
  properties: {
    transcript: {
      type: 'string',
      description: 'متن دقیق و کامل فارسی شنیده‌شده یا دریافت‌شده',
    },
    supplierName: {
      type: 'string',
      description: 'نام تامین‌کننده، فروشنده، راننده یا کارگاه مبدأ در صورت ذکر شدن؛ در غیر این صورت رشته خالی',
    },
    items: {
      type: 'array',
      description: 'لیست اقلام کالای ورودی به انبار یا کارگاه',
      items: {
        type: 'object',
        properties: {
          productName: {
            type: 'string',
            description: 'نام کامل و دقیق کالا به فارسی',
          },
          quantity: {
            type: 'number',
            description: 'تعداد یا مقدار عددی کالا (بزرگتر از صفر)',
          },
          unit: {
            type: 'string',
            description: 'واحد شمارش کالا مانند عدد، پاکت، کیسه، شاخه، متر، کیلوگرم، کارتن، تن',
          },
          unitPrice: {
            type: 'number',
            description: 'قیمت خرید واحد به عدد در صورت ذکر شدن در پیام یا ویس؛ وگرنه ۰',
          },
          category: {
            type: 'string',
            description: 'دسته‌بندی پیشنهادی کالا در صورت ذکر شدن یا قابل تشخیص بودن؛ وگرنه رشته خالی',
          },
          matchedProductId: {
            type: 'string',
            description: 'شناسه دقیق id کالا از لیست مرجع انبار در صورت تطبیق قطعی یا بسیار نزدیک؛ در غیر این صورت رشته خالی',
          },
          notes: {
            type: 'string',
            description: 'توضیحات تکمیلی، برند، سایز یا وضعیت بسته‌بندی در صورت ذکر شدن',
          },
        },
        required: ['productName', 'quantity', 'unit'],
      },
    },
  },
  required: ['transcript', 'items'],
} as const;

const PLATE_ALLOWED_LETTERS = new Set([
  'ع', 'ب', 'ج', 'د', 'س', 'ص', 'ط', 'ق', 'ل', 'م', 'ن', 'و', 'هـ', 'ه', 'ی', 'ت', 'الف', 'پ', 'ث', 'ز', 'ش', 'ف', 'ک', 'گ', 'D', 'S'
]);

export const PLATE_ALLOWED_VEHICLE_TYPES = [
  'وانت نیسان',
  'خاور / ایسوزو',
  'وانت پراید',
  'وانت آریسان',
  'وانت مزدا / پیکان',
  'کامیون ۶ چرخ (تک)',
  'کامیون ۱۰ چرخ (جفت)',
  'تریلی / کفی',
  'سواری شخصی مشتری',
  'پیک موتوری',
  'سایر / دستی',
];

export const PLATE_OCR_JSON_SCHEMA = {
  type: 'object',
  properties: {
    detected: {
      type: 'boolean',
      description: 'Whether an Iranian vehicle license plate was clearly found in the image',
    },
    part1: {
      type: 'string',
      description: 'First 2 digits on the left side of the Iranian plate (ASCII digits only, e.g. "24")',
    },
    letter: {
      type: 'string',
      description: 'Middle Persian letter on the plate (e.g. "ع", "ب", "ج", "د", "س", "ص", "ط", "ق", "ل", "م", "ن", "و", "هـ", "ی", "ت", "الف")',
    },
    part2: {
      type: 'string',
      description: 'Three middle digits on the plate (ASCII digits only, e.g. "567")',
    },
    iranCode: {
      type: 'string',
      description: 'Right-side 2-digit city code under IRAN (ASCII digits only, e.g. "68")',
    },
    vehicleType: {
      type: 'string',
      description: 'Approximate vehicle type in Persian if visible (prefer one of: وانت نیسان, خاور / ایسوزو, وانت پراید, وانت آریسان, وانت مزدا / پیکان, کامیون ۶ چرخ (تک), کامیون ۱۰ چرخ (جفت), تریلی / کفی, سواری شخصی مشتری, پیک موتوری, سایر / دستی), otherwise empty string',
    },
    colorDesc: {
      type: 'string',
      description: 'Approximate vehicle color in Persian if clearly visible (e.g. آبی, سفید, مشکی, نقره‌ای, کرم, زرد, قرمز), otherwise empty string',
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'Confidence in the extracted plate digits and letter',
    },
  },
  required: ['detected', 'part1', 'letter', 'part2', 'iranCode', 'vehicleType', 'colorDesc', 'confidence'],
};

export function toPersianPlateDigits(input: string): string {
  const persianMap = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input || '').replace(/[0-9]/g, (d) => persianMap[Number(d)]);
}

export function normalizeIranPlateLetter(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed === 'ه' || trimmed === 'هـ' || trimmed === 'ھ') return 'هـ';
  if (trimmed === 'ا' || trimmed === 'آ' || trimmed === 'الف') return 'الف';
  if (trimmed === 'ي') return 'ی';
  if (trimmed === 'ك') return 'ک';
  if (PLATE_ALLOWED_LETTERS.has(trimmed)) return trimmed;
  return trimmed.slice(0, 3);
}

export async function processVoiceWithAI(
  options: {
    audioBuffer?: Buffer;
    mimeType?: string;
    textInput?: string;
    captionHint?: string;
  },
  settings: any,
  existingProducts: any[]
): Promise<{
  transcript: string;
  items: Array<{
    productName: string;
    quantity: number;
    unit: string;
    unitPrice?: number;
    category?: string;
    notes?: string;
    matchedProductId?: string;
    matchedProductName?: string;
    matchedProductCode?: string;
    matchConfidence: 'exact' | 'fuzzy' | 'unmatched';
  }>;
  supplierName: string;
  engineUsed: string;
  transcriptionModel?: string;
  durationMs: number;
  rawJson?: any;
}> {
  const startedAt = Date.now();
  const provider = settings?.aiProvider || 'gemini';
  const apiKey = String(settings?.aiApiKey || (provider === 'gemini' ? process.env.GEMINI_API_KEY : '') || '').trim();
  const baseUrl = String(settings?.aiBaseUrl || '').trim();
  const autoMatchEnabled = settings?.aiVoiceAutoMatchProducts !== false;
  const customPrompt = String(settings?.aiCustomPrompt || '').trim();
  const captionHint = String(options.captionHint || '').trim();

  const buildExtractionInstruction = (rankedProducts: any[]) => {
    const compactCatalog = autoMatchEnabled
      ? rankedProducts.map((p: any) => ({
          id: p.id,
          name: p.name,
          code: p.code || '',
          unit: p.unit || 'عدد',
          category: p.category || '',
        }))
      : [];

    return [
      'تو دستیار دقیق انبارداری و ثبت حواله ورود کالا در کارگاه و فروشگاه به زبان فارسی هستی.',
      'از متن پیاده‌سازی‌شده (ویس یا پیام متنی انباردار)، تمامی اقلام ورودی کالا، مقدار عددی دقیق، واحد شمارش استاندارد فارسی، قیمت خرید واحد و دسته‌بندی (در صورت ذکر شدن)، توضیحات تکمیلی و نام تامین‌کننده/راننده را استخراج کن.',
      'قوانین مهم:',
      '۱. اعداد فارسی و گفتاری (مثل «ده تا»، «دو و نیم»، «پانزده») را به عدد لاتین معتبر تبدیل کن. مقدار حتماً باید عدد مثبت باشد.',
      '۲. واحد شمارش را دقیق و کوتاه بنویس (مثل: عدد، پاکت، کیسه، شاخه، متر، کیلوگرم، تن، کارتن، بسته، ورق، رول). اگر واحدی ذکر نشد از واحد کالای مرجع یا «عدد» استفاده کن.',
      '۳. اگر در متن کلماتی مثل «از شرکت ...»، «بارِ ...»، «از آقای ...»، «راننده آقای ...» آمده، آن را در supplierName قرار بده وگرنه خالی بگذار.',
      '۴. اگر برای قلمی قیمت خرید واحد یا فی خرید ذکر شده بود، عدد آن را در unitPrice قرار بده (وگرنه ۰ بگذار). اگر دسته‌بندی مشخص بود در category بنویس (وگرنه خالی بگذار).',
      autoMatchEnabled
        ? '۵. در صورت تطبیق قطعی یا بسیار نزدیک نام کالا با لیست مرجع انبار، شناسه دقیق id آن را در matchedProductId قرار بده. اگر مطمئن نیستی، matchedProductId را رشته خالی بگذار.'
        : '۵. تطبیق خودکار کالا غیرفعال است؛ matchedProductId را همیشه رشته خالی بگذار.',
      customPrompt ? `۶. واژگان و دستورالعمل اختصاصی کارگاه:\n${customPrompt}` : '',
      autoMatchEnabled && compactCatalog.length > 0
        ? `لیست کالاهای مرجع انبار (${compactCatalog.length} قلم مرتبط):\n${JSON.stringify(compactCatalog)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  };

  let transcript = String(options.textInput || '').trim();
  let parsed: any = null;
  let engineUsed = '';
  let transcriptionModel: string | undefined;

  const sttEngine = String(settings?.aiTranscriptionEngine || 'gemini').toLowerCase();
  const tinyAsrLang = settings?.aiTinyAsrLang === 'en' ? 'en' : 'fa';
  const tinyAsrBeam = Number(settings?.aiTinyAsrBeam || 4);

  // Optional Stage 1 via local Telegram TinyASR (en-fa.tzf) on VPS / Docker
  if (
    options.audioBuffer &&
    options.audioBuffer.length > 0 &&
    !transcript &&
    (sttEngine === 'tinyasr' || sttEngine === 'auto')
  ) {
    try {
      const tinyStatus = await getTinyAsrStatus();
      if (tinyStatus.ready) {
        const tinyRes = await transcribeAudioWithTinyAsr(
          options.audioBuffer,
          options.mimeType || 'audio/ogg',
          { lang: tinyAsrLang, beam: tinyAsrBeam }
        );
        if (tinyRes.transcript) {
          transcript = tinyRes.transcript;
          transcriptionModel = tinyRes.modelUsed;
        }
      } else if (sttEngine === 'tinyasr') {
        console.warn('[AI Voice] TinyASR selected but not ready on server; falling back to provider STT.');
      }
    } catch (tinyErr: any) {
      console.warn('[AI Voice] TinyASR transcription failed, falling back to provider STT:', tinyErr?.message || tinyErr);
    }
  }

  if (provider === 'gemini') {
    if (!apiKey) {
      throw new Error('کلید Gemini API در تنظیمات یا متغیر محیطی GEMINI_API_KEY یافت نشد.');
    }
    const aiClient = createGeminiClient(apiKey);
    const extractionModel = resolveGeminiExtractionModel(settings?.aiModel);
    engineUsed = `gemini:${extractionModel}`;

    // Stage 1: Dedicated speech-to-text transcription when audio is provided
    if (options.audioBuffer && options.audioBuffer.length > 0 && !transcript) {
      const preparedAudio = await convertAudioBufferToMp3(options.audioBuffer, options.mimeType || 'audio/ogg');
      const base64Audio = preparedAudio.buffer.toString('base64');

      const sttResult = await transcribeAudioWithGemini(
        base64Audio,
        preparedAudio.mimeType,
        apiKey,
        customPrompt
      );
      if (sttResult.transcript) {
        transcript = sttResult.transcript;
        transcriptionModel = sttResult.modelUsed || GEMINI_TRANSCRIPTION_MODEL;
      }

      // If Stage 1 failed to produce transcript, run direct multimodal structured extraction via Interactions API
      if (!transcript) {
        const rankedFallback = rankProductsForTranscript(captionHint, existingProducts, 120);
        const sysInst = buildExtractionInstruction(rankedFallback);
        const directPrompt = captionHint
          ? `فایل صوتی ورودی انبار همراه با کپشن: «${captionHint}». ابتدا دقیق به فارسی رونویسی کن و سپس اقلام را استخراج نما.`
          : 'این فایل صوتی ورودی انبار را دقیق به فارسی رونویسی کن و اقلام را در قالب JSON استخراج نما.';

        for (const modelCandidate of Array.from(new Set([extractionModel, 'gemini-helium']))) {
          try {
            transcriptionModel = modelCandidate;
            const directInteraction = await withAiRetry(() =>
              aiClient.interactions.create({
                model: modelCandidate,
                input: [
                  { type: 'audio', data: base64Audio, mime_type: preparedAudio.mimeType },
                  { type: 'text', text: directPrompt },
                ],
                system_instruction: sysInst,
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: VOICE_EXTRACTION_INTERACTION_SCHEMA,
                },
                ...(supportsThinkingConfig(modelCandidate)
                  ? { generation_config: { thinking_level: 'low' as any } }
                  : {}),
                store: false,
              })
            );
            parsed = parseJsonSafely((directInteraction as any)?.output_text || '{}');
            transcript = String(parsed?.transcript || '').trim();
            if (parsed) break;
          } catch (directErr: any) {
            console.warn(`[AI Voice] Gemini direct extraction (${modelCandidate}) failed:`, directErr?.message);
          }
        }
      }
    }

    // Stage 2: High-precision structured JSON extraction using catalog pre-ranking on transcript
    if (!parsed) {
      const combinedQuery = [transcript, captionHint].filter(Boolean).join(' ');
      const rankedProducts = rankProductsForTranscript(combinedQuery, existingProducts, 120);
      const sysInst = buildExtractionInstruction(rankedProducts);
      const extractionPrompt = captionHint
        ? `متن گزارش ورودی کالا:\n«${transcript}»\n\nتوضیح/کپشن همراه پیام:\n«${captionHint}»`
        : `متن گزارش ورودی کالا:\n«${transcript}»`;

      let stage2Err: any = null;
      for (const modelCandidate of Array.from(new Set([extractionModel, 'gemini-helium']))) {
        try {
          const interactionRes = await withAiRetry(() =>
            aiClient.interactions.create({
              model: modelCandidate,
              input: extractionPrompt,
              system_instruction: sysInst,
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: VOICE_EXTRACTION_INTERACTION_SCHEMA,
              },
              ...(supportsThinkingConfig(modelCandidate)
                ? { generation_config: { thinking_level: 'low' as any } }
                : {}),
              store: false,
            })
          );
          parsed = parseJsonSafely((interactionRes as any)?.output_text || '{}');
          engineUsed = `gemini:${modelCandidate}`;
          break;
        } catch (err: any) {
          stage2Err = err;
          console.warn(`[AI Voice] Gemini Stage 2 (${modelCandidate}) failed:`, err?.message);
        }
      }

      if (!parsed && stage2Err) {
        throw stage2Err;
      }
      if (!transcript && parsed?.transcript) {
        transcript = String(parsed.transcript).trim();
      }
    }
  } else if (provider === 'openai' || provider === 'custom') {
    const rawModel = String(settings?.aiModel || '').trim();
    const chatModel = rawModel && !rawModel.toLowerCase().includes('whisper')
      ? rawModel
      : (provider === 'openai' ? 'gpt-4o-mini' : 'custom-model');
    engineUsed = `${provider}:${chatModel}`;

    const cleanBaseUrl = baseUrl
      ? baseUrl.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '').replace(/\/audio\/transcriptions$/i, '')
      : '';
    const chatUrl = await assertSafeOutboundUrlResolved(
      cleanBaseUrl ? `${cleanBaseUrl}/chat/completions` : 'https://api.openai.com/v1/chat/completions',
      { allowLocalProxy: false }
    );

    if (options.audioBuffer && options.audioBuffer.length > 0 && !transcript) {
      transcriptionModel = 'whisper-1';
      const normalizedMime = String(options.mimeType || 'audio/ogg').split(';')[0].trim() || 'audio/ogg';
      const preparedAudio = await convertAudioBufferToMp3(options.audioBuffer, normalizedMime);
      const mp3OrOrigBase64 = preparedAudio.buffer.toString('base64');
      const isOpenRouterGateway = Boolean(cleanBaseUrl && /openrouter\.ai/i.test(cleanBaseUrl));
      const fallbackGeminiKey = String(process.env.GEMINI_API_KEY || '').trim();
      let whisperErrMsg = '';
      let fallbackDiag = '';
      let noSpeechDetected = false;

      if (!isOpenRouterGateway) {
        const whisperUrl = await assertSafeOutboundUrlResolved(
          cleanBaseUrl ? `${cleanBaseUrl}/audio/transcriptions` : 'https://api.openai.com/v1/audio/transcriptions',
          { allowLocalProxy: false }
        );
        const form = new FormData();
        const audioBlob = new Blob([new Uint8Array(preparedAudio.buffer)], { type: preparedAudio.mimeType });
        form.append('file', audioBlob, getAudioFilenameForMime(preparedAudio.mimeType));
        form.append('model', 'whisper-1');
        form.append('language', 'fa');
        if (customPrompt) {
          form.append('prompt', customPrompt.slice(0, 400));
        }

        try {
          const whisperRes = await fetch(whisperUrl, {
            method: 'POST',
            redirect: 'error',
            headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
            body: form,
            signal: AbortSignal.timeout(18000),
          });

          const whisperData = await whisperRes.json().catch(() => ({}));
          if (whisperRes.ok) {
            transcript = String(whisperData?.text || '').trim();
          } else {
            whisperErrMsg = String(whisperData?.error?.message || whisperRes.statusText || `HTTP ${whisperRes.status}`);
            if (whisperRes.status === 401 && !fallbackGeminiKey) {
              throw new Error(`خطا در رونویسی Whisper: ${whisperErrMsg}`);
            }
          }
        } catch (wErr: any) {
          whisperErrMsg = String(wErr?.message || wErr || 'خطای شبکه Whisper');
          if (!fallbackGeminiKey && !/unknown endpoint|not found|unsupported|404|405|501/i.test(whisperErrMsg)) {
            throw wErr;
          }
        }
      } else {
        whisperErrMsg = 'OpenRouter does not provide /v1/audio/transcriptions';
      }

      if (!transcript && fallbackGeminiKey) {
        const sttResult = await transcribeAudioWithGemini(
          mp3OrOrigBase64,
          preparedAudio.mimeType,
          fallbackGeminiKey,
          customPrompt
        );
        if (sttResult.transcript) {
          transcript = sttResult.transcript;
          transcriptionModel = sttResult.modelUsed;
        } else if (sttResult.noSpeechDetected) {
          noSpeechDetected = true;
        } else if (sttResult.lastError) {
          fallbackDiag = sttResult.lastError;
        }
      }

      if (!transcript && !noSpeechDetected) {
        const isInputAudioSupportedFormat = preparedAudio.format === 'mp3' || preparedAudio.format === 'wav';
        if (!isInputAudioSupportedFormat) {
          fallbackDiag = `تبدیل فرمت صوتی (${preparedAudio.format}) به mp3 نیازمند نصب ffmpeg روی سرور است`;
          console.warn('[AI Voice] Skipping input_audio fallback because ffmpeg is unavailable for format:', preparedAudio.format);
        } else {
          const audioPromptText = [
            'متن این پیام صوتی فارسی کارگاهی/انبارداری را با دقت بالا و دقیقاً مطابق گفتار پیاده‌سازی کن.',
            'نام کالاها، اعداد، قیمت‌ها و واحدها را با دقت کامل بنویس. فقط متن رونویسی‌شده را برگردان.',
            customPrompt ? `راهنمای اصطلاحات کارگاه: ${customPrompt}` : '',
          ]
            .filter(Boolean)
            .join('\n');

          const candidateModels = isOpenRouterGateway
            ? Array.from(new Set([chatModel, 'google/gemini-2.5-flash', 'google/gemini-2.0-flash-001']))
            : [chatModel];

          const nonAudioRefusalRegex =
            /please upload|upload the audio|cannot (hear|listen|process|access) audio|do not have access to (audio|the audio)|don't have access to (audio|the audio)|unable to (hear|listen|process|transcribe) audio|no audio (was )?(provided|attached|uploaded)|send the audio|فایل صوتی ارسال نشده|امکان (شنیدن|پردازش) (فایل )?صوت/i;

          for (const candidateModel of candidateModels) {
            if (transcript) break;
            try {
              const audioChatRes = await fetch(chatUrl, {
                method: 'POST',
                redirect: 'error',
                headers: {
                  'Content-Type': 'application/json',
                  ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                },
                body: JSON.stringify({
                  model: candidateModel,
                  messages: [
                    {
                      role: 'user',
                      content: [
                        { type: 'text', text: audioPromptText },
                        {
                          type: 'input_audio',
                          input_audio: {
                            data: mp3OrOrigBase64,
                            format: preparedAudio.format,
                          },
                        },
                      ],
                    },
                  ],
                }),
                signal: AbortSignal.timeout(15000),
              });
              const audioChatData = await audioChatRes.json().catch(() => ({}));
              if (audioChatRes.ok) {
                const candidateText = String(audioChatData?.choices?.[0]?.message?.content || '').trim();
                if (candidateText && !nonAudioRefusalRegex.test(candidateText)) {
                  transcript = candidateText;
                  transcriptionModel = `${candidateModel}:input_audio`;
                } else if (candidateText) {
                  fallbackDiag = 'مدل متنی انتخاب‌شده از ورودی صوتی پشتیبانی نمی‌کند';
                }
              } else {
                fallbackDiag = String(audioChatData?.error?.message || `HTTP ${audioChatRes.status}`);
                console.warn('[AI Voice] input_audio fallback failed:', candidateModel, fallbackDiag);
              }
            } catch (audioChatErr: any) {
              fallbackDiag = String(audioChatErr?.message || audioChatErr || '');
              console.warn('[AI Voice] input_audio fallback error:', candidateModel, fallbackDiag);
            }
          }
        }
      }

      if (!transcript) {
        if (noSpeechDetected) {
          throw new Error(
            'صدای گفتار واضحی در فایل صوتی تشخیص داده نشد. لطفاً نزدیک‌تر به میکروفون و کمی بلندتر صحبت کنید یا پیام را به‌صورت متنی با کلمه «ورود» ارسال نمایید.'
          );
        }
        throw new Error(
          `سرویس هوش مصنوعی انتخاب‌شده از رونویسی صوتی Whisper (/audio/transcriptions) پشتیبانی نمی‌کند${fallbackDiag ? ` (${fallbackDiag})` : whisperErrMsg ? ` (${whisperErrMsg})` : ''}. لطفاً در «پنل مدیریت › هوش مصنوعی»، ارائه‌دهنده را روی Gemini تنظیم کنید یا پیام را به‌صورت متنی با کلمه «ورود» ارسال نمایید.`
        );
      }
    }

    // Stage 2: Structured extraction
    const combinedQuery = [transcript, captionHint].filter(Boolean).join(' ');
    const rankedProducts = rankProductsForTranscript(combinedQuery, existingProducts, 120);
    const sysInst =
      buildExtractionInstruction(rankedProducts) +
      '\n\nفقط و فقط یک آبجکت JSON خالص با کلیدهای transcript, supplierName, items (شامل productName, quantity, unit, unitPrice, category, matchedProductId, notes) بازگردان.';

    const buildChatBody = (includeResponseFormat: boolean) =>
      JSON.stringify({
        model: chatModel,
        messages: [
          { role: 'system', content: sysInst },
          {
            role: 'user',
            content: captionHint
              ? `متن پیاده‌سازی‌شده: «${transcript}»\nکپشن همراه: «${captionHint}»`
              : `متن پیاده‌سازی‌شده: «${transcript}»`,
          },
        ],
        ...(includeResponseFormat ? { response_format: { type: 'json_object' } } : {}),
      });

    let chatRes = await withAiRetry(() =>
      fetch(chatUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: buildChatBody(true),
        signal: AbortSignal.timeout(35000),
      })
    );

    let chatData = await chatRes.json().catch(() => ({}));
    if (!chatRes.ok && (chatRes.status === 400 || chatRes.status === 422)) {
      chatRes = await withAiRetry(() =>
        fetch(chatUrl, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: buildChatBody(false),
          signal: AbortSignal.timeout(35000),
        })
      );
      chatData = await chatRes.json().catch(() => ({}));
    }

    if (!chatRes.ok) {
      throw new Error(`خطا در استخراج اقلام: ${chatData?.error?.message || chatRes.statusText}`);
    }
    parsed = parseJsonSafely(chatData?.choices?.[0]?.message?.content || '{}');
  } else {
    throw new Error(`ارائه‌دهنده هوش مصنوعی «${provider}» پشتیبانی نمی‌شود.`);
  }

  // Post-AI normalization & deterministic catalog verification
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const normalizedItems = rawItems
    .map((raw: any) => {
      const productName = String(raw?.productName || '').trim();
      const qtyNum = Number(toAsciiDigits(String(raw?.quantity ?? '0')).replace(/[^\d.]/g, ''));
      if (!productName || !Number.isFinite(qtyNum) || qtyNum <= 0) return null;

      const { product: matched, confidence } = matchItemToCatalogProduct(
        { productName, matchedProductId: raw?.matchedProductId },
        existingProducts,
        autoMatchEnabled
      );

      const rawPrice = Number(toAsciiDigits(String(raw?.unitPrice ?? '0')).replace(/[^\d.]/g, ''));
      const cleanCategory = String(raw?.category || matched?.category || '').trim() || undefined;

      return {
        productName: matched ? matched.name : productName,
        quantity: Math.round(qtyNum * 1000) / 1000,
        unit: normalizeUnitPersian(raw?.unit || matched?.unit || 'عدد'),
        unitPrice: Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0,
        category: cleanCategory,
        notes: String(raw?.notes || '').trim() || undefined,
        matchedProductId: matched ? matched.id : undefined,
        matchedProductName: matched ? matched.name : undefined,
        matchedProductCode: matched ? matched.code : undefined,
        matchConfidence: confidence,
      };
    })
    .filter(Boolean) as Array<{
      productName: string;
      quantity: number;
      unit: string;
      unitPrice?: number;
      category?: string;
      notes?: string;
      matchedProductId?: string;
      matchedProductName?: string;
      matchedProductCode?: string;
      matchConfidence: 'exact' | 'fuzzy' | 'unmatched';
    }>;

  return {
    transcript: transcript || String(parsed?.transcript || 'بدون متن').trim(),
    supplierName: String(parsed?.supplierName || '').trim(),
    items: normalizedItems,
    engineUsed,
    transcriptionModel,
    durationMs: Date.now() - startedAt,
    rawJson: parsed,
  };
}

const INVOICE_PHOTO_JSON_SCHEMA = {
  type: 'object',
  properties: {
    supplierName: {
      type: 'string',
      description: 'نام فروشنده، شرکت یا تامین‌کننده درج‌شده در بالای فاکتور خرید (در صورت نبود، رشته خالی)',
    },
    invoiceNumber: {
      type: 'string',
      description: 'شماره فاکتور یا شماره پیش‌فاکتور/حواله (با ارقام انگلیسی؛ در صورت نبود، رشته خالی)',
    },
    invoiceDate: {
      type: 'string',
      description: 'تاریخ فاکتور به صورت شمسی YYYY/MM/DD (در صورت نبود، رشته خالی)',
    },
    summary: {
      type: 'string',
      description: 'خلاصه بسیار کوتاه فارسی از فاکتور خرید خوانده‌شده',
    },
    totalAmount: {
      type: 'number',
      description: 'جمع کل فاکتور به عدد (در صورت نبود، ۰)',
    },
    items: {
      type: 'array',
      description: 'تمامی ردیف‌های کالای درج‌شده در جدول فاکتور خرید',
      items: {
        type: 'object',
        properties: {
          productName: { type: 'string', description: 'شرح یا نام دقیق کالا به فارسی' },
          quantity: { type: 'number', description: 'تعداد یا مقدار عددی کالا (بزرگ‌تر از صفر)' },
          unit: { type: 'string', description: 'واحد شمارش (عدد، پاکت، کیسه، شاخه، متر، کیلوگرم، کارتن، بسته و...)' },
          unitPrice: { type: 'number', description: 'قیمت واحد کالا در صورت درج شدن روی فاکتور؛ در غیر این صورت ۰' },
          matchedProductId: { type: 'string', description: 'شناسه دقیق id از لیست مرجع انبار در صورت تطبیق قطعی یا بسیار نزدیک؛ وگرنه رشته خالی' },
          notes: { type: 'string', description: 'توضیح کوتاه ردیف مانند سایز، برند یا رنگ در صورت وجود' },
        },
        required: ['productName', 'quantity', 'unit'],
      },
    },
  },
  required: ['supplierName', 'invoiceNumber', 'summary', 'items'],
} as const;

export async function processInvoicePhotoWithAI(
  options: {
    mediaBuffer: Buffer;
    mimeType: string;
    captionHint?: string;
  },
  settings: any,
  existingProducts: any[]
): Promise<{
  summary: string;
  supplierName: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: number;
  items: Array<{
    productName: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    notes?: string;
    matchedProductId?: string;
    matchedProductName?: string;
    matchedProductCode?: string;
    matchConfidence: 'exact' | 'fuzzy' | 'unmatched';
  }>;
  engineUsed: string;
  durationMs: number;
  rawJson?: any;
}> {
  const startedAt = Date.now();
  const provider = settings?.aiProvider || 'gemini';
  const apiKey = String(settings?.aiApiKey || (provider === 'gemini' ? process.env.GEMINI_API_KEY : '') || '').trim();
  const baseUrl = String(settings?.aiBaseUrl || '').trim();
  const autoMatchEnabled = settings?.aiVoiceAutoMatchProducts !== false;
  const customPrompt = String(settings?.aiCustomPrompt || '').trim();
  const captionHint = String(options.captionHint || '').trim();
  const rawMime = String(options.mimeType || 'image/jpeg').toLowerCase().trim();
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const isPdfDoc = normalizedMime === 'application/pdf';
  const base64Media = options.mediaBuffer.toString('base64');

  const compactCatalog = autoMatchEnabled
    ? existingProducts.slice(0, 180).map((p: any) => ({
        id: p.id,
        name: p.name,
        code: p.code || '',
        unit: p.unit || 'عدد',
      }))
    : [];

  const systemInstruction = [
    'تو متخصص دقیق خواندن (OCR) فاکتورهای خرید فارسی چاپی و دست‌نویس و تبدیل آن به حواله ورود کالا به انبار هستی.',
    'تمامی ردیف‌های کالا، تعداد، واحد شمارش، قیمت واحد، نام تامین‌کننده، شماره فاکتور و تاریخ را با دقت کامل استخراج کن.',
    'قوانین مهم:',
    '۱. اعداد فارسی و عربی را به عدد لاتین تبدیل کن. جداکننده هزارگان را حذف کن.',
    '۲. فقط اقلام واقعی جدول فاکتور را برگردان؛ ردیف‌های جمع کل، تخفیف، مالیات، حمل و توضیح پایانی را به عنوان کالا اضافه نکن.',
    '۳. اگر واحدی روی فاکتور مشخص نیست، از واحد کالای مرجع یا «عدد» استفاده کن.',
    '۴. اگر روی فاکتور دست‌نویس بخشی کمی ناخوانا بود، بهترین خوانش محتمل را بنویس و در notes اشاره کن.',
    autoMatchEnabled
      ? '۵. اگر نام هر کالا با یکی از کالاهای لیست مرجع انبار تطبیق قطعی یا بسیار نزدیک دارد، id آن را در matchedProductId قرار بده؛ در غیر این صورت رشته خالی بگذار.'
      : '۵. تطبیق خودکار غیرفعال است؛ matchedProductId را رشته خالی بگذار.',
    customPrompt ? `۶. واژگان و دستورالعمل اختصاصی فروشگاه:\n${customPrompt}` : '',
    autoMatchEnabled && compactCatalog.length > 0
      ? `لیست کالاهای مرجع انبار (${compactCatalog.length} قلم):\n${JSON.stringify(compactCatalog)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const userPrompt = captionHint
    ? `این ${isPdfDoc ? 'فایل PDF' : 'تصویر'} مربوط به یک فاکتور خرید است. توضیح/کپشن فرستنده: «${captionHint}». تمامی اقلام، مقادیر و مشخصات فاکتور را دقیق استخراج کن.`
    : `این ${isPdfDoc ? 'فایل PDF' : 'تصویر'} مربوط به یک فاکتور خرید است. تمامی اقلام، مقادیر، قیمت‌ها و مشخصات فاکتور را دقیق در قالب JSON استخراج کن.`;

  let parsed: any = null;
  let engineUsed = '';

  if (provider === 'gemini') {
    if (!apiKey) {
      throw new Error('کلید Gemini API در تنظیمات یا متغیر محیطی GEMINI_API_KEY یافت نشد.');
    }
    const aiClient = createGeminiClient(apiKey);
    const extractionModel = resolveGeminiExtractionModel(settings?.aiModel);
    engineUsed = `gemini:${extractionModel}`;

    const mediaBlock = isPdfDoc
      ? { type: 'document' as const, mime_type: 'application/pdf', data: base64Media }
      : { type: 'image' as const, mime_type: normalizedMime, data: base64Media };

    const interaction = await withAiRetry(() =>
      aiClient.interactions.create({
        model: extractionModel,
        input: [
          mediaBlock,
          { type: 'text', text: userPrompt },
        ],
        system_instruction: systemInstruction,
        generation_config: supportsThinkingConfig(extractionModel)
          ? { thinking_level: 'low' }
          : undefined,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: INVOICE_PHOTO_JSON_SCHEMA,
        },
        store: false,
      })
    );

    parsed = parseJsonSafely(interaction.output_text || '{}');
  } else if (provider === 'openai' || provider === 'custom') {
    if (isPdfDoc) {
      throw new Error('پردازش مستقیم فایل PDF فاکتور در این ارائه‌دهنده پشتیبانی نمی‌شود؛ لطفاً عکس فاکتور یا Gemini را انتخاب کنید.');
    }
    const rawModel = String(settings?.aiModel || '').trim();
    const chatModel = rawModel && !rawModel.toLowerCase().includes('whisper')
      ? rawModel
      : (provider === 'openai' ? 'gpt-4o-mini' : 'custom-model');
    engineUsed = `${provider}:${chatModel}`;

    const chatUrl = await assertSafeOutboundUrlResolved(
      baseUrl ? `${baseUrl.replace(/\/$/, '')}/chat/completions` : 'https://api.openai.com/v1/chat/completions',
      { allowLocalProxy: false }
    );

    const chatRes = await withAiRetry(() =>
      fetch(chatUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: chatModel,
          messages: [
            {
              role: 'system',
              content:
                systemInstruction +
                '\n\nفقط و فقط یک آبجکت JSON خالص با کلیدهای supplierName, invoiceNumber, invoiceDate, summary, totalAmount, items (شامل productName, quantity, unit, unitPrice, matchedProductId, notes) بازگردان.',
            },
            {
              role: 'user',
              content: [
                { type: 'text', text: userPrompt },
                {
                  type: 'image_url',
                  image_url: { url: `data:${normalizedMime};base64,${base64Media}` },
                },
              ],
            },
          ],
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(45000),
      })
    );

    const chatData = await chatRes.json().catch(() => ({}));
    if (!chatRes.ok) {
      throw new Error(`خطا در تحلیل تصویر فاکتور: ${chatData?.error?.message || chatRes.statusText}`);
    }
    parsed = parseJsonSafely(chatData?.choices?.[0]?.message?.content || '{}');
  } else {
    throw new Error(`ارائه‌دهنده هوش مصنوعی «${provider}» پشتیبانی نمی‌شود.`);
  }

  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const normalizedItems = rawItems
    .map((raw: any) => {
      const productName = String(raw?.productName || '').trim();
      const qtyNum = Number(toAsciiDigits(String(raw?.quantity ?? '0')).replace(/[^\d.]/g, ''));
      if (!productName || !Number.isFinite(qtyNum) || qtyNum <= 0) return null;

      const rawPrice = Number(toAsciiDigits(String(raw?.unitPrice ?? '0')).replace(/[^\d.]/g, ''));
      const unitPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0;

      const { product: matched, confidence } = matchItemToCatalogProduct(
        { productName, matchedProductId: raw?.matchedProductId },
        existingProducts,
        autoMatchEnabled
      );

      return {
        productName: matched ? matched.name : productName,
        quantity: Math.round(qtyNum * 1000) / 1000,
        unit: normalizeUnitPersian(raw?.unit || matched?.unit || 'عدد'),
        unitPrice,
        notes: String(raw?.notes || '').trim() || undefined,
        matchedProductId: matched ? matched.id : undefined,
        matchedProductName: matched ? matched.name : undefined,
        matchedProductCode: matched ? matched.code : undefined,
        matchConfidence: confidence,
      };
    })
    .filter(Boolean) as Array<{
      productName: string;
      quantity: number;
      unit: string;
      unitPrice: number;
      notes?: string;
      matchedProductId?: string;
      matchedProductName?: string;
      matchedProductCode?: string;
      matchConfidence: 'exact' | 'fuzzy' | 'unmatched';
    }>;

  const rawTotal = Number(toAsciiDigits(String(parsed?.totalAmount ?? '0')).replace(/[^\d.]/g, ''));
  const totalAmount = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.round(rawTotal) : 0;

  return {
    summary: String(parsed?.summary || '').trim(),
    supplierName: String(parsed?.supplierName || '').trim(),
    invoiceNumber: toAsciiDigits(String(parsed?.invoiceNumber || '')).trim(),
    invoiceDate: toAsciiDigits(String(parsed?.invoiceDate || '')).trim(),
    totalAmount,
    items: normalizedItems,
    engineUsed,
    durationMs: Date.now() - startedAt,
    rawJson: parsed,
  };
}

export { Type, ThinkingLevel };
