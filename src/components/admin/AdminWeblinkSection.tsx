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

export function renderAdminWeblinkSection(ctx: any) {
  const {
    activeSection,
    allShareLinks,
    canAccessFullAdmin,
    copiedLinkToken,
    customers,
    filteredShareLinks,
    formData,
    handleCopyShareLinkRow,
    handleSave,
    handleToggleShareLinkRow,
    invoices,
    onNavigateToTab,
    setEditingShareLinkInvoice,
    setFormData,
    setWeblinkFilter,
    setWeblinkSearch,
    target,
    togglingLinkId,
    weblinkFilter,
    weblinkSearch,
    weblinkStats,
  } = ctx;

  return (
    canAccessFullAdmin && activeSection === 'weblink' && (
            <div className="space-y-5">
              {/* Settings Card */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 flex-wrap gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                      <Globe className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100">
                        تنظیمات نسخه آنلاین و پیوند تحت وب مشتریان
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        کنترل دسترسی سراسری، تنظیمات پیش‌فرض لینک‌های جدید و مدیریت متمرکز تمام لینک‌های صادرشده
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">فعال بودن سیستم نسخه آنلاین</span>
                    <input
                      type="checkbox"
                      name="webInvoiceEnabled"
                      checked={formData.webInvoiceEnabled !== false}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, webInvoiceEnabled: e.target.checked }))}
                      className="w-4 h-4 rounded text-sky-600 dark:text-sky-400 focus:ring-sky-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                    />
                  </label>
                </div>

                {formData.webInvoiceEnabled !== false ? (
                  <div className="space-y-5">
                    {/* Config Form Fields */}
                    <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-4">
                      <h4 className="font-bold text-slate-800 dark:text-slate-100 text-xs">
                        تنظیمات پیش‌فرض هنگام صدور لینک‌های جدید:
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* Default Expiry */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                            مدت زمان پیش‌فرض اعتبار پیوندها:
                          </label>
                          <select
                            value={formData.webInvoiceDefaultExpiryHours ?? 0}
                            onChange={(e) => setFormData((prev: any) => ({ ...prev, webInvoiceDefaultExpiryHours: Number(e.target.value) }))}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500/20 cursor-pointer"
                          >
                            <option value={0}>همیشه معتبر (بدون انقضای خودکار)</option>
                            <option value={24}>۲۴ ساعت (۱ روز)</option>
                            <option value={72}>۳ روز (۷۲ ساعت)</option>
                            <option value={168}>۷ روز (۱ هفته)</option>
                            <option value={720}>۳۰ روز (۱ ماه)</option>
                          </select>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                            پس از اتمام این زمان، لینک منقضی شده و دسترسی مشتری به صورت خودکار بسته می‌شود.
                          </span>
                        </div>

                        {/* Custom Domain with Live Preview */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                            دامنه یا آدرس اینترنتی سفارشی (اختیاری):
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            placeholder="https://factor.mycompany.ir"
                            value={formData.webInvoiceCustomDomain || ''}
                            onChange={(e) => setFormData((prev: any) => ({ ...prev, webInvoiceCustomDomain: e.target.value }))}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500/20"
                          />
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                            <span>پیش‌نمایش لینک خروجی:</span>
                            <code dir="ltr" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 px-1.5 py-0.5 rounded font-mono text-slate-700 dark:text-slate-200 truncate max-w-full">
                              {StorageService.buildInvoicePublicUrl('inv_sample', formData.webInvoiceCustomDomain)}
                            </code>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                        <label className="flex items-center justify-between p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                          <div>
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">مجاز بودن دانلود PDF و چاپ توسط مشتری</span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">نمایش دکمه‌های دانلود PDF و چاپ در صفحه آنلاین مشتری</span>
                          </div>
                          <input
                            type="checkbox"
                            checked={formData.webInvoiceAllowPdfDownload !== false}
                            onChange={(e) => setFormData((prev: any) => ({ ...prev, webInvoiceAllowPdfDownload: e.target.checked }))}
                            className="w-4 h-4 text-sky-600 dark:text-sky-400 rounded cursor-pointer shrink-0 mr-2"
                          />
                        </label>

                        <label className="flex items-center justify-between p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                          <div>
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">الزام پیش‌فرض رمز عبور (پین‌کد)</span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">تنظیم خودکار ۴ رقم آخر شماره موبایل مشتری روی لینک‌های جدید</span>
                          </div>
                          <input
                            type="checkbox"
                            checked={!!formData.webInvoiceRequirePinDefault}
                            onChange={(e) => setFormData((prev: any) => ({ ...prev, webInvoiceRequirePinDefault: e.target.checked }))}
                            className="w-4 h-4 text-indigo-600 dark:text-indigo-400 rounded cursor-pointer shrink-0 mr-2"
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-center bg-rose-50/70 dark:bg-rose-950/45 rounded-2xl border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300 text-xs space-y-1">
                    <p className="font-bold">دسترسی سراسری به تمام لینک‌های آنلاین مشتریان متوقف شده است</p>
                    <p className="text-rose-700 dark:text-rose-300">با ذخیره این وضعیت، هیچ مشتری نمی‌تواند لینک‌های فاکتور یا پورتال آنلاین خود را باز کند.</p>
                  </div>
                )}

                {/* Bottom Save Footer */}
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    پس از تغییر تنظیمات سراسری یا دامنه سفارشی، دکمه ذخیره را بزنید.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSave()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>ذخیره تنظیمات نسخه آنلاین</span>
                  </button>
                </div>
              </div>

              {/* Centralized Active Share Links Manager */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <span>مدیریت متمرکز لینک‌های صادر شده ({toPersianDigits(weblinkStats.total)})</span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      مشاهده آمار بازدید، کپی سریع، مسدودسازی آنی و تنظیم QR یا رمز عبور برای تمامی لینک‌های فاکتور و پورتال مشتری
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onNavigateToTab('invoices')}
                      className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      لیست فاکتورها
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateToTab('customers')}
                      className="px-3.5 py-2 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      لیست مشتریان
                    </button>
                  </div>
                </div>

                {/* 4-Metric KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
                  <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70">
                    <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 block">لینک‌های فعال</span>
                    <span className="text-xl font-black font-mono text-emerald-900 dark:text-emerald-200 mt-1 block">
                      {toPersianDigits(weblinkStats.active)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-sky-50/60 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70">
                    <span className="text-[11px] font-bold text-sky-800 dark:text-sky-300 block">مجموع بازدید مشتریان</span>
                    <span className="text-xl font-black font-mono text-sky-900 dark:text-sky-200 mt-1 block">
                      {toPersianDigits(weblinkStats.totalViews)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70">
                    <span className="text-[11px] font-bold text-indigo-800 dark:text-indigo-300 block">محافظت‌شده با رمز</span>
                    <span className="text-xl font-black font-mono text-indigo-900 dark:text-indigo-200 mt-1 block">
                      {toPersianDigits(weblinkStats.pinProtected)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70">
                    <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 block">مسدود یا منقضی</span>
                    <span className="text-xl font-black font-mono text-amber-900 dark:text-amber-200 mt-1 block">
                      {toPersianDigits(weblinkStats.blockedOrExpired)}
                    </span>
                  </div>
                </div>

                {/* Search & Filter Toolbar */}
                <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={weblinkSearch}
                      onChange={(e) => setWeblinkSearch(e.target.value)}
                      placeholder="جستجو بر اساس نام مشتری، شماره فاکتور یا شماره تماس..."
                      className="w-full pr-9 pl-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs outline-none focus:border-sky-500 focus:bg-white dark:focus:bg-slate-900 transition-colors"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {([
                      { id: 'all', label: 'همه' },
                      { id: 'active', label: 'فعال' },
                      { id: 'pin', label: 'رمزدار' },
                      { id: 'disabled', label: 'مسدود' },
                      { id: 'expired', label: 'منقضی / تکمیل' },
                    ] as const).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setWeblinkFilter(tab.id)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer border ${
                          weblinkFilter === tab.id
                            ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900'
                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Links Table */}
                {allShareLinks.length === 0 ? (
                  <div className="p-10 text-center bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-2">
                    <Globe className="w-10 h-10 text-slate-300 mx-auto" />
                    <h4 className="text-sm font-bold text-slate-700 dark:text-slate-200">هنوز هیچ لینک آنلاینی صادر نشده است</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                      از بخش «لیست فاکتورها» یا «مشتریان» روی دکمه پیوند آنلاین کلیک کنید تا لینک اختصاصی، QR کد و رمز عبور ایجاد شود.
                    </p>
                  </div>
                ) : filteredShareLinks.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-2">
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300">هیچ لینکی مطابق با فیلتر یا جستجوی فعلی یافت نشد.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setWeblinkSearch('');
                        setWeblinkFilter('all');
                      }}
                      className="px-3 py-1.5 bg-slate-900 dark:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer"
                    >
                      نمایش همه لینک‌ها
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-2xl">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80">
                        <tr>
                          <th className="py-2.5 px-3 font-bold">مشتری / سند</th>
                          <th className="py-2.5 px-3 font-bold">وضعیت و امنیت</th>
                          <th className="py-2.5 px-3 font-bold text-center">بازدید</th>
                          <th className="py-2.5 px-3 font-bold">آخرین فعالیت / انقضا</th>
                          <th className="py-2.5 px-3 font-bold text-left">عملیات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredShareLinks.map((item: any) => {
                          const publicUrl = StorageService.buildInvoicePublicUrl(item.token, formData.webInvoiceCustomDomain);
                          const statusBadge = !item.enabled
                            ? { text: 'مسدود', cls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70' }
                            : item.isExpired
                            ? { text: 'منقضی', cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70' }
                            : item.isLimitReached
                            ? { text: 'تکمیل سقف', cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70' }
                            : { text: 'فعال', cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70' };

                          return (
                            <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/60 transition-colors">
                              <td className="py-3 px-3">
                                <div className="font-bold text-slate-900 dark:text-slate-100">{item.customerName}</div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                                  <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                                    item.kind === 'customer'
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70'
                                      : 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70'
                                  }`}>
                                    {item.title}
                                  </span>
                                  {item.customerPhone && (
                                    <span className="font-mono tabular-nums">{toPersianDigits(item.customerPhone)}</span>
                                  )}
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${statusBadge.cls}`}>
                                    {statusBadge.text}
                                  </span>
                                  {item.pinRequired && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70">
                                      <Lock className="w-2.5 h-2.5" />
                                      <span>پین</span>
                                    </span>
                                  )}
                                  {item.isOneTime && (
                                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80">
                                      یکبارمصرف
                                    </span>
                                  )}
                                  {!item.allowPdfDownload && (
                                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80">
                                      بدون PDF
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="py-3 px-3 text-center font-mono font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                                {toPersianDigits(item.viewCount)}
                                {item.isOneTime ? ' / ۱' : item.maxViews ? ` / ${toPersianDigits(item.maxViews)}` : ''}
                              </td>

                              <td className="py-3 px-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums space-y-0.5">
                                {item.lastViewedAt ? (
                                  <div>
                                    بازدید: {toPersianDigits(new Date(item.lastViewedAt).toLocaleDateString('fa-IR'))}
                                  </div>
                                ) : (
                                  <div className="text-slate-400">هنوز مشاهده نشده</div>
                                )}
                                {item.expiresAt && (
                                  <div className={item.isExpired ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-500 dark:text-slate-400'}>
                                    انقضا: {toPersianDigits(new Date(item.expiresAt).toLocaleDateString('fa-IR'))}
                                  </div>
                                )}
                              </td>

                              <td className="py-3 px-3">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleCopyShareLinkRow(item.token)}
                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                                    title="کپی پیوند"
                                  >
                                    {copiedLinkToken === item.token ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>

                                  <a
                                    href={publicUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                                    title="پیش‌نمایش صفحه مشتری"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>

                                  <button
                                    type="button"
                                    onClick={() => handleToggleShareLinkRow(item)}
                                    disabled={togglingLinkId === item.id}
                                    className={`p-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                                      item.enabled
                                        ? 'bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                                        : 'bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                                    }`}
                                    title={item.enabled ? 'مسدودسازی فوری' : 'فعال‌سازی مجدد'}
                                  >
                                    <Power className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setEditingShareLinkInvoice(item.invoiceObject)}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                    title="تنظیمات، رمز عبور و QR کد"
                                  >
                                    <QrCode className="w-3.5 h-3.5 text-sky-400" />
                                    <span className="hidden sm:inline">تنظیمات</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )
  );
}
