import React, { useState, useEffect, useRef, useMemo } from 'react';
import { StoreSettings, SavedAiProfile, Product, Customer, Invoice, StockMovement, AppUser, PdfQualityPreset, DEFAULT_PRINT_LAYOUT } from '../../types';
import { StorageService } from '../../utils/storage';
import { apiFetch } from '../../utils/authClient';
import { confirmAction } from '../../utils/confirmDialog';
import { formatPrice, toPersianDigits, toEnglishDigits } from '../../utils/jalali';
import { exportInvoicesToCsv } from '../../utils/csvExport';
import { PDF_QUALITY_PRESETS } from '../../utils/pdfPresets';
import { hasPhysicalGoods } from '../../utils/serviceHelper';
import { optimizeLogoDataUrl } from '../../utils/imageOptimize';
import { UsersManager } from '../UsersManager';
import { ActivityLogsViewer } from '../ActivityLogsViewer';
import { BackupManager } from '../BackupManager';
import { WarehouseSettingsManager } from '../WarehouseSettingsManager';
import { CategoryManagerModal } from '../CategoryManagerModal';
import { PrintLayoutCustomizer } from '../PrintLayoutCustomizer';
import { InvoiceShareLinkModal } from '../InvoiceShareLinkModal';
import { ThemeToggle } from '../ThemeToggle';
import {
  testTelegramBotConnection,
  testTelegramMessage,
  testAiConnection,
  getAiVoiceStatus,
  processVoiceDirectly,
  setTelegramWebhook,
  deleteTelegramWebhook,
  getTelegramWebhookInfo,
  sanitizeTelegramToken,
  AiVoiceSystemStatus,
  VoiceAnalysisResult,
} from '../../utils/telegramService';
import {
  ShieldCheck,
  SlidersHorizontal,
  LayoutGrid,
  Boxes,
  Warehouse,
  FolderTree,
  Users,
  BarChart3,
  ReceiptText,
  Printer,
  CreditCard,
  Building2,
  Database,
  Save,
  Download,
  Upload,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Clock,
  DollarSign,
  Percent,
  Check,
  FileText,
  Receipt,
  Eye,
  EyeOff,
  Settings,
  HelpCircle,
  UserCheck,
  Search,
  FileSpreadsheet,
  ExternalLink,
  Filter,
  History,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Sparkles,
  Sliders,
  Send,
  Bot,
  Zap,
  Loader2,
  MessageSquare,
  Globe,
  Mic,
  Cpu,
  Radio,
  KeyRound,
  RefreshCw,
  Square,
  FileAudio,
  Copy,
  Lock,
  Power,
  QrCode,
  ShoppingCart,
  Wallet,
  FileCheck,
  ArrowRightLeft,
  LayoutDashboard,
  Image as ImageIcon,
  Phone,
  MapPin,
  Plus,
} from 'lucide-react';

export function renderAdminInvoiceSettingsSection(ctx: any) {
  const {
    activeSection,
    canAccessFullAdmin,
    clampTaxPercent,
    formData,
    handleSave,
    handleToggle,
    hasUnsavedChanges,
    setActiveSection,
    setFormData,
    setTemplatesSubTab,
  } = ctx;

  return (
    canAccessFullAdmin && activeSection === 'invoice' && (() => {
            const isAutoDeductOn = formData.autoDeductStock !== false;
            const isAllowNegativeOn = Boolean(formData.allowNegativeStock);
            const isItemDiscountOn = formData.enableItemDiscount !== false;
            const isInvoiceDiscountOn = formData.enableInvoiceDiscount !== false;
            const isDueDateOn = formData.enableDueDate !== false;
            const isNotesOn = formData.enableInvoiceNotes !== false;
            const isAutoPrintOn = Boolean(formData.autoPrintAfterSave);
            const isAutoApplyOfficialTaxOn = formData.autoApplyOfficialTax !== false;
            const effectiveOfficialTax = clampTaxPercent(Number(formData.officialTaxPercent ?? formData.taxPercent ?? 10));
            const effectiveRegularTax = clampTaxPercent(Number(formData.taxPercent ?? 10));
            const activeFieldCount = [isItemDiscountOn, isInvoiceDiscountOn, isDueDateOn, isNotesOn].filter(Boolean).length;

            return (
              <div className="space-y-5">
                {/* Summary Header & Readiness Strip */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <ReceiptText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                        کنترل قوانین و رفتار فاکتورساز
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        تنظیم رفتار انبارداری، فیلدهای فرم صدور فاکتور، چاپ خودکار و نرخ مالیات عادی و رسمی.
                      </p>
                    </div>
                    {hasUnsavedChanges && (
                      <button
                        type="button"
                        onClick={() => handleSave()}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer shrink-0 transition-colors"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>ذخیره قوانین جدید</span>
                      </button>
                    )}
                  </div>

                  {/* Live Status Pills */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    <div className={`p-3 rounded-xl border text-xs ${isAutoDeductOn ? 'bg-emerald-50/70 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200' : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'}`}>
                      <span className="text-[10px] opacity-75 block">رفتار انبار در فروش</span>
                      <span className="font-black">
                        {!isAutoDeductOn
                          ? 'کسر خودکار خاموش'
                          : isAllowNegativeOn
                          ? 'کسر خودکار (با مجوز منفی)'
                          : 'کسر خودکار (کنترل موجودی)'}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl border bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 text-xs">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">فیلدهای فعال فرم</span>
                      <span className="font-black">{toPersianDigits(activeFieldCount)} از ۴ بخش فعال</span>
                    </div>

                    <div className={`p-3 rounded-xl border text-xs ${formData.taxEnabled || isAutoApplyOfficialTaxOn ? 'bg-emerald-50/70 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200' : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'}`}>
                      <span className="text-[10px] opacity-75 block">مالیات بر ارزش افزوده</span>
                      <span className="font-black">
                        {formData.taxEnabled
                          ? `عادی ${toPersianDigits(effectiveRegularTax)}٪`
                          : 'عادی غیرفعال'}{' '}
                        • رسمی {toPersianDigits(effectiveOfficialTax)}٪
                      </span>
                    </div>

                    <div className={`p-3 rounded-xl border text-xs ${isAutoPrintOn ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/70 text-blue-900 dark:text-blue-200' : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'}`}>
                      <span className="text-[10px] opacity-75 block">چاپ پس از ثبت</span>
                      <span className="font-black">{isAutoPrintOn ? 'چاپ فوری خودکار' : 'انتخاب دستی کاربر'}</span>
                    </div>
                  </div>
                </div>

                {/* Card 1: Inventory Control in Invoice Builder */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <Warehouse className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ۱. کنترل موجودی انبار هنگام صدور فاکتور
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        تعیین نحوه کسر موجودی کالا و واکنش سیستم در زمان کمبود موجودی (پیش‌فاکتورها شامل کسر انبار نمی‌شوند).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection('warehouses')}
                      className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 px-3 py-1.5 rounded-xl cursor-pointer transition-colors shrink-0"
                    >
                      تنظیمات انبارها
                    </button>
                  </div>

                  {/* Rule: Auto Deduct Stock */}
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                        کسر خودکار موجودی کالا از انبار با صدور فاکتور
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        به محض ثبت فاکتور قطعی (یا تبدیل پیش‌فاکتور)، تعداد اقلام از موجودی کالا کسر و در کاردکس انبار ثبت می‌شود.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggle('autoDeductStock')}
                      className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                        isAutoDeductOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <div
                        className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                          isAutoDeductOn ? '-translate-x-5.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Rule: Allow Negative Stock (dependent on autoDeductStock) */}
                  <div className={`pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 transition-opacity ${!isAutoDeductOn ? 'opacity-55' : ''}`}>
                    <div className="space-y-1">
                      <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2">
                        مجوز فروش کالا در صورت عدم موجودی کافی (موجودی منفی)
                        {!isAutoDeductOn && (
                          <span className="text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700/80">
                            وابسته به کسر خودکار
                          </span>
                        )}
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isAutoDeductOn
                          ? 'در صورت فعال بودن، با هشدار کسری موجودی اجازه ثبت داده شده و موجودی می‌تواند منفی شود. در صورت خاموش بودن، ثبت فاکتور با موجودی ناکافی مسدود می‌شود.'
                          : 'چون کسر خودکار موجودی خاموش است، بررسی موجودی انبار هنگام صدور فاکتور اعمال نمی‌گردد.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!isAutoDeductOn}
                      onClick={() => isAutoDeductOn && handleToggle('allowNegativeStock')}
                      className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors shrink-0 ${
                        !isAutoDeductOn
                          ? 'bg-slate-200 dark:bg-slate-700 cursor-not-allowed'
                          : isAllowNegativeOn
                          ? 'bg-amber-500 cursor-pointer'
                          : 'bg-slate-300 dark:bg-slate-700 cursor-pointer'
                      }`}
                    >
                      <div
                        className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                          isAllowNegativeOn ? '-translate-x-5.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Card 2: Form Fields & Post-Save Behavior */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
                  <div className="pb-2 border-b border-slate-100 dark:border-slate-800">
                    <h4 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ۲. فیلدهای فرم، تخفیف‌ها و چاپ خودکار
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      کنترل نمایش فیلدهای تخفیف، سررسید، یادداشت‌ها و باز شدن خودکار پنجره چاپ پس از ثبت سند.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 space-y-4">
                    {/* Rule: Item Discount Field */}
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                          تخفیف اختصاصی روی هر ردیف کالا
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          امکان وارد کردن مبلغ تخفیف مجزا در پنجره ویرایش هر قلم کالا در فاکتور.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle('enableItemDiscount')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isItemDiscountOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            isItemDiscountOn ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Rule: Total Invoice Discount */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                          فیلد تخفیف کلی انتهای فاکتور
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          نمایش کادر تخفیف کلی مازاد روی جمع کل اقلام در بخش تسویه فاکتور.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle('enableInvoiceDiscount')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isInvoiceDiscountOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            isInvoiceDiscountOn ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Rule: Due Date Field */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                          فیلد تاریخ سررسید و مهلت تسویه فاکتور
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          نمایش کادر تاریخ سررسید برای فروش‌های نسیه، اقساطی یا تعیین مهلت پرداخت مشتری.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle('enableDueDate')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isDueDateOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            isDueDateOn ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Rule: Invoice Notes Field */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                          کادر یادداشت‌ها و شروط اختصاصی فاکتور
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          امکان درج توضیحات، شماره ارسال یا شروط گارانتی اختصاصی برای هر فاکتور در زمان صدور.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle('enableInvoiceNotes')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isNotesOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            isNotesOn ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Rule: Auto Print After Save */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                          باز شدن خودکار پیش‌نمایش و چاپ پس از ثبت (Auto-Print)
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          بلافاصله پس از ثبت نهایی فاکتور یا پیش‌فاکتور، پنجره چاپ و خروجی PDF به صورت خودکار باز می‌شود.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle('autoPrintAfterSave')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isAutoPrintOn ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            isAutoPrintOn ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Card 3: VAT & Official Invoice Tax Rules */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <Percent className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ۳. تنظیمات مالیات بر ارزش افزوده و فاکتورهای رسمی
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        مرجع واحد تعیین نرخ درصد مالیات قانونی برای فاکتورهای عادی و فاکتور رسمی دارایی (بازه مجاز ۰ تا ۱۰۰٪).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('templates');
                        setTemplatesSubTab('templates');
                      }}
                      className="text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:text-emerald-800 dark:hover:text-emerald-200 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-200 dark:border-slate-700/80 px-3 py-1.5 rounded-xl cursor-pointer transition-colors shrink-0 self-start sm:self-auto"
                    >
                      قالب‌ها و روش‌های پرداخت
                    </button>
                  </div>

                  {formData.enableOfficialTemplate === false && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span>قالب «فاکتور رسمی مالیاتی دارایی» هم‌اکنون در بخش تنظیمات چاپ غیرفعال است.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSection('templates');
                          setTemplatesSubTab('templates');
                        }}
                        className="text-[11px] font-black text-amber-950 dark:text-amber-200 underline cursor-pointer shrink-0"
                      >
                        فعال‌سازی در بخش قالب‌ها
                      </button>
                    </div>
                  )}

                  {/* تنظیم اختصاصی فاکتور رسمی */}
                  <div className="bg-emerald-50/70 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800/70 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="font-extrabold text-xs sm:text-sm text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                          درصد مالیات بر ارزش افزوده در فاکتورهای رسمی:
                        </span>
                        <p className="text-[11px] text-emerald-800/80 mt-0.5">
                          نرخ قانونی که برای فاکتورهای قالب رسمی دارایی در نظر گرفته می‌شود.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700/80 rounded-xl px-2.5 py-1.5 shadow-xs">
                          <input
                            type="number"
                            id="admin-official-tax-percent"
                            name="officialTaxPercent"
                            min="0"
                            max="100"
                            step="0.5"
                            value={effectiveOfficialTax}
                            onChange={(e) => {
                              const parsed = parseFloat(e.target.value);
                              const val = clampTaxPercent(Number.isNaN(parsed) ? 0 : parsed);
                              setFormData((prev: any) => ({ ...prev, officialTaxPercent: val }));
                            }}
                            className="w-16 bg-transparent text-center font-black text-sm text-emerald-950 dark:text-emerald-200 outline-none"
                          />
                          <span className="text-xs font-black text-emerald-700 dark:text-emerald-300">٪</span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <span className="font-bold text-xs text-emerald-950 dark:text-emerald-200">
                          افزودن خودکار درصد ارزش افزوده به محض انتخاب تم فاکتور رسمی
                        </span>
                        <p className="text-[10.5px] text-emerald-800/70">
                          با فعال بودن این گزینه، با انتخاب قالب «رسمی دارایی» درصد مالیات رسمی فوراً اعمال و در پیش‌نمایش چاپ لحاظ می‌شود.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="btn-toggle-auto-apply-official-tax"
                        onClick={() => handleToggle('autoApplyOfficialTax')}
                        className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isAutoApplyOfficialTaxOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4 h-4 rounded-full shadow-md transform transition-transform ${
                            isAutoApplyOfficialTaxOn ? '-translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* تنظیم عمومی مالیات برای سایر فاکتورها */}
                  <div className="flex items-center justify-between gap-4 pt-1">
                    <div className="space-y-1">
                      <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                        محاسبه پیش‌فرض ارزش افزوده در سایر فاکتورها (عادی، ساده، حرارتی)
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        در صورت فعال بودن، هنگام شروع فاکتور جدید غیررسمی تیک مالیات به صورت پیش‌فرض روشن است.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggle('taxEnabled')}
                      className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                        formData.taxEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <div
                        className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                          formData.taxEnabled ? '-translate-x-5.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {formData.taxEnabled && (
                    <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-4 max-w-md">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        درصد پیش‌فرض مالیات فاکتورهای عادی:
                      </label>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          name="taxPercent"
                          min="0"
                          max="100"
                          step="0.5"
                          value={effectiveRegularTax}
                          onChange={(e) => {
                            const parsed = parseFloat(e.target.value);
                            const val = clampTaxPercent(Number.isNaN(parsed) ? 0 : parsed);
                            setFormData((prev: any) => ({ ...prev, taxPercent: val }));
                          }}
                          className="w-20 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 py-1.5 text-xs text-center font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                        />
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-bold">٪</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()
  );
}
