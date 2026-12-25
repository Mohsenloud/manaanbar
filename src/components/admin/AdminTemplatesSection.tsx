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

export function renderAdminTemplatesSection(ctx: any) {
  const {
    activeSection,
    canAccessFullAdmin,
    clampTaxPercent,
    formData,
    handleInputChange,
    handleSave,
    handleToggle,
    setActiveSection,
    setFormData,
    setTemplatesSubTab,
    settings,
    target,
    templatesSubTab,
  } = ctx;

  return (
    canAccessFullAdmin && activeSection === 'templates' && (
            <div className="space-y-6">
              {/* Navigation Sub-Tabs */}
              <div className="bg-white dark:bg-slate-900 p-2 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setTemplatesSubTab('dimensions')}
                  className={`flex-1 min-w-[210px] py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    templatesSubTab === 'dimensions'
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-200 dark:shadow-emerald-950/50'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Sliders className="w-4 h-4" />
                  <span>ابعاد، فونت‌ها و جدول چاپ (سایز ردیف، ستون و قلم)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTemplatesSubTab('templates')}
                  className={`flex-1 min-w-[190px] py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    templatesSubTab === 'templates'
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-200 dark:shadow-emerald-950/50'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Printer className="w-4 h-4" />
                  <span>قالب‌های مجاز چاپ و روش‌های تسویه</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTemplatesSubTab('quality')}
                  className={`flex-1 min-w-[190px] py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    templatesSubTab === 'quality'
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-200 dark:shadow-emerald-950/50'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <FileDown className="w-4 h-4" />
                  <span>کیفیت و وضوح فایل خروجی PDF</span>
                </button>

                {/* Standalone Window Button */}
                <a
                  href={typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}?live-preview=1` : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-black flex items-center justify-center gap-1.5 transition-all shadow-xs border border-slate-700 shrink-0"
                  title="باز کردن پیش‌نمایش زنده در پنجره مستقل / مانیتور دوم با همگام‌سازی بلادرنگ"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                  <span>پنجره مستقل پیش‌نمایش</span>
                </a>
              </div>

              {/* Sub-Tab 1: Dimensions, Fonts, Row & Column sizes (PrintLayoutCustomizer) */}
              {templatesSubTab === 'dimensions' && (
                <PrintLayoutCustomizer
                  value={formData.printLayout}
                  onChange={(newLayout) => {
                    setFormData((prev: any) => ({
                      ...prev,
                      printLayout: newLayout,
                      logo: newLayout.customLogoUrl !== undefined ? newLayout.customLogoUrl : prev.logo,
                      invoiceFooterText: newLayout.customFooterNotes !== undefined ? newLayout.customFooterNotes : prev.invoiceFooterText,
                    }));
                  }}
                  settings={formData}
                  onSave={() => handleSave()}
                />
              )}

              {/* Sub-Tab 2: Templates & Payment Methods */}
              {templatesSubTab === 'templates' && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-8 animate-in fade-in">
                  {/* Part A: Templates */}
                  <div className="space-y-4">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Printer className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    قالب‌های مجاز چاپ و صدور فاکتور
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    تعیین کنید کدام قالب‌های فاکتور برای پرسنل در دسترس باشند.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {/* Template 1: Standard */}
                  <div className={`p-4 rounded-xl border-2 transition-all flex flex-col justify-between ${
                    formData.enableStandardTemplate ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-700/80 opacity-60'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <FileText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                        <button
                          type="button"
                          onClick={() => handleToggle('enableStandardTemplate')}
                          className={`text-xs font-bold px-2 py-0.5 rounded cursor-pointer ${
                            formData.enableStandardTemplate ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {formData.enableStandardTemplate ? 'فعال' : 'غیرفعال'}
                        </button>
                      </div>
                      <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100">فاکتور استاندارد A4/A5</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        قالب عمومی با طراحی شیک برای شرکت‌ها، عمده‌فروشی و خرده‌فروشی.
                      </p>
                    </div>
                  </div>

                  {/* Template 2: Simple & Clean */}
                  <div className={`p-4 rounded-xl border-2 transition-all flex flex-col justify-between ${
                    formData.enableSimpleTemplate !== false ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-700/80 opacity-60'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <FileSpreadsheet className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                        <button
                          type="button"
                          onClick={() => handleToggle('enableSimpleTemplate')}
                          className={`text-xs font-bold px-2 py-0.5 rounded cursor-pointer ${
                            formData.enableSimpleTemplate !== false ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {formData.enableSimpleTemplate !== false ? 'فعال' : 'غیرفعال'}
                        </button>
                      </div>
                      <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100">قالب ساده و خوانا (جدول منظم)</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        چیدمان منظم با جدول ساده و وضوح و خوانایی بسیار بالا برای PDF و پرینت.
                      </p>
                    </div>
                  </div>

                  {/* Template 3: Official */}
                  <div className={`p-4 rounded-xl border-2 transition-all flex flex-col justify-between ${
                    formData.enableOfficialTemplate ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-700/80 opacity-60'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <Building2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                        <button
                          type="button"
                          onClick={() => handleToggle('enableOfficialTemplate')}
                          className={`text-xs font-bold px-2 py-0.5 rounded cursor-pointer ${
                            formData.enableOfficialTemplate ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {formData.enableOfficialTemplate ? 'فعال' : 'غیرفعال'}
                        </button>
                      </div>
                      <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100">فاکتور رسمی مالیاتی دارایی</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        مطابق ساختار مصوب سازمان امور مالیاتی کشور با کد اقتصادی و شناسه ملی.
                      </p>
                    </div>
                    {formData.enableOfficialTemplate && (
                      <div className="mt-3 pt-2.5 border-t border-emerald-200/60 bg-emerald-50/50 dark:bg-emerald-950/35 rounded-lg p-2 text-[11px] space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-emerald-900 dark:text-emerald-200">نرخ ارزش افزوده رسمی:</span>
                          <span className="font-black text-xs text-emerald-950 dark:text-emerald-200 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 px-2 py-0.5 rounded">
                            {toPersianDigits(clampTaxPercent(Number(formData.officialTaxPercent ?? formData.taxPercent ?? 10)))}٪
                          </span>
                        </div>
                        <div className="text-[10px] text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
                          <span>
                            {formData.autoApplyOfficialTax !== false
                              ? 'اعمال خودکار هنگام انتخاب قالب رسمی فعال است.'
                              : 'افزودن خودکار غیرفعال (انتخاب دستی).'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveSection('invoice')}
                            className="font-black text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 underline cursor-pointer shrink-0"
                          >
                            ویرایش
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Template 4: Thermal */}
                  <div className={`p-4 rounded-xl border-2 transition-all flex flex-col justify-between ${
                    formData.enableThermalTemplate ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-700/80 opacity-60'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <Receipt className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                        <button
                          type="button"
                          onClick={() => handleToggle('enableThermalTemplate')}
                          className={`text-xs font-bold px-2 py-0.5 rounded cursor-pointer ${
                            formData.enableThermalTemplate ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {formData.enableThermalTemplate ? 'فعال' : 'غیرفعال'}
                        </button>
                      </div>
                      <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100">رسید فیش پرینتر حرارتی (POS)</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        چاپ سریع برای رول حرارتی ۸ سانتی مناسب فروشگاه‌ها و فست‌فود.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Default Template Choice */}
                <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">قالب پیش‌فرض در پیش‌نمایش چاپ:</span>
                  <select
                    name="defaultTemplate"
                    value={formData.defaultTemplate}
                    onChange={handleInputChange}
                    className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                  >
                    <option value="standard">فاکتور استاندارد (A4 / A5)</option>
                    <option value="simple">فاکتور ساده و خوانا (جدول منظم و مقادیر شفاف)</option>
                    <option value="official">فاکتور رسمی دارایی</option>
                    <option value="thermal">رسید حرارتی ۸۰ میلی‌متری</option>
                  </select>
                </div>

                {/* Exit Slip Template Choice */}
                <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">قالب پیش‌فرض حواله خروج کالا از انبار:</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">طرح‌بندی پیش‌فرض هنگام مشاهده، چاپ و صدور PDF حواله خروج</span>
                  </div>
                  <select
                    name="defaultExitSlipTemplate"
                    value={formData.defaultExitSlipTemplate || 'standard'}
                    onChange={handleInputChange}
                    className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                  >
                    <option value="standard">حواله استاندارد انبارداری</option>
                    <option value="simple">حواله ساده و خوانا (جدول منظم و خوانایی بالا)</option>
                  </select>
                </div>
              </div>

              {/* Part B: Payment Methods */}
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <CreditCard className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    روش‌های مجاز دریافت وجه در فاکتور
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    فعال یا غیرفعال کردن گزینه‌های پرداخت در فرم تسویه فاکتور.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  {/* Method: Cash */}
                  <div
                    onClick={() =>
                      setFormData((prev: any) => ({
                        ...prev,
                        enableCashPayment: prev.enableCashPayment === false,
                      }))
                    }
                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      formData.enableCashPayment !== false
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 opacity-60'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 block">پرداخت نقدی</span>
                      <span className="text-[10px] text-slate-400">اسکناس و پول نقد</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.enableCashPayment !== false}
                      readOnly
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                  </div>

                  {/* Method: POS */}
                  <div
                    onClick={() =>
                      setFormData((prev: any) => ({
                        ...prev,
                        enablePosPayment: prev.enablePosPayment === false,
                      }))
                    }
                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      formData.enablePosPayment !== false
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 opacity-60'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 block">دستگاه کارتخوان (POS)</span>
                      <span className="text-[10px] text-slate-400">کارت بانکی</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.enablePosPayment !== false}
                      readOnly
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                  </div>

                  {/* Method: Cheque */}
                  <div
                    onClick={() =>
                      setFormData((prev: any) => ({
                        ...prev,
                        enableChequePayment: prev.enableChequePayment === false,
                      }))
                    }
                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      formData.enableChequePayment !== false
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 opacity-60'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 block">چک بانکی / صیادی</span>
                      <span className="text-[10px] text-slate-400">ثبت شماره چک و سررسید</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.enableChequePayment !== false}
                      readOnly
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                  </div>

                  {/* Method: Transfer */}
                  <div
                    onClick={() =>
                      setFormData((prev: any) => ({
                        ...prev,
                        enableTransferPayment: prev.enableTransferPayment === false,
                      }))
                    }
                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      formData.enableTransferPayment !== false
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 opacity-60'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 block">کارت به کارت / پایا</span>
                      <span className="text-[10px] text-slate-400">انتقال آنلاین بانکی</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.enableTransferPayment !== false}
                      readOnly
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                  </div>

                  {/* Method: Credit */}
                  <div
                    onClick={() =>
                      setFormData((prev: any) => ({
                        ...prev,
                        enableCreditPayment: prev.enableCreditPayment === false,
                      }))
                    }
                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      formData.enableCreditPayment !== false
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 opacity-60'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 block">حساب دفتری / نسیه</span>
                      <span className="text-[10px] text-slate-400">ثبت در حساب مشتری</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.enableCreditPayment !== false}
                      readOnly
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

              {/* Sub-Tab 3: PDF Quality Settings */}
              {templatesSubTab === 'quality' && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6 animate-in fade-in">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <FileDown className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                        تنظیمات کیفیت فایل خروجی PDF (فاکتورها و حواله خروج انبار)
                      </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      میزان کیفیت تصویر، وضوح چاپ متون و حجم نهایی فایل‌های PDF را با توجه به سرعت اینترنت و نوع استفاده خود تنظیم نمایید.
                    </p>
                  </div>

                  {/* Sync Toggle */}
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 cursor-pointer select-none transition-colors shrink-0">
                    <input
                      type="checkbox"
                      checked={!!formData.pdfSyncQuality}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setFormData((prev: any) => ({
                          ...prev,
                          pdfSyncQuality: checked,
                          ...(checked && prev.pdfInvoiceQuality
                            ? { pdfExitSlipQuality: prev.pdfInvoiceQuality }
                            : {}),
                        }));
                      }}
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                    <span>اعمال کیفیت یکسان برای هر دو بخش</span>
                  </label>
                </div>

                {/* Sub-section 1: Invoice PDF Quality */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                        کیفیت خروجی PDF فاکتورهای فروش و پیش‌فاکتور
                      </span>
                    </div>
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                      کیفیت فعلی: {PDF_QUALITY_PRESETS[(formData.pdfInvoiceQuality || 'standard') as PdfQualityPreset]?.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {(Object.keys(PDF_QUALITY_PRESETS) as PdfQualityPreset[]).map((key) => {
                      const preset = PDF_QUALITY_PRESETS[key];
                      const isSelected = (formData.pdfInvoiceQuality || 'standard') === key;
                      return (
                        <div
                          key={key}
                          onClick={() => {
                            setFormData((prev: any) => ({
                              ...prev,
                              pdfInvoiceQuality: key,
                              ...(prev.pdfSyncQuality ? { pdfExitSlipQuality: key } : {}),
                            }));
                          }}
                          className={`p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between relative select-none active:scale-[0.99] ${
                            isSelected
                              ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20 shadow-xs'
                              : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-slate-300 hover:bg-slate-50/60 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span
                                className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                  key === 'economy'
                                    ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                    : key === 'standard'
                                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                    : key === 'high'
                                    ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                                    : 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300'
                                }`}
                              >
                                {preset.badge}
                              </span>
                              <div
                                className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                  isSelected
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-300 dark:border-slate-600'
                                }`}
                              >
                                {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              </div>
                            </div>
                            <h4 className="font-bold text-xs text-slate-900 dark:text-slate-100 leading-snug">
                              {preset.label}
                            </h4>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                              {preset.description}
                            </p>
                          </div>

                          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                            <span className="text-slate-400">حجم تقریبی:</span>
                            <span className="font-bold font-mono text-slate-700 dark:text-slate-200 dir-ltr">
                              {preset.approxSize}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Sub-section 2: Exit Slip PDF Quality */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Warehouse className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                        کیفیت خروجی PDF حواله خروج انبار و بارگیری
                      </span>
                    </div>
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                      کیفیت فعلی: {PDF_QUALITY_PRESETS[(formData.pdfExitSlipQuality || 'high') as PdfQualityPreset]?.label}
                    </span>
                  </div>

                  {formData.pdfSyncQuality ? (
                    <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/90 dark:border-slate-700/80 rounded-2xl p-3.5 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>
                          کیفیت حواله خروج انبار بر اساس گزینه «اعمال کیفیت یکسان»، با فاکتور فروش هماهنگ است ({PDF_QUALITY_PRESETS[(formData.pdfInvoiceQuality || 'standard') as PdfQualityPreset]?.label}).
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFormData((prev: any) => ({ ...prev, pdfSyncQuality: false }))}
                        className="text-[11px] text-indigo-600 dark:text-indigo-400 font-bold hover:underline cursor-pointer"
                      >
                        تنظیم مستقل
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {(Object.keys(PDF_QUALITY_PRESETS) as PdfQualityPreset[]).map((key) => {
                        const preset = PDF_QUALITY_PRESETS[key];
                        const isSelected = (formData.pdfExitSlipQuality || 'high') === key;
                        return (
                          <div
                            key={key}
                            onClick={() => {
                              setFormData((prev: any) => ({
                                ...prev,
                                pdfExitSlipQuality: key,
                              }));
                            }}
                            className={`p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between relative select-none active:scale-[0.99] ${
                              isSelected
                                ? 'border-amber-600 bg-amber-50/40 dark:bg-amber-950/30 ring-2 ring-amber-500/20 shadow-xs'
                                : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-slate-300 hover:bg-slate-50/60 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span
                                  className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                    key === 'economy'
                                      ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                      : key === 'standard'
                                      ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                      : key === 'high'
                                      ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                                      : 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300'
                                  }`}
                                >
                                  {preset.badge}
                                </span>
                                <div
                                  className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                    isSelected
                                      ? 'border-amber-600 bg-amber-600 text-white'
                                      : 'border-slate-300 dark:border-slate-600'
                                  }`}
                                >
                                  {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                </div>
                              </div>
                              <h4 className="font-bold text-xs text-slate-900 dark:text-slate-100 leading-snug">
                                {preset.label}
                              </h4>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                {preset.description}
                              </p>
                            </div>

                            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">حجم تقریبی:</span>
                              <span className="font-bold font-mono text-slate-700 dark:text-slate-200 dir-ltr">
                                {preset.approxSize}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Sub-section 3: Default Paper, Orientation & Multi-page PDF Rules */}
                <div className="pt-4 border-t border-slate-200 dark:border-slate-700/80 space-y-3">
                  <div className="flex items-center gap-2">
                    <Printer className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                      تنظیمات پیش‌فرض کاغذ و صفحه‌بندی خروجی چاپ و PDF
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    {/* Default Paper Size */}
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2">
                      <span className="font-bold text-slate-700 dark:text-slate-200 block">ابعاد پیش‌فرض کاغذ</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['a4', 'a5'] as const).map((size) => {
                          const active = (formData.printLayout?.defaultPageSize || 'a4') === size;
                          return (
                            <button
                              key={size}
                              type="button"
                              onClick={() =>
                                setFormData((prev: any) => ({
                                  ...prev,
                                  printLayout: {
                                    ...DEFAULT_PRINT_LAYOUT,
                                    ...(prev.printLayout || {}),
                                    defaultPageSize: size,
                                  },
                                }))
                              }
                              className={`py-1.5 rounded-lg font-bold text-xs border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {size.toUpperCase()}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Default Orientation */}
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2">
                      <span className="font-bold text-slate-700 dark:text-slate-200 block">جهت پیش‌فرض صفحه</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {([
                          { key: 'portrait', label: 'عمودی' },
                          { key: 'landscape', label: 'افقی' },
                        ] as const).map((item) => {
                          const active = (formData.printLayout?.defaultOrientation || 'portrait') === item.key;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() =>
                                setFormData((prev: any) => ({
                                  ...prev,
                                  printLayout: {
                                    ...DEFAULT_PRINT_LAYOUT,
                                    ...(prev.printLayout || {}),
                                    defaultOrientation: item.key,
                                  },
                                }))
                              }
                              className={`py-1.5 rounded-lg font-bold text-xs border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Repeat Header on Multi-Page PDF */}
                    <label className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-100/70 transition-colors">
                      <div>
                        <span className="font-bold text-slate-800 dark:text-slate-100 block">تکرار سربرگ در صفحات بعدی</span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                          برای فاکتورهای چندصفحه‌ای
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={formData.printLayout?.pdfRepeatHeaderOnMultipage !== false}
                        onChange={(e) =>
                          setFormData((prev: any) => ({
                            ...prev,
                            printLayout: {
                              ...DEFAULT_PRINT_LAYOUT,
                              ...(prev.printLayout || {}),
                              pdfRepeatHeaderOnMultipage: e.target.checked,
                            },
                          }))
                        }
                        className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded shrink-0"
                      />
                    </label>

                    {/* Show Page Numbers */}
                    <label className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-100/70 transition-colors">
                      <div>
                        <span className="font-bold text-slate-800 dark:text-slate-100 block">درج شماره صفحه در PDF</span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                          نمایش صفحه ۱ از N در پایین سند
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={formData.printLayout?.pdfShowPageNumbers !== false}
                        onChange={(e) =>
                          setFormData((prev: any) => ({
                            ...prev,
                            printLayout: {
                              ...DEFAULT_PRINT_LAYOUT,
                              ...(prev.printLayout || {}),
                              pdfShowPageNumbers: e.target.checked,
                            },
                          }))
                        }
                        className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded shrink-0"
                      />
                    </label>
                  </div>
                </div>

                {/* Practical Advice Banner */}
                <div className="bg-indigo-50/50 dark:bg-indigo-950/35 border border-indigo-100 dark:border-indigo-900/50 rounded-2xl p-4 flex items-start gap-3 text-xs text-indigo-950 dark:text-indigo-200">
                  <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span className="font-bold block">راهنمای بهینه‌سازی حجم و کیفیت:</span>
                    <p className="text-[11px] text-indigo-800/90 leading-relaxed">
                      • اگر فاکتورها را به مشتریان از طریق پیام‌رسان‌ها مانند ایتا، بله یا واتساپ ارسال می‌کنید، گزینه <strong>«اقتصادی»</strong> یا <strong>«استاندارد»</strong> بیشترین سرعت دانلود و کمترین مصرف اینترنت را فراهم می‌کند.
                      <br />
                      • اگر فاکتورها یا حواله‌های خروج انبار را مستقیماً برای بایگانی سازمانی و پرینت با چاپگرهای لیزری نیاز دارید، گزینه <strong>«کیفیت بالا»</strong> یا <strong>«Ultra HD»</strong> شفاف‌ترین خطوط و بارکدها را ایجاد می‌کند.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )
  );
}
