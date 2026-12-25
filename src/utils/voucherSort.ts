import { toEnglishDigits } from './jalali';
import { extractSequenceNumber } from './codeGenerator';

/**
 * نرمال‌سازی تاریخ شمسی به قالب قابل مقایسه YYYY/MM/DD (با ارقام انگلیسی)
 */
export function getNormalizedJalaliDateKey(dateStr?: string | null): string {
  if (!dateStr) return '';
  const eng = toEnglishDigits(dateStr).trim();
  const match = eng.match(/(\d{2,4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (!match) return '';
  let year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (isNaN(year) || isNaN(month) || isNaN(day)) return '';
  if (year < 100) year += 1400;
  return `${String(year).padStart(4, '0')}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
}

/**
 * استخراج و نرمال‌سازی ساعت (HH:MM:SS) از متن تاریخ/زمان
 */
export function getNormalizedTimeKey(dateTimeStr?: string | null): string {
  if (!dateTimeStr) return '';
  const eng = toEnglishDigits(dateTimeStr).trim();
  const match = eng.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return '';
  const hour = String(parseInt(match[1], 10)).padStart(2, '0');
  const minute = String(parseInt(match[2], 10)).padStart(2, '0');
  const second = String(match[3] ? parseInt(match[3], 10) : 0).padStart(2, '0');
  return `${hour}:${minute}:${second}`;
}

/**
 * استخراج مهر زمانی (ms) از رشته ISO یا شناسه رکورد (بدون تداخل با تاریخ شمسی)
 */
export function getRecordTimestampMs(isoOrDate?: string | null, recordId?: string | null): number {
  if (isoOrDate) {
    const clean = toEnglishDigits(isoOrDate).trim();
    // فقط تاریخ‌های میلادی یا ISO استاندارد را با Date.parse تحلیل می‌کنیم تا تاریخ شمسی (14xx) اشتباه پارس نشود
    if (/^\d{4}-\d{2}-\d{2}/.test(clean) && !/^1[34]\d{2}/.test(clean)) {
      const parsed = Date.parse(clean);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
  }

  if (recordId) {
    const idMatch = toEnglishDigits(recordId).match(/(\d{12,15})/);
    if (idMatch) {
      const parsed = parseInt(idMatch[1], 10);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
  }

  return 0;
}

/**
 * مقایسه نزولی دو رشته (جدیدترین / بزرگ‌ترین در ابتدا)
 */
function compareStringsDesc(a: string, b: string): number {
  if (a === b) return 0;
  return b > a ? 1 : -1;
}

/**
 * مرتب‌سازی نزولی حواله‌های خروج انبار (جدیدترین تاریخ، جدیدترین شماره حواله، جدیدترین زمان ثبت)
 */
export function compareExitSlipItemsDesc(
  a: {
    date?: string;
    slipNumber?: string;
    invoiceNumber?: string;
    createdAt?: string;
    convertedAt?: string;
    id?: string;
  },
  b: {
    date?: string;
    slipNumber?: string;
    invoiceNumber?: string;
    createdAt?: string;
    convertedAt?: string;
    id?: string;
  }
): number {
  const dateDiff = compareStringsDesc(
    getNormalizedJalaliDateKey(a.date),
    getNormalizedJalaliDateKey(b.date)
  );
  if (dateDiff !== 0) return dateDiff;

  const slipSeqA = a.slipNumber ? extractSequenceNumber(a.slipNumber) : 0;
  const slipSeqB = b.slipNumber ? extractSequenceNumber(b.slipNumber) : 0;
  if (slipSeqA > 0 && slipSeqB > 0 && slipSeqA !== slipSeqB) {
    return slipSeqB - slipSeqA;
  }

  const invSeqA = a.invoiceNumber ? extractSequenceNumber(a.invoiceNumber) : 0;
  const invSeqB = b.invoiceNumber ? extractSequenceNumber(b.invoiceNumber) : 0;
  if (invSeqA !== invSeqB) {
    return invSeqB - invSeqA;
  }

  if (slipSeqA !== slipSeqB) {
    return slipSeqB - slipSeqA;
  }

  const tsA = getRecordTimestampMs(a.createdAt, a.id);
  const tsB = getRecordTimestampMs(b.createdAt, b.id);
  return tsB - tsA;
}

/**
 * مرتب‌سازی نزولی حواله‌های ورود به انبار (جدیدترین تاریخ، جدیدترین شماره حواله، جدیدترین زمان ثبت)
 */
export function compareInboundReceiptsDesc(
  a: { receiptNumber?: string; date?: string; createdAt?: string; createdAtMs?: number; id?: string },
  b: { receiptNumber?: string; date?: string; createdAt?: string; createdAtMs?: number; id?: string }
): number {
  const tsA = typeof a.createdAtMs === 'number' && a.createdAtMs > 0 ? a.createdAtMs : getRecordTimestampMs(a.createdAt, a.id);
  const tsB = typeof b.createdAtMs === 'number' && b.createdAtMs > 0 ? b.createdAtMs : getRecordTimestampMs(b.createdAt, b.id);

  const dateDiff = compareStringsDesc(
    getNormalizedJalaliDateKey(a.date),
    getNormalizedJalaliDateKey(b.date)
  );
  if (dateDiff !== 0) return dateDiff;

  const isRandomSuffixA = /^REC-(?:PH|VC)-/i.test(String(a.receiptNumber || '').trim());
  const isRandomSuffixB = /^REC-(?:PH|VC)-/i.test(String(b.receiptNumber || '').trim());
  if (!isRandomSuffixA && !isRandomSuffixB) {
    const seqA = a.receiptNumber ? extractSequenceNumber(a.receiptNumber) : 0;
    const seqB = b.receiptNumber ? extractSequenceNumber(b.receiptNumber) : 0;
    if (seqA !== seqB) return seqB - seqA;
  }

  return tsB - tsA;
}

/**
 * مرتب‌سازی نزولی حواله‌های امانی و تعمیرات (جدیدترین تاریخ و ساعت خروج، جدیدترین شماره حواله، جدیدترین زمان ثبت)
 */
export function compareDirectTransfersDesc(
  a: { transferNumber?: string; dispatchedAt?: string; createdAt?: string; id?: string },
  b: { transferNumber?: string; dispatchedAt?: string; createdAt?: string; id?: string }
): number {
  const dateDiff = compareStringsDesc(
    getNormalizedJalaliDateKey(a.dispatchedAt) || getNormalizedJalaliDateKey(a.createdAt),
    getNormalizedJalaliDateKey(b.dispatchedAt) || getNormalizedJalaliDateKey(b.createdAt)
  );
  if (dateDiff !== 0) return dateDiff;

  const timeDiff = compareStringsDesc(
    getNormalizedTimeKey(a.dispatchedAt),
    getNormalizedTimeKey(b.dispatchedAt)
  );
  if (timeDiff !== 0) return timeDiff;

  const seqA = a.transferNumber ? extractSequenceNumber(a.transferNumber) : 0;
  const seqB = b.transferNumber ? extractSequenceNumber(b.transferNumber) : 0;
  if (seqA !== seqB) return seqB - seqA;

  const tsA = getRecordTimestampMs(a.createdAt, a.id);
  const tsB = getRecordTimestampMs(b.createdAt, b.id);
  return tsB - tsA;
}

/**
 * مرتب‌سازی نزولی تراکنش‌های گردش انبار / کاردکس (جدیدترین تاریخ و جدیدترین زمان ثبت)
 */
export function compareStockMovementsDesc(
  a: { date?: string; id?: string },
  b: { date?: string; id?: string }
): number {
  const dateDiff = compareStringsDesc(
    getNormalizedJalaliDateKey(a.date),
    getNormalizedJalaliDateKey(b.date)
  );
  if (dateDiff !== 0) return dateDiff;

  const tsA = getRecordTimestampMs(undefined, a.id);
  const tsB = getRecordTimestampMs(undefined, b.id);
  return tsB - tsA;
}

/**
 * مرتب‌سازی نزولی کالاها بر اساس تازه‌ترین رکوردهای ثبت‌شده (مهر زمانی ایجاد/شناسه، سپس تاریخ)
 */
export function compareProductsByNewestDesc(
  a: { id?: string; createdAt?: string; updatedAt?: string },
  b: { id?: string; createdAt?: string; updatedAt?: string }
): number {
  const tsA = getRecordTimestampMs(a.createdAt || a.updatedAt, a.id);
  const tsB = getRecordTimestampMs(b.createdAt || b.updatedAt, b.id);
  if (tsA !== tsB) {
    return tsB - tsA;
  }

  return compareStringsDesc(
    getNormalizedJalaliDateKey(a.createdAt) || getNormalizedJalaliDateKey(a.updatedAt),
    getNormalizedJalaliDateKey(b.createdAt) || getNormalizedJalaliDateKey(b.updatedAt)
  );
}

/**
 * مرتب‌سازی نزولی کالاها بر اساس آخرین ویرایش / بروزرسانی
 */
export function compareProductsByUpdatedDesc(
  a: { id?: string; createdAt?: string; updatedAt?: string },
  b: { id?: string; createdAt?: string; updatedAt?: string }
): number {
  const dateDiff = compareStringsDesc(
    getNormalizedJalaliDateKey(a.updatedAt) || getNormalizedJalaliDateKey(a.createdAt),
    getNormalizedJalaliDateKey(b.updatedAt) || getNormalizedJalaliDateKey(b.createdAt)
  );
  if (dateDiff !== 0) return dateDiff;

  const tsA = getRecordTimestampMs(a.createdAt || a.updatedAt, a.id);
  const tsB = getRecordTimestampMs(b.createdAt || b.updatedAt, b.id);
  if (tsA !== tsB) {
    return tsB - tsA;
  }

  return 0;
}

