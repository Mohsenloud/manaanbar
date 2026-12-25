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

export function renderAdminTelegramSection(ctx: any) {
  const {
    activeSection,
    botTestResult,
    canAccessFullAdmin,
    chequeReminderCheckMsg,
    formData,
    handleCheckChequeReminders,
    handleCheckProformaReminders,
    handleSave,
    handleTestBotConnection,
    handleTestTelegramMessage,
    isCheckingChequeReminders,
    isCheckingProformaReminders,
    isTestingBot,
    isTestingMsg,
    list,
    msgTestResult,
    proformaReminderCheckMsg,
    setBotTestResult,
    setFormData,
    setMsgTestResult,
    setShowBotToken,
    showBotToken,
  } = ctx;

  return (
    canAccessFullAdmin && activeSection === 'telegram' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#229ED9] text-white flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
                    <Send className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <span>تنظیمات ربات تلگرام و ارسال مستقیم فایل PDF</span>
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                        formData.telegramBotEnabled
                          ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80'
                      }`}>
                        {formData.telegramBotEnabled ? 'سرویس فعال است' : 'سرویس غیرفعال'}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      ارسال بی‌واسطه و بدون فیلتر فایل‌های PDF فاکتورهای فروش و حواله‌های خروج انبار به چت، کانال یا گروه تلگرام
                    </p>
                  </div>
                </div>

                {/* Save button shortcut */}
                <button
                  type="button"
                  onClick={() => handleSave()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer self-start sm:self-auto"
                >
                  <Save className="w-4 h-4" />
                  <span>ذخیره تنظیمات</span>
                </button>
              </div>

              {/* 1. Main Enable/Disable Toggle Card */}
              <div className={`p-4 rounded-xl border transition-all ${
                formData.telegramBotEnabled
                  ? 'bg-blue-50/60 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/70'
                  : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80'
              }`}>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                      formData.telegramBotEnabled ? 'bg-[#229ED9] text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                    }`}>
                      <Bot className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs sm:text-sm block">
                        فعال‌سازی سرویس ارسال مستقیم به تلگرام
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        با فعال‌بودن این گزینه، دکمه «ارسال مستقیم PDF به تلگرام» در پنجره‌های فاکتور و حواله خروج فعال می‌شود.
                      </span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    name="telegramBotEnabled"
                    checked={!!formData.telegramBotEnabled}
                    onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramBotEnabled: e.target.checked }))}
                    className="w-5 h-5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer"
                  />
                </label>
              </div>

              {/* 2. Bot Token Card */}
              <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/40 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-100 mb-1">
                    توکن اختصاصی ربات تلگرام (Bot Token) <span className="text-rose-500">*</span>
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 leading-relaxed">
                    توکن محرمانه‌ای که پس از ساخت ربات از BotFather تلگرام دریافت کرده‌اید.
                  </p>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showBotToken ? 'text' : 'password'}
                        name="telegramBotToken"
                        dir="ltr"
                        placeholder="123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ"
                        value={formData.telegramBotToken || ''}
                        onChange={(e) => {
                          setFormData((prev: any) => ({ ...prev, telegramBotToken: e.target.value }));
                          if (botTestResult) setBotTestResult(null);
                        }}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBotToken(!showBotToken)}
                        className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        title={showBotToken ? 'مخفی کردن توکن' : 'نمایش توکن'}
                      >
                        {showBotToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleTestBotConnection}
                      disabled={isTestingBot || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs transition-all shadow-xs cursor-pointer shrink-0"
                    >
                      {isTestingBot ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>در حال بررسی...</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-4 h-4 text-amber-300" />
                          <span>تست اتصال به ربات</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Bot Test Feedback Banner */}
                {botTestResult && (
                  <div className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 animate-fadeIn ${
                    botTestResult.success
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                  }`}>
                    <div className="flex items-center gap-2">
                      {botTestResult.success ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <span>{botTestResult.message}</span>
                    </div>
                    {botTestResult.botInfo && (
                      <span className="font-mono text-[11px] bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 px-2 py-0.5 rounded font-bold shrink-0">
                        @{botTestResult.botInfo.username}
                      </span>
                    )}
                  </div>
                )}

                {/* BotFather Guide Accordion */}
                <div className="p-3 bg-blue-50/70 dark:bg-blue-950/45 border border-blue-200 dark:border-blue-800/70 rounded-xl text-xs space-y-1.5 text-blue-900 dark:text-blue-200">
                  <div className="font-bold flex items-center gap-1.5 text-blue-950 dark:text-blue-200">
                    <HelpCircle className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>راهنمای ۱ دقیقه‌ای دریافت توکن از تلگرام:</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-blue-800 dark:text-blue-300 pr-1 leading-relaxed">
                    <li>در تلگرام وارد ربات رسمی <strong>@BotFather</strong> شوید.</li>
                    <li>دستور <code>/newbot</code> را ارسال کرده و نام و سپس نام کاربری (که به bot ختم شود) تعیین نمایید.</li>
                    <li>کد توکنی که BotFather به شما می‌دهد (شبیه <code>123456789:ABCdef...</code>) را کپی کرده و در کادر بالا وارد کنید.</li>
                  </ol>
                </div>
              </div>

              {/* 3. Default Chat / Channel / Group ID Card */}
              <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/40 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-100 mb-1">
                    شناسه پیش‌فرض چت، کانال یا گروه مقصد (Chat ID) <span className="text-rose-500">*</span>
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 leading-relaxed">
                    فایل‌های PDF ارسالی به صورت پیش‌فرض به این چت یا کانال فرستاده خواهند شد.
                  </p>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      name="telegramChatId"
                      dir="ltr"
                      placeholder="مثال: 123456789 یا @MyStoreChannel یا -1001234567890"
                      value={formData.telegramChatId || ''}
                      onChange={(e) => {
                        setFormData((prev: any) => ({ ...prev, telegramChatId: e.target.value }));
                        if (msgTestResult) setMsgTestResult(null);
                      }}
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500"
                    />

                    <button
                      type="button"
                      onClick={handleTestTelegramMessage}
                      disabled={isTestingMsg || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured) || !formData.telegramChatId?.trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white font-bold text-xs transition-all shadow-xs cursor-pointer shrink-0"
                    >
                      {isTestingMsg ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>در حال ارسال پیام...</span>
                        </>
                      ) : (
                        <>
                          <MessageSquare className="w-4 h-4 text-emerald-400" />
                          <span>ارسال پیام آزمایشی</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Message Test Feedback Banner */}
                {msgTestResult && (
                  <div className={`p-3 rounded-xl border text-xs flex items-center gap-2 animate-fadeIn ${
                    msgTestResult.success
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                  }`}>
                    {msgTestResult.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    )}
                    <span>{msgTestResult.message}</span>
                  </div>
                )}

                {/* Chat ID Guide Box */}
                <div className="p-3 bg-amber-50/70 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 rounded-xl text-xs space-y-1.5 text-amber-900 dark:text-amber-200">
                  <div className="font-bold flex items-center gap-1.5 text-amber-950 dark:text-amber-200">
                    <HelpCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>نحوه پیدا کردن Chat ID یا اتصال به کانال/گروه:</span>
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-[11px] text-amber-800 dark:text-amber-300 pr-1 leading-relaxed">
                    <li>
                      <strong>ارسال به پی‌وی تلگرام خودتان:</strong> در تلگرام وارد ربات <code>@userinfobot</code> شوید تا عدد Chat ID شما را نمایش دهد. همچنین حتماً قبل از اولین ارسال، یکبار به ربات ساخته‌شده خودتان پیام <code>/start</code> بفرستید.
                    </li>
                    <li>
                      <strong>ارسال به کانال یا گروه:</strong> ربات خود را به کانال یا گروه فروشگاه اضافه کرده و آن را <strong>ادمین (مدیر) با دسترسی ارسال پیام</strong> قرار دهید؛ سپس آیدی عمومی کانال (مانند <code>@MyStoreChannel</code>) یا آیدی عددی گروه را اینجا وارد کنید.
                    </li>
                  </ul>
                </div>
              </div>

              {/* 3.1 Network & Anti-Filter Settings (Reverse Proxy & Local Proxy for Iran) */}
              <div className="p-4 sm:p-5 rounded-2xl border border-amber-200/90 bg-amber-50/80 dark:bg-amber-950/50 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                    <span className="text-xs sm:text-sm font-black text-amber-950 dark:text-amber-200">تنظیمات شبکه و ضد فیلتر تلگرام (ویژه کاربران ایران)</span>
                  </div>
                  <span className="text-[10px] font-bold bg-amber-200 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 px-2.5 py-0.5 rounded-md">
                    رفع خطای fetch failed
                  </span>
                </div>

                <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                  در صورتی که در هنگام ثبت توکن یا تست اتصال با خطای <code>fetch failed</code> مواجه می‌شوید، ارتباط سرور به دلیل فیلترینگ تلگرام در ایران مسدود است. با یکی از روش‌های زیر اتصال بدون مشکل برقرار می‌شود:
                </p>

                {/* Local Proxy Port */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between flex-wrap gap-1">
                    <label className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                      پروکسی محلی سیستم (Local HTTP / SOCKS5 Proxy):
                    </label>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">در صورت روشن بودن فیلترشکن روی ویندوز / سرور</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="مثال: http://127.0.0.1:7890"
                      value={formData.telegramProxyUrl || ''}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramProxyUrl: e.target.value }))}
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-amber-500"
                    />
                    {formData.telegramProxyUrl && (
                      <button
                        type="button"
                        onClick={() => setFormData((prev: any) => ({ ...prev, telegramProxyUrl: '' }))}
                        className="px-2.5 py-2 text-xs text-slate-500 dark:text-slate-400 hover:text-rose-600 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl font-bold cursor-pointer"
                      >
                        پاک کردن
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold">پورت‌های متداول VPN:</span>
                    <button
                      type="button"
                      onClick={() => setFormData((prev: any) => ({ ...prev, telegramProxyUrl: 'http://127.0.0.1:7890' }))}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                        formData.telegramProxyUrl === 'http://127.0.0.1:7890'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                      }`}
                    >
                      کلاش (Clash: 7890)
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData((prev: any) => ({ ...prev, telegramProxyUrl: 'http://127.0.0.1:10809' }))}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                        formData.telegramProxyUrl === 'http://127.0.0.1:10809'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                      }`}
                    >
                      وی‌توری (v2ray: 10809)
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData((prev: any) => ({ ...prev, telegramProxyUrl: 'http://127.0.0.1:2081' }))}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                        formData.telegramProxyUrl === 'http://127.0.0.1:2081'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                      }`}
                    >
                      نکورِی (Nekoray: 2081)
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData((prev: any) => ({ ...prev, telegramProxyUrl: '' }))}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                        !formData.telegramProxyUrl
                          ? 'bg-slate-700 text-white border-slate-700'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                      }`}
                    >
                      بدون پروکسی (مستقیم)
                    </button>
                  </div>
                </div>

                {/* Custom Reverse Proxy / Base URL */}
                <div className="space-y-1.5 pt-2 border-t border-amber-200/60">
                  <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-100">
                    آدرس سرور تلگرام یا ریورس پروکسی (Telegram API Base URL):
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="https://api.telegram.org یا ورکر کلودفلر https://xxx.workers.dev"
                      value={formData.telegramApiUrl || 'https://api.telegram.org'}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramApiUrl: e.target.value }))}
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      onClick={() => setFormData((prev: any) => ({ ...prev, telegramApiUrl: 'https://api.telegram.org' }))}
                      className="px-2.5 py-2 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl font-bold cursor-pointer shrink-0"
                      title="بازگردانی به آدرس رسمی تلگرام"
                    >
                      پیش‌فرض رسمی
                    </button>
                  </div>
                </div>
              </div>

              {/* 3.5 Telegram Send Mode Selector (فقط متنی، PDF، هر دو) */}
              <div className="p-4 sm:p-5 rounded-2xl border border-sky-200/90 bg-sky-50/70 dark:bg-sky-950/45 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="font-bold text-slate-800 dark:text-slate-100 text-xs sm:text-sm flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[#229ED9]" />
                    <span>نحوه و فرمت ارسال گزارش‌ها به تلگرام (ارسال بی‌واسطه و بدون فیلتر)</span>
                  </h4>
                  <span className="text-[11px] bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 font-bold px-2.5 py-0.5 rounded-full">
                    {formData.telegramSendMode === 'text_only'
                      ? '⚡ حالت فقط متنی (فوق‌سریع و بدون فیلتر)'
                      : formData.telegramSendMode === 'both'
                        ? '📑 ارسال فایل PDF + متن مجزا'
                        : '📄 ارسال فایل PDF همراه با کپشن'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Option 1: Text Only (Recommended) */}
                  <button
                    type="button"
                    onClick={() => setFormData((prev: any) => ({ ...prev, telegramSendMode: 'text_only' }))}
                    className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer flex flex-col justify-between gap-2.5 relative ${
                      (formData.telegramSendMode || 'text_only') === 'text_only'
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/50 border-emerald-500 ring-2 ring-emerald-500/20 text-emerald-950 dark:text-emerald-200 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-xs font-bold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                        <Zap className="w-4 h-4" />
                        <span>فقط گزارش متنی</span>
                      </span>
                      <span className="text-[10px] bg-emerald-600 text-white font-bold px-2 py-0.5 rounded">
                        پیشنهادی
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      ارسال آنی خلاصه سند در چند خط متنی مرتب، خوانا و بدون فیلتر به تلگرام؛ بدون نیاز به ساخت فایل PDF و بسیار سبک.
                    </p>
                  </button>

                  {/* Option 2: PDF with caption */}
                  <button
                    type="button"
                    onClick={() => setFormData((prev: any) => ({ ...prev, telegramSendMode: 'pdf_with_caption' }))}
                    className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                      formData.telegramSendMode === 'pdf_with_caption'
                        ? 'bg-blue-50/90 dark:bg-blue-950/50 border-blue-500 ring-2 ring-blue-500/20 text-blue-950 dark:text-blue-200 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-xs font-bold flex items-center gap-1.5 text-[#006699] dark:text-sky-300">
                        <FileText className="w-4 h-4" />
                        <span>فایل PDF + کپشن</span>
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      تولید اتوماتیک فایل رسمی PDF با فرمت انتخابی و ارسال به عنوان فایل ضمیمه به همراه متن توضیحات.
                    </p>
                  </button>

                  {/* Option 3: Both (PDF + separate Text) */}
                  <button
                    type="button"
                    onClick={() => setFormData((prev: any) => ({ ...prev, telegramSendMode: 'both' }))}
                    className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                      formData.telegramSendMode === 'both'
                        ? 'bg-purple-50/90 dark:bg-purple-950/50 border-purple-500 ring-2 ring-purple-500/20 text-purple-950 dark:text-purple-200 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-xs font-bold flex items-center gap-1.5 text-purple-700 dark:text-purple-300">
                        <Sparkles className="w-4 h-4" />
                        <span>ارسال هر دو مورد</span>
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      ارسال همزمان فایل PDF رسمی و یک پیام متنی تفکیک‌شده و کامل برای بررسی سریع روی گوشی یا دسکتاپ.
                    </p>
                  </button>
                </div>
              </div>

              {/* 4. Automated Dispatch Settings (تنظیمات ارسال خودکار و اتوماسیون) */}
              <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/40 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="font-bold text-slate-800 dark:text-slate-100 text-xs sm:text-sm flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-[#229ED9]" />
                    <span>رویدادهای ارسال خودکار گزارش به تلگرام</span>
                  </h4>
                  <span className="text-[11px] bg-blue-100/70 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 font-bold px-2.5 py-0.5 rounded-full">
                    ارسال آنی پس از ثبت یا تأیید
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  با فعال‌سازی هریک از رویدادهای زیر، سیستم به محض ثبت یا تایید سند، خلاصه گزارش متنی یا فایل رسمی را به صورت خودکار به تلگرام ارسال می‌نماید:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {/* 1. Auto-send Confirmed Invoices */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        🧾 ارسال خودکار فاکتور فروش
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        بلافاصله پس از ثبت نهایی فاکتور فروش در سیستم
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendInvoice"
                      checked={!!formData.telegramAutoSendInvoice}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramAutoSendInvoice: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 2. Auto-send Proforma */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        📑 ارسال خودکار صدور پیش‌فاکتور
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض صدور پیش‌فاکتور جدید برای مشتری
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendProforma"
                      checked={!!formData.telegramAutoSendProforma}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramAutoSendProforma: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 3. Auto-send On Proforma Conversion (بعد از تایید) */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-indigo-950 dark:text-indigo-200 text-xs block">
                        🔄 ارسال خودکار بعد از تایید پیش‌فاکتور
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض تایید مشتری و تبدیل پیش‌فاکتور به فاکتور رسمی
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendOnProformaConvert"
                      checked={formData.telegramAutoSendOnProformaConvert !== false}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramAutoSendOnProformaConvert: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-indigo-600 dark:text-indigo-400 focus:ring-indigo-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 3.1 Proforma 7-day Followup Reminder & Instant Check Button */}
                  <div className="p-4 rounded-2xl border-2 border-amber-300 dark:border-amber-700/80 bg-amber-50/90 dark:bg-amber-950/50 shadow-xs space-y-3 sm:col-span-2">
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex items-start gap-2.5 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          name="telegramAutoSendProformaReminder"
                          checked={formData.telegramAutoSendProformaReminder !== false}
                          onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramAutoSendProformaReminder: e.target.checked }))}
                          className="w-4 h-4 mt-0.5 rounded text-amber-600 dark:text-amber-400 focus:ring-amber-500 cursor-pointer shrink-0"
                        />
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-amber-950 dark:text-amber-200 text-xs sm:text-sm">⚠️ هشدار خودکار پیگیری پیش‌فاکتور (گذشت ۷ روز)</span>
                            <span className="text-[10px] bg-amber-200 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 px-2 py-0.5 rounded-md font-black">اتوماسیون دوره‌ای</span>
                          </div>
                          <span className="text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed block mt-1">
                            پس از گذشت ۷ روز از ثبت پیش‌فاکتور، پیام هشدار خودکار در تلگرام ارسال می‌شود تا وضعیت سفارش با مشتری پیگیری شده و به فاکتور فروش تبدیل گردد.
                          </span>
                        </div>
                      </label>
                    </div>

                    {/* دکمه تست دستی و ارسال هشدار */}
                    <div className="pt-2.5 border-t border-amber-200/80 dark:border-amber-800/70 flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-950 dark:text-amber-200">
                        <span>🔔 دکمه تست دستی و ارسال هشدار:</span>
                        <span className="text-[10px] text-amber-800 dark:text-amber-300 font-normal">بررسی آنی و ارسال پیام‌های پیگیری پیش‌فاکتورهای بیش از ۷ روز</span>
                      </div>

                      <button
                        type="button"
                        onClick={handleCheckProformaReminders}
                        disabled={isCheckingProformaReminders || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured) || !formData.telegramChatId?.trim()}
                        className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-black text-xs flex items-center gap-1.5 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                        title="بررسی فوری و ارسال هشدارهای ۷ روزه به تلگرام"
                      >
                        {isCheckingProformaReminders ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>در حال بررسی و ارسال هشدار...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>بررسی فوری و ارسال هشدارهای ۷ روزه پیش‌فاکتور</span>
                          </>
                        )}
                      </button>
                    </div>

                    {proformaReminderCheckMsg && (
                      <div className={`text-xs font-bold p-2.5 rounded-xl ${proformaReminderCheckMsg.success ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700/80' : 'bg-rose-100 dark:bg-rose-950/70 text-rose-950 dark:text-rose-200 border border-rose-300 dark:border-rose-700/80'}`}>
                        {proformaReminderCheckMsg.text}
                      </div>
                    )}
                  </div>

                  {/* 3.2 Cheque 7-day Advance Reminder (Receivable & Payable) */}
                  <div className="p-4 rounded-2xl border-2 border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/45 shadow-xs space-y-3 sm:col-span-2">
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex items-start gap-2.5 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          name="telegramAutoSendChequeReminder"
                          checked={formData.telegramAutoSendChequeReminder !== false}
                          onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramAutoSendChequeReminder: e.target.checked }))}
                          className="w-4 h-4 mt-0.5 rounded text-indigo-600 dark:text-indigo-400 focus:ring-indigo-500 cursor-pointer shrink-0"
                        />
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-indigo-950 dark:text-indigo-200 text-xs sm:text-sm">
                              🧾 یادآوری خودکار سررسید چک‌ها (یک هفته قبل)
                            </span>
                            <span className="text-[10px] bg-indigo-200 dark:bg-indigo-950/70 text-indigo-900 dark:text-indigo-200 px-2 py-0.5 rounded-md font-black">
                              دریافتی و پرداختی
                            </span>
                          </div>
                          <span className="text-[11px] text-indigo-900/90 dark:text-indigo-200/90 leading-relaxed block mt-1">
                            یک هفته (۷ روز) پیش از سررسید تمام چک‌های دریافتی (فروش و واریز مشتریان) و چک‌های پرداختی (خرید و پرداخت به تامین‌کنندگان)، پیام یادآوری خودکار با جزئیات مبلغ، شماره چک و طرف‌حساب به تلگرام ارسال می‌شود.
                          </span>
                        </div>
                      </label>
                    </div>

                    <div className="pt-2.5 border-t border-indigo-200/80 dark:border-indigo-800/70 flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-950 dark:text-indigo-200">
                        <span>🔔 بررسی دستی سررسید چک‌ها:</span>
                        <span className="text-[10px] text-indigo-800 dark:text-indigo-300 font-normal">
                          بررسی چک‌های دریافتی و پرداختی در ۷ روز آینده
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={handleCheckChequeReminders}
                        disabled={isCheckingChequeReminders || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured) || !formData.telegramChatId?.trim()}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-black text-xs flex items-center gap-1.5 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                        title="بررسی فوری سررسید چک‌های ۷ روز آینده و ارسال یادآوری به تلگرام"
                      >
                        {isCheckingChequeReminders ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>در حال بررسی چک‌ها...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>بررسی فوری و ارسال یادآوری چک‌ها</span>
                          </>
                        )}
                      </button>
                    </div>

                    {chequeReminderCheckMsg && (
                      <div
                        className={`text-xs font-bold p-2.5 rounded-xl ${
                          chequeReminderCheckMsg.success
                            ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700/80'
                            : 'bg-rose-100 dark:bg-rose-950/70 text-rose-950 dark:text-rose-200 border border-rose-300 dark:border-rose-700/80'
                        }`}
                      >
                        {chequeReminderCheckMsg.text}
                      </div>
                    )}
                  </div>

                  {/* 4. Purchase Invoice */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block text-emerald-950">
                        🛒 ارسال خودکار فاکتور خرید کالا
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض ثبت فاکتور خرید تامین‌کننده در سیستم
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendPurchaseInvoice"
                      checked={!!formData.telegramAutoSendPurchaseInvoice}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramAutoSendPurchaseInvoice: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 4.1 Auto-send Customer Payment */}
                  <label className="p-3.5 rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/30 hover:bg-emerald-50/80 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-emerald-950 dark:text-emerald-200 text-xs block">
                        💵 ارسال خودکار دریافت مبلغ از مشتری
                      </span>
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed block">
                        به محض ثبت واریزی، فیش، چک یا تسویه حساب خریدار
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendCustomerPayment"
                      checked={formData.telegramAutoSendCustomerPayment !== false}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramAutoSendCustomerPayment: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 4.2 Auto-send Supplier Payment */}
                  <label className="p-3.5 rounded-xl border border-blue-200/80 dark:border-blue-800/70 bg-blue-50/40 dark:bg-blue-950/30 hover:bg-blue-50/80 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-blue-950 dark:text-blue-200 text-xs block">
                        💳 ارسال خودکار پرداخت وجه به تامین‌کننده
                      </span>
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed block">
                        به محض پرداخت وجه، چک یا تسویه بدهی به فروشنده کالا
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendSupplierPayment"
                      checked={formData.telegramAutoSendSupplierPayment !== false}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramAutoSendSupplierPayment: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-blue-600 dark:text-blue-400 focus:ring-blue-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 5. Auto-send Inbound Receipt Issue */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        📥 ارسال خودکار صدور حواله ورود
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض ثبت فاکتور خرید یا صدور حواله ورود انبار
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendInboundReceiptIssue"
                      checked={formData.telegramAutoSendInboundReceiptIssue ?? !!formData.telegramAutoSendInboundReceipt}
                      onChange={(e) => setFormData((prev: any) => {
                        const checked = e.target.checked;
                        const currentConfirm = prev.telegramAutoSendInboundReceiptConfirm ?? !!prev.telegramAutoSendInboundReceipt;
                        return {
                          ...prev,
                          telegramAutoSendInboundReceiptIssue: checked,
                          telegramAutoSendInboundReceipt: checked || currentConfirm,
                        };
                      })}
                      className="w-4 h-4 mt-0.5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 6. Auto-send Inbound Receipt Confirm after warehouse keeper verification */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        ✅ ارسال خودکار تایید حواله ورود
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض تایید ورود اقلام و کنترل فیزیکی کالاها توسط انباردار
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendInboundReceiptConfirm"
                      checked={formData.telegramAutoSendInboundReceiptConfirm ?? !!formData.telegramAutoSendInboundReceipt}
                      onChange={(e) => setFormData((prev: any) => {
                        const checked = e.target.checked;
                        const currentIssue = prev.telegramAutoSendInboundReceiptIssue ?? !!prev.telegramAutoSendInboundReceipt;
                        return {
                          ...prev,
                          telegramAutoSendInboundReceiptConfirm: checked,
                          telegramAutoSendInboundReceipt: checked || currentIssue,
                        };
                      })}
                      className="w-4 h-4 mt-0.5 rounded text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 7. Auto-send Exit Slip Issue */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        📤 ارسال خودکار صدور حواله خروج
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض ثبت فاکتور و صدور برگه حواله خروج کالا
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendExitSlipIssue"
                      checked={formData.telegramAutoSendExitSlipIssue ?? (!!formData.telegramAutoSendExitSlip && !formData.telegramAutoSendOnlyConfirmed)}
                      onChange={(e) => setFormData((prev: any) => {
                        const checked = e.target.checked;
                        const currentConfirm = prev.telegramAutoSendExitSlipConfirm ?? !!prev.telegramAutoSendExitSlip;
                        return {
                          ...prev,
                          telegramAutoSendExitSlipIssue: checked,
                          telegramAutoSendExitSlip: checked || currentConfirm,
                        };
                      })}
                      className="w-4 h-4 mt-0.5 rounded text-amber-600 dark:text-amber-400 focus:ring-amber-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 8. Auto-send Exit Slip after delivery confirmation */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        🚚 ارسال خودکار تایید تحویل حواله خروج
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        بلافاصله پس از تایید تحویل بار و ثبت مشخصات راننده
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendExitSlipConfirm"
                      checked={formData.telegramAutoSendExitSlipConfirm ?? !!formData.telegramAutoSendExitSlip}
                      onChange={(e) => setFormData((prev: any) => {
                        const checked = e.target.checked;
                        const currentIssue = prev.telegramAutoSendExitSlipIssue ?? (!!prev.telegramAutoSendExitSlip && !prev.telegramAutoSendOnlyConfirmed);
                        return {
                          ...prev,
                          telegramAutoSendExitSlipConfirm: checked,
                          telegramAutoSendExitSlip: checked || currentIssue,
                        };
                      })}
                      className="w-4 h-4 mt-0.5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 9. Prioritize Customer Direct Chat */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs sm:col-span-2">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        📱 ارسال مستقیم به تلگرام اختصاصی مشتری
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        در صورت ثبت Chat ID برای مشتری، فاکتور مستقیماً به تلگرام او فرستاده شود
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendCustomerDirect"
                      checked={formData.telegramAutoSendCustomerDirect !== false}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, telegramAutoSendCustomerDirect: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>
                </div>

                {/* 4.1 Telegram PDF Paper Size & Orientation Controls */}
                <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/80 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h5 className="font-bold text-slate-800 dark:text-slate-100 text-xs flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span>تنظیمات سایز و حالت کاغذ (افقی / عمودی) برای ارسال خودکار به تلگرام</span>
                    </h5>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      انتخاب قطع کاغذ و جهت صفحه خروجی PDF ارسالی به ربات
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {/* Invoice Paper Config */}
                    <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                          <Receipt className="w-3.5 h-3.5 text-[#229ED9]" />
                          <span>فاکتور فروش ارسالی به تلگرام</span>
                        </span>
                        <span className="text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded">
                          {(formData.telegramInvoicePageSize || 'a4').toUpperCase()} - {formData.telegramInvoiceOrientation === 'landscape' ? 'افقی' : 'عمودی'} - {(formData.telegramInvoiceTemplate || 'standard') === 'simple' ? 'قالب ساده' : 'قالب استاندارد'}
                        </span>
                      </div>

                      {/* Size Selector */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block">
                          قطع و سایز کاغذ:
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramInvoicePageSize: 'a4' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              (formData.telegramInvoicePageSize || 'a4') === 'a4'
                                ? 'border-[#229ED9] bg-[#229ED9]/10 text-[#006699] ring-1 ring-[#229ED9]/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>A4 (قطع استاندارد)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramInvoicePageSize: 'a5' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              formData.telegramInvoicePageSize === 'a5'
                                ? 'border-[#229ED9] bg-[#229ED9]/10 text-[#006699] ring-1 ring-[#229ED9]/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>A5 (قطع نیم‌برگ)</span>
                          </button>
                        </div>
                      </div>

                      {/* Orientation Selector */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block">
                          جهت قرارگیری صفحه (عمودی / افقی):
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramInvoiceOrientation: 'portrait' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              (formData.telegramInvoiceOrientation || 'portrait') === 'portrait'
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="w-2.5 h-3.5 border-2 border-current rounded-2xs shrink-0" />
                            <span>عمودی (Portrait)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramInvoiceOrientation: 'landscape' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              formData.telegramInvoiceOrientation === 'landscape'
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="w-3.5 h-2.5 border-2 border-current rounded-2xs shrink-0" />
                            <span>افقی (Landscape)</span>
                          </button>
                        </div>
                      </div>

                      {/* Theme / Style Selector (ساده یا استاندارد) */}
                      <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center justify-between">
                          <span>تم و استایل قالب فاکتور:</span>
                          <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">
                            {(formData.telegramInvoiceTemplate || 'standard') === 'simple' ? 'استایل ساده و مینیمال' : 'استایل رسمی و استاندارد'}
                          </span>
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramInvoiceTemplate: 'standard' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                              (formData.telegramInvoiceTemplate || 'standard') === 'standard'
                                ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/45 text-indigo-900 dark:text-indigo-200 ring-1 ring-indigo-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                              <span>استایل استاندارد</span>
                            </div>
                            <span className="text-[9.5px] font-normal text-slate-500 dark:text-slate-400 text-center">
                              سربرگ کادربندی رسمی، اطلاعات کامل
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramInvoiceTemplate: 'simple' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                              formData.telegramInvoiceTemplate === 'simple'
                                ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/45 text-indigo-900 dark:text-indigo-200 ring-1 ring-indigo-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                              <span>استایل ساده</span>
                            </div>
                            <span className="text-[9.5px] font-normal text-slate-500 dark:text-slate-400 text-center">
                              جدول فلت مقادیر، تمیز و خوانا
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Exit Slip Paper Config */}
                    <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                          <Warehouse className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>حواله خروج انبار در تلگرام</span>
                        </span>
                        <span className="text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded">
                          {(formData.telegramExitSlipPageSize || 'a4').toUpperCase()} - {formData.telegramExitSlipOrientation === 'landscape' ? 'افقی' : 'عمودی'} - {(formData.telegramExitSlipTemplate || 'standard') === 'simple' ? 'قالب ساده' : 'قالب استاندارد'}
                        </span>
                      </div>

                      {/* Size Selector */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block">
                          قطع و سایز کاغذ:
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramExitSlipPageSize: 'a4' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              (formData.telegramExitSlipPageSize || 'a4') === 'a4'
                                ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>A4 (قطع استاندارد)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramExitSlipPageSize: 'a5' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              formData.telegramExitSlipPageSize === 'a5'
                                ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>A5 (قطع نیم‌برگ)</span>
                          </button>
                        </div>
                      </div>

                      {/* Orientation Selector */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block">
                          جهت قرارگیری صفحه (عمودی / افقی):
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramExitSlipOrientation: 'portrait' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              (formData.telegramExitSlipOrientation || 'portrait') === 'portrait'
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="w-2.5 h-3.5 border-2 border-current rounded-2xs shrink-0" />
                            <span>عمودی (Portrait)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramExitSlipOrientation: 'landscape' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              formData.telegramExitSlipOrientation === 'landscape'
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="w-3.5 h-2.5 border-2 border-current rounded-2xs shrink-0" />
                            <span>افقی (Landscape)</span>
                          </button>
                        </div>
                      </div>

                      {/* Theme / Style Selector (ساده یا استاندارد) */}
                      <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center justify-between">
                          <span>تم و استایل حواله خروج:</span>
                          <span className="text-[10px] text-amber-700 dark:text-amber-300 font-bold">
                            {(formData.telegramExitSlipTemplate || 'standard') === 'simple' ? 'استایل ساده و بهینه' : 'استایل رسمی و استاندارد'}
                          </span>
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramExitSlipTemplate: 'standard' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                              (formData.telegramExitSlipTemplate || 'standard') === 'standard'
                                ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/45 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                              <span>استایل استاندارد</span>
                            </div>
                            <span className="text-[9.5px] font-normal text-slate-500 dark:text-slate-400 text-center">
                              کادربندی بارگیری، پلاک و امضا
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, telegramExitSlipTemplate: 'simple' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                              formData.telegramExitSlipTemplate === 'simple'
                                ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/45 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                              <span>استایل ساده</span>
                            </div>
                            <span className="text-[9.5px] font-normal text-slate-500 dark:text-slate-400 text-center">
                              اقلام و مقادیر متمرکز، خوانا و سریع
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Helpful Note */}
                <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 text-[11px] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    <strong>سیستم هوشمند اتوماسیون:</strong> اسناد بلافاصله پس از تایید رسمی کارشناس یا انباردار تولید شده و به همراه کپشن اطلاعات مالی و مشخصات سند به ربات تلگرام تحویل داده می‌شوند.
                  </span>
                </div>
              </div>

              {/* Bottom Action Footer */}
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  برای اعمال و فعال‌شدن تغییرات در تمامی بخش‌ها، کلید ذخیره را بفشارید.
                </span>
                <button
                  type="button"
                  onClick={() => handleSave()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-600/20 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>ذخیره نهایی تنظیمات ربات تلگرام</span>
                </button>
              </div>
            </div>
          )
  );
}
