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

export function renderAdminStoreSection(ctx: any) {
  const {
    activeSection,
    canAccessFullAdmin,
    file,
    formData,
    handleInputChange,
    handleRemoveStoreLogo,
    handleSave,
    handleStoreLogoUpload,
    setActiveSection,
    setFormData,
    storeLogoError,
  } = ctx;

  return (
    canAccessFullAdmin && activeSection === 'store' && (() => {
            const effectiveLogo = formData.printLayout?.customLogoUrl || formData.logo || '';
            const economicDigits = toEnglishDigits(formData.economicCode || '').replace(/\D/g, '');
            const nationalDigits = toEnglishDigits(formData.nationalCode || '').replace(/\D/g, '');
            const postalDigits = toEnglishDigits(formData.postalCode || '').replace(/\D/g, '');
            const mobileDigits = toEnglishDigits(formData.mobile || '').replace(/\D/g, '');

            const officialReadinessChecks = [
              {
                label: 'نام فروشنده/فروشگاه',
                ok: Boolean((formData.sellerName || formData.storeName || '').trim()),
              },
              {
                label: 'شماره اقتصادی',
                ok: Boolean(economicDigits.length >= 10),
              },
              {
                label: 'شماره ثبت یا شناسه ملی',
                ok: Boolean((formData.registrationNumber || '').trim() || nationalDigits.length >= 10),
              },
              {
                label: 'شماره تماس',
                ok: Boolean((formData.phone || formData.mobile || '').trim()),
              },
              {
                label: 'نشانی قانونی',
                ok: Boolean((formData.address || '').trim()),
              },
            ];
            const completedOfficialCount = officialReadinessChecks.filter((c) => c.ok).length;
            const allOfficialReady = completedOfficialCount === officialReadinessChecks.length;

            return (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
                {/* Header & Readiness Indicator */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Building2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      مشخصات فروشگاه، هویت برند و اطلاعات فروشنده رسمی
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      تنظیم یکپارچه لوگو، نام تجاری، اطلاعات تماس و پرونده مالیاتی فروشنده برای سربرگ برنامه و تمام فاکتورها.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      id="store-official-readiness-badge"
                      className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-xl border ${
                        allOfficialReady
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                          : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                      }`}
                    >
                      {allOfficialReady ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      )}
                      <span>
                        پرونده فاکتور رسمی: {toPersianDigits(completedOfficialCount)} از {toPersianDigits(officialReadinessChecks.length)} تکمیل
                      </span>
                    </span>
                    <button
                      type="button"
                      id="store-save-shortcut-btn"
                      onClick={() => handleSave()}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>ذخیره مشخصات</span>
                    </button>
                  </div>
                </div>

                {/* Section 1: Brand Identity & Logo */}
                <div className="p-4 sm:p-5 bg-slate-50/80 dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-black text-xs sm:text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>۱. هویت بصری، برند و عنوان برنامه</span>
                    </h4>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveSection('templates')}
                        className="text-[11px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800/70 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        تنظیم سایز لوگو در چاپ ←
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveSection('modules')}
                        className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        تنظیم نشان سربرگ ←
                      </button>
                    </div>
                  </div>

                  {/* Logo Upload & Preview Row */}
                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      {effectiveLogo ? (
                        <img
                          src={effectiveLogo}
                          alt={formData.storeName || 'لوگوی فروشگاه'}
                          className="w-14 h-14 rounded-xl object-contain bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 p-1 shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center font-black text-lg shrink-0">
                          {(formData.storeName || formData.appName || 'م').trim().charAt(0)}
                        </div>
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-black text-slate-800 dark:text-slate-100">لوگوی رسمی فروشگاه و سربرگ فاکتور</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {effectiveLogo
                            ? 'لوگو فعال است و در سربرگ فاکتورهای چاپی، PDF و نسخه آنلاین مشتری نمایش داده می‌شود.'
                            : 'در صورت عدم بارگذاری، نشان حرف اول نام فروشگاه نمایش داده می‌شود (حداکثر ۲ مگابایت).'}
                        </p>
                        {storeLogoError && (
                          <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 pt-0.5">{storeLogoError}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer shadow-2xs">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{effectiveLogo ? 'تغییر لوگو' : 'بارگذاری لوگو'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          id="store-logo-file-input"
                          onChange={handleStoreLogoUpload}
                          className="hidden"
                        />
                      </label>
                      {effectiveLogo && (
                        <button
                          type="button"
                          id="store-logo-remove-btn"
                          onClick={handleRemoveStoreLogo}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs font-bold transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Core Brand Fields */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
                        نام فروشگاه یا واحد تجاری <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="storeName"
                        id="store-name-input"
                        value={formData.storeName || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: فروشگاه مافی"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-bold outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
                        نام نرم‌افزار در سربرگ و سایدبار
                      </label>
                      <input
                        type="text"
                        name="appName"
                        id="store-app-name-input"
                        value={formData.appName || ''}
                        onChange={handleInputChange}
                        placeholder="مافی"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-semibold outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
                        شعار تبلیغاتی یا زمینه فعالیت (زیرعنوان فاکتور)
                      </label>
                      <input
                        type="text"
                        name="tagline"
                        id="store-tagline-input"
                        value={formData.tagline || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: توزیع‌کننده مستقیم کالا و تجهیزات"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
                        واحد پولی پیش‌فرض سیستم
                      </label>
                      <select
                        name="currency"
                        id="store-currency-select"
                        value={formData.currency || 'تومان'}
                        onChange={handleInputChange}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-bold outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      >
                        <option value="تومان">تومان (پیشنهادی)</option>
                        <option value="ریال">ریال</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Section 2: Contact & Address (Single Unified Place — Zero Duplicate Fields) */}
                <div className="p-4 sm:p-5 bg-slate-50/80 dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-4">
                  <h4 className="font-black text-xs sm:text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Phone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>۲. اطلاعات تماس و نشانی قانونی فروشگاه</span>
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
                        شماره تلفن ثابت فروشگاه <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="phone"
                        id="store-phone-input"
                        value={formData.phone || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۰۲۱-۸۸۲۲۳۳۴۴"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-700 dark:text-slate-200 font-bold">
                          شماره همراه / واتساپ
                        </label>
                        {mobileDigits.length > 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              /^09\d{9}$/.test(mobileDigits)
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {/^09\d{9}$/.test(mobileDigits) ? 'معتبر' : `${toPersianDigits(mobileDigits.length)} رقم`}
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="mobile"
                        id="store-mobile-input"
                        value={formData.mobile || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۰۹۱۲۳۴۵۶۷۸۹"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-700 dark:text-slate-200 font-bold">
                          کد پستی ۱۰ رقمی اقامتگاه
                        </label>
                        {postalDigits.length > 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              postalDigits.length === 10
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {toPersianDigits(postalDigits.length)}/۱۰ رقم
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="postalCode"
                        id="store-postal-code-input"
                        value={formData.postalCode || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۱۴۱۵۸۳۳۶۵۴"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>

                    <div className="md:col-span-3">
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        <span>نشانی دقیق فروشگاه / اقامتگاه قانونی (جهت درج در فاکتور)</span>
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="address"
                        id="store-address-input"
                        value={formData.address || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: تهران، میدان ونک، خیابان ملاصدرا، پلاک ۱۲، واحد ۴"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-medium outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 3: Official Seller Tax & Legal Details */}
                <div className="p-4 sm:p-5 bg-gradient-to-r from-emerald-50/90 dark:from-emerald-950/50 to-teal-50/70 dark:to-teal-950/40 rounded-2xl border-2 border-emerald-300/80 dark:border-emerald-800/70 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-200 dark:border-emerald-800/70 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0">
                        <Building2 className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="font-black text-slate-900 dark:text-slate-100 text-sm">
                          ۳. پرونده فروشنده رسمی (ویژه فاکتور رسمی دارایی و سامانه مودیان)
                        </h4>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 font-medium mt-0.5">
                          در فاکتورهای رسمی، این مشخصات به همراه تلفن و آدرس بخش بالا در کادر «مشخصات فروشنده» درج می‌شود.
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] bg-emerald-600 text-white font-extrabold px-2.5 py-1 rounded-lg self-start sm:self-auto shadow-2xs shrink-0">
                      مختص فاکتور رسمی
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                    <div>
                      <label className="block text-slate-800 dark:text-slate-100 font-bold mb-1.5">
                        نام فروشنده رسمی / شرکت <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="sellerName"
                        id="store-seller-name-input"
                        value={formData.sellerName || ''}
                        onChange={handleInputChange}
                        placeholder={formData.storeName || 'مثال: شرکت تجارت گستر'}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-bold outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-800 dark:text-slate-100 font-bold">
                          شماره اقتصادی <span className="text-rose-500">*</span>
                        </label>
                        {economicDigits.length > 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              economicDigits.length === 12 || economicDigits.length === 14
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {toPersianDigits(economicDigits.length)} رقم
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="economicCode"
                        id="store-economic-code-input"
                        value={formData.economicCode || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۴۱۱۴۸۷۹۵۴۳۲۱"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-800 dark:text-slate-100 font-bold mb-1.5">
                        شماره ثبت / پروانه کسب <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="registrationNumber"
                        id="store-registration-input"
                        value={formData.registrationNumber || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۵۴۳۲۱۰"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-800 dark:text-slate-100 font-bold">
                          شناسه ملی / کد ملی <span className="text-rose-500">*</span>
                        </label>
                        {nationalDigits.length > 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              nationalDigits.length === 10 || nationalDigits.length === 11
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {toPersianDigits(nationalDigits.length)} رقم
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="nationalCode"
                        id="store-national-code-input"
                        value={formData.nationalCode || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۱۰۱۰۹۸۷۶۵۴۳"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>
                  </div>

                  {/* Missing fields hint when incomplete */}
                  {!allOfficialReady && (
                    <div className="bg-amber-50/90 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 rounded-xl px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex flex-wrap items-center gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span className="font-bold">موارد ناقص برای فاکتور رسمی:</span>
                      <span>
                        {officialReadinessChecks
                          .filter((c) => !c.ok)
                          .map((c) => c.label)
                          .join('، ')}
                      </span>
                    </div>
                  )}

                  {/* Live Official Invoice Seller Header Preview */}
                  <div className="bg-white/90 dark:bg-slate-900/90 rounded-xl border border-emerald-200 dark:border-emerald-800/70 p-3.5 text-[11px] space-y-2">
                    <div className="flex items-center justify-between text-emerald-900 dark:text-emerald-200 font-bold border-b border-emerald-100 dark:border-emerald-900/50 pb-2">
                      <div className="flex items-center gap-2">
                        {effectiveLogo && (
                          <img
                            src={effectiveLogo}
                            alt="لوگو"
                            className="w-6 h-6 rounded object-contain border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900"
                          />
                        )}
                        <span className="font-black text-slate-900 dark:text-slate-100">
                          {formData.storeName || 'فروشگاه شما'}
                        </span>
                        {formData.tagline && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-normal hidden sm:inline">
                            — {formData.tagline}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 rounded font-bold shrink-0">
                        پیش‌نمایش سربرگ فروشنده
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-slate-700 dark:text-slate-200">
                      <div>
                        <span className="text-slate-400 block text-[10px]">نام فروشنده:</span>
                        <strong className="text-slate-900 dark:text-slate-100 font-black truncate block">
                          {formData.sellerName || formData.storeName || '---'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">شماره اقتصادی:</span>
                        <strong className="font-mono text-slate-900 dark:text-slate-100 font-bold block" dir="ltr">
                          {formData.economicCode ? toPersianDigits(formData.economicCode) : '---'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">شماره ثبت / شناسه:</span>
                        <strong className="font-mono text-slate-900 dark:text-slate-100 font-bold block" dir="ltr">
                          {formData.registrationNumber
                            ? toPersianDigits(formData.registrationNumber)
                            : formData.nationalCode
                            ? toPersianDigits(formData.nationalCode)
                            : '---'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">تلفن تماس:</span>
                        <strong className="font-mono text-slate-900 dark:text-slate-100 font-bold block" dir="ltr">
                          {formData.phone || formData.mobile
                            ? toPersianDigits(formData.phone || formData.mobile)
                            : '---'}
                        </strong>
                      </div>
                      <div className="col-span-2 sm:col-span-4 text-[10px] text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-1.5 flex flex-wrap justify-between gap-2">
                        <span>
                          <strong className="text-slate-500 dark:text-slate-400">آدرس: </strong>
                          {formData.address || 'نشانی ثبت نشده'}
                        </span>
                        {formData.postalCode && (
                          <span>
                            <strong className="text-slate-500 dark:text-slate-400">کد پستی: </strong>
                            <span className="font-mono">{toPersianDigits(formData.postalCode)}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 4: Default Invoice Footer Text */}
                <div className="p-4 sm:p-5 bg-slate-50/80 dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-slate-900 dark:text-slate-100 font-black">
                      ۴. متن پانویس پیش‌فرض فاکتورها (شرایط گارانتی، شماره کارت یا پیام تشکر)
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        {
                          label: 'پیام تشکر',
                          text: 'از خرید و حسن اعتماد شما صمیمانه سپاسگزاریم.',
                        },
                        {
                          label: 'مهلت تست ۲۴ ساعته',
                          text: 'کالاهای دارای گارانتی تا ۲۴ ساعت پس از تحویل دارای مهلت تست سلامت می‌باشند.',
                        },
                        {
                          label: 'شرط مرجوعی با فاکتور',
                          text: 'ارائه اصل فاکتور هنگام مراجعه برای خدمات پس از فروش یا مرجوعی الزامی است.',
                        },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            setFormData((prev: any) => ({
                              ...prev,
                              invoiceFooterText: preset.text,
                              printLayout: prev.printLayout
                                ? { ...prev.printLayout, customFooterNotes: preset.text }
                                : prev.printLayout,
                            }))
                          }
                          className="text-[10px] font-bold px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-700 dark:text-slate-200 hover:text-emerald-800 dark:hover:text-emerald-200 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer"
                        >
                          + {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <textarea
                    name="invoiceFooterText"
                    id="store-footer-textarea"
                    rows={2}
                    value={formData.invoiceFooterText || ''}
                    onChange={handleInputChange}
                    placeholder="از خرید و اعتماد شما سپاسگزاریم..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl p-3 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 leading-relaxed"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    این متن به‌صورت خودکار با تنظیمات پاورقی بخش «تنظیمات چاپ و خروجی PDF» همگام می‌شود.
                  </p>
                </div>
              </div>
            );
          })()
  );
}
