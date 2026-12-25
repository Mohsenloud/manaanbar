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

export function renderAdminModulesSection(ctx: any) {
  const {
    activeSection,
    canAccessFullAdmin,
    customers,
    formData,
    handleInputChange,
    handleToggle,
    invoices,
    onNavigateToTab,
    purchases,
    setActiveSection,
    setFormData,
    users,
  } = ctx;

  return (
    canAccessFullAdmin && activeSection === 'modules' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <SlidersHorizontal className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      کنترل ماژول‌های سیستم و بخش‌های سامانه
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      بخش‌های غیرضروری را خاموش کنید تا منوی کناری و فرم‌ها خلوت‌تر شوند. تغییرات بلافاصله در پیش‌نمایش سایدبار نمایش داده می‌شوند.
                    </p>
                  </div>
                  <button
                    type="button"
                    id="modules-enable-all-btn"
                    onClick={() =>
                      setFormData((prev: any) => ({
                        ...prev,
                        enableInventory: true,
                        enablePurchases: true,
                        enableCustomers: true,
                        enablePayments: true,
                        enableReports: true,
                        enableProforma: true,
                        enableDirectTransfers: true,
                        enableUserMessaging: true,
                        allowAllUsersToSendMessages: true,
                        webInvoiceEnabled: true,
                      }))
                    }
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>فعال‌سازی همه ماژول‌ها</span>
                  </button>
                </div>

                {/* Theme Appearance Selector */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 block">
                      تم ظاهری نرم‌افزار (حالت روز / شب)
                    </span>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      ظاهر کلی پنل به صورت آنی تغییر می‌کند و نسخه‌های چاپی فاکتور همواره سفید و خوانا باقی می‌مانند.
                    </p>
                  </div>
                  <ThemeToggle variant="segmented" />
                </div>

                {/* Branding & App Title Configuration */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-4">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                      نام و عنوان اصلی نرم‌افزار در سربرگ و سایدبار
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1 text-xs">
                        نام برنامه (عنوان بالای صفحه)
                      </label>
                      <input
                        type="text"
                        name="appName"
                        id="admin-app-name-input"
                        value={formData.appName || ''}
                        onChange={handleInputChange}
                        placeholder="مافی"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 font-semibold focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                      />
                      <p className="text-[10px] text-slate-400 mt-1">
                        عنوان دلخواه برای نرم‌افزار که در بالای سربرگ و سایدبار نمایش داده می‌شود.
                      </p>
                    </div>

                    <div className="flex flex-col justify-between">
                      <div>
                        <span className="block text-slate-700 dark:text-slate-200 font-bold mb-1 text-xs">
                          نشان «نسخه فروشگاهی» در بالای صفحه
                        </span>
                        <p className="text-[10px] text-slate-400">
                          فعال یا غیرفعال کردن برچسب سبز رنگ «نسخه فروشگاهی» کنار نام برنامه.
                        </p>
                      </div>

                      <div className="pt-2 flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          {formData.showStoreEditionBadge !== false ? 'فعال (نمایش در سربرگ)' : 'غیرفعال (مخفی)'}
                        </span>
                        <button
                          type="button"
                          id="toggle-store-edition-badge-btn"
                          onClick={() => handleToggle('showStoreEditionBadge')}
                          className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                            formData.showStoreEditionBadge !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <div
                            className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                              formData.showStoreEditionBadge !== false ? '-translate-x-5.5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Split Grid: Module Toggles + Live Sidebar Preview */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* Left/Main Column: Module Switches */}
                  <div className="xl:col-span-7 divide-y divide-slate-100 dark:divide-slate-800 space-y-4">
                    {/* Module 1: Inventory */}
                    <div className="pt-2 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Boxes className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول انبارداری و کاردکس کالا
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          نمایش تب انبار در منوی اصلی، تعریف کالا، مدیریت موجودی، حواله ورود و خروج و گردش کالا.
                        </p>
                        <div className="pt-1">
                          <button
                            type="button"
                            id="modules-goto-warehouses-btn"
                            onClick={() => setActiveSection('warehouses')}
                            className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 font-bold px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-800/70 transition-colors cursor-pointer"
                          >
                            <Warehouse className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                            <span>پیکربندی انبارها و انبار مبدأ حواله خروج</span>
                            <span>←</span>
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-inventory-btn"
                        onClick={() => handleToggle('enableInventory')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enableInventory !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableInventory !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 2: Purchases */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <ShoppingCart className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول فاکتورهای خرید کالا
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          ثبت فاکتور خرید از تأمین‌کنندگان، محاسبه بهای تمام‌شده و صدور خودکار حواله ورود به انبار.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-purchases-btn"
                        onClick={() => handleToggle('enablePurchases')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enablePurchases !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enablePurchases !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 3: Customers */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Users className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول مدیریت مشتریان و خریداران
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          نمایش تب مشتریان در منو، ثبت مشخصات، شماره تماس، کد اقتصادی و سوابق خریدهای هر مشتری.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-customers-btn"
                        onClick={() => handleToggle('enableCustomers')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enableCustomers !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableCustomers !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 4: Payments */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Wallet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول دریافت و پرداخت‌ها
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          ثبت مستقل دریافت‌های نقدی، کارتخوان، چک و حواله، مدیریت سررسید چک‌ها و تسویه حساب مشتریان.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-payments-btn"
                        onClick={() => handleToggle('enablePayments')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enablePayments !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enablePayments !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 5: Reports */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <BarChart3 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول گزارشات تحلیلی و سود و زیان
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          محاسبه خودکار سود ناخالص، درآمد کل، پرفروش‌ترین کالاها و نمودار ماهانه فروش.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-reports-btn"
                        onClick={() => handleToggle('enableReports')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enableReports !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableReports !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 6: Proforma */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <FileCheck className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول صدور پیش‌فاکتورها
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          امکان ثبت پیش‌فاکتور بدون کسر موجودی انبار و تبدیل یک‌کلیکی به فاکتور رسمی فروش.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-proforma-btn"
                        onClick={() => handleToggle('enableProforma')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enableProforma !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableProforma !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 7: Direct Transfers (امانی و تعمیرات) */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <ArrowRightLeft className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول حواله‌های امانی و تعمیرات
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          ثبت ورود و خروج کالای امانی یا تعمیراتی بدون نیاز به صدور فاکتور فروش (زیرمجموعه انبار).
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-transfers-btn"
                        onClick={() => handleToggle('enableDirectTransfers')}
                        disabled={formData.enableInventory === false}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors shrink-0 ${
                          formData.enableInventory === false
                            ? 'bg-slate-200 dark:bg-slate-700 opacity-60 cursor-not-allowed'
                            : formData.enableDirectTransfers !== false
                            ? 'bg-emerald-600 cursor-pointer'
                            : 'bg-slate-300 dark:bg-slate-700 cursor-pointer'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableInventory !== false && formData.enableDirectTransfers !== false
                              ? '-translate-x-5.5'
                              : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 8: Public Web Invoice / Online Customer Version */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول نسخه آنلاین و لینک مشتری
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          تولید لینک اختصاصی و امن برای مشاهده آنلاین فاکتور و دانلود PDF توسط مشتری.
                        </p>
                        <div className="pt-1">
                          <button
                            type="button"
                            id="modules-goto-weblink-btn"
                            onClick={() => setActiveSection('weblink')}
                            className="inline-flex items-center gap-1.5 text-[11px] text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 font-bold px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800/70 transition-colors cursor-pointer"
                          >
                            <Globe className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                            <span>مدیریت لینک‌های آنلاین و تنظیمات پورتال</span>
                            <span>←</span>
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-weblink-btn"
                        onClick={() => handleToggle('webInvoiceEnabled')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.webInvoiceEnabled !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.webInvoiceEnabled !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 9: Internal User Messaging & Login Notices */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول پیام‌رسان داخلی و اعلانات ورود کاربران
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          ارسال پیام متنی به کاربران دیگر با نمایش خودکار پنجره پیغام در زمان ورود هر کاربر.
                        </p>
                        {formData.enableUserMessaging !== false && (
                          <div className="pt-1">
                            <button
                              type="button"
                              id="modules-goto-messages-btn"
                              onClick={() => onNavigateToTab('messages')}
                              className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 font-bold px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 transition-colors cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>ورود به صندوق پیام‌ها و ارسال اعلان</span>
                              <span>←</span>
                            </button>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        id="toggle-module-messaging-btn"
                        onClick={() => handleToggle('enableUserMessaging')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enableUserMessaging !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableUserMessaging !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 9b: Allow All Users to Send Messages */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            اجازه ارسال پیام متنی توسط همه کاربران
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          در صورت غیرفعال کردن، فقط مدیران و سرپرستان امکان ارسال پیام دارند و سایر کاربران فقط دریافت‌کننده هستند.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-all-users-send-btn"
                        onClick={() => handleToggle('allowAllUsersToSendMessages')}
                        disabled={formData.enableUserMessaging === false}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors shrink-0 ${
                          formData.enableUserMessaging === false
                            ? 'bg-slate-200 dark:bg-slate-700 opacity-60 cursor-not-allowed'
                            : formData.allowAllUsersToSendMessages !== false
                            ? 'bg-emerald-600 cursor-pointer'
                            : 'bg-slate-300 dark:bg-slate-700 cursor-pointer'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableUserMessaging !== false && formData.allowAllUsersToSendMessages !== false
                              ? '-translate-x-5.5'
                              : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Indicator 1: Low Stock Alert in Header */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-500" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            نمایش نشانگر هشدار کمبود موجودی در بالای صفحه
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          اگر کالایی به حداقل موجودی برسد، دکمه هشدار در نوار بالای صفحه و موبایل ظاهر می‌شود.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-lowstock-btn"
                        onClick={() => handleToggle('showLowStockAlerts')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.showLowStockAlerts !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.showLowStockAlerts !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Indicator 2: Header Clock */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            نمایش ساعت و تاریخ زنده در سربرگ
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          نمایش تاریخ روز شمسی و ساعت جاری در نوار بالایی صفحه.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-clock-btn"
                        onClick={() => handleToggle('showHeaderClock')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.showHeaderClock !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.showHeaderClock !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Right Column: Live Sidebar Preview */}
                  <div className="xl:col-span-5 xl:sticky xl:top-6">
                    <div
                      id="admin-live-sidebar-preview"
                      className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-900 text-slate-100 p-4 shadow-md space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
                            <LayoutDashboard className="w-4 h-4 text-emerald-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-black text-xs text-white truncate">
                                {formData.appName?.trim() || 'مافی'}
                              </span>
                              {formData.showStoreEditionBadge !== false && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                  نسخه فروشگاهی
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-400">پیش‌نمایش زنده سایدبار سیستم</p>
                          </div>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-emerald-300 border border-slate-700 shrink-0">
                          زنده
                        </span>
                      </div>

                      {/* Primary Action Preview */}
                      <div className="rounded-xl bg-emerald-600/90 px-3 py-2 flex items-center justify-between text-xs font-bold text-white shadow-xs">
                        <span className="flex items-center gap-2">
                          <ReceiptText className="w-4 h-4" />
                          <span>ثبت فاکتور جدید</span>
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-md font-bold ${
                            formData.enableProforma !== false
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-900/40 text-slate-200 line-through'
                          }`}
                        >
                          {formData.enableProforma !== false ? '+ پیش‌فاکتور فعال' : 'پیش‌فاکتور مخفی'}
                        </span>
                      </div>

                      {/* Sidebar Menu Items Live Preview */}
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-bold text-slate-400 px-1">بخش‌ها و دسترسی‌های منوی کناری</p>
                        {[
                          {
                            id: 'dashboard',
                            label: 'پیشخوان و داشبورد',
                            icon: LayoutDashboard,
                            active: true,
                            note: 'همیشه فعال',
                          },
                          {
                            id: 'invoices',
                            label: 'لیست و مدیریت فاکتورها',
                            icon: ReceiptText,
                            active: true,
                            note: formData.webInvoiceEnabled !== false ? 'لینک آنلاین فعال' : 'بدون لینک آنلاین',
                          },
                          {
                            id: 'purchases',
                            label: 'فاکتورهای خرید کالا',
                            icon: ShoppingCart,
                            active: formData.enablePurchases !== false,
                          },
                          {
                            id: 'inventory',
                            label: 'مدیریت انبار و کالا',
                            icon: Boxes,
                            active: formData.enableInventory !== false,
                            subTag:
                              formData.enableInventory !== false
                                ? formData.enableDirectTransfers !== false
                                  ? 'شامل امانی و تعمیرات'
                                  : 'بدون امانی/تعمیرات'
                                : undefined,
                          },
                          {
                            id: 'customers',
                            label: 'مشتریان و صورتحساب',
                            icon: Users,
                            active: formData.enableCustomers !== false,
                          },
                          {
                            id: 'payments',
                            label: 'دریافت و پرداخت‌ها',
                            icon: Wallet,
                            active: formData.enablePayments !== false,
                          },
                          {
                            id: 'reports',
                            label: 'گزارشات و نمودارها',
                            icon: BarChart3,
                            active: formData.enableReports !== false,
                          },
                          {
                            id: 'messages',
                            label: 'پیام‌ها و اعلانات',
                            icon: MessageSquare,
                            active: formData.enableUserMessaging !== false,
                            subTag:
                              formData.enableUserMessaging !== false
                                ? formData.allowAllUsersToSendMessages !== false
                                  ? 'همه کاربران'
                                  : 'فقط مدیران'
                                : undefined,
                          },
                        ].map((item) => {
                          const Icon = item.icon;
                          return (
                            <div
                              key={item.id}
                              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs transition-all ${
                                item.active
                                  ? 'bg-slate-800/80 border-slate-700/80 text-white'
                                  : 'bg-slate-900/60 border-slate-800/60 text-slate-500 dark:text-slate-400 opacity-60'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Icon className={`w-3.5 h-3.5 shrink-0 ${item.active ? 'text-emerald-400' : 'text-slate-600 dark:text-slate-300'}`} />
                                <span className={`font-bold truncate ${!item.active ? 'line-through' : ''}`}>
                                  {item.label}
                                </span>
                                {item.subTag && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-700/80 text-slate-300 shrink-0">
                                    {item.subTag}
                                  </span>
                                )}
                              </div>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                                  item.active
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {item.active ? item.note || 'نمایش' : 'مخفی'}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Additional Active Capabilities Summary */}
                      <div className="pt-2 border-t border-slate-800 grid grid-cols-2 gap-2 text-[10px]">
                        <div
                          className={`rounded-xl px-2.5 py-2 border flex items-center justify-between ${
                            formData.enableDirectTransfers !== false && formData.enableInventory !== false
                              ? 'bg-slate-800/70 border-slate-700 text-slate-200'
                              : 'bg-slate-900 border-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span className="font-bold">امانی و تعمیرات</span>
                          <span className={formData.enableDirectTransfers !== false && formData.enableInventory !== false ? 'text-emerald-400 font-bold' : 'text-slate-500 dark:text-slate-400'}>
                            {formData.enableDirectTransfers !== false && formData.enableInventory !== false ? 'فعال' : 'خاموش'}
                          </span>
                        </div>
                        <div
                          className={`rounded-xl px-2.5 py-2 border flex items-center justify-between ${
                            formData.webInvoiceEnabled !== false
                              ? 'bg-slate-800/70 border-slate-700 text-slate-200'
                              : 'bg-slate-900 border-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span className="font-bold">نسخه آنلاین مشتری</span>
                          <span className={formData.webInvoiceEnabled !== false ? 'text-sky-400 font-bold' : 'text-slate-500 dark:text-slate-400'}>
                            {formData.webInvoiceEnabled !== false ? 'فعال' : 'خاموش'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )
  );
}
