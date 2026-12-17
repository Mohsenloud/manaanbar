// Conversion between Gregorian and Jalali (Shamsi) calendar
// Algorithm by Kazimierz M. Borkowski

export function gregorianToJalali(gy: number, gm: number, gd: number): [number, number, number] {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = (gy <= 1600) ? 0 : 979;
  gy -= (gy <= 1600) ? 621 : 1600;
  const gy2 = (gm > 2) ? (gy + 1) : gy;
  let days = (365 * gy) + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) - 80 + gd + g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  jy += Math.floor((days - 1) / 365);
  if (days > 0) {
    days = (days - 1) % 365;
  }
  let jm: number;
  let jd: number;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return [jy, jm, jd];
}

export function jalaliToGregorian(jy: number, jm: number, jd: number): [number, number, number] {
  let gy: number, gm: number, gd: number, days: number;
  jy += 1595;
  days = -355668 + (365 * jy) + (Math.floor(jy / 33) * 8) + Math.floor(((jy % 33) + 3) / 4) + jd + ((jm < 7) ? (jm - 1) * 31 : ((jm - 7) * 30) + 186);
  gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  gd = days + 1;
  const sal_a = [0, 31, ((gy % 4 === 0 && gy % 100 !== 0) || (gy % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) gd -= sal_a[gm];
  return [gy, gm, gd];
}

/**
 * Returns the Iranian weekday index (0 = شنبه, 1 = یکشنبه, ..., 6 = جمعه)
 * for the 1st day of the given Jalali year and month.
 */
export function getJalaliMonthStartWeekday(jy: number, jm: number): number {
  const [gy, gm, gd] = jalaliToGregorian(jy, jm, 1);
  const jsDay = new Date(gy, gm - 1, gd).getDay();
  return (jsDay + 1) % 7;
}

export function getCurrentJalaliDate(): string {
  const now = new Date();
  const [jy, jm, jd] = gregorianToJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${jy}/${pad(jm)}/${pad(jd)}`;
}

export function addDaysToJalali(days: number): string {
  const target = new Date();
  target.setDate(target.getDate() + days);
  const [jy, jm, jd] = gregorianToJalali(target.getFullYear(), target.getMonth() + 1, target.getDate());
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${jy}/${pad(jm)}/${pad(jd)}`;
}

export function getCurrentJalaliTime(): string {
  const now = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export const JALALI_MONTH_NAMES = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export const JALALI_WEEKDAY_NAMES = [
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنج‌شنبه',
  'جمعه',
  'شنبه',
];

export function isJalaliLeapYear(jy: number): boolean {
  const mod = ((jy % 33) + 33) % 33;
  return [1, 5, 9, 13, 17, 22, 26, 30].includes(mod);
}

export function getJalaliMonthDays(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export function stepJalaliDate(jalaliDateStr: string, deltaDays: number): string {
  const clean = toEnglishDigits(jalaliDateStr).replace(/[^\d/]/g, '').trim();
  const parts = clean.split('/').map(Number);
  if (parts.length < 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
    return getCurrentJalaliDate();
  }
  let [y, m, d] = parts;
  if (deltaDays > 0) {
    for (let i = 0; i < deltaDays; i++) {
      d++;
      if (d > getJalaliMonthDays(y, m)) {
        d = 1;
        m++;
        if (m > 12) {
          m = 1;
          y++;
        }
      }
    }
  } else if (deltaDays < 0) {
    for (let i = 0; i < Math.abs(deltaDays); i++) {
      d--;
      if (d < 1) {
        m--;
        if (m < 1) {
          m = 12;
          y--;
        }
        d = getJalaliMonthDays(y, m);
      }
    }
  }
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${y}/${pad(m)}/${pad(d)}`;
}

export function stepTimeMinutes(timeStr: string, deltaMinutes: number): string {
  const clean = toEnglishDigits(timeStr).replace(/[^\d:]/g, '').trim();
  const parts = clean.split(':').map(Number);
  let h = isNaN(parts[0]) ? 12 : parts[0];
  let m = isNaN(parts[1]) ? 0 : parts[1];
  let total = (h * 60 + m + deltaMinutes) % 1440;
  if (total < 0) total += 1440;
  const newH = Math.floor(total / 60);
  const newM = total % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(newH)}:${pad(newM)}`;
}

export function parseDeliveryDateTime(rawStr: string | null | undefined): {
  date: string;
  time: string;
  isToday: boolean;
  isYesterday: boolean;
  isTomorrow: boolean;
  relativeLabel: string;
  formattedPersian: string;
} {
  const today = getCurrentJalaliDate();
  const currentTime = getCurrentJalaliTime();

  if (!rawStr || !rawStr.trim()) {
    return {
      date: today,
      time: currentTime,
      isToday: true,
      isYesterday: false,
      isTomorrow: false,
      relativeLabel: 'امروز',
      formattedPersian: `${today} - ساعت ${currentTime}`,
    };
  }

  const clean = toEnglishDigits(rawStr).trim();
  const dateMatch = clean.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  const timeMatch = clean.match(/(\d{1,2}):(\d{2})/);

  const pad = (n: string | number) => {
    const s = String(n);
    return s.length === 1 ? `0${s}` : s;
  };

  const date = dateMatch
    ? `${dateMatch[1]}/${pad(dateMatch[2])}/${pad(dateMatch[3])}`
    : today;
  const time = timeMatch ? `${pad(timeMatch[1])}:${pad(timeMatch[2])}` : currentTime;

  const yesterday = addDaysToJalali(-1);
  const tomorrow = addDaysToJalali(1);
  const dayBeforeYesterday = addDaysToJalali(-2);

  let relativeLabel = '';
  const isToday = date === today;
  const isYesterday = date === yesterday;
  const isTomorrow = date === tomorrow;

  if (isToday) relativeLabel = 'امروز';
  else if (isYesterday) relativeLabel = 'دیروز';
  else if (date === dayBeforeYesterday) relativeLabel = 'پریروز';
  else if (isTomorrow) relativeLabel = 'فردا';

  const dateParts = date.split('/').map(Number);
  const mIndex = (dateParts[1] || 1) - 1;
  const monthName = JALALI_MONTH_NAMES[mIndex] || '';
  const formattedPersian = `${toPersianDigits(dateParts[2])} ${monthName} ${toPersianDigits(dateParts[0])} - ساعت ${toPersianDigits(time)}${relativeLabel ? ` (${relativeLabel})` : ''}`;

  return {
    date,
    time,
    isToday,
    isYesterday,
    isTomorrow,
    relativeLabel,
    formattedPersian,
  };
}

export function formatDeliveryDateTime(date: string, time: string): string {
  const cleanDate = toEnglishDigits(date).trim();
  const cleanTime = toEnglishDigits(time).trim();
  return `${cleanDate} - ساعت ${cleanTime}`;
}

const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toPersianDigits(n: number | string | null | undefined): string {
  if (n === null || n === undefined || n === '') return '';
  return String(n).replace(/\d/g, (d) => persianDigits[parseInt(d, 10)] || d);
}

export function toEnglishDigits(str: number | string | null | undefined): string {
  if (str === null || str === undefined || str === '') return '';
  return String(str)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
}

export function formatPrice(amount: number | null | undefined, currency = 'تومان', usePersianDigits = true): string {
  const safeAmount = Number(amount) || 0;
  const formatted = Math.round(safeAmount).toLocaleString('en-US');
  const result = currency ? `${formatted} ${currency}` : formatted;
  return usePersianDigits ? toPersianDigits(result) : result;
}

export function formatNumber(num: number | null | undefined, usePersianDigits = true): string {
  const safeNum = Number(num) || 0;
  const formatted = safeNum.toLocaleString('en-US');
  return usePersianDigits ? toPersianDigits(formatted) : formatted;
}

export function formatThousands(val: number | string | null | undefined, usePersianDigits = true): string {
  if (val === null || val === undefined || val === '') return '';
  const eng = toEnglishDigits(String(val)).replace(/,/g, '').trim();
  const num = Number(eng);
  if (isNaN(num)) return usePersianDigits ? toPersianDigits(String(val)) : String(val);
  const parts = eng.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const res = parts.join('.');
  return usePersianDigits ? toPersianDigits(res) : res;
}

export function parseThousands(val: string | number | null | undefined): number {
  if (val === null || val === undefined || val === '') return 0;
  const eng = toEnglishDigits(String(val)).replace(/,/g, '').replace(/[^\d.-]/g, '').trim();
  const num = parseFloat(eng);
  return isNaN(num) ? 0 : num;
}

export function numberToPersianWords(num: number | null | undefined): string {
  const safeNum = Number(num);
  if (num === null || num === undefined || isNaN(safeNum)) return '';
  if (safeNum === 0) return 'صفر';

  const isNegative = safeNum < 0;
  let n = Math.abs(Math.floor(safeNum));

  const yekan = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
  const dahha = ['', 'ده', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
  const dahhaKhas = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
  const sadha = ['', 'یکصد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
  const scales = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون'];

  function threeDigitsToWords(val: number): string {
    const parts: string[] = [];
    const s = Math.floor(val / 100);
    const d = Math.floor((val % 100) / 10);
    const y = val % 10;

    if (s > 0) parts.push(sadha[s]);

    if (d === 1) {
      parts.push(dahhaKhas[y]);
    } else {
      if (d > 1) parts.push(dahha[d]);
      if (y > 0) parts.push(yekan[y]);
    }

    return parts.join(' و ');
  }

  const parts: string[] = [];
  let scaleIndex = 0;

  while (n > 0) {
    const chunk = n % 1000;
    if (chunk > 0) {
      const chunkText = threeDigitsToWords(chunk);
      const scaleText = scales[scaleIndex];
      parts.unshift(scaleText ? `${chunkText} ${scaleText}` : chunkText);
    }
    n = Math.floor(n / 1000);
    scaleIndex++;
  }

  const result = parts.join(' و ');
  return isNegative ? `منفی ${result}` : result;
}

/**
 * تبدیل تاریخ شمسی به شیء Date میلادی
 */
export function jalaliDateToDate(jalaliDateStr: string): Date | null {
  try {
    const clean = toEnglishDigits(jalaliDateStr || '').replace(/[^\d/]/g, '').trim();
    const parts = clean.split('/').map(Number);
    if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
      let jy = parts[0];
      if (jy < 100) jy += 1400; // پشتیبانی از سال‌های دورقمی مانند ۰۳ یا ۰۴
      const [gy, gm, gd] = jalaliToGregorian(jy, parts[1], parts[2]);
      return new Date(gy, gm - 1, gd);
    }
  } catch {}
  return null;
}

/**
 * محاسبه تعداد روزهای سپری شده از زمان صدور فاکتور یا پیش‌فاکتور
 */
export function getInvoiceDaysAge(dateStr?: string, createdAt?: string): number {
  const now = new Date();
  
  // 1. بررسی بر اساس تاریخ شمسی صدور سند (دقیق‌تر طبق تقویم روز)
  if (dateStr) {
    const jDate = jalaliDateToDate(dateStr);
    if (jDate) {
      // مقایسه بر اساس ابتدای روز (Midnight) برای دقت تقویمی
      const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const invoiceMidnight = new Date(jDate.getFullYear(), jDate.getMonth(), jDate.getDate()).getTime();
      const diffDays = Math.round((todayMidnight - invoiceMidnight) / (1000 * 60 * 60 * 24));
      if (diffDays >= 0) return diffDays;
    }
  }

  // 2. در صورت عدم وجود تاریخ شمسی، بر اساس createdAt
  if (createdAt) {
    const created = new Date(createdAt);
    if (!isNaN(created.getTime())) {
      const diffMs = now.getTime() - created.getTime();
      const days = Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
      if (days >= 0) return days;
    }
  }

  return 0;
}

/**
 * پاکسازی توضیحات فاکتور از جملات سیستمی تبدیل و مهلت تست
 * حذف جملات:
 * - تبدیل شده از پیش فاکتور ... توسط ...
 * - کالای فروخته شده ... مهلت تست ...
 */
export function cleanInvoiceNotes(notes?: string | null): string {
  if (!notes || typeof notes !== 'string') return '';
  return notes
    // حذف جملات تبدیل پیش‌فاکتور به صورت داخل پرانتز یا بدون پرانتز
    .replace(/\(?\s*تبدیل[‌\s]*شده\s*از\s*پیش[‌\s]*فاکتور[^\n)]*\)?/gi, '')
    // حذف جملات مهلت تست کالا
    .replace(/[^\n]*مهلت\s*تست[^\n]*/gi, '')
    // حذف خطوط و فاصله‌های خالی تکراری
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}
