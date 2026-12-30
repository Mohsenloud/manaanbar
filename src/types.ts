export interface ProductPriceHistoryEntry {
  id: string;
  date: string; // تاریخ شمسی تغییر یا خرید (مثلاً ۱۴۰۳/۰۶/۲۴)
  buyPrice: number; // قیمت خرید ثبت شده
  sellPrice?: number; // قیمت فروش عادی در آن زمان
  wholesalePrice?: number; // قیمت فروش همکار/عمده در آن زمان
  supplierName?: string; // نام تامین‌کننده (در صورت ثبت از طریق فاکتور خرید/ورود کالا)
  invoiceNumber?: string; // شماره فاکتور خرید یا سند ورود
  note?: string; // توضیح تغییر قیمت
}

export interface ProductVariant {
  id: string;
  name: string; // نام یا ویژگی تنوع (مانند: طوسی، قرمز، سایز، بسته‌بندی، مدل و...)
  code?: string; // کد اختصاصی این تنوع
  barcode?: string; // بارکد اختصاصی این تنوع (تعیین‌شده توسط سیستم)
  sku?: string;
  buyPrice?: number; // قیمت خرید اختصاصی تنوع (در صورت تفاوت با کالای پایه)
  sellPrice?: number; // قیمت فروش اختصاصی تنوع (در صورت تفاوت با کالای پایه)
  wholesalePrice?: number; // قیمت فروش همکار / عمده اختصاصی تنوع
  stock: number; // موجودی این تنوع در انبار
  minStockAlert?: number; // حداقل موجودی برای هشدار
}

export interface Product {
  id: string;
  code: string; // کد کالا یا بارکد
  name: string; // نام کالا
  category: string; // دسته‌بندی
  unit: string; // واحد سنجش (عدد، بسته، کیلوگرم، متر، کیسه و...)
  buyPrice: number; // قیمت خرید (به تومان یا ریال)
  sellPrice: number; // قیمت فروش عادی (به تومان یا ریال)
  wholesalePrice?: number; // قیمت فروش همکار / عمده (به تومان یا ریال)
  stock: number; // موجودی فعلی در انبار (مجموع تنوع‌ها در صورت داشتن تنوع)
  minStockAlert: number; // حداقل موجودی برای هشدار
  description?: string;
  createdAt?: string;
  updatedAt: string;
  barcode?: string;
  // پشتیبانی از تنوع کالا (رنگ، سایز، مدل و...)
  hasVariants?: boolean;
  variants?: ProductVariant[];
  purchasePrice?: number; // آلیاس buyPrice برای سازگاری
  priceHistory?: ProductPriceHistoryEntry[]; // تاریخچه تغییرات قیمت خرید در طول زمان
}

export interface CustomerFollowUpNote {
  id: string;
  date: string; // تاریخ ثبت یادداشت مذاکره (شمسی)
  note: string; // متن یادداشت مذاکره یا پیگیری
  nextFollowUpDate?: string; // تاریخ یادآوری تماس بعدی (شمسی)
  isCompleted?: boolean; // آیا تماس پیگیری انجام شده است؟
  telegramReminderSentAt?: string; // زمان ارسال پیام یادآور این مذاکره به تلگرام
  createdBy?: string; // نام کاربر ثبت‌کننده
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  nationalId?: string; // کد ملی یا شناسه اقتصادی
  address?: string;
  notes?: string;
  gender?: 'male' | 'female' | 'company' | 'other'; // جنسیت یا نوع طرف‌حساب
  titlePrefix?: string; // عنوان یا پیشوند: آقای، خانم، شرکت
  telegramChatId?: string; // شناسه یا چت‌آیدی تلگرام مشتری (اختیاری جهت ارسال مستقیم فاکتور به مشتری)
  customerType?: 'regular' | 'colleague'; // نوع مشتری: عادی ('regular') یا همکار/عمده ('colleague')
  nextFollowUpDate?: string; // تاریخ یادآوری تماس بعدی (شمسی)
  lastTelegramReminderForDate?: string; // آخرین تاریخ یادآوری که پیام تلگرام آن ارسال شده است
  followUps?: CustomerFollowUpNote[]; // سوابق مذاکرات و یادآوری‌های تماس
  shareLink?: InvoiceShareLink; // پیوند عمومی نسخه تحت وب پورتال و صورتحساب مشتری
  createdAt: string;
}

// ----------------------------------------------------
// صورتحساب و تراکنش‌های مالی طرف‌حساب (Customer Transactions & Ledger)
// ----------------------------------------------------
export type CustomerTransactionType = 'debt' | 'deposit'; // بدهی یا واریزی
export type CustomerPaymentMethod = 'cash' | 'transfer' | 'pos' | 'cheque' | 'card' | 'credit' | 'other';

export interface CustomerTransaction {
  id: string;
  customerId: string;
  customerName: string;
  type: CustomerTransactionType; // 'debt' = بدهی جدید یا مانده قبلی (بدهکار), 'deposit' = واریز، پرداختی یا چک وصولی (بستانکار)
  amount: number; // مبلغ به واحد پول فعال (تومان یا ریال)
  date: string; // تاریخ شمسی (مثلاً ۱۴۰۳/۰۶/۲۴)
  title: string; // عنوان سند (مثلاً: واریز به حساب، کارت به کارت، مانده طلب سال قبل، چک دریافتی، تسویه فاکتور...)
  paymentMethod?: CustomerPaymentMethod; // روش پرداخت
  trackingNumber?: string; // شماره پیگیری / شماره ارجاع / فیش بانکی / شماره چک
  bankName?: string; // نام بانک یا شماره حساب مقصد
  chequeDueDate?: string; // تاریخ سررسید چک (در صورت دریافت چک)
  invoiceId?: string; // شناسه فاکتور فروش در صورت ارتباط مستقیم با فاکتور
  invoiceNumber?: string; // شماره فاکتور فروش مرتبط
  notes?: string; // توضیحات و بابت سند
  recordedBy?: string; // نام کاربر یا صندوق‌دار ثبت‌کننده
  chequeReminderSentAt?: string; // زمان ارسال یادآوری سررسید چک به تلگرام
  chequeReminderSentForDate?: string; // تاریخ سررسید چکی که یادآوری آن ارسال شده
  createdAt: string; // زمان ثبت سیستمی
  updatedAt?: string;
}

export interface CustomerLedgerEntry {
  id: string;
  date: string;
  documentNumber: string;
  documentType: 'invoice' | 'deposit' | 'debt' | 'invoice_payment' | 'purchase_invoice' | 'purchase_payment';
  documentTypeLabel: string;
  description: string;
  debit: number; // بدهکار (مبلغ افزایش بدهی مشتری: فاکتور فروش، ثبت بدهی، یا پرداخت به تامین‌کننده)
  credit: number; // بستانکار (مبلغ پرداخت یا واریز مشتری، یا فاکتور خرید کالا از تامین‌کننده)
  balance: number; // مانده حساب پس از این ردیف (مثبت: بدهکار به ما، صفر: تسویه، منفی: بستانکار/طلبکار از ما)
  balanceStatus: 'debtor' | 'settled' | 'creditor';
  paymentMethod?: string;
  trackingNumber?: string;
  notes?: string;
  rawTransaction?: CustomerTransaction;
  rawInvoice?: Invoice;
  rawPaymentRecordId?: string;
  rawPurchaseInvoice?: PurchaseInvoice;
  supplierNames?: string[]; // نام تامین‌کنندگان یا فروشندگان کالاهای ورودی این فاکتور
}

export interface InvoiceItem {
  id: string;
  productId: string;
  productName: string;
  name?: string; // آلیاس productName
  productCode: string;
  code?: string; // آلیاس productCode
  barcode?: string; // بارکد محصول یا خدمت
  unit: string;
  quantity: number;
  unitPrice: number;
  price?: number; // آلیاس unitPrice
  buyPrice: number; // قیمت خرید در لحظه فروش برای محاسبه سود
  discount: number; // مبلغ تخفیف برای این ردیف
  total: number; // (quantity * unitPrice) - discount
  // پشتیبانی از تنوع کالا در فاکتور
  variantId?: string;
  variantName?: string; // مثلاً: طوسی یا قرمز
  // توضیحات اختصاصی ردیف کالا یا خدمت (جهت نمایش در چاپ و PDF)
  description?: string;
  notes?: string; // آلیاس description
  // نشانگر نوع آیتم (کالا یا خدمات)
  isService?: boolean;
  itemType?: 'product' | 'service';
}

export type PaymentStatus = 'paid' | 'unpaid' | 'partial';
export type PaymentMethod = 'cheque' | 'cash' | 'transfer' | 'pos' | 'credit';

export interface InvoicePaymentRecord {
  id: string;
  amount: number;
  date: string; // تاریخ شمسی ثبت دریافت
  paymentMethod?: PaymentMethod;
  chequeNumber?: string;
  chequeDueDate?: string;
  chequeName?: string;
  trackingNumber?: string;
  notes?: string;
  recordedBy?: string;
  createdAt: string; // زمان دقیق ثبت (ISO)
}

export interface InvoiceShareLink {
  token: string; // شناسه رمزنگاری شده و یکتای عمومی لینک (مثلا inv_a7f9b2c3...)
  enabled: boolean; // آیا لینک فعال است؟ (در صورت خاموش بودن، صفحه غیرفعال نمایش داده می‌شود)
  createdAt: string; // تاریخ و زمان ایجاد به فرمت استاندارد یا شمسی
  expiresAt?: string | null; // زمان پایان مهلت اعتبار (null = نامحدود)
  isOneTime?: boolean; // آیا لینک یکبارمصرف است؟ (پس از اولین مشاهده باطل می‌شود)
  maxViews?: number; // سقف تعداد مجاز بازدید (پیش‌فرض ۱ برای یکبارمصرف یا نامحدود)
  viewCount: number; // تعداد دفعات مشاهده شده توسط مشتری
  lastViewedAt?: string; // تاریخ و ساعت آخرین بازدید توسط مشتری
  pinRequired?: boolean; // آیا برای باز شدن نیاز به وارد کردن پین کد دارد؟
  pinCode?: string; // پین کد امنیتی (مثلاً ۴ رقم آخر موبایل مشتری یا رمز دلخواه)
  allowPdfDownload?: boolean; // آیا به مشتری اجازه دانلود مستقیم فایل PDF و چاپ داده شود؟
  includeCustomerStatement?: boolean; // آیا صورتحساب کامل مشتری (گردش حساب و مانده) در نسخه وب گنجانده شود؟ (پیش‌فرض: true)
}

export interface PublicCustomerRemittanceItem {
  productName: string;
  quantity: number;
  unit: string;
}

export interface PublicCustomerRemittance {
  id: string;
  remittanceNumber: string;
  sourceType: 'invoice_exit_slip' | 'direct_transfer';
  invoiceNumber?: string;
  invoiceId?: string;
  date: string;
  receiverName?: string;
  receiverPhone?: string;
  vehicleInfo?: string;
  deliveredBy?: string;
  deliveryNotes?: string;
  status: 'dispatched' | 'delivered' | 'returned';
  statusTitle: string;
  items: PublicCustomerRemittanceItem[];
}

export interface PublicCustomerDeposit {
  id: string;
  type: 'deposit' | 'debt';
  amount: number;
  date: string;
  title: string;
  paymentMethod?: string;
  trackingNumber?: string;
  bankName?: string;
  chequeDueDate?: string;
  invoiceNumber?: string;
  notes?: string;
}

export interface PublicCustomerLedgerEntry {
  id: string;
  date: string;
  documentNumber: string;
  documentType: 'invoice' | 'deposit' | 'debt' | 'invoice_payment' | 'purchase_invoice' | 'purchase_payment';
  documentTypeLabel: string;
  description: string;
  debit: number; // بدهکار
  credit: number; // بستانکار
  balance: number; // مانده پس از ردیف
  balanceStatus: 'debtor' | 'settled' | 'creditor';
  paymentMethod?: string;
  paymentMethodKey?: string;
  trackingNumber?: string;
  bankName?: string;
  chequeDueDate?: string;
  notes?: string;
  invoiceId?: string;
  itemsSummary?: string;
  hasService?: boolean;
  isOnlyService?: boolean;
}

export interface PublicCustomerLedger {
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  customerNationalId?: string;
  totalInvoicesCount: number;
  unpaidInvoicesCount?: number;
  totalPurchases: number;
  totalDebit?: number;
  totalPaid: number;
  totalCredit?: number;
  balance: number;
  balanceStatus: 'debtor' | 'settled' | 'creditor';
  entries?: PublicCustomerLedgerEntry[];
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  type: 'standard' | 'official' | 'thermal' | 'simple'; // استاندارد، رسمی، فیش پرینتر، ساده و خوانا
  customerId: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  customerNationalId?: string;
  customerGender?: 'male' | 'female' | 'company' | 'other';
  customerTitlePrefix?: string;
  date: string; // تاریخ شمسی
  dueDate?: string; // سررسید برای نسیه
  items: InvoiceItem[];
  subtotal: number; // جمع اقلام قبل از تخفیف
  totalDiscount: number; // تخفیف کل فاکتور
  taxRate: number; // درصد مالیات (مثلا 10)
  taxAmount: number; // مبلغ مالیات
  finalTotal: number; // مبلغ قابل پرداخت نهایی
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  paidAmount: number;
  // مشخصات ثبت چک (شماره چک، تاریخ سررسید و نام چک/صاحب حساب یا بانک)
  chequeNumber?: string;
  chequeDueDate?: string;
  chequeName?: string;
  // مشخصات ثبت واریز به حساب (توضیحات واریز، شماره پیگیری/ارجاع، نام بانک و ...)
  transferDescription?: string;
  notes?: string;
  isProforma?: boolean; // آیا پیش‌فاکتور است؟
  convertedAt?: string; // تاریخ تبدیل به فاکتور اصلی فروش
  convertedFromProforma?: string; // شماره پیش‌فاکتور اولیه قبل از تبدیل به فاکتور رسمی
  proformaReminderSentAt?: string; // تاریخ و زمان ارسال آخرین پیام هشدار پیگیری ۷ روزه به تلگرام
  chequeReminderSentAt?: string; // زمان ارسال یادآوری سررسید چک به تلگرام
  chequeReminderSentForDate?: string; // تاریخ سررسید چکی که یادآوری آن ارسال شده
  telegramChatId?: string; // شناسه یا چت‌آیدی اختصاصی تلگرام مقصد برای ارسال مستقیم PDF این فاکتور
  shareLink?: InvoiceShareLink; // تنظیمات و شناسه لینک اشتراک آنلاین نسخه تحت وب فاکتور برای مشتری
  // مشخصات فروشنده رسمی در زمان صدور فاکتور (جهت استعلام و سابقه فاکتورهای رسمی دارایی)
  sellerName?: string;
  sellerEconomicCode?: string;
  sellerRegistrationNumber?: string;
  sellerNationalCode?: string;
  sellerPhone?: string;
  sellerAddress?: string;
  sellerPostalCode?: string;
  createdAt: string;
  updatedAt?: string; // تاریخ آخرین ویرایش فاکتور
  paidDate?: string; // تاریخ آخرین پرداخت/تسویه فاکتور
  paymentHistory?: InvoicePaymentRecord[]; // سوابق جداگانه هر بار ثبت دریافت/پرداخت فاکتور
  createdById?: string; // شناسه کاربر ایجادکننده فاکتور یا پیش‌فاکتور
  createdByName?: string; // نام و نام‌خانوادگی کاربر ایجادکننده فاکتور یا پیش‌فاکتور
  createdByRole?: string; // نقش یا عنوان سمت کاربر ایجادکننده
  createdByPhone?: string; // شماره تماس کاربر ایجادکننده
  createdByUsername?: string; // نام کاربری ایجادکننده
  updatedById?: string; // شناسه آخرین کاربری که فاکتور را ویرایش کرده است
  updatedByName?: string; // نام آخرین کاربری که فاکتور را ویرایش کرده است
  convertedById?: string; // شناسه کاربری که پیش‌فاکتور را به فاکتور تبدیل کرده است
  convertedByName?: string; // نام کاربری که پیش‌فاکتور را به فاکتور تبدیل کرده است
  exitSlip?: ExitSlipData; // اطلاعات حواله خروج انبار مرتبط با فاکتور
}

export type StockMovementType = 'sale' | 'purchase' | 'adjustment' | 'return' | 'direct_out' | 'direct_in';

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  variantId?: string;
  variantName?: string;
  type: StockMovementType;
  quantity: number; // مثبت برای ورود، منفی برای خروج
  remainingStock: number;
  invoiceId?: string;
  invoiceNumber?: string;
  date: string;
  note: string;
}

export interface WarehouseInfo {
  id: string;
  name: string;
  code?: string;
  address?: string;
  phone?: string;
  managerName?: string;
  isDefault?: boolean;
}

export interface StoreSettings {
  // مشخصات برنامه و هویت برند
  appName?: string; // نام برنامه یا عنوان اصلی در سربرگ
  showStoreEditionBadge?: boolean; // نمایش یا عدم نمایش عبارت «نسخه فروشگاهی»
  storeName: string;
  tagline: string;
  logo?: string; // لوگو یا تصویر سربرگ
  sellerName: string;
  phone: string;
  mobile: string;
  economicCode: string;
  nationalCode: string;
  registrationNumber?: string; // شماره ثبت رسمی شرکت یا پروانه کسب
  address: string;
  postalCode: string;
  invoiceFooterText: string;
  currency: 'تومان' | 'ریال';
  updatedAt?: string; // تاریخ و زمان آخرین تغییر تنظیمات

  // کنترل اجزا و ماژول‌های اصلی برنامه
  enableInventory: boolean; // ماژول انبارداری و کاردکس
  enableCustomers: boolean; // ماژول مدیریت مشتریان
  enableReports: boolean; // ماژول گزارشات و سود و زیان
  enablePurchases?: boolean; // ماژول خرید کالا و فاکتورهای خرید
  enablePayments?: boolean; // ماژول دریافت و پرداخت‌ها
  enableProforma?: boolean; // ماژول صدور پیش‌فاکتورها
  enableDirectTransfers?: boolean; // ماژول حواله‌های امانی و تعمیرات
  enableUserMessaging?: boolean; // ماژول پیام‌رسان داخلی و اعلانات ورود کاربران
  allowAllUsersToSendMessages?: boolean; // اجازه ارسال پیام برای همه کاربران (خاموش = فقط مدیر/سرپرست)
  showLowStockAlerts: boolean; // نمایش هشدارهای کمبود موجودی در بالای صفحه
  showHeaderClock: boolean; // نمایش ساعت و تقویم در سربرگ

  // کنترل اجزا و رفتار فاکتورساز
  autoDeductStock: boolean; // کسر خودکار از انبار هنگام صدور فاکتور
  allowNegativeStock: boolean; // امکان فروش کالا حتی در صورت کمبود یا عدم موجودی
  enableItemDiscount: boolean; // فیلد تخفیف برای هر ردیف کالا
  enableInvoiceDiscount: boolean; // فیلد تخفیف کلی فاکتور
  taxEnabled: boolean; // فعال بودن مالیات بر ارزش افزوده
  taxPercent: number; // درصد مالیات عمومی
  officialTaxPercent?: number; // درصد مالیات بر ارزش افزوده فاکتورهای رسمی (تعیین شده توسط مدیر)
  autoApplyOfficialTax?: boolean; // اعمال خودکار درصد مالیات ارزش افزوده به محض انتخاب تم فاکتور رسمی
  enableDueDate: boolean; // فیلد تاریخ سررسید/چک در فاکتور
  enableInvoiceNotes: boolean; // فیلد یادداشت‌ها و شروط فاکتور
  autoPrintAfterSave: boolean; // باز شدن خودکار پنجره چاپ بلافاصله بعد از ثبت فاکتور

  // قالب‌های مجاز چاپ و صدور فاکتور
  enableStandardTemplate: boolean; // قالب استاندارد A4/A5
  enableOfficialTemplate: boolean; // قالب رسمی دارایی
  enableThermalTemplate: boolean; // قالب فیش پرینتر حرارتی ۸۰ میلی‌متری
  enableSimpleTemplate?: boolean; // قالب ساده با جدول مقادیر و چیدمان منظم خوانا
  defaultTemplate: 'standard' | 'official' | 'thermal' | 'simple'; // قالب پیش‌فرض
  enableSimpleExitSlipTemplate?: boolean; // فعال‌بودن قالب ساده و خوانا برای حواله خروج
  defaultExitSlipTemplate?: 'standard' | 'simple'; // قالب پیش‌فرض حواله خروج انبار

  // روش‌های مجاز دریافت وجه
  enableChequePayment?: boolean; // چک (با ثبت شماره چک، تاریخ سررسید و نام چک)
  enableCashPayment: boolean; // نقدی
  enableTransferPayment: boolean; // واریز به حساب (با ثبت توضیحات و شماره پیگیری)
  enablePosPayment?: boolean; // دستگاه کارتخوان
  enableCreditPayment?: boolean; // نسیه / حسابی

  // شبکه اجتماعی و پیام‌رسان‌ها جهت ارسال حواله‌ها و فاکتورها (تعیین شده توسط مدیر)
  socialShareUrl?: string; // آدرس یا لینک اختصاصی تعیین شده توسط مدیر (کانال، گروه، چت یا وب‌سایت)
  socialChannelTitle?: string; // عنوان شبکه اجتماعی یا کانال (مثلاً: کانال تلگرام انبار مرکزی)
  telegramUsername?: string; // آیدی یا لینک تلگرام
  whatsappNumber?: string; // شماره یا لینک واتساپ اختصاصی
  eitaaChannel?: string; // شناسه یا کانال ایتا
  baleChannel?: string; // شناسه یا کانال بله
  warehouses?: WarehouseInfo[]; // مشخصات انبارها
  defaultWarehouseId?: string; // شناسه انبار پیش‌فرض

  // تنظیمات و مشخصات انبار مبدأ (جهت ثبت در حواله خروج، بارگیری و تحویل فیزیکی)
  originWarehouseName?: string; // نام انبار مبدأ
  originWarehouseCode?: string; // کد یا شناسه انبار مبدأ
  originWarehouseAddress?: string; // نشانی و آدرس دقیق انبار مبدأ
  originWarehousePhone?: string; // شماره تلفن / داخلی انبار مبدأ
  originWarehouseManager?: string; // نام مدیر، سرپرست یا انباردار انبار مبدأ

  // کیفیت و وضوح فایل‌های خروجی PDF (فاکتور و حواله خروج انبار)
  pdfInvoiceQuality?: 'economy' | 'standard' | 'high' | 'ultra'; // کیفیت فایل PDF فاکتور
  pdfExitSlipQuality?: 'economy' | 'standard' | 'high' | 'ultra'; // کیفیت فایل PDF حواله خروج انبار
  pdfSyncQuality?: boolean; // اعمال کیفیت یکسان برای هر دو بخش
  pdfCustomScale?: number; // مقیاس رندر سفارشی (اختیاری)
  pdfCustomCompression?: number; // کیفیت فشرده‌سازی تصویر سفارشی (اختیاری)

  // تنظیمات ربات تلگرام جهت ارسال مستقیم فایل PDF فاکتورها و حواله‌های خروج
  telegramBotEnabled?: boolean; // فعال بودن قابلیت ارسال مستقیم به تلگرام
  telegramBotToken?: string; // توکن ربات تلگرام (از @BotFather)
  telegramBotTokenConfigured?: boolean; // نشانگر غیرافشایی آماده بودن توکن ربات در سرور برای کاربران غیرمدیر
  telegramChatId?: string; // چت‌آیدی، شناسه گروه یا کانال پیش‌فرض تلگرام
  telegramApiUrl?: string; // آدرس سرور تلگرام یا ریورس پروکسی (پیش‌فرض: https://api.telegram.org)
  telegramProxyUrl?: string; // آدرس پروکسی محلی HTTP یا SOCKS5 (مثلاً: http://127.0.0.1:7890)
  telegramSendMode?: 'text_only' | 'pdf_with_caption' | 'both'; // حالت ارسال: فقط متن | PDF به همراه متن | هر دو
  telegramAutoSendInvoice?: boolean; // ارسال خودکار فاکتور فروش پس از ثبت و تایید قطعی
  telegramAutoSendProforma?: boolean; // ارسال خودکار پیش‌فاکتور به محض صدور
  telegramAutoSendPurchaseInvoice?: boolean; // ارسال خودکار فاکتور خرید کالا به محض ثبت
  telegramAutoSendCustomerPayment?: boolean; // ارسال خودکار دریافت وجه / واریزی مشتری
  telegramAutoSendSupplierPayment?: boolean; // ارسال خودکار پرداخت وجه به تامین‌کننده
  telegramAutoSendOnlyConfirmed?: boolean; // ارسال خودکار فاکتور فقط پس از تایید نهایی (عدم ارسال پیش‌فاکتور بدون تایید)
  telegramAutoSendOnProformaConvert?: boolean; // ارسال خودکار به محض تایید و تبدیل پیش‌فاکتور به فاکتور قطعی
  telegramAutoSendProformaReminder?: boolean; // ارسال خودکار پیام هشدار پیگیری پیش‌فاکتور بعد از گذشت ۷ روز جهت تبدیل به فاکتور
  telegramAutoSendChequeReminder?: boolean; // ارسال خودکار پیام یادآوری تلگرام یک هفته قبل از سررسید چک‌های دریافتی و پرداختی
  telegramAutoSendExitSlip?: boolean; // ارسال خودکار حواله خروج
  telegramAutoSendExitSlipIssue?: boolean; // ارسال خودکار به محض صدور حواله خروج
  telegramAutoSendExitSlipConfirm?: boolean; // ارسال خودکار پس از تایید تحویل و خروج بار
  telegramAutoSendInboundReceipt?: boolean; // ارسال خودکار حواله ورود انبار
  telegramAutoSendInboundReceiptIssue?: boolean; // ارسال خودکار به محض ثبت فاکتور خرید و صدور حواله ورود
  telegramAutoSendInboundReceiptConfirm?: boolean; // ارسال خودکار پس از تایید و شمارش انباردار
  telegramAutoSendCustomerDirect?: boolean; // اولویت ارسال به تلگرام اختصاصی مشتری در صورت ثبت چت‌آیدی مشتری
  // تنظیمات سایز و جهت کاغذ در ارسال خودکار به تلگرام
  telegramInvoicePageSize?: 'a4' | 'a5'; // سایز کاغذ فاکتور ارسالی به تلگرام (A4 یا A5)
  telegramInvoiceOrientation?: 'portrait' | 'landscape'; // جهت کاغذ فاکتور ارسالی (عمودی یا افقی)
  telegramExitSlipPageSize?: 'a4' | 'a5'; // سایز کاغذ حواله خروج ارسالی به تلگرام (A4 یا A5)
  telegramExitSlipOrientation?: 'portrait' | 'landscape'; // جهت کاغذ حواله خروج ارسالی (عمودی یا افقی)
  // تم و استایل قالب ارسال خودکار به تلگرام (ساده یا استاندارد)
  telegramInvoiceTemplate?: 'simple' | 'standard'; // تم و استایل فاکتور ارسالی به تلگرام (ساده یا استاندارد)
  telegramExitSlipTemplate?: 'simple' | 'standard'; // تم و استایل حواله خروج ارسالی به تلگرام (ساده یا استاندارد)
  telegramCaptionTemplate?: string; // الگوی متن کپشن تلگرام (اختیاری)

  // تنظیمات نسخه آنلاین و تحت وب فاکتور برای مشتری (Web Invoice & Share Links)
  webInvoiceEnabled?: boolean; // فعال بودن قابلیت صدور لینک نسخه تحت وب برای مشتریان
  webInvoiceDefaultExpiryHours?: number; // مهلت پیش‌فرض اعتبار لینک بر حسب ساعت (۰ = بدون انقضا، ۲۴، ۷۲، ۱۶۸، ۷۲۰)
  webInvoiceAllowPdfDownload?: boolean; // اجازه دانلود فایل PDF در صفحه وب توسط مشتری
  webInvoiceRequirePinDefault?: boolean; // الزام پیش‌فرض ورود پین‌کد برای مشاهده فاکتور
  webInvoiceCustomDomain?: string; // دامنه اختصاصی یا پیشوند آدرس لینک وب (اختیاری)

  // تنظیمات هوش مصنوعی (AI Engine) جهت تبدیل ویس تلگرام و ثبت خودکار ورودی کالا
  aiProvider?: 'gemini' | 'openai' | 'custom'; // ارائه‌دهنده سرویس هوش مصنوعی (جمینای، اوپن‌ای‌آی یا سرور شخصی)
  aiApiKey?: string; // کلید دسترسی API هوش مصنوعی (Gemini API Key یا OpenAI Key)
  aiApiKeyConfigured?: boolean; // نشانگر آماده بودن کلید هوش مصنوعی در سرور
  aiModel?: string; // مدل هوش مصنوعی (پیش‌فرض جمینای: gemini-4-hydrogen)
  aiBaseUrl?: string; // آدرس سفارشی سرور هوش مصنوعی برای داکر / لوکال / ارائه‌دهنده‌های ایرانی
  aiTranscriptionEngine?: 'gemini' | 'tinyasr' | 'auto' | 'whisper'; // موتور تبدیل گفتار به متن (TinyASR محلی روی VPS یا پیش‌فرض API)
  aiTinyAsrLang?: 'fa' | 'en'; // زبان پیش‌فرض مدل en-fa.tzf در TinyASR
  aiTinyAsrBeam?: number; // دقت جستجوی پرتو (Beam Width) در TinyASR (پیش‌فرض ۴)
  aiProfiles?: SavedAiProfile[]; // پروفایل‌های ذخیره‌شده هوش مصنوعی (کلید + آدرس سرور + مدل) برای انتخاب سریع
  activeAiProfileId?: string; // شناسه پروفایل انتخاب‌شده فعلی
  aiVoiceInboundEnabled?: boolean; // فعال بودن پردازش پیام‌های صوتی تلگرام و ثبت حواله ورود
  aiVoiceAutoMatchProducts?: boolean; // تطبیق هوشمند نام کالا در ویس با انبار موجود
  aiVoiceRequireAdminApproval?: boolean; // ثبت در وضعیت در انتظار تایید مدیر بدون افزایش آنی موجودی (پیش‌فرض: true)
  aiPlateOcrEnabled?: boolean; // فعال بودن خواندن خودکار پلاک خودرو از روی عکس در پنجره تحویل بار (پیش‌فرض: true)
  aiCustomPrompt?: string; // دستورالعمل تکمیلی و واژگان اختصاصی کارگاه برای هوش مصنوعی
  aiVoiceAllowedChatIds?: string; // لیست چت‌آیدی‌های مجاز برای ارسال ویس ورود کالا (جداشده با ویرگول؛ خالی = همه مجاز)
  telegramWebhookSecret?: string; // توکن محرمانه اعتبارسنجی درخواست‌های Webhook تلگرام

  // تنظیمات اختصاصی ابعاد، فونت‌ها و جدول چاپ و خروجی PDF (تعیین شده توسط مدیر)
  printLayout?: PrintLayoutSettings;
}

export interface SavedAiProfile {
  id: string;
  label: string;
  provider: 'gemini' | 'openai' | 'custom';
  apiKey: string;
  model: string;
  baseUrl?: string;
  updatedAt?: string;
}

export interface PrintLayoutSettings {
  // ۱. مقیاس و سایز فونت‌ها (اندازه متن‌ها بر حسب پیکسل)
  baseFontSize: number; // سایز فونت پایه کل فاکتور (۹ تا ۱۶)
  headerTitleSize: number; // سایز عنوان فاکتور و نام فروشگاه (۱۲ تا ۲۶)
  headerMetaSize: number; // سایز مشخصات خریدار، شماره و تاریخ (۹ تا ۱۴)
  tableHeaderSize: number; // سایز عناوین ستون‌های جدول (۹ تا ۱۴)
  tableBodySize: number; // سایز متون اقلام ردیف‌های جدول (۹ تا ۱۴)
  totalsSize: number; // سایز مبالغ جمع کل و تسویه (۱۰ تا ۲۰)
  notesFontSize: number; // سایز توضیحات، شروط و پاورقی (۸ تا ۱۳)

  // ۲. ابعاد جدول، ردیف‌ها و ستون‌ها
  tableRowPaddingY: number; // ارتفاع و پدینگ عمودی ردیف‌های جدول (۲ تا ۱۶ پیکسل)
  tableRowMinHeight?: number; // حداقل ارتفاع هر ردیف جدول بر حسب پیکسل (۲۲ تا ۶۰)
  tableCellPaddingX: number; // پدینگ افقی سلول‌های جدول (۲ تا ۱۲ پیکسل)
  tableBorderStyle: 'bordered' | 'striped' | 'minimal' | 'modern'; // سبک خطوط جدول
  tableBorderColor: string; // رنگ خطوط و کادرهای جدول
  tableBorderWidth?: number; // ضخامت خطوط جدول (۰.۵، ۱، ۱.۵، ۲ پیکسل)
  tableHeaderBg?: string; // رنگ پس‌زمینه سرستون‌های جدول
  tableHeaderTextColor?: string; // رنگ متن سرستون‌های جدول
  tableBodyBg?: string; // رنگ پس‌زمینه بدنه جدول
  tableZebraBg?: string; // رنگ ردیف‌های یک‌درمیان/زبرای جدول
  pageBgColor?: string; // رنگ پس‌زمینه برگه فاکتور
  tableZebraStriping?: boolean; // نمایش سطرهای یک‌درمیان رنگی جدول

  // عرض ستون‌های جدول (بر حسب پیکسل)
  colWidthIndex: number; // ستون ردیف (#)
  colWidthCode: number; // ستون کد کالا
  colWidthQty: number; // ستون تعداد و مقدار
  colWidthUnit: number; // ستون واحد سنجش
  colWidthPrice: number; // ستون قیمت واحد
  colWidthDiscount: number; // ستون تخفیف
  colWidthTotal: number; // ستون مبلغ کل سطر

  // ۳. حاشیه‌ها و فواصل صفحه
  pageMarginMm: number; // حاشیه کاغذ در چاپ و PDF بر حسب میلی‌متر (۲ تا ۲۰)
  sectionSpacing: 'compact' | 'normal' | 'relaxed'; // فاصله عمودی بین بخش‌ها
  signatureBoxHeight: number; // ارتفاع کادر مهر و امضاها (۳۵ تا ۱۲۰ پیکسل)

  // ۴. المان‌های بصری و رنگ‌بندی
  themeColor: string; // رنگ تم و کادرها
  showStoreLogo: boolean; // نمایش لوگوی فروشگاه در سربرگ
  showItemCodeCol: boolean; // نمایش ستون کد کالا در چاپ
  showItemUnitCol: boolean; // نمایش ستون واحد سنجش کالا در چاپ
  showItemDiscountCol: boolean; // نمایش ستون تخفیف در جدول چاپ
  showSignaturesBlock: boolean; // نمایش کادر مهر و امضای طرفین در پایین فاکتور
  showTermsBlock: boolean; // نمایش کادر توضیحات و شروط در فاکتور
  compactMode: boolean; // حالت فوق فشرده برای جا شدن بیشترین تعداد اقلام
  customLogoUrl?: string; // تصویر یا لینک لوگوی سربرگ فاکتور
  logoHeight?: number; // ارتفاع نمایش لوگو در سربرگ برحسب پیکسل (۲۴ تا ۷۲)
  customFooterNotes?: string; // متن توضیحات، شروط فروش و پاورقی فاکتور

  // ۵. تنظیمات پیش‌فرض صفحه و خروجی PDF چندصفحه‌ای
  defaultPageSize?: 'a4' | 'a5'; // سایز پیش‌فرض کاغذ در چاپ و خروجی PDF
  defaultOrientation?: 'portrait' | 'landscape'; // جهت پیش‌فرض کاغذ
  pdfRepeatHeaderOnMultipage?: boolean; // تکرار خودکار سربرگ و سرستون در صفحات بعدی PDF
  pdfShowPageNumbers?: boolean; // درج شماره صفحه فارسی در PDF چندصفحه‌ای
}

export const DEFAULT_PRINT_LAYOUT: PrintLayoutSettings = {
  baseFontSize: 12,
  headerTitleSize: 18,
  headerMetaSize: 11,
  tableHeaderSize: 11,
  tableBodySize: 11,
  totalsSize: 13,
  notesFontSize: 10,

  tableRowPaddingY: 6,
  tableRowMinHeight: 34,
  tableCellPaddingX: 8,
  tableBorderStyle: 'bordered',
  tableBorderColor: '#cbd5e1',
  tableBorderWidth: 1,
  tableHeaderBg: '#f1f5f9',
  tableHeaderTextColor: '#0f172a',
  tableBodyBg: '#ffffff',
  tableZebraBg: '#ffffff',
  pageBgColor: '#ffffff',
  tableZebraStriping: false,

  colWidthIndex: 38,
  colWidthCode: 75,
  colWidthQty: 60,
  colWidthUnit: 55,
  colWidthPrice: 95,
  colWidthDiscount: 75,
  colWidthTotal: 165,

  pageMarginMm: 6,
  sectionSpacing: 'normal',
  signatureBoxHeight: 65,

  themeColor: '#0f172a',
  showStoreLogo: true,
  logoHeight: 40,
  showItemCodeCol: true,
  showItemUnitCol: true,
  showItemDiscountCol: true,
  showSignaturesBlock: true,
  showTermsBlock: true,
  compactMode: false,
  customFooterNotes: 'از حسن انتخاب و همکاری صمیمانه شما سپاسگزاریم.',
  defaultPageSize: 'a4',
  defaultOrientation: 'portrait',
  pdfRepeatHeaderOnMultipage: true,
  pdfShowPageNumbers: true,
};

// بهینه‌ترین و متوازن‌ترین چیدمان فاکتور با تناسب طلایی (Auto-Optimized Best Layout)
export const OPTIMAL_PRINT_LAYOUT: PrintLayoutSettings = {
  // ۱. مقیاس و سایز فونت‌ها بر اساس ارگونومی و استانداردهای چاپی حسابداری
  baseFontSize: 12,
  headerTitleSize: 18,
  headerMetaSize: 11,
  tableHeaderSize: 11,
  tableBodySize: 11,
  totalsSize: 14,
  notesFontSize: 10,

  // ۲. پدینگ و خطوط جدول برای جلوگیری کامل از شکست و کشیدگی متون
  tableRowPaddingY: 6,
  tableRowMinHeight: 34,
  tableCellPaddingX: 8,
  tableBorderStyle: 'bordered',
  tableBorderColor: '#cbd5e1',
  tableBorderWidth: 1,
  tableHeaderBg: '#f8fafc',
  tableHeaderTextColor: '#0f172a',
  tableBodyBg: '#ffffff',
  tableZebraBg: '#ffffff',
  pageBgColor: '#ffffff',
  tableZebraStriping: false,

  // عرض‌های متوازن ستون‌ها (A4 و A5) - تضمین عدم شکست مبالغ و کدها
  colWidthIndex: 38,
  colWidthCode: 75,
  colWidthQty: 62,
  colWidthUnit: 55,
  colWidthPrice: 105,
  colWidthDiscount: 80,
  colWidthTotal: 175,

  // ۳. حاشیه‌ها و فواصل صفحه (بیشترین فضای مفید چاپی بدون برش پرینترها)
  pageMarginMm: 6,
  sectionSpacing: 'normal',
  signatureBoxHeight: 65,

  // ۴. المان‌های بصری بهینه
  themeColor: '#059669',
  showStoreLogo: true,
  logoHeight: 48,
  showItemCodeCol: true,
  showItemUnitCol: true,
  showItemDiscountCol: true,
  showSignaturesBlock: true,
  showTermsBlock: true,
  compactMode: false,
  customFooterNotes: 'از حسن انتخاب و همکاری صمیمانه شما سپاسگزاریم.',
  defaultPageSize: 'a4',
  defaultOrientation: 'portrait',
  pdfRepeatHeaderOnMultipage: true,
  pdfShowPageNumbers: true,
};

export type PdfQualityPreset = 'economy' | 'standard' | 'high' | 'ultra';

export type UserRole = 'admin' | 'supervisor' | 'cashier' | 'warehouse' | 'accountant' | 'custom';

export interface UserPermissions {
  canCreateInvoice: boolean; // صدور و ویرایش فاکتور فروش و پیش‌فاکتور
  canViewInvoices: boolean; // مشاهده و جستجوی فاکتورهای فروش
  canCreatePurchaseInvoice?: boolean; // ثبت و ویرایش فاکتور خرید کالا و خدمات/هزینه
  canViewPurchaseInvoices?: boolean; // مشاهده فاکتورهای خرید کالا و خدمات
  canSettleInvoices?: boolean; // ثبت دریافت/پرداخت و تسویه فاکتورهای فروش و خرید
  canDeleteInvoice: boolean; // حذف و مرجوعی فاکتورها
  canManageInventory: boolean; // مدیریت کالاها و انبارداری
  canManageCustomers: boolean; // مدیریت مشتریان و طرف‌حساب‌ها
  canViewPayments?: boolean; // مشاهده و دسترسی به تب دریافت‌ها و پرداخت‌های مشتریان
  canViewReports: boolean; // مشاهده گزارشات مالی و سود
  canViewBuyPrices?: boolean; // مشاهده قیمت خرید، بهای تمام‌شده و حاشیه سود
  canAccessAdmin: boolean; // دسترسی به پنل مدیریت و تنظیمات
  canManageUsers: boolean; // تعریف و مدیریت کاربران
}

export interface AppUser {
  id: string;
  username: string;
  fullName: string;
  name?: string; // آلیاس fullName
  role: UserRole;
  roleTitle: string;
  permissions: UserPermissions;
  isActive: boolean;
  phone?: string;
  pin?: string;
  password?: string;
  hasPassword?: boolean;
  mustChangePassword?: boolean;
  avatarColor?: string;
  createdAt: string;
  lastLogin?: string;
}

export interface ExitSlipPrintRecord {
  printedAt: string; // تاریخ و زمان شمسی چاپ، مثلاً ۱۴۰۳/۰۶/۲۰ - ۱۴:۳۵
  printedBy: string; // نام کاربری یا انباردار چاپ‌کننده
}

export type ExitSlipDeliveryStatus = 'pending' | 'partial' | 'delivered';

export interface ExitSlipDeliveryItemQty {
  itemKey: string;
  productId: string;
  variantId?: string;
  productName: string;
  variantName?: string;
  unit?: string;
  quantity: number;
}

export interface ExitSlipDeliveryBatch {
  id: string;
  batchNumber: number; // شماره نوبت تحویل (۱، ۲، ۳ و ...)
  deliveredAt: string; // تاریخ و زمان تحویل این نوبت
  deliveredBy: string; // نام انباردار تاییدکننده این نوبت
  receiverName: string; // نام راننده یا تحویل‌گیرنده این نوبت
  receiverPhone?: string; // شماره تماس راننده این نوبت
  vehicleInfo?: string; // مشخصات خودرو و پلاک این نوبت
  deliveryNotes?: string; // شماره بارنامه یا یادداشت این نوبت
  items: ExitSlipDeliveryItemQty[]; // اقلام و تعداد تحویل‌داده‌شده در همین نوبت
}

export interface ExitSlipData {
  invoiceId: string;
  slipNumber?: string; // شماره ترتیبی و اختصاصی حواله خروج انبار مثلاً EXT-1001
  printCount: number; // تعداد دفعات چاپ
  lastPrintedAt?: string; // تاریخ و زمان آخرین چاپ
  lastPrintedBy?: string; // نام انباردار یا کاربر آخرین چاپ
  history: ExitSlipPrintRecord[]; // تاریخچه کامل دفعات چاپ با زمان و تاریخ
  
  // تایید تحویل بار و مشخصات تحویل‌گیرنده و خودرو
  isDelivered?: boolean; // آیا کل اقلام حواله توسط انباردار تحویل داده شده است؟
  deliveryStatus?: ExitSlipDeliveryStatus; // وضعیت تحویل: در انتظار / جزئی (مرحله‌ای) / تحویل کامل
  deliveryBatches?: ExitSlipDeliveryBatch[]; // سابقه نوبت‌های تحویل مرحله‌ای (هر پارت خروج و راننده آن)
  deliveredAt?: string; // تاریخ و زمان آخرین تایید تحویل بار
  deliveredBy?: string; // نام انباردار تاییدکننده آخرین تحویل
  receiverName?: string; // نام و نام‌خانوادگی تحویل‌گیرنده یا راننده
  receiverPhone?: string; // شماره تماس تحویل‌گیرنده یا راننده
  vehicleInfo?: string; // مشخصات ماشین (نوع خودرو، مدل و پلاک)
  deliveryNotes?: string; // شماره بارنامه یا یادداشت خروج
}

// ----------------------------------------------------
// خودروهای ثبت‌شده / ناوگان حمل بار (Saved Delivery Vehicles)
// ----------------------------------------------------
export interface SavedVehicle {
  id: string;
  vehicleType: string; // نوع خودرو مثلاً وانت نیسان، خاور، وانت پراید
  vehicleInfo: string; // متن مشخصات کامل خودرو و پلاک
  driverName?: string; // نام راننده یا تحویل‌گیرنده پیش‌فرض
  driverPhone?: string; // شماره تماس راننده
  plateNumber?: string; // پلاک تفکیک‌شده
  colorDesc?: string; // رنگ خودرو
  notes?: string; // توضیحات تکمیلی
  createdAt: string; // تاریخ ثبت شمسی
}

// ----------------------------------------------------
// فاکتور خرید (Purchase Invoices) و حواله ورود به انبار (Inbound Warehouse Receipts)
// ----------------------------------------------------

export interface PurchaseInvoiceItem {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  unit: string;
  category?: string; // دسته‌بندی کالا یا خدمت/هزینه
  quantity: number; // تعداد خریداری شده طبق فاکتور
  buyPrice: number; // قیمت خرید واحد (فی) یا هزینه خدمت
  sellPrice?: number; // قیمت فروش واحد
  discount: number; // تخفیف ردیف
  total: number; // (quantity * buyPrice) - discount
  isService?: boolean; // آیا این ردیف مربوط به خرید خدمات / هزینه خدمات است؟
  itemType?: 'product' | 'service';
  variantId?: string;
  variantName?: string;
  description?: string; // توضیحات تکمیلی خدمت یا کالا
}

export type PurchaseStatus = 'pending_receipt' | 'has_discrepancy' | 'completed' | 'cancelled';

export interface PurchaseInvoice {
  id: string;
  invoiceNumber: string; // شماره فاکتور خرید
  supplierName: string; // نام تامین‌کننده / فروشنده / مجری خدمات
  supplierPhone?: string;
  supplierAddress?: string;
  supplierEconomicCode?: string;
  date: string; // تاریخ فاکتور خرید (شمسی)
  dueDate?: string; // تاریخ سررسید (در صورت خرید نسیه/چکی)
  items: PurchaseInvoiceItem[];
  subtotal: number;
  totalDiscount: number;
  taxRate: number;
  taxAmount: number;
  shippingCost?: number; // هزینه حمل یا باربری
  finalTotal: number;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  paidAmount: number;
  remainingAmount?: number;
  chequeNumber?: string;
  chequeDueDate?: string;
  chequeName?: string;
  chequeReminderSentAt?: string; // زمان ارسال یادآوری سررسید چک به تلگرام
  chequeReminderSentForDate?: string; // تاریخ سررسید چکی که یادآوری آن ارسال شده
  transferDescription?: string;
  notes?: string;
  status: PurchaseStatus; // وضعیت تحویل و ورود به انبار
  inboundReceiptId?: string; // شناسه حواله ورود کالا متناظر (فقط برای فاکتورهای دارای کالای فیزیکی)
  isServiceOnly?: boolean; // آیا فاکتور صرفاً مربوط به خرید خدمات و هزینه خدمات است؟
  createdById?: string; // شناسه کاربری ثبت‌کننده فاکتور خرید یا خدمات
  createdByName?: string; // نام و نام خانوادگی کاربر ثبت‌کننده
  createdByRole?: string; // نقش کاربری در زمان ثبت
  updatedById?: string; // شناسه آخرین ویرایش‌کننده
  updatedByName?: string; // نام آخرین ویرایش‌کننده
  createdAt: string;
  updatedAt?: string;
}

export interface InboundReceiptItem {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  category?: string; // دسته‌بندی کالا برای ثبت یا ویرایش در انبار
  unit: string;
  expectedQuantity: number; // تعداد درج شده در فاکتور خرید
  receivedQuantity: number; // تعداد شمارش شده واقعی تحویل گرفته شده در انبار
  discrepancy: number; // receivedQuantity - expectedQuantity (منفی: کسری، مثبت: مازاد)
  discrepancyReason?: string; // علت مغایرت (کسری باربری، شکستگی، عدم تامین و ...)
  buyPrice: number;
  sellPrice?: number;
  variantId?: string;
  variantName?: string;
  matchConfidence?: 'exact' | 'fuzzy' | 'unmatched';
}

export interface InboundReceiptVerificationUpdates {
  supplierName?: string;
  purchaseInvoiceNumber?: string;
  date?: string;
  openPurchaseInvoiceAfterConfirm?: boolean;
}

export type InboundReceiptStatus = 'pending_verification' | 'confirmed' | 'has_discrepancy' | 'rejected';

export interface InboundReceipt {
  id: string;
  receiptNumber: string; // شماره حواله ورود به انبار مثلاً REC-1001
  purchaseInvoiceId: string;
  purchaseInvoiceNumber: string;
  supplierName: string;
  date: string; // تاریخ صدور حواله
  verifiedDate?: string; // تاریخ شمارش و تایید انباردار
  verifiedBy?: string; // نام انباردار یا کاربر تاییدکننده
  createdById?: string; // شناسه کاربری ثبت‌کننده حواله ورود
  createdByName?: string; // نام و نام خانوادگی کاربر ثبت‌کننده حواله ورود
  createdByRole?: string; // نقش کاربری در زمان ثبت
  status: InboundReceiptStatus;
  items: InboundReceiptItem[];
  totalExpectedQuantity: number;
  totalReceivedQuantity: number;
  totalDiscrepancy: number;
  notes?: string;
  warehouseNotes?: string; // یادداشت و گزارش انباردار
  source?: 'purchase_invoice' | 'telegram_voice' | 'telegram_photo' | 'manual'; // منبع صدور حواله ورود
  voiceTranscription?: string; // متن پیاده‌سازی شده ویس توسط هوش مصنوعی
  ocrSummary?: string; // خلاصه استخراج‌شده از عکس فاکتور خرید توسط هوش مصنوعی
  voiceSender?: {
    userId?: number | string;
    username?: string;
    firstName?: string;
    chatId?: number | string;
  };
  telegramPendingMessages?: Array<{
    chatId: string;
    messageId: number;
    isForwardedChannel?: boolean;
  }>;
  telegramPendingMessagesCleared?: boolean;
  createdAt: string;
  createdAtMs?: number;
  updatedAt?: string;
}

export type ActivityActionCategory = 
  | 'auth' 
  | 'sales' 
  | 'purchase' 
  | 'warehouse' 
  | 'customer' 
  | 'users' 
  | 'settings' 
  | 'system';

export type ActivityLogSeverity = 'info' | 'warning' | 'critical';

export interface ActivityLog {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole | string;
  userRoleTitle?: string;
  category: ActivityActionCategory;
  actionType: string;
  actionTitle: string; // عنوان مختصر عملیات
  details: string; // توضیحات تکمیلی و مشخصات رکورد
  timestamp: string; // تاریخ و ساعت فارسی
  dateOnly: string; // تاریخ شمسی جهت فیلتر سریع
  createdAtMs?: number; // زمان دقیق (epoch ms) جهت مرتب‌سازی و محاسبه بازه زمانی
  severity?: ActivityLogSeverity; // سطح حساسیت رویداد
  source?: 'client' | 'server'; // مبدا ثبت رویداد (کلاینت یا سرور)
  ipAddress?: string; // نشانی IP ثبت‌شده توسط سرور
  entityType?: string; // نوع موجودیت هدف (فاکتور، کالا، کاربر، پشتیبان و...)
  entityId?: string; // شناسه رکورد هدف
  entityLabel?: string; // برچسب خوانای رکورد هدف
  metadata?: Record<string, string | number | boolean | null>; // اطلاعات ساخت‌یافته تکمیلی
  deviceInfo?: string; // مشخصات مرورگر، سیستم‌عامل یا دستگاه
}

export type RestoreModuleKey =
  | 'products'
  | 'invoices'
  | 'purchaseInvoices'
  | 'customers'
  | 'movements'
  | 'users'
  | 'settings';

export interface ServerBackupInfo {
  filename: string;
  createdAt: string;
  trigger: 'auto' | 'manual' | 'startup' | 'pre-restore';
  label: string;
  sizeBytes: number;
  checksum: string;
  stats: {
    productsCount: number;
    invoicesCount: number;
    customersCount: number;
    purchaseInvoicesCount: number;
    inboundReceiptsCount: number;
    movementsCount?: number;
    customerTransactionsCount?: number;
    directTransfersCount?: number;
    usersCount?: number;
  };
}

// ----------------------------------------------------
// ورود و خروج مستقیم انبار بدون فاکتور (امانی، تعمیرات، سرویس، مصرف داخلی)
// ----------------------------------------------------

export type DirectTransferType = 
  | 'repair' // اعزام به تعمیرگاه و سرویس
  | 'temporary_loan' // امانی یا تست نزد مشتری/همکار
  | 'internal_use' // مصرف داخلی در کارگاه یا شرکت
  | 'sample' // نمونه کالا
  | 'other_out'; // سایر خروج‌های مستقیم بدون فاکتور

export type DirectTransferStatus = 
  | 'dispatched' // خارج شده از انبار (دست تعمیرکار یا امانت‌گیرنده)
  | 'partially_returned' // بخشی از اقلام بازگشته است
  | 'returned' // به طور کامل به انبار بازگشت
  | 'completed_no_return'; // مختومه (مصرف شد یا نیاز به برگشت ندارد)

export interface DirectTransferItem {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  variantId?: string;
  variantName?: string;
  unit: string;
  quantity: number; // تعداد خارج شده
  returnedQuantity: number; // تعداد تا کنون بازگشته
  serialNumber?: string; // شماره سریال، کد پلاک دستگاه، مدل
  notes?: string; // توضیحات یا عیب ظاهری دستگاه
  isCustomAsset?: boolean; // آیا دستگاه/اموال خارج از لیست کالاهای فروشی انبار است؟ (بدون کسر موجودی کالا)
}

export interface DirectTransferReturnRecord {
  id: string;
  returnedAt: string; // تاریخ و زمان بازگشت به انبار (مثلاً ۱۴۰۳/۰۶/۲۵ - ساعت ۱۶:۲۰)
  receivedByWarehouseUser: string; // انباردار تحویل‌گیرنده در انبار
  returnerName: string; // نام آورنده یا راننده دستگاه
  returnerPhone?: string; // شماره تماس آورنده
  returnVehicleInfo?: string; // مشخصات ماشین و پلاک آورنده (مثلاً وانت مزدا نقره‌ای - پلاک ...)
  itemsReturned: {
    itemId: string;
    productId: string;
    productName: string;
    quantity: number;
  }[];
  healthStatus?: 'healthy' | 'repaired' | 'damaged' | 'unrepaired' | 'scrapped'; // وضعیت سلامت پس از بازگشت
  repairCost?: number; // هزینه تعمیر یا سرویس انجام‌شده (اختیاری)
  notes?: string; // گزارش فنی یا توضیحات بازگشت
}

export interface DirectTransfer {
  id: string;
  transferNumber: string; // شماره حواله مانند TRF-1001 یا خروج ۶۰۰۱
  title: string; // عنوان حواله (مثلاً: اعزام دستگاه پمپ بتن به تعمیرگاه تهران‌صنعت)
  type: DirectTransferType;
  status: DirectTransferStatus;
  isReturnable: boolean; // آیا دستگاه باید برگردد؟ (برای تعمیرات و امانی پیش‌فرض بله است)
  expectedReturnDate?: string; // تاریخ مورد انتظار بازگشت (شمسی)

  // اقلام حواله
  items: DirectTransferItem[];

  // مشخصات انبار مبدأ
  warehouseId?: string;
  warehouseName?: string;

  // ۱. اطلاعات خروج از انبار (Dispatch)
  dispatchedAt: string; // تاریخ و ساعت خروج
  dispatchedBy: string; // نام انباردار یا کاربر صادرکننده
  customerId?: string; // شناسه طرف‌حساب یا مشتری (در صورت انتخاب از لیست مشتریان)
  receiverName: string; // نام شخص، تعمیرگاه، راننده یا تحویل‌گیرنده
  receiverPhone?: string; // شماره تماس
  dispatchVehicleInfo?: string; // مشخصات ماشین و پلاک خارج‌کننده (مثلاً وانت نیسان آبی - پلاک ۲۴ ع ۵۶۷ ایران ۶۸)
  destination?: string; // مقصد / نشانی تعمیرگاه یا مشتری
  dispatchNotes?: string; // توضیحات، علت خروج یا شرح خرابی اولیه
  estimatedCost?: number; // برآورد هزینه تعمیر یا مبلغ ودیعه/تضمین امانی (اختیاری)

  // ۲. سوابق بازگشت و ورود مجدد به انبار (Returns)
  returnRecords: DirectTransferReturnRecord[];

  createdAt: string;
  updatedAt?: string;
}

// ----------------------------------------------------
// پیام‌رسان داخلی کاربران و پیغام‌های هنگام ورود (Internal User Messages & Login Notices)
// ----------------------------------------------------

export type UserMessagePriority = 'normal' | 'important' | 'urgent';

export interface MessageRecipientOption {
  id: string;
  fullName: string;
  role: UserRole;
  roleTitle: string;
  avatarColor?: string;
  isActive: boolean;
}

export interface UserMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRoleTitle?: string;
  senderAvatarColor?: string;
  recipientType: 'specific' | 'all';
  recipientIds: string[];
  recipientNames?: string[];
  title: string;
  body: string;
  priority: UserMessagePriority;
  showOnLogin: boolean; // نمایش خودکار پنجره پیغام در زمان ورود کاربر گیرنده
  readBy: Record<string, string>; // userId -> ISO timestamp
  readByJalali?: Record<string, string>; // userId -> Jalali date/time
  deletedFor?: string[]; // userIds who dismissed/removed this message from their view
  replyToMessageId?: string;
  replyToTitle?: string;
  createdAt: string;
  jalaliDate: string;
  jalaliTime: string;
}

// ----------------------------------------------------
// مقایسه و همگام‌سازی دو سرور (Server-to-Server Sync & Failover)
// ----------------------------------------------------

export type ServerNodeRole = 'primary' | 'standby' | 'standalone';
export type AutoSyncDirection = 'pull_from_peer' | 'push_to_peer';
export type SyncStrategy = 'smart_merge' | 'mirror_remote';
export type ConflictResolutionPolicy = 'newer_wins' | 'local_wins' | 'remote_wins';

export interface ServerSyncNodeConfig {
  serverLabel: string;
  nodeRole: ServerNodeRole;
  peerUrl: string;
  syncSecretConfigured: boolean;
  envSecretActive: boolean;
  envSecretTooShort?: boolean;
  storageWritable?: boolean;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  autoSyncDirection: AutoSyncDirection;
  lastSyncAt?: string;
  lastSyncStatus?: 'idle' | 'success' | 'warning' | 'error' | 'conflict_paused';
  lastSyncMessage?: string;
  splitBrainPaused?: boolean;
}

export interface SyncDiffItemPreview {
  id: string;
  collection: string;
  kind: 'only_local' | 'only_remote' | 'conflict' | 'deleted_in_local' | 'deleted_in_remote';
  title: string;
  subtitle?: string;
  localSummary?: string;
  remoteSummary?: string;
  localUpdatedAt?: string;
  remoteUpdatedAt?: string;
  recommendedWinner?: 'local' | 'remote';
  changedFields?: string[];
}

export interface SyncCollectionDiffSummary {
  key: string;
  title: string;
  localCount: number;
  remoteCount: number;
  onlyLocalCount: number;
  onlyRemoteCount: number;
  conflictCount: number;
  deletedInLocalCount: number;
  deletedInRemoteCount: number;
  identicalCount: number;
  truncatedCount?: number;
  items: SyncDiffItemPreview[];
}

export interface ServerSyncDiffReport {
  comparedAt: string;
  sourceType: 'peer' | 'file';
  localMeta: {
    label: string;
    revision: number;
    updatedAt: string;
    checksum: string;
    businessChecksum?: string;
    counts: Record<string, number>;
  };
  remoteMeta: {
    label: string;
    revision: number;
    updatedAt: string;
    checksum: string;
    businessChecksum?: string;
    counts: Record<string, number>;
  };
  settingsChanged: boolean;
  settingsSummary?: {
    localUpdatedAt?: string;
    remoteUpdatedAt?: string;
    changedKeys: string[];
    nodeLocalChangedKeys?: string[];
  };
  categoriesDiff: {
    onlyLocal: string[];
    onlyRemote: string[];
    deletedInLocal: string[];
    deletedInRemote: string[];
  };
  totals: {
    onlyLocal: number;
    onlyRemote: number;
    conflicts: number;
    deletions: number;
    hasDifferences: boolean;
  };
  collections: SyncCollectionDiffSummary[];
}

