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

export function renderAdminInvoicesArchiveSection(ctx: any) {
  const {
    activeSection,
    adminInvoiceSearch,
    adminInvoiceStatus,
    canAccessFullAdmin,
    filteredAdminInvoices,
    formData,
    invoices,
    onNavigateToTab,
    paid,
    setAdminInvoiceSearch,
    setAdminInvoiceStatus,
  } = ctx;

  return (
    canAccessFullAdmin && activeSection === 'invoices' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    لیست فاکتورها و خروجی نرم‌افزارهای حسابداری (CSV)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    مشاهده، فیلترگذاری و صدور خروجی جامع با انکودینگ استاندارد UTF-8 BOM جهت ورود به سیستم‌های مالی (هلو، سپیدار، راه‌کاران، پارسیان و اکسل)
                  </p>
                </div>

                <button
                  type="button"
                  id="admin-export-filtered-csv-btn"
                  onClick={() => {
                    const filterLabel =
                      adminInvoiceStatus === 'all'
                        ? 'همه'
                        : adminInvoiceStatus === 'paid'
                        ? 'تسویه_شده'
                        : adminInvoiceStatus === 'partial'
                        ? 'اقساطی'
                        : 'نسیه';
                    exportInvoicesToCsv(
                      filteredAdminInvoices,
                      formData,
                      `خروجی_حسابداری_فاکتورها_${filterLabel}_${filteredAdminInvoices.length}_فقره`
                    );
                  }}
                  disabled={filteredAdminInvoices.length === 0}
                  className="flex items-center justify-center gap-2 bg-emerald-700 hover:bg-emerald-800 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer shrink-0"
                  title="دانلود فایل CSV سازگار با نرم‌افزارهای حسابداری و اکسل"
                >
                  <Download className="w-4 h-4" />
                  <span>دانلود خروجی CSV ({toPersianDigits(filteredAdminInvoices.length)} فاکتور فیلترشده)</span>
                </button>
              </div>

              {/* KPI Summary for filtered invoices */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">فاکتورهای فیلترشده</span>
                  <span className="text-base font-black text-slate-900 dark:text-slate-100 mt-0.5 block">
                    {toPersianDigits(filteredAdminInvoices.length)} فاکتور
                  </span>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">مجموع مبلغ کل فاکتورها</span>
                  <span className="text-base font-black text-slate-900 dark:text-slate-100 mt-0.5 block">
                    {formatPrice(filteredAdminInvoices.reduce((s: any, i: any) => s + i.finalTotal, 0), formData.currency)}
                  </span>
                </div>
                <div className="bg-emerald-50/60 dark:bg-emerald-950/40 p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70">
                  <span className="text-[11px] text-emerald-800 dark:text-emerald-300 block">مجموع دریافتی وصول شده</span>
                  <span className="text-base font-black text-emerald-700 dark:text-emerald-300 mt-0.5 block">
                    {formatPrice(
                      filteredAdminInvoices.reduce((s: any, i: any) => {
                        if (i.paymentStatus === 'paid') return s + i.finalTotal;
                        if (i.paymentStatus === 'partial') return s + (i.paidAmount || 0);
                        return s;
                      }, 0),
                      formData.currency
                    )}
                  </span>
                </div>
                <div className="bg-amber-50/60 dark:bg-amber-950/40 p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/70">
                  <span className="text-[11px] text-amber-800 dark:text-amber-300 block">مانده مطالبات و نسیه</span>
                  <span className="text-base font-black text-amber-700 dark:text-amber-300 mt-0.5 block">
                    {formatPrice(
                      Math.max(
                        0,
                        filteredAdminInvoices.reduce((s: any, i: any) => s + i.finalTotal, 0) -
                          filteredAdminInvoices.reduce((s: any, i: any) => {
                            if (i.paymentStatus === 'paid') return s + i.finalTotal;
                            if (i.paymentStatus === 'partial') return s + (i.paidAmount || 0);
                            return s;
                          }, 0)
                      ),
                      formData.currency
                    )}
                  </span>
                </div>
              </div>

              {/* Filter bar */}
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between p-3.5 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200/90 dark:border-slate-700/80">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    id="admin-invoice-search-input"
                    placeholder="جستجو بر اساس شماره فاکتور، نام خریدار یا تلفن..."
                    value={adminInvoiceSearch}
                    onChange={(e) => setAdminInvoiceSearch(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-9 pl-4 py-2 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                  />
                </div>

                <div className="flex bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-1 text-xs self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setAdminInvoiceStatus('all')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      adminInvoiceStatus === 'all'
                        ? 'bg-slate-900 dark:bg-slate-800 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    همه ({toPersianDigits(invoices.length)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminInvoiceStatus('paid')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      adminInvoiceStatus === 'paid'
                        ? 'bg-emerald-600 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    تسویه شده
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminInvoiceStatus('partial')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      adminInvoiceStatus === 'partial'
                        ? 'bg-amber-600 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    اقساطی / بیعانه
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminInvoiceStatus('unpaid')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      adminInvoiceStatus === 'unpaid'
                        ? 'bg-rose-600 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    نسیه
                  </button>
                </div>
              </div>

              {/* Table of Invoices */}
              <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 font-bold border-b border-slate-200 dark:border-slate-700/80">
                    <tr>
                      <th className="p-3 w-12 text-center">#</th>
                      <th className="p-3">شماره فاکتور</th>
                      <th className="p-3">تاریخ و ساعت</th>
                      <th className="p-3">خریدار / مشتری</th>
                      <th className="p-3">تعداد اقلام</th>
                      <th className="p-3">مبلغ کل</th>
                      <th className="p-3">وضعیت تسویه</th>
                      <th className="p-3">روش پرداخت</th>
                      <th className="p-3 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredAdminInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-8 text-center text-slate-400">
                          هیچ فاکتوری با معیارهای جستجو یافت نشد.
                        </td>
                      </tr>
                    ) : (
                      filteredAdminInvoices.map((inv: any, idx: any) => (
                        <tr
                          key={inv.id}
                          className={`${
                            idx % 2 === 1 ? 'bg-slate-50/85 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'
                          } hover:bg-slate-100/80 dark:hover:bg-slate-800 transition-colors`}
                        >
                          <td className="p-3 text-center text-slate-400 font-mono">{toPersianDigits(idx + 1)}</td>
                          <td className="p-3 font-mono font-bold text-slate-900 dark:text-slate-100">#{toPersianDigits(inv.invoiceNumber)}</td>
                          <td className="p-3 text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                            {inv.date}
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-slate-800 dark:text-slate-100">{inv.customerName || 'مشتری گذری'}</div>
                            {inv.customerPhone && <div className="text-[10px] text-slate-400 font-mono">{inv.customerPhone}</div>}
                          </td>
                          <td className="p-3 text-slate-600 dark:text-slate-300">{toPersianDigits(inv.items?.length || 0)} قلم</td>
                          <td className="p-3 font-black text-slate-900 dark:text-slate-100">{formatPrice(inv.finalTotal, formData.currency)}</td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                inv.paymentStatus === 'paid'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                  : inv.paymentStatus === 'partial'
                                  ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                  : 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300'
                              }`}
                            >
                              {inv.paymentStatus === 'paid'
                                ? 'تسویه کامل'
                                : inv.paymentStatus === 'partial'
                                ? 'اقساط / بیعانه'
                                : 'نسیه'}
                            </span>
                          </td>
                          <td className="p-3 text-slate-500 dark:text-slate-400 text-[11px]">
                            {inv.paymentMethod === 'pos'
                              ? 'کارتخوان'
                              : inv.paymentMethod === 'cash'
                              ? 'نقدی'
                              : inv.paymentMethod === 'transfer'
                              ? 'واریز/شبا'
                              : inv.paymentMethod === 'cheque'
                              ? 'چک'
                              : inv.paymentMethod === 'credit'
                              ? 'نسیه'
                              : 'سایر'}
                          </td>
                          <td className="p-3 text-center">
                            <button
                              type="button"
                              onClick={() => onNavigateToTab('invoices')}
                              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded-lg transition-colors cursor-pointer"
                              title="مشاهده فاکتور در صفحه فاکتورها"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )
  );
}
