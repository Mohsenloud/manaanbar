import { Product, ProductVariant, InvoiceItem } from '../types';

/**
 * محاسبه رقم کنترل (Check Digit) استاندارد بارکد EAN-13
 */
export function calculateEan13CheckDigit(twelveDigits: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = parseInt(twelveDigits[i] || '0', 10);
    // ارقام در موقعیت‌های فرد (ایندکس ۰، ۲، ۴...) با ضریب ۱ و زوج (ایندکس ۱، ۳، ۵...) با ضریب ۳
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const mod = sum % 10;
  return mod === 0 ? 0 : 10 - mod;
}

/**
 * تولید بارکد استاندارد EAN-13 با پیشوند مشخص
 * @param prefix پیشوند ۳ رقمی (مثلاً ۲۱۰ برای کالاهای داخلی، ۲۱۱ برای تنوع‌ها، ۲۹۰ برای خدمات)
 * @param seqNum شماره ترتیبی کالا یا خدمت
 */
export function generateEan13(prefix: string, seqNum: number): string {
  const cleanPrefix = prefix.padEnd(3, '0').slice(0, 3);
  const cleanSeq = Math.max(1, Math.abs(seqNum)).toString().padStart(9, '0').slice(-9);
  const first12 = `${cleanPrefix}${cleanSeq}`;
  const checkDigit = calculateEan13CheckDigit(first12);
  return `${first12}${checkDigit}`;
}

const CATEGORY_CODES_STORAGE_KEY = 'factor_app_category_codes_v1';

/**
 * نرمال‌سازی نام دسته‌بندی برای کلید نگاشت کد دسته (یکسان‌سازی ی/ک عربی و فارسی و فاصله‌ها)
 */
export function normalizeCategoryCodeKey(category?: string): string {
  const cleaned = (category || 'عمومی')
    .replace(/\u200c/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'عمومی').toLowerCase();
}

function loadStoredCategoryCodes(): Record<string, string> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(CATEGORY_CODES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const cleaned: Record<string, string> = {};
      Object.entries(parsed).forEach(([k, v]) => {
        if (typeof k === 'string' && typeof v === 'string' && /^\d{1,4}$/.test(v.trim())) {
          cleaned[normalizeCategoryCodeKey(k)] = v.trim().padStart(2, '0');
        }
      });
      return cleaned;
    }
  } catch {
    // ignore storage read failures
  }
  return {};
}

function saveStoredCategoryCodes(map: Record<string, string>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CATEGORY_CODES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage write failures
  }
}

function formatTwoDigitCode(n: number): string {
  return String(Math.max(1, Math.floor(n))).padStart(2, '0');
}

/**
 * دریافت نگاشت پایدار «دسته‌بندی ← کد عددی دسته» (مثلاً عمومی: 01، ابزار: 02، ...)
 * کد دسته‌ها در حافظه محلی ذخیره می‌شوند و با کدهای دسته‌بندی‌شده موجود در کالاها (الگوی XX-YY) هماهنگ می‌مانند.
 */
export function getCategoryCodeMap(
  categoriesList: string[] = [],
  existingProducts: Product[] = []
): Record<string, string> {
  const stored = loadStoredCategoryCodes();
  const map: Record<string, string> = { ...stored };
  const usedCodes = new Set<string>(Object.values(map));
  let mutated = false;

  // ۱. استخراج کد دسته از کالاهایی که قبلاً الگوی XX-YY دارند (برای حفظ سازگاری بین دستگاه‌ها و بکاپ)
  existingProducts.forEach((p) => {
    const catKey = normalizeCategoryCodeKey(p.category);
    if (map[catKey]) return;
    const rawCode = normalizeDigitsToEnglish((p.code || '').trim());
    const match = rawCode.match(/^(\d{1,3})-(\d{1,4})$/);
    if (match) {
      const prefix = match[1].padStart(2, '0');
      if (!usedCodes.has(prefix)) {
        map[catKey] = prefix;
        usedCodes.add(prefix);
        mutated = true;
      }
    }
  });

  // ۲. جمع‌آوری لیست یکتا و مرتب دسته‌بندی‌ها (عمومی ابتدا)
  const orderedKeys: string[] = [];
  const seenKeys = new Set<string>();
  const pushCategory = (cat?: string) => {
    const key = normalizeCategoryCodeKey(cat);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      orderedKeys.push(key);
    }
  };

  pushCategory('عمومی');
  categoriesList.forEach((c) => {
    if (c && c.trim()) pushCategory(c);
  });
  existingProducts.forEach((p) => {
    if (p.category && p.category.trim()) pushCategory(p.category);
  });

  // ۳. تخصیص کمترین کد عددی آزاد ۲ رقمی (01, 02, 03, ...) به دسته‌های جدید
  orderedKeys.forEach((key) => {
    if (!map[key]) {
      let nextNum = 1;
      while (usedCodes.has(formatTwoDigitCode(nextNum))) {
        nextNum++;
      }
      const assigned = formatTwoDigitCode(nextNum);
      map[key] = assigned;
      usedCodes.add(assigned);
      mutated = true;
    }
  });

  if (mutated) {
    saveStoredCategoryCodes(map);
  }

  return map;
}

/**
 * دریافت کد عددی یک دسته‌بندی مشخص (مثلاً '01', '02', ...)
 */
export function getCategoryCode(
  category?: string,
  categoriesList: string[] = [],
  existingProducts: Product[] = []
): string {
  const safeCat = (category || '').trim() || 'عمومی';
  const map = getCategoryCodeMap([...categoriesList, safeCat], existingProducts);
  return map[normalizeCategoryCodeKey(safeCat)] || '01';
}

/**
 * حفظ کد دسته‌بندی هنگام تغییر نام یک دسته در مدیریت دسته‌بندی‌ها
 */
export function renameCategoryCode(oldName: string, newName: string): void {
  const oldKey = normalizeCategoryCodeKey(oldName);
  const newKey = normalizeCategoryCodeKey(newName);
  if (!oldKey || !newKey || oldKey === newKey) return;
  const stored = loadStoredCategoryCodes();
  if (stored[oldKey] && !stored[newKey]) {
    stored[newKey] = stored[oldKey];
    delete stored[oldKey];
    saveStoredCategoryCodes(stored);
  }
}

/**
 * استخراج عدد از کد متنی (مانند '01-02' ← 102، '1005' ← 1005، 'SRV-1002' ← 1002)
 */
export function extractNumericFromCode(code: string): number {
  if (!code) return 0;
  const normalized = normalizeDigitsToEnglish(code.trim());
  const digitsOnly = normalized.replace(/\D/g, '');
  if (!digitsOnly) return 0;
  const parsed = parseInt(digitsOnly.slice(-9), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * تعیین خودکار کد کالا/محصول بعدی بر اساس دسته‌بندی
 * الگو: <کد دسته ۲ رقمی>-<شماره ترتیبی کالا در آن دسته> (مثلاً 01-01، 01-02، 02-01، 02-02)
 */
export function generateNextProductCode(
  existingProducts: Product[] = [],
  category?: string,
  categoriesList: string[] = []
): string {
  const targetCategory = (category || '').trim() || 'عمومی';
  const catCode = getCategoryCode(targetCategory, categoriesList, existingProducts);

  const usedCodes = new Set<string>();
  let maxSeqInCategory = 0;

  existingProducts.forEach((p) => {
    if (!p.code) return;
    const normalized = normalizeDigitsToEnglish(p.code.trim()).toUpperCase();
    usedCodes.add(normalized);

    const catMatch = normalized.match(/^(\d{1,3})-(\d{1,4})$/);
    if (catMatch && catMatch[1].padStart(2, '0') === catCode) {
      const seq = parseInt(catMatch[2], 10);
      if (Number.isFinite(seq) && seq > maxSeqInCategory) {
        maxSeqInCategory = seq;
      }
    }
  });

  // تلاش اول: شماره بعدی بعد از بزرگترین شماره در همین دسته‌بندی
  let seq = maxSeqInCategory + 1;
  let candidate = `${catCode}-${formatTwoDigitCode(seq)}`;
  while (usedCodes.has(candidate.toUpperCase())) {
    seq++;
    candidate = `${catCode}-${formatTwoDigitCode(seq)}`;
  }

  return candidate;
}

/**
 * کدگذاری مجدد تمام کالاها بر اساس دسته‌بندی (الگوی XX-YY مانند 01-01، 01-02، 02-01)
 */
export function recomputeProductCodesByCategory(
  products: Product[],
  categoriesList: string[] = []
): {
  products: Product[];
  changedCount: number;
  categoryCodeMap: Record<string, string>;
} {
  const categoryCodeMap = getCategoryCodeMap(categoriesList, products);
  const seqByCategory: Record<string, number> = {};
  let changedCount = 0;

  const updatedProducts = products.map((p) => {
    const catKey = normalizeCategoryCodeKey(p.category);
    const catCode = categoryCodeMap[catKey] || '01';
    const nextSeq = (seqByCategory[catCode] || 0) + 1;
    seqByCategory[catCode] = nextSeq;

    const newCode = `${catCode}-${formatTwoDigitCode(nextSeq)}`;
    const oldCode = (p.code || '').trim();
    const isCodeChanged = oldCode !== newCode;
    if (isCodeChanged) {
      changedCount++;
    }

    let updatedVariants = p.variants;
    if (p.hasVariants && Array.isArray(p.variants) && p.variants.length > 0) {
      updatedVariants = p.variants.map((v, vIdx) => {
        const oldVarCode = (v.code || '').trim();
        let nextVarCode = oldVarCode;
        if (!oldVarCode || (oldCode && oldVarCode.startsWith(`${oldCode}-`))) {
          const suffix = oldCode && oldVarCode.startsWith(`${oldCode}-`)
            ? oldVarCode.slice(oldCode.length + 1)
            : '';
          nextVarCode = suffix ? `${newCode}-${suffix}` : generateVariantCode(newCode, vIdx + 1, v.name);
        }
        return nextVarCode !== oldVarCode ? { ...v, code: nextVarCode } : v;
      });
    }

    if (!isCodeChanged && updatedVariants === p.variants) {
      return p;
    }

    return {
      ...p,
      code: newCode,
      variants: updatedVariants,
    };
  });

  return {
    products: updatedProducts,
    changedCount,
    categoryCodeMap,
  };
}

/**
 * تعیین خودکار بارکد کالا/محصول توسط سیستم (استاندارد ۱۳ رقمی EAN-13 داخلی ۲۱۰)
 */
export function generateProductBarcode(
  productCode: string,
  existingProducts: Product[] = []
): string {
  const existingBarcodes = new Set<string>();

  existingProducts.forEach((p) => {
    if (p.barcode) existingBarcodes.add(p.barcode.trim());
    if (p.variants) {
      p.variants.forEach((v) => {
        if (v.barcode) existingBarcodes.add(v.barcode.trim());
      });
    }
  });

  let num = extractNumericFromCode(productCode);
  if (num <= 0) {
    num = existingProducts.length + 101;
  }

  let candidateBarcode = generateEan13('210', num);
  let offset = 0;
  while (existingBarcodes.has(candidateBarcode)) {
    offset++;
    candidateBarcode = generateEan13('210', num + offset);
  }

  return candidateBarcode;
}

/**
 * تعیین خودکار کد تنوع محصول (رنگ، سایز، مدل و...) توسط سیستم
 */
export function generateVariantCode(
  parentCode: string,
  variantIndex: number,
  variantName?: string
): string {
  const safeParent = parentCode ? parentCode.trim() : '101';
  const paddedIndex = String(variantIndex).padStart(2, '0');
  
  if (!variantName) {
    return `${safeParent}-${paddedIndex}`;
  }

  const nameMap: Record<string, string> = {
    طوسی: 'GR',
    خاکستری: 'GR',
    قرمز: 'RD',
    سبز: 'GN',
    آبی: 'BL',
    سرمه‌ای: 'NV',
    سفید: 'WH',
    مشکی: 'BK',
    زرد: 'YL',
    نارنجی: 'OR',
    قهوه‌ای: 'BR',
    سایز۱: 'S1',
    سایز۲: 'S2',
    سایز۳: 'S3',
  };

  const cleanName = variantName.trim();
  const shortCode = nameMap[cleanName];

  if (shortCode) {
    return `${safeParent}-${shortCode}`;
  }

  return `${safeParent}-${paddedIndex}`;
}

/**
 * تعیین خودکار بارکد تنوع کالا توسط سیستم (استاندارد ۱۳ رقمی EAN-13 با پیشوند ۲۱۱)
 */
export function generateVariantBarcode(
  parentCode: string,
  variantIndex: number,
  existingProducts: Product[] = []
): string {
  const existingBarcodes = new Set<string>();

  existingProducts.forEach((p) => {
    if (p.barcode) existingBarcodes.add(p.barcode.trim());
    if (p.variants) {
      p.variants.forEach((v) => {
        if (v.barcode) existingBarcodes.add(v.barcode.trim());
      });
    }
  });

  const parentNum = extractNumericFromCode(parentCode) || 101;
  const combinedSeq = parentNum * 100 + variantIndex;

  let candidateBarcode = generateEan13('211', combinedSeq);
  let offset = 0;
  while (existingBarcodes.has(candidateBarcode)) {
    offset++;
    candidateBarcode = generateEan13('211', combinedSeq + offset);
  }

  return candidateBarcode;
}

/**
 * تعیین خودکار کد خدمات توسط سیستم (مثلاً: SRV-1001, SRV-1002, ...)
 */
export function generateNextServiceCode(
  existingItems: { productCode?: string }[] = []
): string {
  const usedCodes = new Set<string>();
  let maxServiceNum = 1000;

  existingItems.forEach((item) => {
    if (item.productCode) {
      const code = item.productCode.trim();
      usedCodes.add(code);
      if (code.startsWith('SRV-') || code.startsWith('SRV')) {
        const num = extractNumericFromCode(code);
        if (num > maxServiceNum) {
          maxServiceNum = num;
        }
      }
    }
  });

  let candidateNum = maxServiceNum + 1;
  let candidateCode = `SRV-${candidateNum}`;

  while (usedCodes.has(candidateCode)) {
    candidateNum++;
    candidateCode = `SRV-${candidateNum}`;
  }

  return candidateCode;
}

/**
 * تعیین خودکار بارکد خدمات توسط سیستم (استاندارد ۱۳ رقمی EAN-13 با پیشوند اختصاصی خدمات ۲۹۰)
 */
export function generateServiceBarcode(
  serviceCode: string,
  existingItems: { barcode?: string }[] = []
): string {
  const existingBarcodes = new Set<string>();
  existingItems.forEach((it) => {
    if (it.barcode) existingBarcodes.add(it.barcode.trim());
  });

  let num = extractNumericFromCode(serviceCode);
  if (num <= 0) {
    num = 1001;
  }

  let candidateBarcode = generateEan13('290', num);
  let offset = 0;
  while (existingBarcodes.has(candidateBarcode)) {
    offset++;
    candidateBarcode = generateEan13('290', num + offset);
  }

  return candidateBarcode;
}

/**
 * تضمین و تصحیح کامل کدها و بارکدهای تمام کالاها و تنوع‌ها توسط سیستم
 * هر کالایی که کد یا بارکد نداشته باشد، سیستم به صورت خودکار برای آن مقدار معتبر تعیین می‌کند.
 */
export function ensureProductCodesAndBarcodes(products: Product[]): {
  products: Product[];
  changed: boolean;
} {
  let changed = false;
  const existingBarcodes = new Set<string>();

  // ابتدا بارکدهای موجود را جمع‌آوری می‌کنیم
  products.forEach((p) => {
    if (p.barcode && p.barcode.trim()) {
      existingBarcodes.add(p.barcode.trim());
    }
    if (p.variants) {
      p.variants.forEach((v) => {
        if (v.barcode && v.barcode.trim()) {
          existingBarcodes.add(v.barcode.trim());
        }
      });
    }
  });

  const assignedSoFar: Product[] = [...products];
  const updatedProducts = products.map((p, index) => {
    let pChanged = false;
    let code = p.code?.trim() || '';
    if (!code) {
      code = generateNextProductCode(assignedSoFar, p.category);
      assignedSoFar[index] = { ...assignedSoFar[index], code };
      pChanged = true;
      changed = true;
    }

    let barcode = p.barcode?.trim() || '';
    if (!barcode) {
      barcode = generateProductBarcode(code, assignedSoFar);
      existingBarcodes.add(barcode);
      assignedSoFar[index] = { ...assignedSoFar[index], code, barcode };
      pChanged = true;
      changed = true;
    }

    let updatedVariants = p.variants;
    if (p.hasVariants && p.variants && p.variants.length > 0) {
      const runningVariants = [...p.variants];
      updatedVariants = p.variants.map((v, vIdx) => {
        let vChanged = false;
        let vCode = v.code?.trim() || '';
        if (!vCode) {
          vCode = generateVariantCode(code, vIdx + 1, v.name);
          vChanged = true;
          changed = true;
        }

        let vBarcode = v.barcode?.trim() || '';
        if (!vBarcode) {
          vBarcode = generateVariantBarcode(code, vIdx + 1, assignedSoFar);
          existingBarcodes.add(vBarcode);
          vChanged = true;
          changed = true;
        }

        if (vChanged) {
          const updatedVar = { ...v, code: vCode, barcode: vBarcode };
          runningVariants[vIdx] = updatedVar;
          assignedSoFar[index] = { ...assignedSoFar[index], variants: runningVariants };
          return updatedVar;
        }
        return v;
      });
    }

    if (pChanged || (updatedVariants && updatedVariants !== p.variants)) {
      const nextProd = {
        ...p,
        code,
        barcode,
        variants: updatedVariants,
      };
      assignedSoFar[index] = nextProd;
      return nextProd;
    }
    return p;
  });

  return { products: updatedProducts, changed };
}

/**
 * تبدیل ارقام فارسی و عربی به انگلیسی برای پردازش و استخراج ریاضی
 */
export function normalizeDigitsToEnglish(str: string): string {
  if (!str) return '';
  return str
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

/**
 * استخراج شماره ترتیبی عددی از کد، فاکتور یا حواله
 * پشتیبانی از فرمت‌های متنوع: INV-1001, EXT-1001, REC-1001, TRF-1001, PUR-1001, ۱۴۰۳-۱۰۰۱
 */
export function extractSequenceNumber(code: string): number {
  if (!code) return 0;
  const normalized = normalizeDigitsToEnglish(code.trim());

  // اگر شامل خط تیره باشد، آخرین بخش معمولاً شماره ترتیبی است
  if (normalized.includes('-')) {
    const parts = normalized.split('-');
    for (let i = parts.length - 1; i >= 0; i--) {
      const match = parts[i].match(/\d+/);
      if (match) {
        const parsed = parseInt(match[0], 10);
        if (!isNaN(parsed) && parsed > 0) {
          return parsed;
        }
      }
    }
  }

  const allMatches = normalized.match(/\d+/g);
  if (allMatches && allMatches.length > 0) {
    const lastMatch = allMatches[allMatches.length - 1];
    const parsed = parseInt(lastMatch, 10);
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

/**
 * تولید شماره ترتیبی و منظم برای فاکتور فروش و پیش‌فاکتور (بدون استفاده از رندوم)
 * الگو: INV-1001, INV-1002, INV-1003 ... (پیش‌فاکتور: PF-1001, PF-1002 ...)
 */
export function generateNextInvoiceNumber(
  existingInvoices: { invoiceNumber?: string; isProforma?: boolean }[] = [],
  isProforma = false
): string {
  const prefix = isProforma ? 'PF' : 'INV';
  let maxSeq = 1000;

  existingInvoices.forEach((inv) => {
    if (!inv.invoiceNumber) return;
    const numStr = inv.invoiceNumber.trim();
    const isProformaCode = numStr.toUpperCase().startsWith('PF') || !!inv.isProforma;

    if (isProforma && isProformaCode) {
      const seq = extractSequenceNumber(numStr);
      if (seq > maxSeq && seq < 9999999) {
        maxSeq = seq;
      }
    } else if (!isProforma && !isProformaCode) {
      const seq = extractSequenceNumber(numStr);
      if (seq > maxSeq && seq < 9999999) {
        maxSeq = seq;
      }
    }
  });

  const nextSeq = maxSeq + 1;
  return `${prefix}-${nextSeq}`;
}

/**
 * تولید شماره ترتیبی و منظم برای حواله خروج انبار (Exit Slip)
 * الگو: EXT-1001, EXT-1002, EXT-1003 ...
 */
export function generateNextExitSlipNumber(
  existingLogs: Record<string, { slipNumber?: string }> | { slipNumber?: string }[] = {},
  existingInvoices: { invoiceNumber?: string }[] = []
): string {
  const prefix = 'EXT';
  let maxSeq = 1000;

  // ۱. بررسی لاگ‌های موجود حواله خروج
  const logsList = Array.isArray(existingLogs) ? existingLogs : Object.values(existingLogs);
  logsList.forEach((log) => {
    if (log?.slipNumber) {
      const seq = extractSequenceNumber(log.slipNumber);
      if (seq > maxSeq && seq < 9999999) {
        maxSeq = seq;
      }
    }
  });

  // ۲. اگر هنوز حواله‌ای صادر نشده باشد، می‌توان از شماره فاکتورها نیز به عنوان مبنا استفاده کرد
  if (maxSeq === 1000 && existingInvoices.length > 0) {
    existingInvoices.forEach((inv) => {
      if (inv.invoiceNumber) {
        const seq = extractSequenceNumber(inv.invoiceNumber);
        if (seq > maxSeq && seq < 9999999) {
          maxSeq = seq;
        }
      }
    });
  }

  const nextSeq = maxSeq + 1;
  return `${prefix}-${nextSeq}`;
}

/**
 * تولید شماره ترتیبی و منظم برای رسید و حواله ورود کالا به انبار
 * الگو: REC-1001, REC-1002, REC-1003 ...
 */
export function generateNextInboundReceiptNumber(
  existingReceipts: { receiptNumber?: string }[] = []
): string {
  const prefix = 'REC';
  let maxSeq = 1000;

  existingReceipts.forEach((r) => {
    if (r?.receiptNumber) {
      const seq = extractSequenceNumber(r.receiptNumber);
      if (seq > maxSeq && seq < 9999999) {
        maxSeq = seq;
      }
    }
  });

  const nextSeq = maxSeq + 1;
  return `${prefix}-${nextSeq}`;
}

/**
 * تولید شماره ترتیبی و منظم برای فاکتور خرید
 * الگو: PUR-1001, PUR-1002, PUR-1003 ...
 */
export function generateNextPurchaseInvoiceNumber(
  existingPurchases: { invoiceNumber?: string }[] = []
): string {
  const prefix = 'PUR';
  let maxSeq = 1000;

  existingPurchases.forEach((p) => {
    if (p?.invoiceNumber) {
      const seq = extractSequenceNumber(p.invoiceNumber);
      if (seq > maxSeq && seq < 9999999) {
        maxSeq = seq;
      }
    }
  });

  const nextSeq = maxSeq + 1;
  return `${prefix}-${nextSeq}`;
}

/**
 * تولید شماره ترتیبی و منظم برای حواله انتقال مستقیم / امانی انبار
 * الگو: TRF-1001, TRF-1002, TRF-1003 ...
 */
export function generateNextTransferNumber(
  existingTransfers: { transferNumber?: string }[] = []
): string {
  const prefix = 'TRF';
  let maxSeq = 1000;

  existingTransfers.forEach((t) => {
    if (t?.transferNumber) {
      const seq = extractSequenceNumber(t.transferNumber);
      if (seq > maxSeq && seq < 9999999) {
        maxSeq = seq;
      }
    }
  });

  const nextSeq = maxSeq + 1;
  return `${prefix}-${nextSeq}`;
}

