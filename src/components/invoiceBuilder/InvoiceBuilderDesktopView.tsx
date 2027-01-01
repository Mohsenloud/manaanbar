import React, { useState, useMemo, useEffect } from 'react';
import { Product, ProductVariant, Customer, Invoice, InvoiceItem, StoreSettings, PaymentMethod, PaymentStatus, DEFAULT_PRINT_LAYOUT, AppUser } from '../../types';
import { getCurrentJalaliDate, formatPrice, toPersianDigits, toEnglishDigits, formatNumber, formatThousands } from '../../utils/jalali';
import { confirmAction } from '../../utils/confirmDialog';
import { canUserViewBuyPrices } from '../../utils/storage';
import { isReadOnlyUser } from '../../utils/permissions';
import { isServiceItem } from '../../utils/serviceHelper';
import {
  getProductEffectiveStock,
  getAvailableStockForItem,
  getProductEffectiveBuyPrice,
} from '../../utils/productVariants';
import { NumericInput } from '../NumericInput';
import { 
  Plus, 
  Minus, 
  Trash2, 
  Search, 
  X, 
  Check, 
  ChevronLeft, 
  ChevronDown, 
  ChevronUp,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Package, 
  Boxes, 
  Shapes, 
  ScanLine, 
  Camera, 
  User, 
  Users,
  UserPlus, 
  Contact, 
  FileText, 
  SlidersHorizontal, 
  ArrowUpDown, 
  CheckCircle2, 
  AlertTriangle, 
  CreditCard, 
  Banknote, 
  Landmark, 
  Calendar, 
  Hash, 
  Sparkles, 
  Pencil, 
  Printer,
  Percent,
  Tag,
  Layers,
  GraduationCap,
  RotateCcw,
  ShoppingBag,
  ArrowRight,
  Eye,
  Info,
  RefreshCw,
  Building2,
  ExternalLink,
  Menu,
  UserCheck,
  Settings
} from 'lucide-react';
import { StorageService, ROLE_LABELS, normalizeCategoryName, categoryKey } from '../../utils/storage';
import { getCreatorFieldsFromUser, resolveInvoiceCreatorInfo } from '../../utils/invoiceCreator';
import { broadcastLivePreview } from '../../utils/livePreviewSync';
import { InvoiceDateModal } from '../InvoiceDateModal';
import {
  generateNextProductCode,
  generateProductBarcode,
  generateNextServiceCode,
  generateServiceBarcode,
  getCategoryCodeMap,
  getCategoryCode,
  normalizeCategoryCodeKey,
  recomputeProductCodesByCategory,
  normalizeDigitsToEnglish,
} from '../../utils/codeGenerator';


function DesktopCheckoutPanel({ ctx }: { ctx: any }) {
  const {
    chequeDueDate,
    chequeName,
    chequeNumber,
    dueDate,
    editingInvoice,
    enabledPaymentMethods,
    extraDiscount,
    finalTotal,
    handleFinalSubmit,
    handleFormatAllLinesWithBullet,
    handleNotesChange,
    handleNotesFocus,
    handleNotesKeyDown,
    items,
    notes,
    paidAmount,
    paymentMethod,
    paymentStatus,
    renderVatControlCard,
    setChequeDueDate,
    setChequeName,
    setChequeNumber,
    setDueDate,
    setExtraDiscount,
    setPaidAmount,
    setPaymentMethod,
    setPaymentStatus,
    settings,
    subtotal,
    taxAmount,
    taxEnabled,
    taxRate,
    totalDiscount,
  } = ctx;

  const [showDiscount, setShowDiscount] = useState(false);
  const [showVat, setShowVat] = useState(false);
  const [showDueDate, setShowDueDate] = useState(false);
  const [showNotes, setShowNotes] = useState(false);

  const canDiscount = settings.enableInvoiceDiscount !== false;
  const canDueDate = settings.enableDueDate !== false;
  const canNotes = settings.enableInvoiceNotes !== false;

  const isDiscountOpen = canDiscount && (showDiscount || Number(extraDiscount) > 0);
  const isVatOpen = showVat || Boolean(taxEnabled);
  const isDueDateOpen =
    canDueDate && (showDueDate || Boolean(dueDate?.trim()) || paymentStatus === 'unpaid');
  const isNotesOpen = canNotes && (showNotes || Boolean(notes?.trim()));

  const remainingAmount = Math.max(0, finalTotal - (Number(paidAmount) || 0));
  const hasSecondarySummary = totalDiscount > 0 || taxEnabled;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex-1 flex flex-col overflow-hidden max-h-[calc(100vh-12rem)] min-h-[420px]">
      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {/* 1. Compact Hero Financial Summary */}
        <div className="bg-slate-50 dark:bg-slate-800/70 rounded-xl px-3.5 py-3 border border-slate-200/80 dark:border-slate-700/80">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              قابل پرداخت ({toPersianDigits(items.length)} قلم)
            </span>
            <span className="font-black text-emerald-700 dark:text-emerald-300 text-lg tabular-nums">
              {formatPrice(finalTotal)}
            </span>
          </div>

          {hasSecondarySummary ? (
            <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] tabular-nums">
              <span className="text-slate-600 dark:text-slate-300">
                جمع: <b className="font-bold">{formatPrice(subtotal)}</b>
              </span>
              {totalDiscount > 0 && (
                <span className="text-rose-600 dark:text-rose-400 font-bold">
                  تخفیف: - {formatPrice(totalDiscount)}
                </span>
              )}
              {taxEnabled && (
                <span className="text-slate-600 dark:text-slate-300">
                  مالیات ({toPersianDigits(taxRate)}٪): <b className="font-bold">+ {formatPrice(taxAmount)}</b>
                </span>
              )}
            </div>
          ) : null}
        </div>

        {/* 2. Quick Toggle Chips for Optional Details */}
        <div className="flex flex-wrap items-center gap-1.5">
          {canDiscount && (
            <button
              type="button"
              onClick={() => setShowDiscount((prev) => !prev)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                isDiscountOpen
                  ? 'border-rose-300 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                  : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Percent className="w-3 h-3" />
              <span>{Number(extraDiscount) > 0 ? `تخفیف: ${formatPrice(extraDiscount)}` : 'تخفیف'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowVat((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
              taxEnabled
                ? 'border-emerald-300 dark:border-emerald-700/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                : isVatOpen
                ? 'border-slate-400 dark:border-slate-500 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Tag className="w-3 h-3" />
            <span>{taxEnabled ? `مالیات ${toPersianDigits(taxRate)}٪` : 'ارزش افزوده'}</span>
          </button>

          {canDueDate && (
            <button
              type="button"
              onClick={() => setShowDueDate((prev) => !prev)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                isDueDateOpen
                  ? 'border-blue-300 dark:border-blue-800/80 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Calendar className="w-3 h-3" />
              <span>{dueDate?.trim() ? `سررسید: ${dueDate}` : 'سررسید'}</span>
            </button>
          )}

          {canNotes && (
            <button
              type="button"
              onClick={() => setShowNotes((prev) => !prev)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                isNotesOpen
                  ? 'border-indigo-300 dark:border-indigo-800/80 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <FileText className="w-3 h-3" />
              <span>{notes?.trim() ? 'یادداشت ✓' : 'یادداشت'}</span>
            </button>
          )}
        </div>

        {/* Expanded Optional Controls */}
        {isDiscountOpen && (
          <div className="p-2.5 rounded-xl bg-rose-50/40 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-800/60">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
              تخفیف مازاد فاکتور:
            </label>
            <NumericInput
              min={0}
              value={extraDiscount || ''}
              onChange={(num) => setExtraDiscount(num)}
              placeholder="مبلغ تخفیف"
              currency={settings.currency}
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 text-left focus:ring-2 focus:ring-rose-500 focus:outline-none"
            />
          </div>
        )}

        {isVatOpen && renderVatControlCard(true)}

        {/* 3. Payment Method */}
        <div>
          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">
            روش تسویه
          </label>
          <div
            className={`grid gap-1.5 ${
              enabledPaymentMethods.length >= 4
                ? 'grid-cols-3 xl:grid-cols-5'
                : enabledPaymentMethods.length === 3
                ? 'grid-cols-3'
                : 'grid-cols-2'
            }`}
          >
            {settings.enableCashPayment !== false && (
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`py-2 px-1 text-center rounded-xl text-[11px] font-bold border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                  paymentMethod === 'cash'
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <Banknote className="w-3.5 h-3.5" />
                <span>نقدی</span>
              </button>
            )}

            {settings.enablePosPayment !== false && (
              <button
                type="button"
                onClick={() => setPaymentMethod('pos')}
                className={`py-2 px-1 text-center rounded-xl text-[11px] font-bold border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                  paymentMethod === 'pos'
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>کارتخوان</span>
              </button>
            )}

            {settings.enableChequePayment !== false && (
              <button
                type="button"
                onClick={() => setPaymentMethod('cheque')}
                className={`py-2 px-1 text-center rounded-xl text-[11px] font-bold border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                  paymentMethod === 'cheque'
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <Landmark className="w-3.5 h-3.5" />
                <span>چک</span>
              </button>
            )}

            {settings.enableTransferPayment !== false && (
              <button
                type="button"
                onClick={() => setPaymentMethod('transfer')}
                className={`py-2 px-1 text-center rounded-xl text-[11px] font-bold border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                  paymentMethod === 'transfer'
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                <span>حواله</span>
              </button>
            )}

            {settings.enableCreditPayment !== false && (
              <button
                type="button"
                onClick={() => {
                  setPaymentMethod('credit');
                  if (!editingInvoice && paymentStatus === 'paid') {
                    setPaymentStatus('unpaid');
                    setPaidAmount(0);
                  }
                }}
                className={`py-2 px-1 text-center rounded-xl text-[11px] font-bold border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                  paymentMethod === 'credit'
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>نسیه</span>
              </button>
            )}
          </div>
        </div>

        {/* 4. Payment Status (Clean Segmented Control) */}
        <div>
          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">
            وضعیت پرداخت
          </label>
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setPaymentStatus('paid');
                setPaidAmount(finalTotal);
                if (paymentMethod === 'credit') {
                  setPaymentMethod(enabledPaymentMethods.find((m: any) => m !== 'credit') || 'cash');
                }
              }}
              className={`py-1.5 text-center rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                paymentStatus === 'paid'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              تسویه کامل
            </button>

            <button
              type="button"
              onClick={() => {
                setPaymentStatus('partial');
                if (paidAmount <= 0 || paidAmount >= finalTotal) {
                  setPaidAmount(Math.round(finalTotal / 2));
                }
                if (paymentMethod === 'credit') {
                  setPaymentMethod(enabledPaymentMethods.find((m: any) => m !== 'credit') || 'cash');
                }
              }}
              className={`py-1.5 text-center rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                paymentStatus === 'partial'
                  ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              بیعانه / بخشی
            </button>

            <button
              type="button"
              onClick={() => {
                setPaymentStatus('unpaid');
                setPaidAmount(0);
                setPaymentMethod('credit');
              }}
              className={`py-1.5 text-center rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                paymentStatus === 'unpaid'
                  ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              نسیه
            </button>
          </div>
        </div>

        {/* Partial Payment Amount + Live Remaining Balance */}
        {paymentStatus === 'partial' && (
          <div className="p-2.5 rounded-xl bg-amber-50/50 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/60 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <label className="font-bold text-slate-700 dark:text-slate-200">مبلغ دریافتی:</label>
              <span className="font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                مانده: {formatPrice(remainingAmount)}
              </span>
            </div>
            <NumericInput
              min={0}
              value={paidAmount || ''}
              onChange={(num) => setPaidAmount(num)}
              placeholder="مبلغ پرداختی"
              currency={settings.currency}
              showWords={true}
              className="w-full bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-700/70 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 text-left focus:ring-2 focus:ring-amber-500 focus:outline-none"
            />
          </div>
        )}

        {/* Cheque Info if Cheque */}
        {paymentMethod === 'cheque' && (
          <div className="p-2.5 bg-amber-50/60 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70 rounded-xl space-y-1.5 text-xs">
            <span className="font-bold text-amber-900 dark:text-amber-200 block text-[11px]">
              مشخصات چک صیادی
            </span>
            <input
              type="text"
              value={chequeNumber}
              onChange={(e) => setChequeNumber(e.target.value)}
              placeholder="شناسه ۱۶ رقمی صیادی"
              className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={chequeDueDate}
                onChange={(e) => setChequeDueDate(e.target.value)}
                placeholder="سررسید چک"
                className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-lg px-2 py-1.5 text-xs text-center text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <input
                type="text"
                value={chequeName}
                onChange={(e) => setChequeName(e.target.value)}
                placeholder="صاحب حساب"
                className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-lg px-2 py-1.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            </div>
          </div>
        )}

        {/* Due Date (Expanded via Chip or Unpaid) */}
        {isDueDateOpen && (
          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              تاریخ سررسید تسویه:
            </label>
            <input
              type="text"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              placeholder="مثلاً ۱۴۰۵/۰۹/۳۰"
              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 text-center focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>
        )}

        {/* Notes (Expanded via Chip or Existing Content) */}
        {isNotesOpen && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                یادداشت فاکتور
              </label>
              <button
                type="button"
                onClick={handleFormatAllLinesWithBullet}
                className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200 font-bold cursor-pointer hover:underline"
                title="افزودن بولت (•) به تمام خطوط توضیحات"
              >
                • بولت‌گذاری
              </button>
            </div>
            <textarea
              value={notes}
              onChange={handleNotesChange}
              onKeyDown={handleNotesKeyDown}
              onFocus={handleNotesFocus}
              rows={2}
              placeholder="توضیحات فاکتور (Enter خط جدید با بولت)..."
              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 focus:outline-none leading-relaxed resize-none"
            />
          </div>
        )}
      </div>

      {/* Pinned Action Bar (Always Visible) */}
      <div className="shrink-0 p-3 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => handleFinalSubmit(true)}
          className="bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-extrabold text-xs py-2.5 px-2 rounded-xl transition-all shadow-sm shadow-emerald-600/20 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">ثبت و چاپ [F4]</span>
        </button>

        <button
          type="button"
          onClick={() => handleFinalSubmit(false)}
          className="bg-[#1877f2] hover:bg-blue-600 active:scale-98 text-white font-extrabold text-xs py-2.5 px-2 rounded-xl transition-all shadow-sm shadow-blue-500/20 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">ثبت نهایی [F9]</span>
        </button>
      </div>
    </div>
  );
}

export function renderInvoiceBuilderDesktopView(ctx: any) {
  const {
    availableStock,
    categories,
    chequeDueDate,
    chequeName,
    chequeNumber,
    clean,
    customerName,
    customerPhone,
    desktopCatalogCategory,
    desktopCatalogSearch,
    desktopFastSearch,
    desktopFastSearchResults,
    desktopFilteredProducts,
    desktopSidebarTab,
    displayedItems,
    dragOverIndex,
    draggedIndex,
    dueDate,
    editingInvoice,
    enabledPaymentMethods,
    extraDiscount,
    finalTotal,
    handleAddProduct,
    handleDesktopFastSearchKeyDown,
    handleDragEnd,
    handleDragOver,
    handleDragStart,
    handleDrop,
    handleFinalSubmit,
    handleFormatAllLinesWithBullet,
    handleMoveItemDown,
    handleMoveItemUp,
    handleNotesChange,
    handleNotesFocus,
    handleNotesKeyDown,
    handleOpenMobileEditItem,
    handleOpenMoveDialog,
    handleOpenRowDescription,
    handleRemoveItem,
    handleSetQuantity,
    handleSwitchPricingTier,
    invoiceDate,
    invoiceNumber,
    invoiceType,
    isEditing,
    isProforma,
    item,
    items,
    key,
    notes,
    officialAddress,
    officialEconomicCode,
    officialPhone,
    officialRegistrationNumber,
    officialSellerName,
    onCancel,
    paidAmount,
    paymentMethod,
    paymentStatus,
    pricingTier,
    prod,
    products,
    renderVatControlCard,
    setChequeDueDate,
    setChequeName,
    setChequeNumber,
    setDesktopCatalogCategory,
    setDesktopCatalogSearch,
    setDesktopFastSearch,
    setDesktopSidebarTab,
    setDueDate,
    setExtraDiscount,
    setIsCustomerModalOpen,
    setIsDateModalOpen,
    setIsNewCustomerFormOpen,
    setIsOfficialSellerModalOpen,
    setIsProductCatalogOpen,
    setIsServiceModalOpen,
    setIsSettingsModalOpen,
    setPaidAmount,
    setPaymentMethod,
    setPaymentStatus,
    setTaxToast,
    setVariantPickerProduct,
    settings,
    subtotal,
    taxAmount,
    taxEnabled,
    taxRate,
    taxToast,
    textarea,
    totalDiscount,
    val,
    variant,
  } = ctx;

  return (
          <div className="hidden lg:flex flex-col min-h-[calc(100vh-5rem)] bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-700/80 shadow-xl overflow-hidden">
        {/* DESKTOP HEADER */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 px-6 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 sticky top-0 z-20 shadow-2xs">
          {/* Document Title & Meta Information */}
          <div className="flex items-center gap-3.5 min-w-0">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                title="بازگشت به داشبورد"
                className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer shrink-0 active:scale-95"
              >
                <ArrowRight className="w-4.5 h-4.5" />
              </button>
            )}
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
                  {isEditing ? 'ویرایش فاکتور فروش' : isProforma ? 'پیش‌فاکتور فروش' : 'صدور فاکتور فروش'}
                </h1>
                <span className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-2.5 py-1 rounded-lg font-['Vazirmatn'] text-[11px] font-bold border border-slate-200/60 dark:border-slate-700/60">
                  <span className="text-slate-400 font-normal">شماره:</span>
                  <span>{toPersianDigits(invoiceNumber)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsDateModalOpen(true)}
                  className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 active:scale-95 text-slate-800 dark:text-slate-100 hover:text-emerald-900 dark:hover:text-emerald-200 px-2.5 py-1 rounded-lg font-['Vazirmatn'] text-[11px] font-bold border border-slate-200 dark:border-slate-700/80 hover:border-emerald-400 dark:hover:border-emerald-600 shadow-2xs transition-all cursor-pointer group"
                  title="کلیک برای تغییر تاریخ صدور فاکتور / پیش‌فاکتور"
                >
                  <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
                  <span className="text-slate-500 dark:text-slate-400 font-normal">تاریخ:</span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-300 font-extrabold">{toPersianDigits(invoiceDate)}</span>
                  <Pencil className="w-3 h-3 text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
                </button>
                {isProforma && (
                  <span className="text-[11px] bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-bold px-2 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800/70">
                    پیش‌نویس (بدون کسر از موجودی)
                  </span>
                )}
                {/* دکمه مشخصات سند و قالب: فقط به صورت یک لوگوی چرخ‌دنده بدون نوشته در سمت مقابل */}
                <button
                  type="button"
                  id="btn-desktop-doc-settings"
                  onClick={() => setIsSettingsModalOpen(true)}
                  className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/90 active:scale-95 border border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-all cursor-pointer shadow-2xs shrink-0"
                  title="مشخصات سند و قالب فاکتور"
                  aria-label="مشخصات سند و قالب"
                >
                  <Settings className="w-4.5 h-4.5 text-slate-700 dark:text-slate-200" />
                </button>
              </div>
            </div>
          </div>


        </div>

        {/* Tax Notification Toast Banner */}
        {taxToast && (
          <div className="mx-5 mt-3 p-3 bg-emerald-600 text-white rounded-xl shadow-md flex items-center justify-between text-xs font-bold animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-white shrink-0" />
              <span>{taxToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setTaxToast('')}
              className="text-white/80 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* DESKTOP WORKSTATION BODY */}
        <div className="grid grid-cols-12 gap-5 p-5 bg-slate-50/70 dark:bg-slate-800/60 flex-1">
          {/* RIGHT COLUMN: INVOICE TABLE & FAST ADD (Col Span 8) */}
          <div className="col-span-8 flex flex-col gap-4">
            {/* اطلاعات و مشخصات فروشنده رسمی در بالای فاکتور رسمی */}
            {invoiceType === 'official' && (
              <div className="bg-gradient-to-r from-emerald-50 dark:from-emerald-950/50 via-teal-50/50 dark:via-teal-950/40 to-white dark:to-slate-900 rounded-2xl p-4 border-2 border-emerald-300/80 dark:border-emerald-800/80 shadow-2xs space-y-3">
                <div className="flex items-center justify-between border-b border-emerald-200/70 dark:border-emerald-800/60 pb-2.5 flex-wrap gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                      <Building2 className="w-4.5 h-4.5" />
                    </div>
                    <div>
                      <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>اطلاعات فروشنده رسمی (فاکتور رسمی دارایی)</span>
                        <span className="text-[10px] bg-emerald-600 text-white px-2 py-0.5 rounded-md font-bold">
                          درج در بالای فاکتور
                        </span>
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        مشخصات فروشنده رسمی طبق قوانین مالیاتی که در سربرگ و بالای فاکتور رسمی ثبت و چاپ می‌گردد.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsOfficialSellerModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black transition-all cursor-pointer shadow-xs active:scale-95"
                      title="ویرایش سریع مشخصات فروشنده رسمی برای این فاکتور یا تنظیمات"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>ویرایش اطلاعات فروشنده</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsSettingsModalOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 hover:border-emerald-300 dark:hover:border-emerald-700 text-xs font-bold transition-all cursor-pointer shadow-2xs active:scale-95"
                      title="باز کردن پنل تنظیمات کامل فروشگاه"
                    >
                      <span>تنظیمات</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                  {/* نام فروشنده */}
                  <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold mb-0.5">نام فروشنده / شرکت:</span>
                    <span className="font-black text-slate-900 dark:text-slate-100 truncate block" title={officialSellerName || settings.sellerName || settings.storeName}>
                      {officialSellerName || settings.sellerName || settings.storeName || 'ثبت نشده'}
                    </span>
                  </div>

                  {/* شماره اقتصادی */}
                  <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold mb-0.5">شماره اقتصادی:</span>
                    <span className="font-black text-slate-900 dark:text-slate-100 font-mono truncate block" dir="ltr">
                      {officialEconomicCode || settings.economicCode ? toPersianDigits(officialEconomicCode || settings.economicCode) : 'ثبت نشده'}
                    </span>
                  </div>

                  {/* شماره ثبت */}
                  <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold mb-0.5">شماره ثبت / مجوز:</span>
                    <span className="font-black text-slate-900 dark:text-slate-100 font-mono truncate block" dir="ltr">
                      {officialRegistrationNumber || settings.registrationNumber ? toPersianDigits(officialRegistrationNumber || settings.registrationNumber) : (settings.nationalCode ? toPersianDigits(settings.nationalCode) : 'ثبت نشده')}
                    </span>
                  </div>

                  {/* شماره تلفن */}
                  <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold mb-0.5">شماره تلفن:</span>
                    <span className="font-black text-slate-900 dark:text-slate-100 font-mono truncate block" dir="ltr">
                      {(officialPhone || settings.phone || settings.mobile) ? toPersianDigits(officialPhone || settings.phone || settings.mobile) : 'ثبت نشده'}
                    </span>
                  </div>

                  {/* آدرس */}
                  <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50 shadow-2xs col-span-2 sm:col-span-1 lg:col-span-1">
                    <span className="text-[10px] text-slate-400 block font-bold mb-0.5">آدرس و نشانی:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate block text-[11px]" title={`${officialAddress || settings.address || 'ثبت نشده'} ${settings.postalCode ? `(کدپستی: ${settings.postalCode})` : ''}`}>
                      {officialAddress || settings.address || 'ثبت نشده'}
                    </span>
                  </div>
                </div>

                {(!officialEconomicCode && !settings.economicCode || !officialRegistrationNumber && !settings.registrationNumber || !officialAddress && !settings.address) && (
                  <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50/90 dark:bg-amber-950/50 border border-amber-200/90 rounded-xl px-3 py-1.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>توجه: برخی از مشخصات رسمی فروشنده (کد اقتصادی، شماره ثبت یا آدرس) خالی است.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsOfficialSellerModalOpen(true)}
                      className="text-amber-900 dark:text-amber-200 font-black underline hover:text-amber-700 dark:hover:text-amber-300 cursor-pointer text-xs shrink-0"
                    >
                      تکمیل سریع اطلاعات
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 1. Customer Selection Card & Automatic Pricing Tier Switcher */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/90 dark:border-slate-700/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 flex items-center justify-center shrink-0 shadow-2xs">
                  <Contact className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-slate-400 font-medium">طرف‌حساب فاکتور:</span>
                    <span className="text-sm font-black text-slate-900 dark:text-slate-100 truncate">
                      {customerName || 'مشتری متفرقه / گذری (نقدی)'}
                    </span>
                    {pricingTier === 'colleague' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-black border border-indigo-200 dark:border-indigo-800/70">
                        همکار / عمده
                      </span>
                    )}
                    {customerPhone && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-mono font-bold border border-slate-200/80 dark:border-slate-700/80 shadow-2xs" dir="ltr">
                        {customerPhone}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end md:self-auto flex-wrap">
                {/* Pricing Tier Segmented Switcher (Icon-Only for Decluttered UI) */}
                <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/80 gap-0.5 h-[33.6px]">
                  <button
                    type="button"
                    onClick={() => handleSwitchPricingTier('regular')}
                    title="نرخ فروش عادی (مصرف‌کننده)"
                    aria-label="نرخ فروش عادی"
                    className={`w-[30px] h-[26px] rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                      pricingTier === 'regular'
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    <User className="w-4 h-4 stroke-[2.2]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchPricingTier('colleague')}
                    title="نرخ فروش همکار / عمده"
                    aria-label="نرخ فروش همکار / عمده"
                    className={`w-[30px] h-[26px] pr-0 mr-[2px] rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                      pricingTier === 'colleague'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300'
                    }`}
                  >
                    <Users className="w-4 h-4 stroke-[2.2]" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsNewCustomerFormOpen(false);
                    setIsCustomerModalOpen(true);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-white dark:hover:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200 transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs hover:shadow-xs active:scale-95"
                >
                  <User className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <span>انتخاب / تغییر مشتری</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsNewCustomerFormOpen(true);
                    setIsCustomerModalOpen(true);
                  }}
                  className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white transition-all flex items-center justify-center cursor-pointer shadow-xs active:scale-95 shrink-0"
                  title="تعریف مشتری جدید"
                  aria-label="تعریف مشتری جدید"
                >
                  <UserPlus className="w-4 h-4 text-emerald-400 stroke-[2.2]" />
                </button>
              </div>
            </div>

            {/* 2. Fast Item Addition Toolbar (Optimized Layout for High-Productivity POS) */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col gap-3">
              {/* Top Row: Fast Search Bar + Direct Actions */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                {/* Search & Barcode Input with Autocomplete */}
                <div className="relative flex-1 min-w-[280px]">
                  <div className="relative flex items-center">
                    <ScanLine className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute right-3.5 pointer-events-none" />
                    <input
                      type="text"
                      value={desktopFastSearch}
                      onChange={(e) => setDesktopFastSearch(e.target.value)}
                      onKeyDown={handleDesktopFastSearchKeyDown}
                      placeholder="جستجوی سریع کالا / اسکن بارکد (نام، کد یا بارکد)... [Enter برای ثبت مستقیم]"
                      className="w-full bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100/60 dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-10 pl-9 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                    />
                    {desktopFastSearch && (
                      <button
                        type="button"
                        onClick={() => setDesktopFastSearch('')}
                        className="absolute left-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                        title="پاک کردن جستجو"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Autocomplete Dropdown */}
                  {desktopFastSearchResults.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 p-2 z-40 space-y-1 divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto animate-in fade-in zoom-in-98 duration-100">
                      <div className="px-2.5 py-1.5 text-[11px] font-black text-slate-500 dark:text-slate-400 flex items-center justify-between bg-slate-50 dark:bg-slate-800/70 rounded-lg">
                        <span>کالاهای منطبق با جستجو ({toPersianDigits(desktopFastSearchResults.length)} قلم):</span>
                        <span className="text-[10px] text-slate-400">کلید Enter یا کلیک برای افزودن به فاکتور</span>
                      </div>
                      {desktopFastSearchResults.map((prod: any) => (
                        <div
                          key={prod.id}
                          onClick={() => {
                            if (prod.hasVariants && prod.variants && prod.variants.length > 0) {
                              setVariantPickerProduct(prod);
                            } else {
                              handleAddProduct(prod);
                            }
                            setDesktopFastSearch('');
                          }}
                          className="p-2.5 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/60 rounded-xl flex items-center justify-between gap-3 cursor-pointer transition-colors group"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="font-black text-xs text-slate-900 dark:text-slate-100 group-hover:text-emerald-800 dark:group-hover:text-emerald-300 transition-colors">
                              {prod.name}
                            </div>
                            <div className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 flex-wrap">
                              {prod.code && <span className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.2 rounded text-slate-700 dark:text-slate-200">#{prod.code}</span>}
                              {prod.barcode && <span className="font-mono text-slate-400">بارکد: {prod.barcode}</span>}
                              <span>•</span>
                              <span>موجودی: <b className="text-slate-800 dark:text-slate-100">{toPersianDigits(getProductEffectiveStock(prod))} {prod.unit || ''}</b></span>
                              <span>•</span>
                              <span className="text-emerald-700 dark:text-emerald-300 font-extrabold">{formatPrice(prod.sellPrice)}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="px-3 py-1.5 bg-emerald-600 group-hover:bg-emerald-700 text-white text-[11px] font-black rounded-lg shrink-0 flex items-center gap-1 shadow-xs cursor-pointer active:scale-95"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>افزودن</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Primary Action Buttons */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    id="btn-desktop-open-catalog"
                    onClick={() => setIsProductCatalogOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-black text-xs flex items-center gap-2 transition-all shadow-xs cursor-pointer active:scale-95"
                  >
                    <Package className="w-4 h-4 text-emerald-400" />
                    <span>+ کاتالوگ انبار</span>
                    <kbd className="px-1.5 py-0.5 bg-white/20 rounded text-[10px] font-mono">F2</kbd>
                  </button>

                  <button
                    type="button"
                    id="btn-desktop-open-service"
                    onClick={() => setIsServiceModalOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 text-purple-900 dark:text-purple-200 border border-purple-200 dark:border-purple-800/70 font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  >
                    <Shapes className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    <span>+ ثبت خدمات</span>
                    <kbd className="px-1.5 py-0.5 bg-purple-200 dark:bg-purple-950/80 text-purple-900 dark:text-purple-200 rounded text-[10px] font-mono">F3</kbd>
                  </button>
                </div>
              </div>


            </div>

            {/* 3. Invoice Items POS Table */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex-1 flex flex-col overflow-hidden">
              {items.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-12 text-center">
                  <div className="w-20 h-20 rounded-3xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mb-4">
                    <ShoppingBag className="w-10 h-10 stroke-[1.4]" />
                  </div>
                  <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100 mb-1">
                    فاکتور در حال حاضر خالی است
                  </h3>
                  <p className="text-xs text-slate-400 max-w-md mb-6 leading-relaxed">
                    برای شروع، از کاتالوگ سریع در پنل سمت چپ روی کالا کلیک کنید، یا از دکمه «+ انتخاب کالا از کاتالوگ» استفاده فرمایید.
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setIsProductCatalogOpen(true)}
                      className="px-4 py-2.5 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <Package className="w-4 h-4" />
                      <span>مشاهده و انتخاب از انبار کالا</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsServiceModalOpen(true)}
                      className="px-4 py-2.5 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800/70 text-purple-800 dark:text-purple-300 font-bold text-xs rounded-xl transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <Shapes className="w-4 h-4" />
                      <span>ثبت هزینه یا خدمات</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col">
                  {/* Table Container - Fits 100% inside card with NO scrollbars */}
                  <div className="w-full overflow-hidden">
                    <table className="w-full table-fixed text-right border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100/95 dark:bg-slate-800/95 text-slate-700 dark:text-slate-200 font-black border-b border-slate-200 dark:border-slate-700/80 select-none shadow-2xs">
                          <th className="py-2.5 px-1 text-center w-[6%] text-[11px] font-black">ردیف</th>
                          <th className="py-2.5 px-1 text-center w-[9%] text-[11px] font-black">کد کالا</th>
                          <th className="py-2.5 px-3 text-right w-[40.6%] text-xs font-black">شرح کالا یا خدمت</th>
                          <th className="py-2.5 px-2 text-right w-[14%] whitespace-nowrap text-[11px] font-black">قیمت واحد ({settings.currency || 'تومان'})</th>
                          <th className="py-2.5 px-1 text-center whitespace-nowrap text-[11px] font-black" style={{ width: '118px', textAlign: 'center' }}>تعداد / مقدار</th>
                          <th className="py-2.5 px-2 text-right w-[15.4%] whitespace-nowrap text-[11px] font-black">مبلغ کل ({settings.currency || 'تومان'})</th>
                          <th className="py-2.5 p-0 text-center w-[4%]" title="حذف"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-800 dark:text-slate-100">
                        {displayedItems.map((item: any, idx: any) => {
                          const prod = products.find((p: any) => p.id === item.productId);
                          const rowIsService = !item.productId || isServiceItem(item, products);
                          const availableStock = prod ? getAvailableStockForItem(prod, item.variantId) : 0;
                          const isShortage = Boolean(prod && !rowIsService && !isProforma && item.quantity > availableStock);
                          const realIdx = items.findIndex((it: any) => it.id === item.id);
                          const actualIndex = realIdx !== -1 ? realIdx : idx;
                          const isDraggingThis = draggedIndex === actualIndex;
                          const isDragOverThis = dragOverIndex === actualIndex;
                          return (
                            <tr
                              key={item.id}
                              draggable={items.length > 1}
                              onDragStart={() => handleDragStart(actualIndex)}
                              onDragOver={(e) => handleDragOver(e, actualIndex)}
                              onDrop={() => handleDrop(actualIndex)}
                              onDragEnd={handleDragEnd}
                              className={`${
                                idx % 2 === 1 ? 'bg-slate-50/85 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'
                              } ${isDraggingThis ? 'opacity-40 bg-indigo-50 dark:bg-indigo-950/50 border-dashed border-2 border-indigo-400' : ''} ${
                                isDragOverThis && !isDraggingThis ? 'border-t-2 border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30' : ''
                              } hover:bg-slate-100/75 dark:hover:bg-slate-800/80 transition-all group/row`}
                            >
                              {/* Index & Reorder Controls */}
                              <td className="py-2.5 px-1 text-center w-[6%]">
                                <div className="flex items-center justify-center gap-0.5">
                                  {items.length > 1 && (
                                    <span
                                      className="text-slate-300 group-hover/row:text-slate-500 cursor-grab active:cursor-grabbing p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors hidden sm:inline-block"
                                      title="کشیدن و رها کردن برای تغییر ترتیب ردیف"
                                    >
                                      <GripVertical className="w-3 h-3" />
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleOpenMoveDialog(actualIndex)}
                                    className="min-w-5 h-5 px-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 font-black text-[11px] border border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700 flex items-center justify-center transition-all cursor-pointer shadow-2xs active:scale-95"
                                    title="کلیک جهت انتقال به ردیف دیگر یا تعویض جایگاه ردیف‌ها"
                                  >
                                    {toPersianDigits(actualIndex + 1)}
                                  </button>
                                  {items.length > 1 && (
                                    <div className="flex flex-col gap-0.5 hidden xl:flex">
                                      <button
                                        type="button"
                                        disabled={actualIndex === 0}
                                        onClick={() => handleMoveItemUp(actualIndex)}
                                        className="w-3.5 h-3.5 rounded flex items-center justify-center text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 disabled:opacity-20 disabled:hover:text-slate-400 disabled:hover:bg-transparent transition-all cursor-pointer"
                                        title="یک ردیف به بالا"
                                      >
                                        <ChevronUp className="w-2.5 h-2.5 stroke-[2.5]" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={actualIndex === items.length - 1}
                                        onClick={() => handleMoveItemDown(actualIndex)}
                                        className="w-3.5 h-3.5 rounded flex items-center justify-center text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 disabled:opacity-20 disabled:hover:text-slate-400 disabled:hover:bg-transparent transition-all cursor-pointer"
                                        title="یک ردیف به پایین"
                                      >
                                        <ChevronDown className="w-2.5 h-2.5 stroke-[2.5]" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </td>

                              {/* Product Code */}
                              <td className="py-2.5 px-1 text-center text-slate-500 dark:text-slate-400 font-mono text-[11px] w-[9%] truncate" dir="ltr" title={item.productCode || '-'}>
                                {item.productCode || '-'}
                              </td>

                              {/* Item name and variant */}
                              <td className="py-2.5 px-3 w-[40.6%] overflow-hidden">
                                <div className="font-extrabold text-slate-900 dark:text-slate-100 text-xs flex items-center gap-1.5 flex-wrap">
                                  <span className="truncate max-w-[240px] xl:max-w-[340px]" title={item.productName}>
                                    {item.productName}
                                  </span>
                                  {/* علامت مداد در جلوی نام کالا جهت افزودن یا ویرایش توضیحات ردیف */}
                                  <button
                                    type="button"
                                    onClick={() => handleOpenRowDescription(item)}
                                    className={`inline-flex items-center justify-center p-1 rounded-md transition-all cursor-pointer shrink-0 ${
                                      item.description
                                        ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 hover:text-amber-800 dark:hover:text-amber-200 border border-amber-200 dark:border-amber-800/70 shadow-2xs'
                                        : 'text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-200/60 dark:border-slate-700/60 hover:border-emerald-300 dark:hover:border-emerald-700'
                                    }`}
                                    title={item.description ? 'ویرایش توضیح این ردیف (چاپ و PDF)' : 'افزودن توضیح برای این ردیف (چاپ و PDF)'}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  {isShortage && (
                                    <span className="text-[10px] bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-bold px-1.5 py-0.2 rounded shrink-0" title="موجودی انبار کمتر از این مقدار است">
                                      کسری موجودی
                                    </span>
                                  )}
                                </div>
                                {item.variantName && (
                                  <span className="text-[10px] bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 font-bold px-1.5 py-0.5 rounded border border-purple-200 dark:border-purple-800/70 inline-block mt-0.5 truncate max-w-full">
                                    تنوع: {item.variantName}
                                  </span>
                                )}
                                {!item.productId && (
                                  <span className="text-[10px] bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 font-bold px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800/70 inline-block mt-0.5">
                                    آیتم خدماتی
                                  </span>
                                )}

                                {/* Item Description (نمایش فقط در صورت ثبت بودن توضیح) */}
                                {item.description && (
                                  <div
                                    onClick={() => handleOpenRowDescription(item)}
                                    className="flex items-start gap-1.5 mt-1 text-[11px] text-slate-700 dark:text-slate-200 bg-amber-50/80 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 rounded-lg px-2 py-0.5 max-w-md cursor-pointer hover:bg-amber-100/70 dark:hover:bg-amber-900/50 transition-colors group"
                                    title="کلیک برای ویرایش توضیح چاپ"
                                  >
                                    <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                    <span className="flex-1 font-normal leading-tight text-slate-700 dark:text-slate-200 break-words" title={item.description}>
                                      <span className="text-amber-800 dark:text-amber-300 font-bold ml-1 text-[10px]">توضیح:</span>
                                      {item.description}
                                    </span>
                                    <Pencil className="w-3 h-3 text-amber-600/70 group-hover:text-amber-800 shrink-0 mr-1 mt-0.5" />
                                  </div>
                                )}
                              </td>

                              {/* Unit Price - Clickable to open Price Change Modal */}
                              <td className="py-2.5 px-2 w-[14%] whitespace-nowrap text-right">
                                <button
                                  type="button"
                                  onClick={() => handleOpenMobileEditItem(item)}
                                  className="group/price inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-800 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-300 font-mono font-bold text-xs border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-300 dark:hover:border-emerald-700 transition-all cursor-pointer shadow-2xs active:scale-95 text-right"
                                  title="جهت تغییر قیمت این کالا در فاکتور کلیک کنید"
                                >
                                  <span className="truncate">{formatPrice(item.unitPrice, '')}</span>
                                  <Pencil className="w-2.5 h-2.5 text-slate-400 group-hover/price:text-emerald-600 opacity-70 group-hover/price:opacity-100 transition-opacity shrink-0" />
                                </button>
                              </td>

                              {/* Quantity Editor - Simple Numeric Textbox Only (بدون استپر منفی و مثبت) */}
                              <td className="py-2.5 px-1" style={{ width: '118px', textAlign: 'right' }}>
                                <div className="inline-flex items-center justify-start gap-1">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    pattern="[0-9]*"
                                    value={item.quantity === 0 ? '' : toPersianDigits(item.quantity)}
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) => {
                                      const clean = toEnglishDigits(e.target.value).replace(/\D/g, '');
                                      if (clean === '') {
                                        handleSetQuantity(item.id, 0);
                                      } else {
                                        const val = parseInt(clean, 10);
                                        handleSetQuantity(item.id, val);
                                      }
                                    }}
                                    onBlur={(e) => {
                                      const clean = toEnglishDigits(e.target.value).replace(/\D/g, '');
                                      const val = parseInt(clean, 10);
                                      if (!val || val < 1) {
                                        handleSetQuantity(item.id, 1);
                                      }
                                    }}
                                    className="w-12 sm:w-14 h-7 bg-white dark:bg-slate-900 rounded-lg text-center font-black text-xs text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none shadow-2xs transition-all"
                                    placeholder="۱"
                                    title="تعداد یا مقدار کالا"
                                  />
                                  {item.unit && (
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold hidden xl:inline">
                                      {item.unit}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Total Row Price */}
                              <td className="py-2.5 px-2 w-[15.4%] font-black text-emerald-700 dark:text-emerald-300 text-xs whitespace-nowrap text-right font-mono" style={{ textAlign: 'right' }}>
                                {formatPrice(item.total, '')}
                              </td>

                              {/* Remove - Minimal width */}
                              <td className="py-2.5 p-0 text-center w-[4%]">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(item.id)}
                                  className="w-5 h-5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 flex items-center justify-center transition-colors mx-auto cursor-pointer"
                                  title="حذف ردیف"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Table Footer Bar */}
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                    <div className="flex items-center gap-4">
                      <span>تعداد ردیف‌ها: <b className="text-slate-900 dark:text-slate-100">{toPersianDigits(items.length)} قلم</b></span>
                      <span>مجموع اقلام فاکتور: <b className="text-slate-900 dark:text-slate-100">{toPersianDigits(items.reduce((acc: any, it: any) => acc + it.quantity, 0))} عدد</b></span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-slate-500 dark:text-slate-400">جمع ناخالص اقلام:</span>
                      <span className="text-sm font-black text-slate-900 dark:text-slate-100">{formatPrice(subtotal)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* LEFT COLUMN: DESKTOP ASSISTANT - CATALOG & CHECKOUT (Col Span 4) */}
          <div className="col-span-4 flex flex-col gap-4">
            {/* Sidebar Tabs: Settlement/Checkout First (Default Active), then Catalog */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-1.5 border border-slate-200 dark:border-slate-700/80 shadow-xs flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDesktopSidebarTab('checkout')}
                className={`flex-1 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  desktopSidebarTab === 'checkout'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>تسویه و ثبت فاکتور</span>
                {items.length > 0 && (
                  <span className={`w-5 h-5 rounded-full text-[10px] flex items-center justify-center font-bold ${
                    desktopSidebarTab === 'checkout' ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300' : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                  }`}>
                    {toPersianDigits(items.length)}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setDesktopSidebarTab('catalog')}
                className={`flex-1 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  desktopSidebarTab === 'catalog'
                    ? 'bg-slate-900 dark:bg-slate-800 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Boxes className="w-4 h-4" />
                <span>کاتالوگ سریع اقلام</span>
              </button>
            </div>

            {/* TAB CONTENT 1: QUICK CATALOG */}
            {desktopSidebarTab === 'catalog' && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-700/80 shadow-xs flex-1 flex flex-col gap-3">
                {/* Search */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <input
                    type="text"
                    value={desktopCatalogSearch}
                    onChange={(e) => setDesktopCatalogSearch(e.target.value)}
                    placeholder="جستجوی سریع نام یا کد کالا..."
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-9 pl-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                  {desktopCatalogSearch && (
                    <button
                      type="button"
                      onClick={() => setDesktopCatalogSearch('')}
                      className="absolute left-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Categories */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setDesktopCatalogCategory('all')}
                    className={`px-2.5 py-1 rounded-lg font-bold text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                      desktopCatalogCategory === 'all'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    همه دسته‌ها
                  </button>
                  {categories.map((cat: any) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setDesktopCatalogCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg font-bold text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                        desktopCatalogCategory === cat
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Products Grid / List */}
                <div className="flex-1 overflow-y-auto space-y-2 pr-1 max-h-[500px]">
                  {desktopFilteredProducts.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-xs font-medium">
                      کالایی مطابق جستجو یافت نشد.
                    </div>
                  ) : (
                    desktopFilteredProducts.map((prod: any) => {
                      const existing = items.find((it: any) => it.productId === prod.id);
                      return (
                        <div
                          key={prod.id}
                          onClick={() => handleAddProduct(prod)}
                          className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between group ${
                            existing
                              ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/30'
                              : 'border-slate-200 dark:border-slate-700/80 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="flex-1 min-w-0 pr-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-extrabold text-slate-900 dark:text-slate-100 text-xs truncate block">
                                {prod.name}
                              </span>
                              {prod.hasVariants && (
                                <span className="text-[9px] bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300 font-bold px-1.5 py-0.2 rounded shrink-0">
                                  دارای تنوع
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>کد: <b className="font-mono">{prod.code}</b></span>
                              <span>• موجودی: <b className={getProductEffectiveStock(prod) <= 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-700 dark:text-slate-200'}>{toPersianDigits(getProductEffectiveStock(prod))}</b></span>
                            </div>
                          </div>

                          <div className="text-left shrink-0 pl-1">
                            {existing ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenMobileEditItem(existing);
                                }}
                                className="font-black text-xs text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                title="کلیک برای تغییر قیمت در فاکتور"
                              >
                                <span>{formatPrice(existing.unitPrice)}</span>
                                <Pencil className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                              </button>
                            ) : (
                              <div className="font-black text-slate-900 dark:text-slate-100 text-xs">
                                {formatPrice(prod.sellPrice)}
                              </div>
                            )}
                            {existing ? (
                              <div className="flex flex-col items-end gap-1 mt-1">
                                <span className="text-[10px] bg-emerald-600 text-white font-bold px-2 py-0.5 rounded-full inline-block">
                                  {toPersianDigits(existing.quantity)} در فاکتور
                                </span>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 font-bold inline-flex items-center gap-0.5 mt-1">
                                <Plus className="w-3 h-3" /> افزودن
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* TAB CONTENT 2: CHECKOUT & SETTLEMENT */}
            {desktopSidebarTab === 'checkout' && <DesktopCheckoutPanel ctx={ctx} />}
          </div>
        </div>

        {/* DESKTOP FOOTER SHORTCUTS BAR */}
        <div className="px-6 py-2.5 bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-between text-xs">
          <div className="flex items-center gap-4 text-slate-300">
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] text-amber-300 font-mono">F2</kbd>
              <span>جستجوی کالا و کد</span>
            </span>
            <span>•</span>
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] text-amber-300 font-mono">F4</kbd>
              <span>ثبت و چاپ</span>
            </span>
            <span>•</span>
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] text-amber-300 font-mono">F8</kbd>
              <span>سوییچ کاتالوگ/تسویه</span>
            </span>
            <span>•</span>
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] text-amber-300 font-mono">F9</kbd>
              <span>ثبت نهایی</span>
            </span>
          </div>

          <div className="flex items-center gap-3 text-slate-400 font-medium">
            <span>واحد پولی: <b className="text-slate-200">{settings.currency || 'ریال'}</b></span>
            <span>|</span>
            <span>صندوق: <b className="text-slate-200">{settings.storeName || 'فروشگاه سپهر'}</b></span>
          </div>
        </div>
      </div>
  );
}
