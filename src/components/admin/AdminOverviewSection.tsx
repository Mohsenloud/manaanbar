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

export function renderAdminOverviewSection(ctx: any) {
  const {
    activeSection,
    adminCategories,
    allShareLinks,
    canAccessFullAdmin,
    currentUser,
    customers,
    data,
    formData,
    handleSave,
    hasUnsavedChanges,
    invoices,
    lowStockProducts,
    movements,
    onNavigateToTab,
    overviewStats,
    products,
    proformaInvoices,
    purchases,
    salesInvoices,
    setActiveSection,
    storagePercent,
    storageStats,
    totalReceivables,
    totalRevenue,
    users,
  } = ctx;

  return (
    canAccessFullAdmin && activeSection === 'overview' && (() => {
            const isInventoryOn = formData.enableInventory !== false;
            const isCustomersOn = formData.enableCustomers !== false;
            const isPurchasesOn = formData.enablePurchases !== false;
            const isPaymentsOn = formData.enablePayments !== false;
            const isReportsOn = formData.enableReports !== false;
            const isProformaOn = formData.enableProforma !== false;
            const isDirectTransfersOn = formData.enableDirectTransfers !== false;
            const isWebInvoiceOn = formData.webInvoiceEnabled !== false;
            const isUserMessagingOn = formData.enableUserMessaging !== false;

            const systemModulesSummary = [
              { id: 'inventory', label: 'انبارداری و کاردکس', enabled: isInventoryOn },
              { id: 'purchases', label: 'فاکتور خرید و تامین', enabled: isPurchasesOn },
              { id: 'customers', label: 'دفتر مشتریان', enabled: isCustomersOn },
              { id: 'payments', label: 'دریافت و پرداخت‌ها', enabled: isPaymentsOn },
              { id: 'reports', label: 'گزارش‌های مالی', enabled: isReportsOn },
              { id: 'proforma', label: 'پیش‌فاکتور', enabled: isProformaOn },
              { id: 'transfers', label: 'حواله امانی و تعمیرات', enabled: isDirectTransfersOn },
              { id: 'weblink', label: 'نسخه آنلاین مشتری', enabled: isWebInvoiceOn },
              { id: 'messages', label: 'پیام‌رسان داخلی کاربران', enabled: isUserMessagingOn },
            ];
            const activeModulesCount = systemModulesSummary.filter((m) => m.enabled).length;

            const activePaymentMethodsCount = [
              formData.enableCashPayment !== false,
              formData.enablePosPayment !== false,
              formData.enableChequePayment !== false,
              formData.enableTransferPayment !== false,
              formData.enableCreditPayment !== false,
            ].filter(Boolean).length;

            const warehousesCount = Array.isArray(formData.warehouses) ? formData.warehouses.length : 0;
            const defaultWarehouse = (formData.warehouses || []).find((w: any) => w.id === formData.defaultWarehouseId) || (formData.warehouses || [])[0];
            const activeShareLinksCount = allShareLinks.filter((l: any) => l.enabled && !l.isExpired && !l.isLimitReached).length;
            const totalPendingVouchers = overviewStats.pendingInboundCount + overviewStats.pendingExitSlipCount;

            const isOfficialStoreReady = Boolean(
              (formData.sellerName || formData.storeName)?.trim() &&
              formData.economicCode?.trim() &&
              (formData.registrationNumber || formData.nationalCode)?.trim() &&
              formData.address?.trim()
            );

            const officialTaxDisplay = Number(formData.officialTaxPercent ?? formData.taxPercent ?? 10);
            const defaultTemplateLabel =
              formData.defaultTemplate === 'official'
                ? 'رسمی دارایی'
                : formData.defaultTemplate === 'simple'
                ? 'ساده و خوانا'
                : formData.defaultTemplate === 'thermal'
                ? 'فیش حرارتی'
                : 'استاندارد A4/A5';

            const roleLabel =
              currentUser?.roleTitle ||
              (currentUser?.role === 'admin'
                ? 'مدیر کل سیستم'
                : currentUser?.role === 'supervisor'
                ? 'سرپرست فروش'
                : currentUser?.role === 'cashier'
                ? 'صندوق‌دار'
                : currentUser?.role === 'warehouse'
                ? 'انباردار'
                : currentUser?.role === 'accountant'
                ? 'حسابدار'
                : 'کاربر سیستم');

            const hasAlerts =
              lowStockProducts.length > 0 ||
              totalPendingVouchers > 0 ||
              (formData.enableOfficialTemplate !== false && !isOfficialStoreReady) ||
              hasUnsavedChanges;

            return (
              <div className="space-y-5">
                {/* Actionable Operational Alerts Strip (only shown when real actions are needed) */}
                {hasAlerts && (
                  <div className="bg-amber-50/80 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        موارد نیازمند توجه و بررسی
                      </span>
                      {hasUnsavedChanges && (
                        <button
                          type="button"
                          onClick={() => handleSave()}
                          className="text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white px-3 py-1 rounded-lg cursor-pointer transition-colors"
                        >
                          ذخیره تغییرات تنظیمات
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {lowStockProducts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => (isInventoryOn ? onNavigateToTab('inventory') : setActiveSection('modules'))}
                          className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70 px-3 py-1.5 rounded-xl font-bold cursor-pointer transition-colors"
                        >
                          <Boxes className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>{toPersianDigits(lowStockProducts.length)} کالا در آستانه کمبود موجودی</span>
                          <span>←</span>
                        </button>
                      )}
                      {totalPendingVouchers > 0 && (
                        <button
                          type="button"
                          onClick={() => (isInventoryOn ? onNavigateToTab('inventory') : setActiveSection('warehouses'))}
                          className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70 px-3 py-1.5 rounded-xl font-bold cursor-pointer transition-colors"
                        >
                          <Warehouse className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>
                            {overviewStats.pendingExitSlipCount > 0 ? `${toPersianDigits(overviewStats.pendingExitSlipCount)} حواله خروج` : ''}
                            {overviewStats.pendingExitSlipCount > 0 && overviewStats.pendingInboundCount > 0 ? ' و ' : ''}
                            {overviewStats.pendingInboundCount > 0 ? `${toPersianDigits(overviewStats.pendingInboundCount)} حواله ورود` : ''}{' '}
                            تاییدنشده
                          </span>
                          <span>←</span>
                        </button>
                      )}
                      {formData.enableOfficialTemplate !== false && !isOfficialStoreReady && (
                        <button
                          type="button"
                          onClick={() => setActiveSection('store')}
                          className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70 px-3 py-1.5 rounded-xl font-bold cursor-pointer transition-colors"
                        >
                          <Building2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>مشخصات رسمی فروشنده (کد اقتصادی/نشانی) ناقص است</span>
                          <span>←</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Component Health Cards (Balanced 3-column grid on desktop) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {/* 1. Sales & Invoices Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-xl">
                          <ReceiptText className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">فروش و صدور فاکتور</span>
                          <span className="text-[10px] text-slate-400">
                            {isProformaOn ? `${toPersianDigits(proformaInvoices.length)} پیش‌فاکتور ثبت‌شده` : 'پیش‌فاکتور غیرفعال'}
                          </span>
                        </div>
                      </div>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs" title="فعال"></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100">
                        {toPersianDigits(salesInvoices.length)} فاکتور قطعی
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>فروش کل: <strong className="text-emerald-700 dark:text-emerald-300">{formatPrice(totalRevenue, formData.currency)}</strong></span>
                        {totalReceivables > 0 && (
                          <span className="text-amber-700 dark:text-amber-300">• مانده مطالبات: {formatPrice(totalReceivables, formData.currency)}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => onNavigateToTab('invoices')}
                        className="text-emerald-700 dark:text-emerald-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>لیست فاکتورها</span>
                        <span>←</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveSection('invoices')}
                        className="text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition-colors"
                        title="لیست فاکتورها و خروجی CSV حسابداری"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>خروجی CSV</span>
                      </button>
                    </div>
                  </div>

                  {/* 2. Inventory & Warehouses Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 rounded-xl">
                          <Boxes className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">انبارداری و کالاها</span>
                          <span className="text-[10px] text-slate-400">
                            {toPersianDigits(warehousesCount)} انبار تعریف‌شده • {toPersianDigits(movements.length)} گردش
                          </span>
                        </div>
                      </div>
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${isInventoryOn ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                        title={isInventoryOn ? 'فعال' : 'غیرفعال'}
                      ></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100">
                        {toPersianDigits(products.length)} قلم کالا
                      </div>
                      <div className={`text-[11px] font-medium mt-1 ${lowStockProducts.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-300'}`}>
                        {lowStockProducts.length > 0
                          ? `${toPersianDigits(lowStockProducts.length)} کالا نیازمند سفارش مجدد`
                          : 'موجودی کالاها متعادل است'}
                        {totalPendingVouchers > 0 && (
                          <span className="text-slate-500 dark:text-slate-400"> • {toPersianDigits(totalPendingVouchers)} حواله در انتظار</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs">
                      {isInventoryOn ? (
                        <button
                          type="button"
                          onClick={() => onNavigateToTab('inventory')}
                          className="text-blue-700 dark:text-blue-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>مدیریت انبار</span>
                          <span>←</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveSection('modules')}
                          className="text-slate-600 dark:text-slate-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>فعال‌سازی ماژول</span>
                          <span>←</span>
                        </button>
                      )}
                      <button
                        type="button"
                        id="admin-overview-warehouses-btn"
                        onClick={() => setActiveSection('warehouses')}
                        className="text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition-colors"
                        title="تنظیمات و تعریف انبارها"
                      >
                        <Warehouse className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        <span>انبارها</span>
                      </button>
                    </div>
                  </div>

                  {/* 3. Customers & Customer Portal Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 rounded-xl">
                          <Users className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">مشتریان و لینک آنلاین</span>
                          <span className="text-[10px] text-slate-400">
                            {isWebInvoiceOn
                              ? `${toPersianDigits(activeShareLinksCount)} لینک فعال مشتری`
                              : 'نسخه آنلاین غیرفعال'}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${isCustomersOn ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                        title={isCustomersOn ? 'فعال' : 'غیرفعال'}
                      ></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100">
                        {toPersianDigits(customers.length)} مخاطب
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        {isPurchasesOn
                          ? `${toPersianDigits(overviewStats.purchaseCount)} فاکتور خرید ثبت‌شده`
                          : 'دفتر حساب و سوابق مشتریان'}
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs">
                      {isCustomersOn ? (
                        <button
                          type="button"
                          onClick={() => onNavigateToTab('customers')}
                          className="text-purple-700 dark:text-purple-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>مدیریت مشتریان</span>
                          <span>←</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveSection('modules')}
                          className="text-slate-600 dark:text-slate-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>فعال‌سازی ماژول</span>
                          <span>←</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveSection('weblink')}
                        className="text-purple-800 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Globe className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                        <span>لینک‌ها</span>
                      </button>
                    </div>
                  </div>

                  {/* 4. Users & Access Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl">
                          <UserCheck className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">کاربران و دسترسی‌ها</span>
                          <span className="text-[10px] text-slate-400">نقش جاری: {roleLabel}</span>
                        </div>
                      </div>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs" title="فعال"></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100">
                        {toPersianDigits(overviewStats.activeUsersCount)} از {toPersianDigits(users.length)} کاربر فعال
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                        کاربر جاری: {currentUser?.fullName || 'مدیر'}
                      </div>
                    </div>
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5">
                      <button
                        type="button"
                        id="admin-overview-users-btn"
                        onClick={() => setActiveSection('users')}
                        className="text-xs text-indigo-700 dark:text-indigo-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>تعریف و مدیریت کاربران</span>
                        <span>←</span>
                      </button>
                    </div>
                  </div>

                  {/* 5. Activity Logs Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl">
                          <History className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">لاگ فعالیت سیستم</span>
                          <span className="text-[10px] text-slate-400">ردگیری اقدامات کاربران</span>
                        </div>
                      </div>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs" title="ثبت خودکار فعال"></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100 tabular-nums">
                        {toPersianDigits(overviewStats.activityLogsCount)} رویداد
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate" title={overviewStats.latestLog?.actionTitle || ''}>
                        {overviewStats.latestLog
                          ? `آخرین: ${overviewStats.latestLog.actionTitle}`
                          : 'هنوز رویدادی ثبت نشده است'}
                      </div>
                    </div>
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5">
                      <button
                        type="button"
                        id="admin-overview-logs-btn"
                        onClick={() => setActiveSection('logs')}
                        className="text-xs text-indigo-700 dark:text-indigo-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>مشاهده جدول فیلترپذیر رویدادها</span>
                        <span>←</span>
                      </button>
                    </div>
                  </div>

                  {/* 6. Backup & Data Health Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-teal-50 dark:bg-teal-950/50 text-teal-600 dark:text-teal-400 rounded-xl">
                          <Database className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">داده، بکاپ و حافظه</span>
                          <span className="text-[10px] text-slate-400">
                            {toPersianDigits(adminCategories.length)} دسته‌بندی کالا
                          </span>
                        </div>
                      </div>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs" title="پایدار"></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100 font-mono" dir="ltr">
                        {storageStats.sizeKB} KB
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        حافظه محلی ({toPersianDigits(storagePercent)}٪ ظرفیت سریع)
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setActiveSection('data')}
                        className="text-teal-700 dark:text-teal-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>بکاپ و بازیابی</span>
                        <span>←</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveSection('categories')}
                        className="text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-2.5 py-1 rounded-lg font-bold cursor-pointer transition-colors"
                      >
                        دسته‌بندی‌ها
                      </button>
                    </div>
                  </div>
                </div>

                {/* System Modules Strip + Clickable Component Configuration Summary */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-5">
                  {/* Modules Live Bar */}
                  <div className="space-y-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h3 className="font-black text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2">
                        <SlidersHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ماژول‌های فعال سامانه ({toPersianDigits(activeModulesCount)} از ۸ ماژول)
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveSection('modules')}
                        className="text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 hover:underline cursor-pointer"
                      >
                        تنظیم ماژول‌ها ←
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {systemModulesSummary.map((mod) => (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => setActiveSection('modules')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                            mod.enabled
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                              : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${mod.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`} />
                          <span>{mod.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Operational Rules & Integrations Status */}
                  <div className="space-y-3">
                    <h4 className="font-black text-xs text-slate-600 dark:text-slate-300">خلاصه وضعیت قوانین، چاپ و ارتباطات (کلیک برای ویرایش)</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => setActiveSection('invoice')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">کسر خودکار موجودی از انبار:</span>
                        <span className={`font-bold px-2 py-0.5 rounded-md ${formData.autoDeductStock !== false ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300' : 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300'}`}>
                          {formData.autoDeductStock !== false ? 'فعال' : 'غیرفعال'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('invoice')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">فروش با موجودی منفی:</span>
                        <span className={`font-bold px-2 py-0.5 rounded-md ${formData.allowNegativeStock ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'}`}>
                          {formData.allowNegativeStock ? 'مجاز' : 'مسدود (کنترل موجودی)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('invoice')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">مالیات ارزش افزوده فاکتور رسمی:</span>
                        <span className="font-bold px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300">
                          {toPersianDigits(officialTaxDisplay)}٪ {formData.autoApplyOfficialTax !== false ? '(اعمال خودکار)' : '(دستی)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('invoice')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">مالیات عمومی فاکتورهای عادی:</span>
                        <span className={`font-bold px-2 py-0.5 rounded-md ${formData.taxEnabled ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'}`}>
                          {formData.taxEnabled ? `${toPersianDigits(formData.taxPercent)}٪ فعال` : 'غیرفعال'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('templates')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">قالب چاپ و روش‌های تسویه:</span>
                        <span className="font-bold text-slate-800 dark:text-slate-100 bg-slate-200/80 dark:bg-slate-700/80 px-2 py-0.5 rounded-md">
                          {defaultTemplateLabel} • {toPersianDigits(activePaymentMethodsCount)} روش فعال
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('warehouses')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">انبار پیش‌فرض حواله خروج:</span>
                        <span className="font-bold text-slate-800 dark:text-slate-100 bg-slate-200/80 dark:bg-slate-700/80 px-2 py-0.5 rounded-md truncate max-w-[180px]">
                          {defaultWarehouse?.name || formData.originWarehouseName || 'تعریف‌نشده'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('store')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">واحد پولی و مشخصات رسمی:</span>
                        <span className={`font-bold px-2 py-0.5 rounded-md ${isOfficialStoreReady ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'}`}>
                          {formData.currency} • {isOfficialStoreReady ? 'آماده فاکتور رسمی' : 'ناقص'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('telegram')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">ربات تلگرام و هوش مصنوعی:</span>
                        <span className={`font-bold px-2 py-0.5 rounded-md ${formData.telegramBotEnabled ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'}`}>
                          {formData.telegramBotEnabled ? 'متصل و فعال' : 'غیرفعال'}
                          {formData.aiVoiceInboundEnabled ? ' • ویس AI فعال' : ''}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()
  );
}
