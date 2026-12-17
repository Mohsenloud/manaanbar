import * as XLSX from 'xlsx';
import { Product, ProductVariant, Customer, Invoice, ExitSlipData, CustomerTransaction, CustomerLedgerEntry, StoreSettings, DirectTransfer } from '../types';
import { getCurrentJalaliDate } from './jalali';
import { generateNextProductCode } from './codeGenerator';
import { StorageService } from './storage';
import {
  tokenizeSearchQuery,
  checkInvoiceMatchesSearch,
  checkItemMatchesSearch,
  checkInvoiceMetadataMatches,
  normalizeDateString
} from './searchHelper';
import { isServiceItem, hasPhysicalGoods, isPureServiceInvoice } from './serviceHelper';
import { compareExitSlipItemsDesc } from './voucherSort';

// Helper to normalize strings for header matching
function normalizeKey(str: string): string {
  return (str || '')
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[*\(\)\[\]{}:;.,،؟!~`#$^+=|\\/]+/g, '')
    .replace(/[\s_\-]+/g, '')
    .replace(/[یي]/g, 'ی')
    .replace(/[کك]/g, 'ک')
    .replace(/[آاإأ]/g, 'ا')
    .replace(/ة/g, 'ه');
}

// Convert Persian/Arabic digits to English digits
export function parseNumber(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const str = String(val)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[,\s_]/g, '');
  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
}

export function parseString(val: any): string {
  if (val === undefined || val === null) return '';
  return String(val).trim();
}

// Format Iranian phone numbers, preserving leading 0 for mobile numbers if stripped by Excel
export function parsePhoneNumber(val: any): string {
  if (val === undefined || val === null || val === '') return '';
  let str = String(val).trim()
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[^\d+]/g, '');
  // If Excel stored 0912... as number 912... (10 digits)
  if (str.length === 10 && str.startsWith('9')) {
    str = '0' + str;
  }
  return str;
}

export function sanitizeExcelCell(val: any): any {
  if (val === null || val === undefined || typeof val !== 'string' || val.length === 0) {
    return val;
  }
  const trimmedStart = val.replace(/^[\u0000-\u0020\u200B-\u200F\uFEFF]+/, '');
  if (!trimmedStart) return val;
  const firstChar = trimmedStart.charAt(0);
  if (
    firstChar === '=' ||
    firstChar === '+' ||
    firstChar === '-' ||
    firstChar === '@' ||
    val.charAt(0) === '\t' ||
    val.charAt(0) === '\r'
  ) {
    if (firstChar === '-' && /^-\d+(\.\d+)?$/.test(trimmedStart)) {
      return val;
    }
    return "'" + val;
  }
  return val;
}

export function sanitizeExcelRow<T extends Record<string, any>>(row: T): T {
  if (!row || typeof row !== 'object') return row;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = sanitizeExcelCell(v);
  }
  return out as T;
}

export function safeJsonToSheet(rows: Record<string, any>[]): XLSX.WorkSheet {
  return XLSX.utils.json_to_sheet((rows || []).map(sanitizeExcelRow));
}

/**
 * GENERATE SAMPLE EXCEL TEMPLATE FOR PRODUCTS (with variants example)
 */
export function generateProductExcelTemplate(currency = 'تومان'): void {
  const wb = XLSX.utils.book_new();
  const unitLabel = currency || 'تومان';
  const buyKey = `قیمت خرید (${unitLabel})`;
  const sellKey = `قیمت فروش (${unitLabel})`;

  // 1. Data Sheet with Realistic Concrete / Hardener Powder Example
  const productData = [
    {
      'نام کالا *': 'پودر سخت کننده خشک پاش',
      'کد کالا': 'DS-100',
      'تنوع / رنگ / مدل': 'طوسی',
      'کد اختصاصی تنوع': 'DS-GR',
      'دسته‌بندی': 'مصالح بتن و کفسازی',
      'واحد سنجش': 'کیسه',
      [buyKey]: 280000,
      [sellKey]: 350000,
      'موجودی انبار': 80,
      'حداقل هشدار موجودی': 15,
      'توضیحات': 'پودر سخت کننده خشک پاش صنعتی پایه سیمانی طوسی',
    },
    {
      'نام کالا *': 'پودر سخت کننده خشک پاش',
      'کد کالا': 'DS-100',
      'تنوع / رنگ / مدل': 'قرمز',
      'کد اختصاصی تنوع': 'DS-RD',
      'دسته‌بندی': 'مصالح بتن و کفسازی',
      'واحد سنجش': 'کیسه',
      [buyKey]: 295000,
      [sellKey]: 375000,
      'موجودی انبار': 45,
      'حداقل هشدار موجودی': 10,
      'توضیحات': 'پودر سخت کننده با پیگمنت قرمز مرغوب',
    },
    {
      'نام کالا *': 'پودر سخت کننده خشک پاش',
      'کد کالا': 'DS-100',
      'تنوع / رنگ / مدل': 'سبز',
      'کد اختصاصی تنوع': 'DS-GN',
      'دسته‌بندی': 'مصالح بتن و کفسازی',
      'واحد سنجش': 'کیسه',
      [buyKey]: 320000,
      [sellKey]: 410000,
      'موجودی انبار': 30,
      'حداقل هشدار موجودی': 10,
      'توضیحات': 'پودر خشک پاش رنگ سبز بتن پایه اکسید کروم',
    },
    {
      'نام کالا *': 'چسب سرامیک پرسلان پودری',
      'کد کالا': 'TL-200',
      'تنوع / رنگ / مدل': '',
      'کد اختصاصی تنوع': '',
      'دسته‌بندی': 'چسب و ملات',
      'واحد سنجش': 'کیسه ۲۵ کیلویی',
      [buyKey]: 190000,
      [sellKey]: 245000,
      'موجودی انبار': 60,
      'حداقل هشدار موجودی': 20,
      'توضیحات': 'چسب کاشی و پرسلان ضدآب پایه پلیمری',
    },
    {
      'نام کالا *': 'فوق روان کننده کربوکسیلاتی بتن',
      'کد کالا': 'AD-300',
      'تنوع / رنگ / مدل': '',
      'کد اختصاصی تنوع': '',
      'دسته‌بندی': 'افزودنی بتن',
      'واحد سنجش': 'گالن ۲۰ لیتری',
      [buyKey]: 340000,
      [sellKey]: 430000,
      'موجودی انبار': 25,
      'حداقل هشدار موجودی': 5,
      'توضیحات': 'افزودنی زودگیر و کاهنده آب بتن',
    },
  ];

  const ws = safeJsonToSheet(productData);

  // Set column widths
  ws['!cols'] = [
    { wch: 28 }, // نام کالا
    { wch: 12 }, // کد کالا
    { wch: 18 }, // تنوع / رنگ
    { wch: 16 }, // کد تنوع
    { wch: 20 }, // دسته‌بندی
    { wch: 15 }, // واحد
    { wch: 16 }, // خرید
    { wch: 16 }, // فروش
    { wch: 14 }, // موجودی
    { wch: 18 }, // حداقل هشدار
    { wch: 35 }, // توضیحات
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'لیست_کالاها');

  // Download file
  XLSX.writeFile(wb, 'قالب_اکسل_ورود_کالاها_با_تنوع.xlsx');
}

/**
 * GENERATE SAMPLE EXCEL TEMPLATE FOR CUSTOMERS
 */
export function generateCustomerExcelTemplate(): void {
  const wb = XLSX.utils.book_new();

  const customerData = [
    {
      'نام مشتری یا شرکت *': 'شرکت بتن سازان پارسیان',
      'شماره تماس': '09121112233',
      'کد ملی یا شناسه اقتصادی': '10103456789',
      'آدرس': 'تهران، شهرک صنعتی شمس آباد، بلوار بهارستان',
      'یادداشت': 'خریدار عمده پودر سخت کننده و روان کننده بتن',
    },
    {
      'نام مشتری یا شرکت *': 'مهندس محمدرضا اکبری',
      'شماره تماس': '09123334455',
      'کد ملی یا شناسه اقتصادی': '0078965412',
      'آدرس': 'کرج، میدان آزادگان، پروژه سوله صنعتی ۲',
      'یادداشت': 'تسویه توافقی ۴۵ روزه',
    },
    {
      'نام مشتری یا شرکت *': 'فروشگاه مصالح ساختمانی میلاد',
      'شماره تماس': '02188776655',
      'کد ملی یا شناسه اقتصادی': '14008976543',
      'آدرس': 'اصفهان، خیابان امام خمینی، روبروی پمپ بنزین',
      'یادداشت': 'تخفیف همکاری ۳ درصد',
    },
  ];

  const ws = safeJsonToSheet(customerData);

  ws['!cols'] = [
    { wch: 30 }, // نام مشتری
    { wch: 16 }, // شماره تماس
    { wch: 24 }, // کد ملی
    { wch: 45 }, // آدرس
    { wch: 35 }, // یادداشت
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'مشتریان');
  XLSX.writeFile(wb, 'قالب_اکسل_ورود_مشتریان.xlsx');
}

/**
 * EXPORT CURRENT PRODUCTS TO EXCEL
 */
export function exportProductsToExcel(products: Product[], includeBuyPrice = true, currency = 'تومان'): void {
  const rows: any[] = [];
  const unitLabel = currency || 'تومان';
  const buyKey = `قیمت خرید (${unitLabel})`;
  const sellKey = `قیمت فروش (${unitLabel})`;

  products.forEach((p) => {
    if (p.hasVariants && p.variants && p.variants.length > 0) {
      p.variants.forEach((v) => {
        const row: Record<string, any> = {
          'نام کالا': p.name,
          'کد کالا': p.code,
          'تنوع / رنگ / مدل': v.name,
          'کد اختصاصی تنوع': v.code || '',
          'دسته‌بندی': p.category,
          'واحد سنجش': p.unit,
        };
        if (includeBuyPrice) {
          row[buyKey] = v.buyPrice || p.buyPrice;
        }
        row[sellKey] = v.sellPrice || p.sellPrice;
        row['موجودی این تنوع'] = v.stock;
        row['کل موجودی کالا'] = p.stock;
        row['حداقل هشدار'] = p.minStockAlert;
        row['توضیحات'] = p.description || '';
        rows.push(row);
      });
    } else {
      const row: Record<string, any> = {
        'نام کالا': p.name,
        'کد کالا': p.code,
        'تنوع / رنگ / مدل': '',
        'کد اختصاصی تنوع': '',
        'دسته‌بندی': p.category,
        'واحد سنجش': p.unit,
      };
      if (includeBuyPrice) {
        row[buyKey] = p.buyPrice;
      }
      row[sellKey] = p.sellPrice;
      row['موجودی این تنوع'] = p.stock;
      row['کل موجودی کالا'] = p.stock;
      row['حداقل هشدار'] = p.minStockAlert;
      row['توضیحات'] = p.description || '';
      rows.push(row);
    }
  });

  const wb = XLSX.utils.book_new();
  const ws = safeJsonToSheet(rows);
  ws['!cols'] = [
    { wch: 28 },
    { wch: 12 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
    { wch: 14 },
    ...(includeBuyPrice ? [{ wch: 16 }] : []),
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 35 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'موجودی_کالاها');
  XLSX.writeFile(wb, `لیست_کالاها_${getCurrentJalaliDate().replace(/\//g, '-')}.xlsx`);
}

/**
 * EXPORT CURRENT CUSTOMERS TO EXCEL
 */
export function exportCustomersToExcel(customers: Customer[]): void {
  const rows = customers.map((c) => ({
    'نام مشتری یا شرکت': c.name,
    'شماره تماس': c.phone,
    'کد ملی یا شناسه اقتصادی': c.nationalId || '',
    'آدرس': c.address || '',
    'یادداشت': c.notes || '',
    'تاریخ عضویت': c.createdAt || '',
  }));

  const wb = XLSX.utils.book_new();
  const ws = safeJsonToSheet(rows);
  ws['!cols'] = [
    { wch: 30 },
    { wch: 16 },
    { wch: 24 },
    { wch: 45 },
    { wch: 35 },
    { wch: 15 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'مشتریان');
  XLSX.writeFile(wb, `لیست_مشتریان_${getCurrentJalaliDate().replace(/\//g, '-')}.xlsx`);
}

/**
 * EXPORT CUSTOMER INVOICES & OUTBOUND EXIT SLIPS TO EXCEL WITH FULL DETAILS
 * خروجی اکسل چند شیته جامع شامل: خلاصه حساب، ریز اقلام فاکتورها، حواله‌های خروج انبار و سرجمع اسناد
 */
export interface ExportPersonOptions {
  customer?: Customer | null;
  invoices: Invoice[];
  exitSlipLogs?: Record<string, ExitSlipData>;
  currency?: string;
  dateFrom?: string;
  dateTo?: string;
  docType?: 'all' | 'regular' | 'proforma';
  deliveryStatus?: 'all' | 'delivered' | 'pending';
  searchQuery?: string;
  itemType?: 'all' | 'products' | 'services'; // فیلتر نوع ردیف: کالا یا خدمات یا همه
  selectedItem?: string; // فیلتر کالا یا خدمت مشخص
  products?: Product[];
}

export function exportPersonInvoicesAndExitSlipsToExcel(options: ExportPersonOptions): {
  success: boolean;
  exportedInvoicesCount: number;
  exportedItemsCount: number;
  exportedSlipsCount: number;
  fileName: string;
} {
  const { customer, currency = 'تومان', products = [] } = options;
  const exitSlipLogs = options.exitSlipLogs || StorageService.getExitSlipLogs();
  const isAllCustomers = !customer || customer.id === 'all';
  const searchTokens = tokenizeSearchQuery(options.searchQuery || '');

  // 1. Filter customer invoices
  let customerInvoices = options.invoices.filter((inv) => {
    if (isAllCustomers) return true;
    return (
      (inv.customerId && inv.customerId === customer.id) ||
      (inv.customerName && inv.customerName.trim().toLowerCase() === customer.name.trim().toLowerCase())
    );
  });

  // 2. Apply filters
  if (searchTokens.length > 0) {
    customerInvoices = customerInvoices.filter((inv) => {
      const slip = exitSlipLogs[inv.id];
      return checkInvoiceMatchesSearch(inv, slip, searchTokens);
    });
  }

  if (options.dateFrom && options.dateFrom.trim()) {
    const from = normalizeDateString(options.dateFrom);
    customerInvoices = customerInvoices.filter((i) => normalizeDateString(i.date) >= from);
  }
  if (options.dateTo && options.dateTo.trim()) {
    const to = normalizeDateString(options.dateTo);
    customerInvoices = customerInvoices.filter((i) => normalizeDateString(i.date) <= to);
  }
  if (options.docType === 'regular') {
    customerInvoices = customerInvoices.filter((i) => !i.isProforma);
  } else if (options.docType === 'proforma') {
    customerInvoices = customerInvoices.filter((i) => !!i.isProforma);
  }

  if (options.deliveryStatus === 'delivered') {
    customerInvoices = customerInvoices.filter((i) => Boolean(exitSlipLogs[i.id]?.isDelivered));
  } else if (options.deliveryStatus === 'pending') {
    customerInvoices = customerInvoices.filter((i) => !Boolean(exitSlipLogs[i.id]?.isDelivered));
  }

  // Filter by itemType (کالا یا خدمات)
  if (options.itemType === 'products') {
    customerInvoices = customerInvoices.filter((inv) => hasPhysicalGoods(inv, products));
  } else if (options.itemType === 'services') {
    customerInvoices = customerInvoices.filter((inv) =>
      inv.items.some((it) => isServiceItem(it, products))
    );
  }

  // Filter by specific product or service name/code/id
  if (options.selectedItem && options.selectedItem.trim() !== '' && options.selectedItem !== 'all') {
    const sel = options.selectedItem.trim();
    customerInvoices = customerInvoices.filter((inv) =>
      inv.items.some((it) => (it.productName && it.productName.trim() === sel) || it.productId === sel || it.productCode === sel)
    );
  }

  // Sort descending by date, then invoiceNumber
  customerInvoices.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.invoiceNumber || '').localeCompare(a.invoiceNumber || ''));

  // Compute stats
  const regularCount = customerInvoices.filter((i) => !i.isProforma).length;
  const proformaCount = customerInvoices.filter((i) => !!i.isProforma).length;
  const totalSubtotal = customerInvoices.reduce((s, i) => s + (i.subtotal || 0), 0);
  const totalDiscount = customerInvoices.reduce((s, i) => s + (i.totalDiscount || 0), 0);
  const totalTax = customerInvoices.reduce((s, i) => s + (i.taxAmount || 0), 0);
  const totalFinal = customerInvoices.reduce((s, i) => s + (i.finalTotal || 0), 0);
  const totalPaid = customerInvoices.reduce((s, i) => s + (i.paidAmount || 0), 0);
  const balanceDue = Math.max(0, totalFinal - totalPaid);

  let deliveredCount = 0;
  let pendingDeliveryCount = 0;
  let totalPhysicalQty = 0;

  customerInvoices.forEach((inv) => {
    const slip = exitSlipLogs[inv.id];
    if (slip?.isDelivered) {
      deliveredCount++;
    } else {
      pendingDeliveryCount++;
    }
    inv.items.forEach((it) => {
      // Only count physical goods in physical units
      if (!isServiceItem(it, products)) {
        totalPhysicalQty += (Number(it.quantity) || 0);
      }
    });
  });

  const wb = XLSX.utils.book_new();

  const itemTypeLabel = options.itemType === 'products'
    ? 'فقط کالاهای فیزیکی'
    : options.itemType === 'services'
    ? 'فقط خدمات و سرویس‌ها'
    : 'کلیه اقلام (کالا و خدمات)';

  const selectedItemLabel = options.selectedItem && options.selectedItem !== 'all'
    ? options.selectedItem
    : 'همه کالاها و خدمات';

  // ----------------------------------------------------
  // Sheet 1: خلاصه پرونده و گردش حساب
  // ----------------------------------------------------
  const summaryRows = [
    { 'عنوان شاخص': 'محدوده گزارش', 'مقدار / توضیحات': isAllCustomers ? 'گزارش تجمیعی کلیه مشتریان و طرف‌های حساب' : customer?.name || 'مشتری' },
    { 'عنوان شاخص': 'فیلتر نوع اقلام', 'مقدار / توضیحات': itemTypeLabel },
    { 'عنوان شاخص': 'فیلتر کالا یا خدمت خاص', 'مقدار / توضیحات': selectedItemLabel },
    { 'عنوان شاخص': 'شماره تماس', 'مقدار / توضیحات': isAllCustomers ? 'کلیه شماره‌ها' : (customer?.phone || '—') },
    { 'عنوان شاخص': 'کد ملی یا شناسه اقتصادی', 'مقدار / توضیحات': isAllCustomers ? '—' : (customer?.nationalId || '—') },
    { 'عنوان شاخص': 'نشانی و آدرس', 'مقدار / توضیحات': isAllCustomers ? '—' : (customer?.address || '—') },
    { 'عنوان شاخص': 'یادداشت پرونده', 'مقدار / توضیحات': isAllCustomers ? '—' : (customer?.notes || '—') },
    { 'عنوان شاخص': 'تاریخ استخراج گزارش', 'مقدار / توضیحات': getCurrentJalaliDate() },
    { 'عنوان شاخص': 'واحد پولی سیستم', 'مقدار / توضیحات': currency },
    { 'عنوان شاخص': '------------------------------------', 'مقدار / توضیحات': '------------------------------------' },
    { 'عنوان شاخص': 'تعداد کل فاکتورها و اسناد منطبق', 'مقدار / توضیحات': customerInvoices.length },
    { 'عنوان شاخص': 'تعداد فاکتورهای فروش رسمی (قطعی)', 'مقدار / توضیحات': regularCount },
    { 'عنوان شاخص': 'تعداد پیش‌فاکتورها', 'مقدار / توضیحات': proformaCount },
    { 'عنوان شاخص': `جمع کل ناخالص قبل از تخفیف (${currency})`, 'مقدار / توضیحات': totalSubtotal },
    { 'عنوان شاخص': `مجموع کل تخفیفات اعطایی (${currency})`, 'مقدار / توضیحات': totalDiscount },
    { 'عنوان شاخص': `مجموع مالیات بر ارزش افزوده (${currency})`, 'مقدار / توضیحات': totalTax },
    { 'عنوان شاخص': `مبلغ نهایی قابل پرداخت (${currency})`, 'مقدار / توضیحات': totalFinal },
    { 'عنوان شاخص': `مجموع مبالغ واریز و تسویه شده (${currency})`, 'مقدار / توضیحات': totalPaid },
    { 'عنوان شاخص': `مانده بدهی تسویه نشده (${currency})`, 'مقدار / توضیحات': balanceDue },
    { 'عنوان شاخص': 'وضعیت کلی مالی', 'مقدار / توضیحات': balanceDue <= 0 ? 'تسویه کامل (بی‌حساب)' : `بدهکار به مبلغ ${balanceDue.toLocaleString('fa-IR')} ${currency}` },
    { 'عنوان شاخص': '------------------------------------', 'مقدار / توضیحات': '------------------------------------' },
    { 'عنوان شاخص': 'تعداد کل حواله‌های خروج انبار', 'مقدار / توضیحات': options.itemType === 'services' ? 0 : customerInvoices.filter(i => !i.isProforma && hasPhysicalGoods(i, products)).length },
    { 'عنوان شاخص': 'تعداد بارهای تحویل‌شده به خریدار', 'مقدار / توضیحات': options.itemType === 'services' ? 0 : deliveredCount },
    { 'عنوان شاخص': 'تعداد بارهای در انتظار تحویل در انبار', 'مقدار / توضیحات': options.itemType === 'services' ? 0 : pendingDeliveryCount },
    { 'عنوان شاخص': 'مجموع کل اقلام فیزیکی کالاهای مندرج در اسناد', 'مقدار / توضیحات': totalPhysicalQty },
  ];

  const wsSummary = safeJsonToSheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 38 }, { wch: 45 }];
  wsSummary['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'خلاصه_پرونده_و_حساب');

  // ----------------------------------------------------
  // Sheet 2: ریز اقلام فاکتورها و حواله‌ها (با ستون‌های درخواستی: تاریخ، شماره فاکتور، شماره حواله، نوع و مقدار جنس)
  // ----------------------------------------------------
  const itemRows: any[] = [];
  let itemCounter = 1;

  for (const inv of customerInvoices) {
    const slip = exitSlipLogs[inv.id] || { invoiceId: inv.id, printCount: 0, history: [] };
    const slipNum = slip.slipNumber || inv.invoiceNumber;
    const payStatusFa = inv.paymentStatus === 'paid' ? 'تسویه شده' : inv.paymentStatus === 'partial' ? 'تسویه ناقص' : 'پرداخت نشده';
    const payMethodFa = inv.paymentMethod === 'pos' ? 'کارتخوان' : inv.paymentMethod === 'cash' ? 'نقدی' : inv.paymentMethod === 'transfer' ? 'واریز به حساب / کارت' : inv.paymentMethod === 'cheque' ? 'چک' : 'اعتباری / نسیه';
    const docTypeFa = inv.isProforma ? 'پیش‌فاکتور' : 'فاکتور فروش قطعی';

    if (inv.items.length === 0) {
      if (searchTokens.length === 0 || checkInvoiceMetadataMatches(inv, slip, searchTokens)) {
        itemRows.push({
          'ردیف': itemCounter++,
          'تاریخ': inv.date,
          'شماره فاکتور': inv.invoiceNumber,
          'شماره حواله خروج': slipNum,
          'طرف حساب / خریدار': inv.customerName || 'مشتری گذری',
          'نوع و نام جنس': '(بدون قلم کالا)',
          'تنوع / مدل': '—',
          'مقدار جنس': 0,
          'واحد سنجش': '—',
          'نوع سند': docTypeFa,
          'کد کالا': '—',
          [`فی واحد (${currency})`]: 0,
          [`تخفیف ردیف (${currency})`]: 0,
          [`مبلغ کل ردیف (${currency})`]: 0,
          'وضعیت تسویه فاکتور': payStatusFa,
          [`مبلغ پرداختی فاکتور (${currency})`]: inv.paidAmount || 0,
          [`مانده فاکتور (${currency})`]: Math.max(0, inv.finalTotal - (inv.paidAmount || 0)),
          'شیوه پرداخت': payMethodFa,
          'وضعیت تحویل فیزیکی بار': slip.isDelivered ? 'تحویل شد' : 'در انتظار تحویل',
          'تاریخ و ساعت تحویل': slip.deliveredAt || '—',
          'نام راننده / گیرنده': slip.receiverName || '—',
          'مشخصات خودرو': slip.vehicleInfo || '—',
          'توضیحات فاکتور': inv.notes || '',
        });
      }
    } else {
      for (const it of inv.items) {
        const isSrv = isServiceItem(it, products);
        if (options.itemType === 'products' && isSrv) continue;
        if (options.itemType === 'services' && !isSrv) continue;
        if (options.selectedItem && options.selectedItem.trim() !== '' && options.selectedItem !== 'all') {
          const sel = options.selectedItem.trim();
          if (it.productName?.trim() !== sel && it.productId !== sel && it.productCode !== sel) continue;
        }

        if (searchTokens.length > 0 && !checkItemMatchesSearch(it, inv, slip, searchTokens)) {
          continue;
        }
        itemRows.push({
          'ردیف': itemCounter++,
          'تاریخ': inv.date,
          'شماره فاکتور': inv.invoiceNumber,
          'شماره حواله خروج': isSrv ? '— (بدون حواله)' : slipNum,
          'طرف حساب / خریدار': inv.customerName || 'مشتری گذری',
          'نوع ردیف': isSrv ? 'خدمات' : 'کالا / محصول',
          'نوع و نام جنس': it.productName,
          'تنوع / مدل': it.variantName || '—',
          'مقدار جنس': it.quantity,
          'واحد سنجش': it.unit || (isSrv ? 'موردی' : 'عدد'),
          'نوع سند': docTypeFa,
          'کد کالا / خدمات': it.productCode || '—',
          [`فی واحد (${currency})`]: it.unitPrice,
          [`تخفیف ردیف (${currency})`]: it.discount || 0,
          [`مبلغ کل ردیف (${currency})`]: it.total,
          'وضعیت تسویه فاکتور': payStatusFa,
          [`مبلغ پرداختی فاکتور (${currency})`]: inv.paidAmount || 0,
          [`مانده فاکتور (${currency})`]: Math.max(0, inv.finalTotal - (inv.paidAmount || 0)),
          'شیوه پرداخت': payMethodFa,
          'وضعیت تحویل فیزیکی بار': isSrv ? 'عدم نیاز به حواله (خدمات)' : (slip.isDelivered ? 'تحویل شد' : 'در انتظار تحویل'),
          'تاریخ و ساعت تحویل': isSrv ? '—' : (slip.deliveredAt || '—'),
          'نام راننده / گیرنده': isSrv ? '—' : (slip.receiverName || '—'),
          'مشخصات خودرو': isSrv ? '—' : (slip.vehicleInfo || '—'),
          'توضیحات فاکتور': inv.notes || '',
        });
      }
    }
  }

  const wsItems = safeJsonToSheet(itemRows);
  wsItems['!cols'] = [
    { wch: 8 },  // ردیف
    { wch: 13 }, // تاریخ
    { wch: 16 }, // شماره فاکتور
    { wch: 18 }, // شماره حواله خروج
    { wch: 25 }, // خریدار
    { wch: 14 }, // نوع ردیف (کالا یا خدمات)
    { wch: 32 }, // نوع و نام جنس
    { wch: 16 }, // تنوع
    { wch: 12 }, // مقدار جنس
    { wch: 12 }, // واحد
    { wch: 16 }, // نوع سند
    { wch: 16 }, // کد کالا/خدمات
    { wch: 16 }, // فی واحد
    { wch: 14 }, // تخفیف
    { wch: 18 }, // مبلغ کل ردیف
    { wch: 14 }, // وضعیت تسویه
    { wch: 16 }, // مبلغ پرداختی
    { wch: 16 }, // مانده فاکتور
    { wch: 18 }, // شیوه پرداخت
    { wch: 22 }, // وضعیت تحویل بار
    { wch: 20 }, // تاریخ تحویل
    { wch: 20 }, // راننده
    { wch: 20 }, // خودرو
    { wch: 30 }, // توضیحات فاکتور
  ];
  wsItems['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, wsItems, 'ریز_اقلام_فاکتورها_و_حواله_ها');

  // ----------------------------------------------------
  // Sheet 3: حواله‌های خروج انبار با جزییات تحویل و لجستیک
  // فاکتورهای رسمی و دارای کالای فیزیکی (خدمات نیازی به حواله خروج ندارد)
  // ----------------------------------------------------
  const slipRows: any[] = [];
  let slipCounter = 1;

  if (options.itemType !== 'services') {
    for (const inv of customerInvoices.filter((i) => !i.isProforma && hasPhysicalGoods(i, products))) {
      const slip = exitSlipLogs[inv.id] || { invoiceId: inv.id, printCount: 0, history: [] };
      const slipNum = slip.slipNumber || inv.invoiceNumber;
      const isDeliveredFa = slip.isDelivered ? 'بار تحویل شد' : 'در انتظار تحویل انبار';
      const printStatusFa = slip.printCount > 0 ? `چاپ شده (${slip.printCount} مرتبه)` : 'منتظر اولین چاپ';
      const docTypeFa = inv.isProforma ? 'پیش‌فاکتور' : 'فاکتور قطعی';

      // فیلتر اقلام فیزیکی: اقلام خدماتی نباید در حواله خروج قرار گیرند
      const physicalItems = inv.items.filter((it) => !isServiceItem(it, products));

      for (const it of physicalItems) {
        if (options.selectedItem && options.selectedItem.trim() !== '' && options.selectedItem !== 'all') {
          const sel = options.selectedItem.trim();
          if (it.productName?.trim() !== sel && it.productId !== sel && it.productCode !== sel) continue;
        }
        if (searchTokens.length > 0 && !checkItemMatchesSearch(it, inv, slip, searchTokens)) {
          continue;
        }
        slipRows.push({
          'ردیف': slipCounter++,
          'تاریخ حواله': inv.date,
          'شماره حواله خروج (بیجک)': slipNum,
          'شماره فاکتور متناظر': inv.invoiceNumber,
          'نام طرف حساب / خریدار': inv.customerName || 'مشتری گذری',
          'نوع جنس / نام کالای تحویلی': it.productName,
          'تنوع / مدل کالا': it.variantName || '—',
          'مقدار تحویلی': it.quantity,
          'واحد سنجش': it.unit || 'عدد',
          'نوع فاکتور': docTypeFa,
          'وضعیت تحویل فیزیکی بار': isDeliveredFa,
          'تاریخ و ساعت تحویل': slip.deliveredAt || '—',
          'انباردار تحویل‌دهنده': slip.deliveredBy || '—',
          'نام راننده / تحویل‌گیرنده': slip.receiverName || '—',
          'تلفن تماس راننده': slip.receiverPhone || '—',
          'مشخصات خودرو و پلاک': slip.vehicleInfo || '—',
          'شماره بارنامه / یادداشت خروج': slip.deliveryNotes || '—',
          'وضعیت چاپ برگه خروج': printStatusFa,
          'زمان آخرین چاپ': slip.lastPrintedAt || '—',
        });
      }
    }
  }

  if (options.itemType === 'services' || slipRows.length === 0) {
    slipRows.push({
      'ردیف': 1,
      'تاریخ حواله': '—',
      'شماره حواله خروج (بیجک)': '—',
      'شماره فاکتور متناظر': '—',
      'نام طرف حساب / خریدار': isAllCustomers ? '—' : (customer?.name || 'مشتری'),
      'نوع جنس / نام کالای تحویلی': options.itemType === 'services'
        ? 'ثبت خدمات نیازی به حواله خروج ندارد و حواله خروج صادر نمی‌گردد'
        : 'هیچ حواله خروج فیزیکی منطبق بر فیلترهای انتخابی یافت نشد',
      'تنوع / مدل کالا': '—',
      'مقدار تحویلی': 0,
      'واحد سنجش': '—',
      'نوع فاکتور': '—',
      'وضعیت تحویل فیزیکی بار': 'فاقد بار فیزیکی انبار',
      'تاریخ و ساعت تحویل': '—',
      'انباردار تحویل‌دهنده': '—',
      'نام راننده / تحویل‌گیرنده': '—',
      'تلفن تماس راننده': '—',
      'مشخصات خودرو و پلاک': '—',
      'شماره بارنامه / یادداشت خروج': '—',
      'وضعیت چاپ برگه خروج': '—',
      'زمان آخرین چاپ': '—',
    });
  }

  const wsSlips = safeJsonToSheet(slipRows);
  wsSlips['!cols'] = [
    { wch: 8 },  // ردیف
    { wch: 13 }, // تاریخ حواله
    { wch: 22 }, // شماره حواله خروج
    { wch: 18 }, // شماره فاکتور
    { wch: 25 }, // نام طرف حساب
    { wch: 32 }, // نوع جنس
    { wch: 16 }, // تنوع
    { wch: 14 }, // مقدار تحویلی
    { wch: 12 }, // واحد
    { wch: 14 }, // نوع فاکتور
    { wch: 20 }, // وضعیت تحویل
    { wch: 20 }, // تاریخ و ساعت تحویل
    { wch: 18 }, // انباردار
    { wch: 22 }, // نام راننده
    { wch: 16 }, // تلفن راننده
    { wch: 22 }, // مشخصات ماشین
    { wch: 26 }, // شماره بارنامه
    { wch: 20 }, // وضعیت چاپ
    { wch: 20 }, // آخرین زمان چاپ
  ];
  wsSlips['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, wsSlips, 'حواله_های_خروج_انبار');

  // ----------------------------------------------------
  // Sheet 4: سرجمع فاکتورها (سطح فاکتور)
  // ----------------------------------------------------
  const invoiceOverviewRows = customerInvoices.map((inv, idx) => {
    const slip = exitSlipLogs[inv.id] || { invoiceId: inv.id, printCount: 0, history: [] };
    const slipNum = slip.slipNumber || inv.invoiceNumber;
    const payStatusFa = inv.paymentStatus === 'paid' ? 'تسویه کامل' : inv.paymentStatus === 'partial' ? 'تسویه ناقص' : 'پرداخت نشده';
    const payMethodFa = inv.paymentMethod === 'pos' ? 'کارتخوان' : inv.paymentMethod === 'cash' ? 'نقدی' : inv.paymentMethod === 'transfer' ? 'واریز به حساب / کارت' : inv.paymentMethod === 'cheque' ? 'چک' : 'اعتباری / نسیه';
    const docTypeFa = inv.isProforma ? 'پیش‌فاکتور' : 'فاکتور رسمی';
    const itemsCount = inv.items.length;
    const totalQty = inv.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);

    return {
      'ردیف': idx + 1,
      'تاریخ فاکتور': inv.date,
      'شماره فاکتور': inv.invoiceNumber,
      'شماره حواله خروج انبار': slipNum,
      'نام طرف حساب / خریدار': inv.customerName || 'مشتری گذری',
      'نوع سند': docTypeFa,
      'تاریخ سررسید': inv.dueDate || '—',
      'تعداد ردیف کالا': itemsCount,
      'مجموع تعداد اقلام': totalQty,
      [`جمع ناخالص (${currency})`]: inv.subtotal,
      [`مبلغ تخفیف (${currency})`]: inv.totalDiscount,
      [`مالیات (${currency})`]: inv.taxAmount,
      [`مبلغ نهایی فاکتور (${currency})`]: inv.finalTotal,
      [`مبلغ پرداختی (${currency})`]: inv.paidAmount || 0,
      [`مانده بدهی (${currency})`]: Math.max(0, inv.finalTotal - (inv.paidAmount || 0)),
      'وضعیت پرداخت': payStatusFa,
      'روش پرداخت': payMethodFa,
      'اطلاعات چک / واریز': inv.chequeNumber ? `چک ش: ${inv.chequeNumber}` : (inv.transferDescription || '—'),
      'وضعیت تحویل بار': slip.isDelivered ? 'تحویل شد' : 'در انتظار تحویل',
      'تاریخ تحویل بار': slip.deliveredAt || '—',
      'راننده / تحویل‌گیرنده': slip.receiverName || '—',
      'مشخصات خودرو': slip.vehicleInfo || '—',
      'توضیحات فاکتور': inv.notes || '',
    };
  });

  const wsOverview = safeJsonToSheet(invoiceOverviewRows);
  wsOverview['!cols'] = [
    { wch: 8 },  // ردیف
    { wch: 13 }, // تاریخ
    { wch: 16 }, // شماره فاکتور
    { wch: 20 }, // شماره حواله
    { wch: 25 }, // خریدار
    { wch: 14 }, // نوع سند
    { wch: 13 }, // سررسید
    { wch: 14 }, // تعداد ردیف
    { wch: 15 }, // مجموع تعداد
    { wch: 16 }, // جمع ناخالص
    { wch: 14 }, // تخفیف
    { wch: 14 }, // مالیات
    { wch: 18 }, // مبلغ نهایی
    { wch: 16 }, // مبلغ پرداختی
    { wch: 16 }, // مانده بدهی
    { wch: 14 }, // وضعیت پرداخت
    { wch: 18 }, // روش پرداخت
    { wch: 22 }, // چک / واریز
    { wch: 18 }, // وضعیت تحویل
    { wch: 18 }, // تاریخ تحویل
    { wch: 20 }, // راننده
    { wch: 20 }, // مشخصات خودرو
    { wch: 30 }, // توضیحات
  ];
  wsOverview['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, wsOverview, 'لیست_کلی_فاکتورها');

  // Generate File Name
  const safeName = isAllCustomers ? 'کلیه_اسناد_و_حواله_ها' : (customer?.name.replace(/[/\\:*?"<>|]/g, '_').trim() || 'شخص');
  const safeDate = getCurrentJalaliDate().replace(/\//g, '-');
  const fileName = `فاکتورها_و_حواله_های_${safeName}_${safeDate}.xlsx`;

  XLSX.writeFile(wb, fileName);

  return {
    success: true,
    exportedInvoicesCount: customerInvoices.length,
    exportedItemsCount: itemRows.length,
    exportedSlipsCount: slipRows.length,
    fileName,
  };
}

/**
 * EXPORT EXIT SLIPS DIRECTLY TO EXCEL
 */
export function exportExitSlipsListToExcel(
  invoices: Invoice[],
  exitSlipLogs: Record<string, ExitSlipData>,
  settings: StoreSettings,
  options?: {
    filter?: string;
    searchQuery?: string;
    products?: Product[];
  }
): { success: boolean; count: number; fileName: string } {
  const wb = XLSX.utils.book_new();
  const currency = settings.currency || 'تومان';
  const today = getCurrentJalaliDate();
  const products = options?.products;

  // فیلتر فاکتورهای رسمی و دارای کالای فیزیکی (خدمات و پیش‌فاکتور فاقد حواله خروج هستند)
  let filteredInvoices = invoices.filter((i) => !i.isProforma && hasPhysicalGoods(i, products));

  if (options?.searchQuery && options.searchQuery.trim()) {
    const q = options.searchQuery.trim().toLowerCase();
    filteredInvoices = filteredInvoices.filter((inv) => {
      const slip = exitSlipLogs[inv.id];
      const slipNum = slip?.slipNumber || inv.invoiceNumber;
      return (
        slipNum.toLowerCase().includes(q) ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        (slip?.receiverName && slip.receiverName.toLowerCase().includes(q)) ||
        (slip?.vehicleInfo && slip.vehicleInfo.toLowerCase().includes(q)) ||
        inv.items.some((it) => it.productName.toLowerCase().includes(q))
      );
    });
  }

  if (options?.filter === 'delivered') {
    filteredInvoices = filteredInvoices.filter((inv) => Boolean(exitSlipLogs[inv.id]?.isDelivered));
  } else if (options?.filter === 'pending_delivery') {
    filteredInvoices = filteredInvoices.filter((inv) => !Boolean(exitSlipLogs[inv.id]?.isDelivered));
  } else if (options?.filter === 'unprinted') {
    filteredInvoices = filteredInvoices.filter((inv) => !exitSlipLogs[inv.id] || exitSlipLogs[inv.id].printCount === 0);
  } else if (options?.filter === 'printed') {
    filteredInvoices = filteredInvoices.filter((inv) => Boolean(exitSlipLogs[inv.id]?.printCount > 0));
  }

  // Sort descending by newest date, slip number, and creation time
  filteredInvoices.sort((a, b) =>
    compareExitSlipItemsDesc(
      {
        date: a.date,
        slipNumber: exitSlipLogs[a.id]?.slipNumber || a.exitSlip?.slipNumber,
        invoiceNumber: a.invoiceNumber,
        createdAt: a.createdAt,
        convertedAt: a.convertedAt,
        id: a.id,
      },
      {
        date: b.date,
        slipNumber: exitSlipLogs[b.id]?.slipNumber || b.exitSlip?.slipNumber,
        invoiceNumber: b.invoiceNumber,
        createdAt: b.createdAt,
        convertedAt: b.convertedAt,
        id: b.id,
      }
    )
  );

  // Detailed rows containing columns: تاریخ, شماره حواله, شماره فاکتور, نوع و مقدار جنس
  const rows: any[] = [];
  let counter = 1;

  for (const inv of filteredInvoices) {
    const slip = exitSlipLogs[inv.id] || { invoiceId: inv.id, printCount: 0, history: [] };
    const slipNum = slip.slipNumber || inv.invoiceNumber;
    const isDeliveredFa = slip.isDelivered ? 'بار تحویل شد' : 'در انتظار تحویل انبار';

    // استخراج اقلام فیزیکی (خدمات نیازی به حواله خروج ندارد)
    const physicalItems = inv.items.filter((it) => !isServiceItem(it, products));

    if (physicalItems.length === 0) {
      continue;
    }

    for (const it of physicalItems) {
      rows.push({
        'ردیف': counter++,
        'تاریخ': inv.date,
        'شماره حواله خروج': slipNum,
        'شماره فاکتور متناظر': inv.invoiceNumber,
        'طرف حساب / خریدار': inv.customerName,
        'نوع و شرح جنس': it.productName,
        'تنوع / مدل': it.variantName || '—',
        'مقدار جنس': it.quantity,
        'واحد سنجش': it.unit || 'عدد',
        'وضعیت تحویل بار': isDeliveredFa,
        'تاریخ و ساعت تحویل': slip.deliveredAt || '—',
        'انباردار': slip.deliveredBy || '—',
        'نام راننده': slip.receiverName || '—',
        'تلفن راننده': slip.receiverPhone || '—',
        'مشخصات ماشین': slip.vehicleInfo || '—',
        'بارنامه و توضیحات': slip.deliveryNotes || '—',
      });
    }
  }

  const ws = safeJsonToSheet(rows);
  ws['!cols'] = [
    { wch: 8 },  // ردیف
    { wch: 13 }, // تاریخ
    { wch: 20 }, // شماره حواله
    { wch: 18 }, // شماره فاکتور
    { wch: 25 }, // خریدار
    { wch: 32 }, // نوع و شرح جنس
    { wch: 16 }, // مدل
    { wch: 14 }, // مقدار
    { wch: 12 }, // واحد
    { wch: 20 }, // وضعیت تحویل
    { wch: 20 }, // ساعت تحویل
    { wch: 18 }, // انباردار
    { wch: 20 }, // راننده
    { wch: 16 }, // تلفن
    { wch: 22 }, // ماشین
    { wch: 25 }, // بارنامه
  ];
  ws['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, ws, 'حواله_های_خروج_انبار');

  const safeDate = today.replace(/\//g, '-');
  const fileName = `گزارش_حواله_های_خروج_انبار_${safeDate}.xlsx`;
  XLSX.writeFile(wb, fileName);

  return { success: true, count: rows.length, fileName };
}

/**
 * EXPORT INVOICES LIST DIRECTLY TO EXCEL (XLSX)
 */
export function exportInvoicesListToExcel(
  invoices: Invoice[],
  settings: StoreSettings,
  exitSlipLogs?: Record<string, ExitSlipData>,
  filenamePrefix = 'گزارش_فاکتورها'
): { success: boolean; count: number; fileName: string } {
  const wb = XLSX.utils.book_new();
  const currency = settings.currency || 'تومان';
  const today = getCurrentJalaliDate();
  const slips = exitSlipLogs || StorageService.getExitSlipLogs();

  // Sheet 1: Detailed Items
  const itemRows: any[] = [];
  let itemCounter = 1;

  for (const inv of invoices) {
    const slip = slips[inv.id] || { invoiceId: inv.id, printCount: 0, history: [] };
    const slipNum = slip.slipNumber || inv.invoiceNumber;
    const payStatusFa = inv.paymentStatus === 'paid' ? 'تسویه کامل' : inv.paymentStatus === 'partial' ? 'تسویه ناقص' : 'پرداخت نشده';
    const payMethodFa = inv.paymentMethod === 'pos' ? 'کارتخوان' : inv.paymentMethod === 'cash' ? 'نقدی' : inv.paymentMethod === 'transfer' ? 'واریز به حساب / کارت' : inv.paymentMethod === 'cheque' ? 'چک' : 'اعتباری / نسیه';
    const docTypeFa = inv.isProforma ? 'پیش‌فاکتور' : 'فاکتور رسمی';

    if (inv.items.length === 0) {
      itemRows.push({
        'ردیف': itemCounter++,
        'تاریخ': inv.date,
        'شماره فاکتور': inv.invoiceNumber,
        'شماره حواله خروج': slipNum,
        'طرف حساب / خریدار': inv.customerName || 'مشتری گذری',
        'تلفن خریدار': inv.customerPhone || '—',
        'نوع و شرح جنس': '(بدون قلم کالا)',
        'تنوع / مدل': '—',
        'مقدار جنس': 0,
        'واحد سنجش': '—',
        'نوع سند': docTypeFa,
        [`فی واحد (${currency})`]: 0,
        [`مبلغ کل (${currency})`]: 0,
        'وضعیت تسویه': payStatusFa,
        [`مبلغ دریافتی (${currency})`]: inv.paidAmount || 0,
        [`مانده بدهی (${currency})`]: Math.max(0, inv.finalTotal - (inv.paidAmount || 0)),
        'روش پرداخت': payMethodFa,
        'وضعیت تحویل بار': slip.isDelivered ? 'تحویل شد' : 'در انتظار تحویل',
        'توضیحات': inv.notes || '',
      });
    } else {
      for (const it of inv.items) {
        itemRows.push({
          'ردیف': itemCounter++,
          'تاریخ': inv.date,
          'شماره فاکتور': inv.invoiceNumber,
          'شماره حواله خروج': slipNum,
          'طرف حساب / خریدار': inv.customerName || 'مشتری گذری',
          'تلفن خریدار': inv.customerPhone || '—',
          'نوع و شرح جنس': it.productName,
          'تنوع / مدل': it.variantName || '—',
          'مقدار جنس': it.quantity,
          'واحد سنجش': it.unit || 'عدد',
          'نوع سند': docTypeFa,
          [`فی واحد (${currency})`]: it.unitPrice,
          [`مبلغ کل (${currency})`]: it.total,
          'وضعیت تسویه': payStatusFa,
          [`مبلغ دریافتی (${currency})`]: inv.paidAmount || 0,
          [`مانده بدهی (${currency})`]: Math.max(0, inv.finalTotal - (inv.paidAmount || 0)),
          'روش پرداخت': payMethodFa,
          'وضعیت تحویل بار': slip.isDelivered ? 'تحویل شد' : 'در انتظار تحویل',
          'توضیحات': inv.notes || '',
        });
      }
    }
  }

  const wsItems = safeJsonToSheet(itemRows);
  wsItems['!cols'] = [
    { wch: 8 },  // ردیف
    { wch: 13 }, // تاریخ
    { wch: 16 }, // شماره فاکتور
    { wch: 18 }, // شماره حواله
    { wch: 25 }, // خریدار
    { wch: 16 }, // تلفن
    { wch: 32 }, // نوع جنس
    { wch: 16 }, // مدل
    { wch: 12 }, // مقدار
    { wch: 12 }, // واحد
    { wch: 14 }, // نوع سند
    { wch: 16 }, // فی واحد
    { wch: 18 }, // مبلغ کل
    { wch: 14 }, // وضعیت تسویه
    { wch: 16 }, // پرداختی
    { wch: 16 }, // مانده
    { wch: 16 }, // روش پرداخت
    { wch: 18 }, // وضعیت تحویل
    { wch: 30 }, // توضیحات
  ];
  wsItems['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, wsItems, 'ریز_اقلام_فاکتورها_و_حواله_ها');

  // Sheet 2: Invoices Overview
  const invoiceOverviewRows = invoices.map((inv, idx) => {
    const slip = slips[inv.id] || { invoiceId: inv.id, printCount: 0, history: [] };
    const slipNum = slip.slipNumber || inv.invoiceNumber;
    const payStatusFa = inv.paymentStatus === 'paid' ? 'تسویه کامل' : inv.paymentStatus === 'partial' ? 'تسویه ناقص' : 'پرداخت نشده';
    const payMethodFa = inv.paymentMethod === 'pos' ? 'کارتخوان' : inv.paymentMethod === 'cash' ? 'نقدی' : inv.paymentMethod === 'transfer' ? 'واریز به حساب / کارت' : inv.paymentMethod === 'cheque' ? 'چک' : 'اعتباری / نسیه';
    const docTypeFa = inv.isProforma ? 'پیش‌فاکتور' : 'فاکتور رسمی';
    const totalQty = inv.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);

    return {
      'ردیف': idx + 1,
      'تاریخ فاکتور': inv.date,
      'شماره فاکتور': inv.invoiceNumber,
      'شماره حواله خروج': slipNum,
      'خریدار / طرف حساب': inv.customerName || 'مشتری گذری',
      'تلفن خریدار': inv.customerPhone || '—',
      'نوع سند': docTypeFa,
      'تعداد اقلام': inv.items.length,
      'مجموع تعداد فیزیکی': totalQty,
      [`مبلغ قابل پرداخت (${currency})`]: inv.finalTotal,
      [`مبلغ پرداختی (${currency})`]: inv.paidAmount || 0,
      [`مانده بدهی (${currency})`]: Math.max(0, inv.finalTotal - (inv.paidAmount || 0)),
      'وضعیت پرداخت': payStatusFa,
      'روش پرداخت': payMethodFa,
      'وضعیت تحویل انبار': slip.isDelivered ? 'تحویل شد' : 'در انتظار تحویل',
      'توضیحات فاکتور': inv.notes || '',
    };
  });

  const wsOverview = safeJsonToSheet(invoiceOverviewRows);
  wsOverview['!cols'] = [
    { wch: 8 },  // ردیف
    { wch: 13 }, // تاریخ
    { wch: 16 }, // شماره فاکتور
    { wch: 18 }, // شماره حواله
    { wch: 25 }, // خریدار
    { wch: 16 }, // تلفن
    { wch: 14 }, // نوع سند
    { wch: 12 }, // تعداد اقلام
    { wch: 16 }, // مجموع تعداد
    { wch: 18 }, // مبلغ
    { wch: 16 }, // پرداختی
    { wch: 16 }, // مانده
    { wch: 14 }, // وضعیت پرداخت
    { wch: 16 }, // روش پرداخت
    { wch: 18 }, // وضعیت تحویل
    { wch: 30 }, // توضیحات
  ];
  wsOverview['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, wsOverview, 'سرجمع_فاکتورها');

  const safeDate = today.replace(/\//g, '-');
  const fileName = `${filenamePrefix}_${safeDate}.xlsx`;
  XLSX.writeFile(wb, fileName);

  return { success: true, count: invoices.length, fileName };
}

/**
 * PARSE PRODUCTS EXCEL FILE (with variants grouping support)
 */
export interface ProductImportResult {
  products: Product[];
  totalRows: number;
  validRows: number;
  errors: string[];
  totalVariantsCount: number;
}

const MAX_EXCEL_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_EXCEL_IMPORT_ROWS = 25000;

export async function parseProductsExcel(file: File): Promise<ProductImportResult> {
  if (file.size > MAX_EXCEL_IMPORT_BYTES) {
    throw new Error('حجم فایل اکسل نباید بیشتر از ۱۰ مگابایت باشد.');
  }
  const data = await file.arrayBuffer();
  const workbook = XLSX.read(data, { type: 'array' });

  // Find sheet with data
  let worksheet: XLSX.WorkSheet | null = null;
  for (const name of workbook.SheetNames) {
    const ws = workbook.Sheets[name];
    if (ws && ws['!ref']) {
      const testRows: any[] = XLSX.utils.sheet_to_json(ws, { header: 1 });
      if (testRows && testRows.length >= 2) {
        worksheet = ws;
        break;
      }
    }
  }

  if (!worksheet) {
    const firstSheetName = workbook.SheetNames[0];
    worksheet = workbook.Sheets[firstSheetName];
  }

  if (!worksheet) {
    throw new Error('فایل اکسل انتخاب شده خالی است یا شیت معتبری ندارد.');
  }

  const rawRows: any[] = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
  if (rawRows.length > MAX_EXCEL_IMPORT_ROWS) {
    throw new Error('تعداد ردیف‌های فایل اکسل بیش از حد مجاز (۲۵٬۰۰۰ ردیف) است.');
  }
  if (rawRows.length < 2) {
    throw new Error('فایل اکسل باید حداقل دارای یک سطر عنوان و یک سطر داده باشد.');
  }

  // Detect header row by scanning first 10 rows
  let headerRowIndex = 0;
  for (let i = 0; i < Math.min(rawRows.length, 10); i++) {
    const candidateRow = (rawRows[i] || []).map((h: any) => normalizeKey(String(h || '')));
    const hasProductCol = candidateRow.some((h: string) =>
      h.includes('نامکالا') || h.includes('ناممحصول') || h.includes('کالا') || h.includes('محصول') || h.includes('product')
    );
    if (hasProductCol) {
      headerRowIndex = i;
      break;
    }
  }

  const headerRow: string[] = (rawRows[headerRowIndex] || []).map((h: any) => String(h || '').trim());
  const normalizedHeaders = headerRow.map(normalizeKey);

  // Column matching helper
  const findColIndex = (...candidates: string[]) => {
    for (const c of candidates) {
      const norm = normalizeKey(c);
      const idx = normalizedHeaders.findIndex((h) => h.includes(norm) || norm.includes(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  let nameIdx = findColIndex('نامکالا', 'ناممحصول', 'کالا', 'محصول', 'نام', 'title', 'productname', 'itemname', 'item', 'name');
  const codeIdx = findColIndex('کدکالا', 'کدمحصول', 'شناسهکالا', 'کد', 'بارکد', 'code', 'sku', 'barcode', 'itemcode');
  const variantIdx = findColIndex('تنوعرنگمدل', 'تنوع', 'رنگ', 'مدل', 'سایز', 'ابعاد', 'variant', 'color', 'attribute');
  const variantCodeIdx = findColIndex('کداختصاصیتنوع', 'کدتنوع', 'شناسهتنوع', 'variantcode', 'variantsku');
  const categoryIdx = findColIndex('دستهبندی', 'دسته', 'گروهکالا', 'گروه', 'category', 'group');
  const unitIdx = findColIndex('واحدسنجش', 'واحد', 'unit');
  const buyPriceIdx = findColIndex('قیمتخرید', 'فیخرید', 'خرید', 'buyprice', 'purchaseprice', 'cost');
  const sellPriceIdx = findColIndex('قیمتفروش', 'فیفروش', 'قیمت', 'فروش', 'sellprice', 'price');
  const stockIdx = findColIndex('موجودیانبار', 'موجودی', 'تعداد', 'موجودیفعلی', 'stock', 'qty', 'quantity', 'count');
  const minStockIdx = findColIndex('حداقلحداکثر', 'حداقلهشدارموجودی', 'حداقلهشدار', 'نقطهسفارش', 'هشدارموجودی', 'minstock', 'alert');
  const descIdx = findColIndex('توضیحات', 'مشخصات', 'شرح', 'description', 'desc', 'notes');

  if (nameIdx === -1) {
    // Fallback: check if header row has any item that contains 'نام'
    nameIdx = normalizedHeaders.findIndex((h) => h.includes('نام'));
  }
  if (nameIdx === -1) {
    throw new Error('ستون «نام کالا» در فایل اکسل یافت نشد. لطفاً از قالب استاندارد اکسل استفاده فرمایید.');
  }

  const productMap = new Map<string, { product: Product; variants: ProductVariant[] }>();
  const errors: string[] = [];
  let validRows = 0;
  let totalVariantsCount = 0;

  for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || row.length === 0) continue;

    const rawName = parseString(row[nameIdx]);
    if (!rawName) continue; // skip empty rows

    validRows++;

    const rawCode = codeIdx !== -1 ? parseString(row[codeIdx]) : '';
    const rawVariant = variantIdx !== -1 ? parseString(row[variantIdx]) : '';
    const rawVariantCode = variantCodeIdx !== -1 ? parseString(row[variantCodeIdx]) : '';
    const rawCategory = categoryIdx !== -1 ? parseString(row[categoryIdx]) || 'عمومی' : 'عمومی';
    const rawUnit = unitIdx !== -1 ? parseString(row[unitIdx]) || 'عدد' : 'عدد';
    const rawBuyPrice = buyPriceIdx !== -1 ? parseNumber(row[buyPriceIdx]) : 0;
    const rawSellPrice = sellPriceIdx !== -1 ? parseNumber(row[sellPriceIdx]) : 0;
    const rawStock = stockIdx !== -1 ? parseNumber(row[stockIdx]) : 0;
    const rawMinStock = minStockIdx !== -1 ? parseNumber(row[minStockIdx]) : 5;
    const rawDesc = descIdx !== -1 ? parseString(row[descIdx]) : '';

    // Grouping key by product name or base code
    const key = (rawCode ? `${rawCode}___` : '') + rawName.trim().toLowerCase();

    let entry = productMap.get(key);
    if (!entry) {
      const existingParsedProducts = Array.from(productMap.values()).map((v) => v.product);
      const autoCode = generateNextProductCode(existingParsedProducts, rawCategory);
      const newProd: Product = {
        id: `prod-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        name: rawName.trim(),
        code: rawCode || autoCode,
        category: rawCategory,
        unit: rawUnit,
        buyPrice: rawBuyPrice,
        sellPrice: rawSellPrice,
        stock: 0,
        minStockAlert: rawMinStock,
        description: rawDesc,
        hasVariants: false,
        variants: [],
        updatedAt: getCurrentJalaliDate(),
      };
      entry = { product: newProd, variants: [] };
      productMap.set(key, entry);
    }

    // Check if this row defines a variant (e.g. "طوسی", "قرمز")
    if (rawVariant) {
      totalVariantsCount++;
      const variantItem: ProductVariant = {
        id: `var-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        name: rawVariant.trim(),
        code: rawVariantCode || `${entry.product.code}-${entry.variants.length + 1}`,
        buyPrice: rawBuyPrice || entry.product.buyPrice,
        sellPrice: rawSellPrice || entry.product.sellPrice,
        stock: Math.max(0, rawStock),
        minStockAlert: rawMinStock,
      };
      entry.variants.push(variantItem);
      entry.product.hasVariants = true;
      entry.product.stock += Math.max(0, rawStock);
    } else {
      // Direct stock if no variant
      if (entry.variants.length === 0) {
        entry.product.stock = Math.max(0, rawStock);
      }
      if (rawBuyPrice && !entry.product.buyPrice) entry.product.buyPrice = rawBuyPrice;
      if (rawSellPrice && !entry.product.sellPrice) entry.product.sellPrice = rawSellPrice;
    }
  }

  const finalProducts: Product[] = [];
  productMap.forEach(({ product, variants }) => {
    if (variants.length > 0) {
      product.hasVariants = true;
      product.variants = variants;
      product.stock = variants.reduce((sum, v) => sum + v.stock, 0);
    }
    finalProducts.push(product);
  });

  return {
    products: finalProducts,
    totalRows: rawRows.length - 1,
    validRows,
    errors,
    totalVariantsCount,
  };
}

/**
 * PARSE CUSTOMERS EXCEL FILE
 */
export interface CustomerImportResult {
  customers: Customer[];
  totalRows: number;
  validRows: number;
  errors: string[];
}

export async function parseCustomersExcel(file: File): Promise<CustomerImportResult> {
  if (file.size > MAX_EXCEL_IMPORT_BYTES) {
    throw new Error('حجم فایل اکسل نباید بیشتر از ۱۰ مگابایت باشد.');
  }
  const data = await file.arrayBuffer();
  const workbook = XLSX.read(data, { type: 'array' });

  // Find sheet with data
  let worksheet: XLSX.WorkSheet | null = null;
  for (const name of workbook.SheetNames) {
    const ws = workbook.Sheets[name];
    if (ws && ws['!ref']) {
      const testRows: any[] = XLSX.utils.sheet_to_json(ws, { header: 1 });
      if (testRows && testRows.length >= 2) {
        worksheet = ws;
        break;
      }
    }
  }

  if (!worksheet) {
    const firstSheetName = workbook.SheetNames[0];
    worksheet = workbook.Sheets[firstSheetName];
  }

  if (!worksheet) {
    throw new Error('فایل اکسل انتخاب شده خالی است یا شیت معتبری ندارد.');
  }

  const rawRows: any[] = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
  if (rawRows.length > MAX_EXCEL_IMPORT_ROWS) {
    throw new Error('تعداد ردیف‌های فایل اکسل بیش از حد مجاز (۲۵٬۰۰۰ ردیف) است.');
  }
  if (rawRows.length < 2) {
    throw new Error('فایل اکسل باید حداقل دارای یک سطر عنوان و یک سطر داده باشد.');
  }

  // Detect header row by scanning first 10 rows for customer/name columns
  let headerRowIndex = 0;
  for (let i = 0; i < Math.min(rawRows.length, 10); i++) {
    const candidateRow = (rawRows[i] || []).map((h: any) => normalizeKey(String(h || '')));
    const hasCustomerCol = candidateRow.some((h: string) =>
      h.includes('مشتری') || h.includes('خریدار') || h.includes('طرفحساب') || h.includes('نام') || h.includes('customer') || h.includes('client')
    );
    if (hasCustomerCol) {
      headerRowIndex = i;
      break;
    }
  }

  const headerRow: string[] = (rawRows[headerRowIndex] || []).map((h: any) => String(h || '').trim());
  const normalizedHeaders = headerRow.map(normalizeKey);

  const findColIndex = (...candidates: string[]) => {
    for (const c of candidates) {
      const norm = normalizeKey(c);
      const idx = normalizedHeaders.findIndex((h) => h.includes(norm) || norm.includes(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  let nameIdx = findColIndex(
    'ناممشترییاشرکت',
    'ناممشتری',
    'نامشرکت',
    'خریدار',
    'نامطرفحساب',
    'طرفحساب',
    'نامشخص',
    'ناموخانوادگی',
    'نامخانوادگی',
    'نام',
    'عنوان',
    'شخص',
    'customer',
    'customername',
    'buyer',
    'client',
    'company',
    'name',
    'contact'
  );

  const phoneIdx = findColIndex(
    'شمارهتماس',
    'شمارههمراه',
    'تلفنهمراه',
    'شمارهتلفن',
    'موبایل',
    'تلفن',
    'همراه',
    'تماس',
    'شماره',
    'phone',
    'mobile',
    'tel',
    'cell'
  );

  const nationalIdIdx = findColIndex(
    'کدملییاشناسهاقتصادی',
    'شناسهملییاکدملی',
    'کدملی',
    'شناسهملی',
    'شناسهاقتصادی',
    'کداقتصادی',
    'کدشخص',
    'کدمشتری',
    'کدطرفحساب',
    'nationalid',
    'economiccode',
    'nationalcode',
    'id'
  );

  const addressIdx = findColIndex(
    'آدرس',
    'نشانی',
    'محل',
    'محلتحویل',
    'اقامتگاه',
    'محلکار',
    'آدرسشرکت',
    'آدرسمشتری',
    'address',
    'location'
  );

  const notesIdx = findColIndex(
    'یادداشت',
    'توضیحات',
    'شرح',
    'ملاحظات',
    'توضیح',
    'notes',
    'description',
    'memo',
    'comment'
  );

  // Fallback 1: check if any column header has "نام" or "خریدار" or "مشتری"
  if (nameIdx === -1) {
    nameIdx = normalizedHeaders.findIndex((h) => h.includes('نام') || h.includes('مشتری') || h.includes('طرف'));
  }

  // Fallback 2: if still not found, check if column 0 has data in subsequent rows
  if (nameIdx === -1 && rawRows.length > headerRowIndex + 1) {
    nameIdx = 0;
  }

  if (nameIdx === -1) {
    throw new Error('ستون «نام مشتری» در فایل اکسل یافت نشد. لطفاً از قالب استاندارد اکسل استفاده فرمایید.');
  }

  const customers: Customer[] = [];
  const errors: string[] = [];
  let validRows = 0;

  for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || row.length === 0) continue;

    const rawName = parseString(row[nameIdx]);
    if (!rawName) continue;

    validRows++;

    const rawPhone = phoneIdx !== -1 ? parsePhoneNumber(row[phoneIdx]) : '';
    const rawNationalId = nationalIdIdx !== -1 ? parseString(row[nationalIdIdx]) : '';
    const rawAddress = addressIdx !== -1 ? parseString(row[addressIdx]) : '';
    const rawNotes = notesIdx !== -1 ? parseString(row[notesIdx]) : '';

    customers.push({
      id: `cust-${Date.now()}-${Math.random().toString(36).substring(2, 6)}-${validRows}`,
      name: rawName.trim(),
      phone: rawPhone,
      nationalId: rawNationalId,
      address: rawAddress,
      notes: rawNotes,
      createdAt: getCurrentJalaliDate(),
    });
  }

  return {
    customers,
    totalRows: rawRows.length - 1,
    validRows,
    errors,
  };
}

/**
 * EXPORT SINGLE CUSTOMER FINANCIAL STATEMENT / LEDGER TO EXCEL
 */
export function exportCustomerStatementToExcel(
  customer: Customer,
  ledger: {
    entries: CustomerLedgerEntry[];
    totalDebit: number;
    totalCredit: number;
    netBalance: number;
    balanceStatus: 'debtor' | 'settled' | 'creditor';
  },
  settings: StoreSettings
): void {
  const wb = XLSX.utils.book_new();
  const currency = settings.currency || 'تومان';
  const today = getCurrentJalaliDate();

  // Sheet 1: Detailed Ledger Rows
  const ledgerRows = ledger.entries.map((entry, index) => {
    const statusText = entry.balanceStatus === 'debtor' 
      ? 'بدهکار' 
      : entry.balanceStatus === 'creditor' 
        ? 'بستانکار' 
        : 'تسویه کامل';

    return {
      'ردیف': index + 1,
      'تاریخ': entry.date,
      'نوع سند': entry.documentType === 'deposit' || entry.documentTypeLabel === 'واریزی / واریز به حساب (با ثبت توضیحات)' || entry.documentTypeLabel?.startsWith('واریزی /') ? 'واریز' : entry.documentTypeLabel,
      'شماره سند / پیگیری': entry.documentNumber,
      'روش پرداخت': entry.paymentMethod || '—',
      'شرح تراکنش و سند': entry.description,
      [`بدهکار (${currency})`]: entry.debit,
      [`بستانکار (${currency})`]: entry.credit,
      [`مانده حساب (${currency})`]: Math.abs(entry.balance),
      'وضعیت مانده': statusText,
      'توضیحات': entry.notes || '',
    };
  });

  // Summary Row at the bottom
  ledgerRows.push({
    'ردیف': 'جمع کل' as any,
    'تاریخ': '',
    'نوع سند': '',
    'شماره سند / پیگیری': '',
    'روش پرداخت': '',
    'شرح تراکنش و سند': 'مجموع گردش حساب',
    [`بدهکار (${currency})`]: ledger.totalDebit,
    [`بستانکار (${currency})`]: ledger.totalCredit,
    [`مانده حساب (${currency})`]: Math.abs(ledger.netBalance),
    'وضعیت مانده': ledger.balanceStatus === 'debtor' ? 'بدهکار نهایی' : ledger.balanceStatus === 'creditor' ? 'طلبکار نهایی' : 'تسویه کامل',
    'توضیحات': '',
  });

  const wsLedger = safeJsonToSheet(ledgerRows);
  wsLedger['!cols'] = [
    { wch: 8 },  // ردیف
    { wch: 14 }, // تاریخ
    { wch: 22 }, // نوع سند
    { wch: 20 }, // شماره سند
    { wch: 20 }, // روش پرداخت
    { wch: 45 }, // شرح
    { wch: 18 }, // بدهکار
    { wch: 18 }, // بستانکار
    { wch: 18 }, // مانده
    { wch: 16 }, // وضعیت
    { wch: 30 }, // توضیحات
  ];
  wsLedger['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, wsLedger, 'گردش_حساب_و_ریز_صورتحساب');

  // Sheet 2: Account Overview & Metadata
  const overviewRows = [
    { 'عنوان شاخص': 'نام فروشگاه / صادرکننده', 'مقدار / توضیحات': settings.storeName || 'فروشگاه' },
    { 'عنوان شاخص': 'تلفن تماس صادرکننده', 'مقدار / توضیحات': settings.phone || settings.mobile || '—' },
    { 'عنوان شاخص': 'تاریخ تهیه گزارش', 'مقدار / توضیحات': today },
    { 'عنوان شاخص': '----------------------------------', 'مقدار / توضیحات': '----------------------------------' },
    { 'عنوان شاخص': 'نام کامل مشتری / شرکت', 'مقدار / توضیحات': customer.name },
    { 'عنوان شاخص': 'شماره تماس مشتری', 'مقدار / توضیحات': customer.phone || 'ثبت نشده' },
    { 'عنوان شاخص': 'کد ملی یا شناسه اقتصادی', 'مقدار / توضیحات': customer.nationalId || 'ثبت نشده' },
    { 'عنوان شاخص': 'نشانی مشتری', 'مقدار / توضیحات': customer.address || 'ثبت نشده' },
    { 'عنوان شاخص': '----------------------------------', 'مقدار / توضیحات': '----------------------------------' },
    { 'عنوان شاخص': 'تعداد کل ردیف‌های گردش حساب', 'مقدار / توضیحات': ledger.entries.length },
    { 'عنوان شاخص': `مجموع کل بدهکاری‌ها (${currency})`, 'مقدار / توضیحات': ledger.totalDebit },
    { 'عنوان شاخص': `مجموع کل واریزی‌ها و پرداختی‌ها (${currency})`, 'مقدار / توضیحات': ledger.totalCredit },
    { 'عنوان شاخص': `مانده خالص حساب (${currency})`, 'مقدار / توضیحات': Math.abs(ledger.netBalance) },
    { 
      'عنوان شاخص': 'وضعیت کلی حساب مشتری', 
      'مقدار / توضیحات': ledger.balanceStatus === 'debtor' 
        ? `بدهکار به مبلغ ${ledger.netBalance.toLocaleString('fa-IR')} ${currency}` 
        : ledger.balanceStatus === 'creditor' 
          ? `بستانکار (طلبکار) به مبلغ ${Math.abs(ledger.netBalance).toLocaleString('fa-IR')} ${currency}` 
          : 'تسویه کامل (بی‌حساب)' 
    },
  ];

  const wsOverview = safeJsonToSheet(overviewRows);
  wsOverview['!cols'] = [{ wch: 35 }, { wch: 45 }];
  wsOverview['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, wsOverview, 'خلاصه_مشخصات_و_مانده');

  const safeName = customer.name.replace(/[\/\\?%*:|"<>]/g, '_').trim();
  const filename = `صورتحساب_${safeName}_${today.replace(/\//g, '-')}.xlsx`;
  XLSX.writeFile(wb, filename);
}

/**
 * EXPORT MASTER STATEMENT REPORT OF ALL CUSTOMERS TO EXCEL
 */
export function exportAllCustomerStatementsToExcel(
  customers: Customer[],
  invoices: Invoice[],
  transactions: CustomerTransaction[],
  settings: StoreSettings
): void {
  const wb = XLSX.utils.book_new();
  const currency = settings.currency || 'تومان';
  const today = getCurrentJalaliDate();

  let totalAllDebits = 0;
  let totalAllCredits = 0;
  let totalAllNetDebt = 0;
  let debtorCount = 0;
  let settledCount = 0;
  let creditorCount = 0;

  const rows = customers.map((c, index) => {
    const ledger = StorageService.buildCustomerLedger(c, invoices, transactions);
    totalAllDebits += ledger.totalDebit;
    totalAllCredits += ledger.totalCredit;

    if (ledger.netBalance > 0) {
      totalAllNetDebt += ledger.netBalance;
      debtorCount++;
    } else if (ledger.netBalance === 0) {
      settledCount++;
    } else {
      creditorCount++;
    }

    const statusText = ledger.balanceStatus === 'debtor' 
      ? 'بدهکار' 
      : ledger.balanceStatus === 'creditor' 
        ? 'بستانکار' 
        : 'بی‌حساب (تسویه)';

    // Find last activity date
    const lastEntry = ledger.entries.length > 0 ? ledger.entries[ledger.entries.length - 1] : null;

    return {
      'ردیف': index + 1,
      'نام طرف‌حساب / شرکت': c.name,
      'شماره تماس': c.phone || '—',
      'کد ملی / شناسه اقتصادی': c.nationalId || '—',
      'نشانی': c.address || '—',
      'تعداد گردش‌ها': ledger.entries.length,
      [`جمع بدهکار (${currency})`]: ledger.totalDebit,
      [`جمع بستانکار (${currency})`]: ledger.totalCredit,
      [`مانده حساب (${currency})`]: Math.abs(ledger.netBalance),
      'وضعیت مالی': statusText,
      'تاریخ آخرین فعالیت': lastEntry ? lastEntry.date : c.createdAt || '—',
    };
  });

  // Summary row at the bottom
  rows.push({
    'ردیف': 'جمع کل' as any,
    'نام طرف‌حساب / شرکت': `تعداد: ${customers.length} مشتری`,
    'شماره تماس': '',
    'کد ملی / شناسه اقتصادی': '',
    'نشانی': '',
    'تعداد گردش‌ها': 0,
    [`جمع بدهکار (${currency})`]: totalAllDebits,
    [`جمع بستانکار (${currency})`]: totalAllCredits,
    [`مانده حساب (${currency})`]: totalAllNetDebt,
    'وضعیت مالی': `بدهکاران: ${debtorCount} | بی‌حساب: ${settledCount} | بستانکاران: ${creditorCount}`,
    'تاریخ آخرین فعالیت': '',
  });

  const ws = safeJsonToSheet(rows);
  ws['!cols'] = [
    { wch: 8 },  // ردیف
    { wch: 28 }, // نام مشتری
    { wch: 16 }, // شماره تماس
    { wch: 20 }, // کد ملی
    { wch: 35 }, // نشانی
    { wch: 14 }, // تعداد
    { wch: 20 }, // بدهکار
    { wch: 20 }, // بستانکار
    { wch: 20 }, // مانده
    { wch: 24 }, // وضعیت
    { wch: 18 }, // آخرین فعالیت
  ];
  ws['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, ws, 'گزارش_جامع_صورتحساب_مشتریان');

  const filename = `گزارش_صورتحساب_مشتریان_${today.replace(/\//g, '-')}.xlsx`;
  XLSX.writeFile(wb, filename);
}

/**
 * EXPORT DIRECT TRANSFERS (امانی و تعمیرات) TO EXCEL
 */
export function exportDirectTransfersToExcel(transfers: DirectTransfer[], currency = 'تومان'): void {
  const today = getCurrentJalaliDate();
  const wb = XLSX.utils.book_new();

  const getTypeLabel = (type: string) => {
    switch (type) {
      case 'repair': return 'تعمیرات و سرویس';
      case 'temporary_loan': return 'امانی و تست';
      case 'internal_use': return 'مصرف داخلی / کارگاه';
      case 'sample': return 'نمونه کالا';
      default: return 'خروج مستقیم';
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'dispatched': return 'بیرون از انبار (در جریان)';
      case 'partially_returned': return 'بخشی بازگشته';
      case 'returned': return 'کامل بازگشته به انبار';
      case 'completed_no_return': return 'مختومه (بدون بازگشت)';
      default: return status;
    }
  };

  // Sheet 1: خلاصه برگه‌های خروج و ورود (امانی و تعمیرات)
  const summaryRows = transfers.map((t, idx) => {
    const totalOut = t.items.reduce((s, i) => s + (i.quantity || 0), 0);
    const totalIn = t.items.reduce((s, i) => s + (i.returnedQuantity || 0), 0);
    const totalRemaining = Math.max(0, totalOut - totalIn);
    const latestReturn = t.returnRecords && t.returnRecords.length > 0
      ? t.returnRecords[t.returnRecords.length - 1]
      : null;
    const totalRepairCost = (t.returnRecords || []).reduce((s, r) => s + (r.repairCost || 0), 0);

    return {
      'ردیف': idx + 1,
      'شماره حواله': t.transferNumber,
      'عنوان / موضوع': t.title,
      'نوع خروج': getTypeLabel(t.type),
      'وضعیت': getStatusLabel(t.status),
      'تاریخ و ساعت خروج': t.dispatchedAt,
      'موعد بازگشت': t.expectedReturnDate || '—',
      'تحویل‌گیرنده / تعمیرگاه': t.receiverName,
      'شماره تماس': t.receiverPhone || '—',
      'خودرو و پلاک خروج': t.dispatchVehicleInfo || '—',
      'مقصد': t.destination || '—',
      'انباردار صادرکننده': t.dispatchedBy,
      'تعداد کل اقلام خروجی': totalOut,
      'تعداد بازگشته': totalIn,
      'مانده بیرون انبار': totalRemaining,
      [`برآورد هزینه / ودیعه (${currency})`]: t.estimatedCost || 0,
      [`مجموع هزینه تعمیرات (${currency})`]: totalRepairCost,
      'آخرین تاریخ بازگشت': latestReturn ? latestReturn.returnedAt : '—',
      'آورنده بازگشت': latestReturn ? latestReturn.returnerName : '—',
      'خودرو بازگشت': latestReturn?.returnVehicleInfo || '—',
      'توضیحات': t.dispatchNotes || '—',
    };
  });

  const wsSummary = safeJsonToSheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 7 }, { wch: 15 }, { wch: 30 }, { wch: 18 }, { wch: 22 },
    { wch: 20 }, { wch: 14 }, { wch: 24 }, { wch: 15 }, { wch: 28 },
    { wch: 24 }, { wch: 18 }, { wch: 16 }, { wch: 14 }, { wch: 16 },
    { wch: 22 }, { wch: 22 }, { wch: 20 }, { wch: 20 }, { wch: 25 }, { wch: 30 },
  ];
  wsSummary['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'لیست_امانی_و_تعمیرات');

  // Sheet 2: ریز اقلام و دستگاه‌ها
  const itemRows: any[] = [];
  let rowNum = 1;
  transfers.forEach((t) => {
    t.items.forEach((item) => {
      const rem = Math.max(0, item.quantity - (item.returnedQuantity || 0));
      itemRows.push({
        'ردیف': rowNum++,
        'شماره حواله': t.transferNumber,
        'عنوان حواله': t.title,
        'نوع': getTypeLabel(t.type),
        'وضعیت حواله': getStatusLabel(t.status),
        'نام کالا / دستگاه': item.productName,
        'نوع قلم': item.isCustomAsset ? 'تجهیز کارگاهی / خارج از لیست فروش' : 'کالای انبار',
        'کد کالا': item.productCode || '—',
        'مدل / تنوع': item.variantName || '—',
        'شماره سریال / پلاک فنی': item.serialNumber || '—',
        'تعداد خروج': item.quantity,
        'تعداد بازگشته': item.returnedQuantity || 0,
        'مانده بیرون انبار': rem,
        'واحد': item.unit,
        'گیرنده': t.receiverName,
        'تاریخ خروج': t.dispatchedAt,
        'موعد بازگشت': t.expectedReturnDate || '—',
        'شرح عیب / توضیحات ردیف': item.notes || '—',
      });
    });
  });

  const wsItems = safeJsonToSheet(itemRows);
  wsItems['!cols'] = [
    { wch: 7 }, { wch: 15 }, { wch: 28 }, { wch: 18 }, { wch: 20 },
    { wch: 28 }, { wch: 24 }, { wch: 14 }, { wch: 16 }, { wch: 20 },
    { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 22 },
    { wch: 18 }, { wch: 14 }, { wch: 30 },
  ];
  wsItems['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, wsItems, 'ریز_اقلام_امانی_تعمیرات');

  XLSX.writeFile(wb, `گزارش_امانی_و_تعمیرات_${today.replace(/\//g, '-')}.xlsx`);
}

