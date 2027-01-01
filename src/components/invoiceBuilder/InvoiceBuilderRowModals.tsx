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


function SaveTypePromptModal({ ctx }: { ctx: any }) {
  const {
    customerName,
    editingInvoice,
    finalTotal = 0,
    handleConfirmSaveWithType,
    invoiceType,
    isEditing,
    isProforma,
    items = [],
    paymentStatus,
    products = [],
    safeTaxRate,
    saveTypePromptModal,
    setSaveTypePromptModal,
    settings,
    taxEnabled,
  } = ctx;

  const allowProforma = settings.enableProforma !== false;
  const showProformaOption = allowProforma || Boolean(isProforma);
  const autoDeductStock = settings.autoDeductStock !== false;
  const allowNegativeStock = settings.allowNegativeStock !== false;
  const isOfficial = invoiceType === 'official';
  const willPrint = Boolean(saveTypePromptModal.shouldPrint);

  const stockShortageCount = useMemo(() => {
    if (!autoDeductStock) return 0;
    const requestedMap = new Map<string, { productId: string; variantId?: string; quantity: number }>();
    items.forEach((it: InvoiceItem) => {
      if (!it.productId || isServiceItem(it, products)) return;
      const key = `${it.productId}::${it.variantId || ''}`;
      const prev = requestedMap.get(key);
      requestedMap.set(key, {
        productId: it.productId,
        variantId: it.variantId,
        quantity: (prev?.quantity || 0) + (Number(it.quantity) || 0),
      });
    });

    const oldQtyMap = new Map<string, number>();
    if (editingInvoice && !editingInvoice.isProforma) {
      editingInvoice.items.forEach((oldItem: InvoiceItem) => {
        if (!oldItem.productId || isServiceItem(oldItem, products)) return;
        const key = `${oldItem.productId}::${oldItem.variantId || ''}`;
        oldQtyMap.set(key, (oldQtyMap.get(key) || 0) + (Number(oldItem.quantity) || 0));
      });
    }

    let shortages = 0;
    requestedMap.forEach((entry, key) => {
      const prod = products.find((p: Product) => p.id === entry.productId);
      if (!prod) return;
      const variant =
        prod.hasVariants && entry.variantId && Array.isArray(prod.variants)
          ? prod.variants.find((v: ProductVariant) => v.id === entry.variantId)
          : undefined;
      const currentStock = variant ? Number(variant.stock) || 0 : Number(prod.stock) || 0;
      const previouslyAllocated = oldQtyMap.get(key) || 0;
      if (entry.quantity > currentStock + previouslyAllocated) {
        shortages += 1;
      }
    });
    return shortages;
  }, [autoDeductStock, editingInvoice, items, products]);

  const isInvoiceBlockedByStock = stockShortageCount > 0 && !allowNegativeStock;
  const isInvoiceWarnedByStock = stockShortageCount > 0 && allowNegativeStock;

  const closeModal = () => setSaveTypePromptModal({ isOpen: false, shouldPrint: false });

  const invoiceBadgeLabel = isEditing
    ? isProforma
      ? 'تبدیل به قطعی'
      : 'سند فعلی'
    : 'پیش‌فرض';

  const proformaBadgeLabel = isInvoiceBlockedByStock
    ? 'پیشنهاد می‌شود'
    : isEditing
    ? isProforma
      ? 'سند فعلی'
      : 'تبدیل به پیش‌نویس'
    : isProforma
    ? 'پیش‌فرض'
    : null;

  const stockPolicyLabel = !autoDeductStock
    ? 'بدون کسر خودکار انبار'
    : isInvoiceBlockedByStock
    ? `کسری ${toPersianDigits(stockShortageCount)} قلم (ثبت مسدود)`
    : isInvoiceWarnedByStock
    ? `کسری ${toPersianDigits(stockShortageCount)} قلم (با هشدار)`
    : 'کسر موجودی انبار';

  const closeOnEscape = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150 font-['Vazirmatn']"
      onClick={closeModal}
      onKeyDown={closeOnEscape}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl w-full ${
          showProformaOption ? 'sm:max-w-lg' : 'sm:max-w-md'
        } shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden flex flex-col animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150`}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-2 flex justify-center">
          <div className="w-9 h-1 rounded-full bg-slate-300/90 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-4 sm:px-5 pt-2.5 sm:pt-4 pb-2.5 sm:pb-3 sm:border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="hidden sm:flex w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 items-center justify-center shrink-0 border border-blue-100 dark:border-blue-900/50">
              {willPrint ? <Printer className="w-4 h-4 stroke-[2.2]" /> : <FileText className="w-4 h-4 stroke-[2.2]" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 leading-tight truncate">
                  {willPrint ? 'ثبت و چاپ به صورت' : 'نوع ثبت سند'}
                </h3>
                <span className="sm:hidden text-xs font-black text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                  {formatPrice(finalTotal)}
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate mt-0.5">
                {willPrint ? 'پس از انتخاب، سند ثبت و چاپ باز می‌شود' : 'نوع نهایی سند را طبق سیاست فروش انتخاب کنید'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            aria-label="بستن"
            title="بستن (ESC)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Desktop Summary Strip */}
        <div className="hidden sm:block px-5 pt-3">
          <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-slate-700 dark:text-slate-200 truncate max-w-[140px]">
                {customerName?.trim() || 'مشتری متفرقه'}
              </span>
              <span className="text-slate-300 dark:text-slate-600">•</span>
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                {toPersianDigits(items.length)} قلم
              </span>
              {(isOfficial || taxEnabled) && (
                <>
                  <span className="text-slate-300 dark:text-slate-600">•</span>
                  <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    {isOfficial ? 'رسمی' : `مالیات ${toPersianDigits(safeTaxRate ?? 0)}٪`}
                  </span>
                </>
              )}
            </div>
            <span className="font-black text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0 text-sm">
              {formatPrice(finalTotal)}
            </span>
          </div>
        </div>

        {/* Policy-Aware Options Grid */}
        <div
          className={`px-4 py-2 sm:p-5 grid gap-2 sm:gap-3 ${
            showProformaOption ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {/* Option 1: فاکتور فروش (قطعی) */}
          <button
            type="button"
            onClick={() => handleConfirmSaveWithType(false, saveTypePromptModal.shouldPrint)}
            className={`w-full text-right p-3 sm:p-4 rounded-2xl border sm:border-2 transition-all flex flex-row sm:flex-col items-center sm:items-stretch justify-between gap-2.5 sm:gap-3 group cursor-pointer active:scale-[0.98] ${
              isInvoiceBlockedByStock
                ? 'border-rose-300 dark:border-rose-800/80 bg-rose-50/60 dark:bg-rose-950/25 hover:border-rose-400'
                : !isProforma
                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-50 dark:hover:bg-emerald-950/60'
                : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-emerald-400 dark:hover:border-emerald-600'
            }`}
          >
            <div className="flex items-center sm:items-start justify-between gap-2 min-w-0 flex-1 sm:flex-none">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl text-white flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${
                    isInvoiceBlockedByStock ? 'bg-rose-600' : 'bg-emerald-600'
                  }`}
                >
                  {isInvoiceBlockedByStock ? (
                    <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5" />
                  ) : (
                    <Check className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.5]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-black text-slate-900 dark:text-slate-100 text-sm truncate">
                    {isOfficial ? 'فاکتور فروش رسمی' : 'فاکتور فروش'}
                  </div>
                  {/* Mobile concise 1-line subtitle */}
                  <div
                    className={`sm:hidden text-[10.5px] font-medium truncate mt-0.5 ${
                      isInvoiceBlockedByStock
                        ? 'text-rose-600 dark:text-rose-400'
                        : isInvoiceWarnedByStock
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {paymentStatus === 'unpaid' ? 'نسیه' : 'ثبت مالی'} • {stockPolicyLabel}
                  </div>
                  {/* Desktop status badge */}
                  {(!isProforma || (isEditing && isProforma)) && (
                    <span
                      className={`hidden sm:inline-block mt-0.5 text-[10px] font-bold ${
                        isInvoiceBlockedByStock
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {invoiceBadgeLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <ChevronLeft className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 shrink-0 sm:hidden" />

            {/* Desktop detail rows */}
            <div className="hidden sm:block w-full pt-2.5 border-t border-slate-200/70 dark:border-slate-700/70 space-y-1 text-[11px] font-medium">
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                <span>حسابداری:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-300">
                  {paymentStatus === 'unpaid' ? 'ثبت نسیه' : 'اعمال می‌شود'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 gap-2">
                <span className="shrink-0">انبار:</span>
                <span
                  className={`font-bold truncate ${
                    isInvoiceBlockedByStock
                      ? 'text-rose-600 dark:text-rose-400'
                      : isInvoiceWarnedByStock
                      ? 'text-amber-600 dark:text-amber-400'
                      : autoDeductStock
                      ? 'text-slate-800 dark:text-slate-100'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {stockPolicyLabel}
                </span>
              </div>
            </div>
          </button>

          {/* Option 2: پیش‌فاکتور (پیش‌نویس) */}
          {showProformaOption && (
            <button
              type="button"
              onClick={() => handleConfirmSaveWithType(true, saveTypePromptModal.shouldPrint)}
              className={`w-full text-right p-3 sm:p-4 rounded-2xl border sm:border-2 transition-all flex flex-row sm:flex-col items-center sm:items-stretch justify-between gap-2.5 sm:gap-3 group cursor-pointer active:scale-[0.98] ${
                isProforma || isInvoiceBlockedByStock
                  ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-50 dark:hover:bg-indigo-950/60'
                  : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-indigo-400 dark:hover:border-indigo-600'
              }`}
            >
              <div className="flex items-center sm:items-start justify-between gap-2 min-w-0 flex-1 sm:flex-none">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
                    <FileText className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.2]" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-black text-slate-900 dark:text-slate-100 text-sm truncate">
                      پیش‌فاکتور
                    </div>
                    {/* Mobile concise 1-line subtitle */}
                    <div className="sm:hidden text-[10.5px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {isInvoiceBlockedByStock ? 'پیشنهادی • ' : ''}بدون ثبت مالی و کسر انبار
                    </div>
                    {/* Desktop status badge */}
                    {proformaBadgeLabel && (
                      <span className="hidden sm:inline-block mt-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                        {proformaBadgeLabel}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <ChevronLeft className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 shrink-0 sm:hidden" />

              {/* Desktop detail rows */}
              <div className="hidden sm:block w-full pt-2.5 border-t border-slate-200/70 dark:border-slate-700/70 space-y-1 text-[11px] font-medium">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>حسابداری:</span>
                  <span className="font-bold text-slate-500 dark:text-slate-400">بدون ثبت مالی</span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>انبار:</span>
                  <span className="font-bold text-indigo-700 dark:text-indigo-300">بدون کسر موجودی</span>
                </div>
              </div>
            </button>
          )}
        </div>

        {/* Contextual Hint when stock blocks final invoice */}
        {isInvoiceBlockedByStock && showProformaOption && (
          <div className="px-4 sm:px-5 pb-2 sm:pb-3 sm:-mt-1.5">
            <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/70 rounded-xl px-3 py-1.5 sm:py-2 leading-relaxed">
              <span className="sm:hidden">کسری موجودی؛ ثبت به‌صورت <b>پیش‌فاکتور</b> مجاز است.</span>
              <span className="hidden sm:inline">طبق سیاست انبار، مجوز موجودی منفی غیرفعال است؛ می‌توانید این سند را موقتاً به عنوان <b>پیش‌فاکتور</b> ثبت کنید.</span>
            </div>
          </div>
        )}

        {/* Cancel Action with Safe Area */}
        <div className="px-4 sm:px-5 pt-1 sm:pt-2.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-4 sm:border-t border-slate-100 dark:border-slate-800 sm:bg-slate-50/60 sm:dark:bg-slate-800/40">
          <button
            type="button"
            onClick={closeModal}
            className="w-full py-2 sm:py-2.5 rounded-xl sm:border border-slate-200 dark:border-slate-700/80 sm:bg-white sm:dark:bg-slate-900 text-slate-500 sm:text-slate-600 dark:text-slate-400 sm:dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition-colors cursor-pointer"
          >
            <span className="sm:hidden">انصراف</span>
            <span className="hidden sm:inline">انصراف و بازگشت</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function renderInvoiceBuilderRowModals(ctx: any) {
  const {
    clean,
    descriptionModalItem,
    dragOverIndex,
    draggedIndex,
    getEffectiveProductPrice,
    handleConfirmSaveWithType,
    handleDeleteRowDescription,
    handleDragEnd,
    handleDragOver,
    handleDragStart,
    handleDrop,
    handleExecuteMoveDialog,
    handleMoveItemDown,
    handleMoveItemToPosition,
    handleMoveItemUp,
    handleReverseItems,
    handleSaveMobileEditItem,
    handleSaveOfficialSellerInfo,
    handleSaveRowDescription,
    invoiceDate,
    invoiceNumber,
    isDateModalOpen,
    isOfficialSellerModalOpen,
    isProforma,
    isReorderModalOpen,
    item,
    items,
    key,
    matchedVariant,
    mobileEditDescription,
    mobileEditDiscount,
    mobileEditUnitPrice,
    mobileEditingItem,
    moveItemDialog,
    officialAddress,
    officialEconomicCode,
    officialPhone,
    officialRegistrationNumber,
    officialSellerName,
    prev,
    pricingTier,
    products,
    rowDescriptionInput,
    saveTypePromptModal,
    setDescriptionModalItem,
    setInvoiceDate,
    setIsDateModalOpen,
    setIsOfficialSellerModalOpen,
    setIsReorderModalOpen,
    setMobileEditDescription,
    setMobileEditDiscount,
    setMobileEditUnitPrice,
    setMobileEditingItem,
    setMoveItemDialog,
    setOfficialAddress,
    setOfficialEconomicCode,
    setOfficialPhone,
    setOfficialRegistrationNumber,
    setOfficialSellerName,
    setRowDescriptionInput,
    setSaveTypePromptModal,
    settings,
    targetPos,
    textarea,
  } = ctx;

  return (
    <>
      {/* MODAL 7: ITEM PRICE CHANGE MODAL */}
      {mobileEditingItem && (
        <div 
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setMobileEditingItem(null);
            }
          }}
        >
          <form 
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveMobileEditItem();
            }}
            className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-sm p-5 shadow-2xl space-y-4 animate-in zoom-in-95"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-100 dark:border-emerald-900/50">
                  <Pencil className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 truncate">
                    ویرایش ردیف فاکتور (قیمت، تخفیف و توضیحات)
                  </h3>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                    {mobileEditingItem.productName} ({toPersianDigits(mobileEditingItem.quantity)} {mobileEditingItem.unit || 'عدد'})
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileEditingItem(null)}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Row-specific Description Input (توضیحات اختصاصی ردیف جهت چاپ و PDF) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  توضیح اختصاصی این ردیف (نمایش در چاپ و PDF):
                </label>
                {mobileEditDescription && (
                  <button
                    type="button"
                    onClick={() => setMobileEditDescription('')}
                    className="text-[10px] text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 font-bold cursor-pointer"
                  >
                    پاک کردن
                  </button>
                )}
              </div>
              <textarea
                value={mobileEditDescription}
                onChange={(e) => setMobileEditDescription(e.target.value)}
                placeholder="توضیح این کالا یا خدمت که زیر ردیف در چاپ و فایل PDF نشان داده می‌شود (مثلاً: گارانتی، مدل، رنگ، مشخصات، شماره سریال...)"
                rows={2}
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-900 resize-none transition-all"
              />
              <span className="text-[10px] text-slate-400 block">
                این توضیح در زیر نام کالا/خدمت در نسخه چاپی و خروجی PDF با قلم کوچک چاپ می‌شود.
              </span>
            </div>

            {/* Price Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  قیمت واحد جدید:
                </label>
                {(() => {
                  const catalogProd = products.find((p: any) => p.id === mobileEditingItem.productId);
                  if (
                    !catalogProd ||
                    mobileEditingItem.isService ||
                    isServiceItem(mobileEditingItem, products)
                  ) {
                    return null;
                  }
                  const matchedVariant = mobileEditingItem.variantId
                    ? catalogProd.variants?.find((v: any) => v.id === mobileEditingItem.variantId)
                    : undefined;
                  const baseWarehousePrice = getEffectiveProductPrice(
                    catalogProd,
                    matchedVariant,
                    pricingTier
                  );
                  if (baseWarehousePrice !== mobileEditUnitPrice) {
                    return (
                      <button
                        type="button"
                        onClick={() => setMobileEditUnitPrice(baseWarehousePrice)}
                        className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200 font-bold underline cursor-pointer"
                        title="بازگردانی به قیمت پیش‌فرض انبار"
                      >
                        قیمت پایه انبار: {formatPrice(baseWarehousePrice)}
                      </button>
                    );
                  }
                  return null;
                })()}
              </div>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  autoFocus
                  value={mobileEditUnitPrice ? toPersianDigits(mobileEditUnitPrice) : ''}
                  onChange={(e) => {
                    const clean = toEnglishDigits(e.target.value).replace(/\D/g, '');
                    setMobileEditUnitPrice(clean ? parseInt(clean, 10) : 0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveMobileEditItem();
                    }
                  }}
                  onFocus={(e) => e.target.select()}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-mono"
                  dir="ltr"
                  placeholder="۰"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold pointer-events-none">
                  {settings.currency || 'تومان'}
                </span>
              </div>
            </div>

            {/* Discount Input */}
            {settings.enableItemDiscount !== false && (
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  تخفیف این ردیف (اختیاری):
                </label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={mobileEditDiscount ? toPersianDigits(mobileEditDiscount) : ''}
                    onChange={(e) => {
                      const clean = toEnglishDigits(e.target.value).replace(/\D/g, '');
                      setMobileEditDiscount(clean ? parseInt(clean, 10) : 0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveMobileEditItem();
                      }
                    }}
                    onFocus={(e) => e.target.select()}
                    placeholder="۰"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 text-left font-mono"
                    dir="ltr"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-bold pointer-events-none">
                    {settings.currency || 'تومان'}
                  </span>
                </div>
              </div>
            )}

            {/* Total Preview */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-500 dark:text-slate-400">مجموع پس از کسر تخفیف:</span>
              <span className="font-black text-emerald-600 dark:text-emerald-400 font-mono" dir="ltr">
                {formatPrice(
                  Math.max(
                    0,
                    mobileEditingItem.quantity * mobileEditUnitPrice - mobileEditDiscount
                  )
                )}
              </span>
            </div>

            {/* Buttons */}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setMobileEditingItem(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer transition-colors"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-xs cursor-pointer active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>ذخیره تغییرات ردیف</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= MODAL: DEDICATED ROW DESCRIPTION MODAL ================= */}
      {descriptionModalItem && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150 font-['Vazirmatn']"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setDescriptionModalItem(null);
            }
          }}
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-5 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4 animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 border border-amber-200/80 dark:border-amber-800/70 shadow-2xs">
                  <Pencil className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 truncate">
                    توضیحات اختصاصی ردیف
                  </h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-bold truncate mt-0.5">
                    {descriptionModalItem.productName}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDescriptionModalItem(null)}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                title="بستن (ESC)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                متن توضیح ردیف (نمایش در پیش‌نمایش، چاپ و فایل PDF فاکتور):
              </label>
              <textarea
                autoFocus
                value={rowDescriptionInput}
                onChange={(e) => setRowDescriptionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    handleSaveRowDescription();
                  }
                }}
                rows={3}
                placeholder="توضیحات این ردیف (مثلاً: شماره سریال، گارانتی، مدل، رنگ، مشخصات فنی و...)"
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-2xl p-3 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-900 resize-none transition-all leading-relaxed"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-normal">
                💡 این توضیح مستقیماً در زیر عنوان کالا یا خدمت در فاکتور رسمی، پیش‌فاکتور و برگه خروج انبار چاپ خواهد شد. (کلید میانبر ذخیره: <kbd className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200">Ctrl+Enter</kbd>)
              </p>
            </div>

            {/* Quick Suggestions Chips */}
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-[10px] text-slate-400 font-bold ml-1">پیشنهاد سریع:</span>
              {[
                'دارای ۱۸ ماه گارانتی شرکتی',
                'رنگ‌بندی و سایز درخواستی مشتری',
                'تحویل فوری و سلامت فیزیکی',
                'سفارش اختصاصی',
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setRowDescriptionInput((prev: any) => (prev ? `${prev} - ${chip}` : chip));
                  }}
                  className="text-[10px] bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300 border border-slate-200/80 dark:border-slate-700/80 rounded-lg px-2 py-1 transition-colors cursor-pointer font-medium"
                >
                  + {chip}
                </button>
              ))}
            </div>

            {/* Footer Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDescriptionModalItem(null)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer transition-colors"
              >
                انصراف
              </button>

              {descriptionModalItem.description && (
                <button
                  type="button"
                  onClick={handleDeleteRowDescription}
                  className="py-2.5 px-3 rounded-xl border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 font-bold text-xs cursor-pointer transition-colors inline-flex items-center gap-1"
                  title="حذف توضیح این ردیف"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف توضیح</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveRowDescription}
                className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md shadow-emerald-600/20 cursor-pointer active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>ثبت و ذخیره توضیح</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: DIRECT ROW MOVE & SWAP DIALOG ================= */}
      {moveItemDialog.isOpen && items[moveItemDialog.fromIndex] && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-2xs">
                  <ArrowUpDown className="w-4 h-4 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-800 dark:text-slate-100">
                    جابجایی ردیف {toPersianDigits(moveItemDialog.fromIndex + 1)}
                  </h3>
                  <p className="text-[11px] text-slate-400 font-medium truncate max-w-[200px]">
                    {items[moveItemDialog.fromIndex].productName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoveItemDialog((prev: any) => ({ ...prev, isOpen: false }))}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mode Selector Tabs: انتقال ردیف (Move) یا تعویض جایگاه (Swap) */}
            <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl gap-1">
              <button
                type="button"
                onClick={() => setMoveItemDialog((prev: any) => ({ ...prev, mode: 'move' }))}
                className={`py-2 text-xs font-black rounded-xl transition-all cursor-pointer ${
                  moveItemDialog.mode === 'move'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                انتقال به ردیف جدید
              </button>
              <button
                type="button"
                onClick={() => setMoveItemDialog((prev: any) => ({ ...prev, mode: 'swap' }))}
                className={`py-2 text-xs font-black rounded-xl transition-all cursor-pointer ${
                  moveItemDialog.mode === 'swap'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                تعویض جایگاه (Swap)
              </button>
            </div>

            {moveItemDialog.mode === 'move' ? (
              <div className="space-y-3">
                <div className="text-xs text-slate-700 dark:text-slate-200 font-bold flex items-center justify-between">
                  <span>انتقال ردیف {toPersianDigits(moveItemDialog.fromIndex + 1)} به شماره ردیف:</span>
                  <span className="text-indigo-600 dark:text-indigo-400 font-black text-sm font-mono">
                    ردیف {toPersianDigits(moveItemDialog.targetPosition)}
                  </span>
                </div>

                {/* Quick Number Selector Grid */}
                <div className="grid grid-cols-5 gap-1.5 max-h-40 overflow-y-auto p-1.5 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-100 dark:border-slate-800">
                  {items.map((_: any, i: any) => {
                    const pos = i + 1;
                    const isCurrent = moveItemDialog.fromIndex === i;
                    const isSelected = moveItemDialog.targetPosition === pos;
                    return (
                      <button
                        key={pos}
                        type="button"
                        disabled={isCurrent}
                        onClick={() => setMoveItemDialog((prev: any) => ({ ...prev, targetPosition: pos }))}
                        className={`py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex flex-col items-center justify-center ${
                          isSelected
                            ? 'bg-indigo-600 text-white shadow-xs scale-105'
                            : isCurrent
                            ? 'bg-slate-200/60 dark:bg-slate-700/60 text-slate-400 cursor-not-allowed opacity-60'
                            : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80 active:scale-95'
                        }`}
                      >
                        <span>{toPersianDigits(pos)}</span>
                        {isCurrent && <span className="text-[9px] font-normal">فعلی</span>}
                      </button>
                    );
                  })}
                </div>

                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed bg-indigo-50/70 dark:bg-indigo-950/45 p-2.5 rounded-xl border border-indigo-100 dark:border-indigo-900/50 space-y-1">
                  <div className="font-bold text-indigo-900 dark:text-indigo-200">نحوه عملکرد جابجایی:</div>
                  <div>
                    ردیف {toPersianDigits(moveItemDialog.fromIndex + 1)} برداشته شده و در جایگاه ردیف {toPersianDigits(moveItemDialog.targetPosition)} قرار می‌گیرد و سایر ردیف‌ها به طور خودکار جابجا می‌شوند.
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-slate-700 dark:text-slate-200 font-bold">
                  تعویض جایگاه ردیف <span className="text-indigo-600 dark:text-indigo-400 font-black">{toPersianDigits(moveItemDialog.fromIndex + 1)}</span> با کدام ردیف؟
                </div>

                {/* Select target item to swap with */}
                <div className="space-y-1.5 max-h-44 overflow-y-auto p-1 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-100 dark:border-slate-800">
                  {items.map((it: any, i: any) => {
                    const pos = i + 1;
                    const isCurrent = moveItemDialog.fromIndex === i;
                    const isSelected = moveItemDialog.targetPosition === pos;
                    return (
                      <button
                        key={it.id || i}
                        type="button"
                        disabled={isCurrent}
                        onClick={() => setMoveItemDialog((prev: any) => ({ ...prev, targetPosition: pos }))}
                        className={`w-full text-right p-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : isCurrent
                            ? 'bg-slate-200/50 dark:bg-slate-700/50 text-slate-400 cursor-not-allowed opacity-50'
                            : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-black shrink-0 ${isSelected ? 'bg-indigo-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}>
                            ردیف {toPersianDigits(pos)}
                          </span>
                          <span className="truncate">{it.productName}</span>
                        </div>
                        {isCurrent && <span className="text-[10px] text-slate-400 shrink-0">ردیف جاری</span>}
                      </button>
                    );
                  })}
                </div>

                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed bg-indigo-50/70 dark:bg-indigo-950/45 p-2.5 rounded-xl border border-indigo-100 dark:border-indigo-900/50 space-y-1">
                  <div className="font-bold text-indigo-900 dark:text-indigo-200">نحوه عملکرد تعویض (Swap):</div>
                  <div>
                    جایگاه ردیف {toPersianDigits(moveItemDialog.fromIndex + 1)} و ردیف {toPersianDigits(moveItemDialog.targetPosition)} با هم عوض می‌شود (مثلاً ردیف ۱ به ۲ و ردیف ۲ به ۱ منتقل می‌گردد).
                  </div>
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setMoveItemDialog((prev: any) => ({ ...prev, isOpen: false }))}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleExecuteMoveDialog}
                className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-xs cursor-pointer active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>
                  {moveItemDialog.mode === 'move'
                    ? `انتقال به ردیف ${toPersianDigits(moveItemDialog.targetPosition)}`
                    : `تعویض با ردیف ${toPersianDigits(moveItemDialog.targetPosition)}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: REORDER ALL ITEMS MODAL ================= */}
      {isReorderModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-100 dark:border-slate-800 flex flex-col max-h-[85vh] space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-2xs">
                  <ArrowUpDown className="w-5 h-5 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-800 dark:text-slate-100">
                    مدیریت و ترتیب ردیف‌های کالاها
                  </h3>
                  <p className="text-xs text-slate-400">
                    جابجایی، تعویض ردیف‌ها و انتقال به موقعیت دلخواه در فاکتور
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsReorderModalOpen(false)}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Helper Banner */}
            <div className="bg-indigo-50/70 dark:bg-indigo-950/45 border border-indigo-100 dark:border-indigo-900/50 rounded-2xl p-3 flex items-center justify-between gap-2 text-xs">
              <span className="text-indigo-800 dark:text-indigo-300 font-bold leading-relaxed">
                می‌توانید با دکمه‌های بالا/پایین، درگ و رها کردن، یا انتخاب شماره ردیف جدید، جایگاه اقلام را تغییر دهید.
              </span>
              <button
                type="button"
                onClick={handleReverseItems}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-black text-[11px] border border-indigo-200/80 dark:border-indigo-800/70 shrink-0 cursor-pointer active:scale-95 transition-all shadow-2xs"
                title="معکوس کردن کامل ترتیب اقلام فاکتور"
              >
                معکوس کردن ترتیب
              </button>
            </div>

            {/* Items List */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {items.map((item: any, idx: any) => {
                const isDragging = draggedIndex === idx;
                const isOver = dragOverIndex === idx;
                return (
                  <div
                    key={item.id || idx}
                    draggable
                    onDragStart={() => handleDragStart(idx)}
                    onDragOver={(e) => handleDragOver(e, idx)}
                    onDrop={() => handleDrop(idx)}
                    onDragEnd={handleDragEnd}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-2xl border transition-all ${
                      isDragging
                        ? 'opacity-40 border-dashed border-2 border-indigo-400 bg-indigo-50 dark:bg-indigo-950/50'
                        : isOver
                        ? 'border-t-2 border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/35'
                        : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 border-slate-200 dark:border-slate-700/80'
                    }`}
                  >
                    {/* Drag Handle & Row Badge */}
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="text-slate-300 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
                        <GripVertical className="w-4 h-4" />
                      </span>

                      <span className="min-w-14 text-center px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-black text-xs border border-indigo-100 dark:border-indigo-900/50 font-mono">
                        ردیف {toPersianDigits(idx + 1)}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="font-black text-xs text-slate-800 dark:text-slate-100 truncate">
                          {item.productName}
                        </div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5">
                          <span>{toPersianDigits(item.quantity)} {item.unit}</span>
                          <span>•</span>
                          <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold" dir="ltr">{formatPrice(item.total)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Controls: Up/Down buttons + Jump Select */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Move Up */}
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveItemUp(idx)}
                        className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-600 dark:text-slate-300 hover:text-indigo-600 disabled:opacity-20 flex items-center justify-center transition-colors cursor-pointer"
                        title="انتقال به یک ردیف بالاتر"
                      >
                        <ChevronUp className="w-4 h-4" />
                      </button>

                      {/* Move Down */}
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => handleMoveItemDown(idx)}
                        className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-600 dark:text-slate-300 hover:text-indigo-600 disabled:opacity-20 flex items-center justify-center transition-colors cursor-pointer"
                        title="انتقال به یک ردیف پایین‌تر"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>

                      {/* Move to Position Dropdown */}
                      <div className="relative">
                        <select
                          value={idx + 1}
                          onChange={(e) => {
                            const targetPos = parseInt(e.target.value, 10);
                            handleMoveItemToPosition(idx, targetPos - 1);
                          }}
                          className="bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-lg px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700 outline-none cursor-pointer transition-colors"
                          title="انتقال مستقیم به شماره ردیف دلخواه (مثلاً ردیف ۱ به ۳)"
                        >
                          {items.map((_: any, pIdx: any) => (
                            <option key={pIdx + 1} value={pIdx + 1}>
                              به ردیف {toPersianDigits(pIdx + 1)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsReorderModalOpen(false)}
                className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-black text-xs shadow-xs cursor-pointer active:scale-95 transition-all flex items-center gap-1.5"
              >
                <Check className="w-4 h-4 text-emerald-400" />
                <span>تایید و بازگشت به فاکتور</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: OFFICIAL SELLER QUICK EDIT MODAL ================= */}
      {isOfficialSellerModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-2xs">
                  <Building2 className="w-5 h-5 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-800 dark:text-slate-100">
                    مشخصات فروشنده رسمی (فاکتور دارایی)
                  </h3>
                  <p className="text-xs text-slate-400">
                    این اطلاعات در بالای فاکتور رسمی ثبت، ذخیره و چاپ می‌شود.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOfficialSellerModalOpen(false)}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form Fields */}
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1">
                  ۱. نام فروشنده / نام شرکت و شخص حقوقی <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={officialSellerName}
                  onChange={(e) => setOfficialSellerName(e.target.value)}
                  placeholder="مثال: شرکت تجارت گستر ایرانیان"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1">
                    ۲. شماره اقتصادی (کد اقتصادی دارایی) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={officialEconomicCode}
                    onChange={(e) => setOfficialEconomicCode(e.target.value)}
                    placeholder="۱۲ رقم کد اقتصادی"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 text-left focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1">
                    ۳. شماره ثبت شرکت یا پروانه کسب <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={officialRegistrationNumber}
                    onChange={(e) => setOfficialRegistrationNumber(e.target.value)}
                    placeholder="شماره ثبت رسمی"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 text-left focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                    dir="ltr"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1">
                  ۴. شماره تلفن رسمی فروشنده <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={officialPhone}
                  onChange={(e) => setOfficialPhone(e.target.value)}
                  placeholder="تلفن ثابت یا همراه"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 text-left focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1">
                  ۵. نشانی و آدرس دقیق فروشنده رسمی <span className="text-rose-500">*</span>
                </label>
                <textarea
                  value={officialAddress}
                  onChange={(e) => setOfficialAddress(e.target.value)}
                  rows={2}
                  placeholder="نشانی کامل جهت درج در سربرگ بالای فاکتور رسمی..."
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none leading-relaxed"
                />
              </div>
            </div>

            {/* Actions */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => handleSaveOfficialSellerInfo(true)}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-xs cursor-pointer active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>ذخیره در این فاکتور و تنظیمات دائمی</span>
              </button>

              <button
                type="button"
                onClick={() => handleSaveOfficialSellerInfo(false)}
                className="py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs cursor-pointer active:scale-95 transition-all"
              >
                <span>فقط اعمال در این فاکتور</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: INVOICE / PROFORMA DATE PICKER (تغییر تاریخ فاکتور یا پیش‌فاکتور) */}
      <InvoiceDateModal
        isOpen={isDateModalOpen}
        currentDate={invoiceDate}
        invoiceNumber={invoiceNumber}
        isProforma={isProforma}
        onSave={(newDate) => {
          setInvoiceDate(newDate);
        }}
        onClose={() => setIsDateModalOpen(false)}
      />

      {/* MODAL: CHOOSE INVOICE VS PROFORMA ON FINAL SUBMISSION */}
      {saveTypePromptModal.isOpen && <SaveTypePromptModal ctx={ctx} />}

    </>
  );
}
