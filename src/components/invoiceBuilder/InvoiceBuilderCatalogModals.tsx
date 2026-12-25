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


export function renderInvoiceBuilderCatalogModals(ctx: any) {
  const {
    addCreatedProductToInvoice,
    canEditCatalogProducts,
    catCode,
    catName,
    catalogCategory,
    catalogOnlyInStock,
    categories,
    categoryCodeMap,
    checked,
    clean,
    currentUser,
    editProductForm,
    editingCatalogProduct,
    effectivePrice,
    filteredProducts,
    finalTotal,
    getEffectiveProductPrice,
    handleAddProduct,
    handleCatalogProductCategoryChange,
    handleCloseCatalogProductModal,
    handleOpenCreateCatalogProduct,
    handleOpenEditProduct,
    handleRegenerateCatalogCode,
    handleRenumberAllProductsByCategory,
    handleSaveProductEdit,
    handleToggleCatalogProduct,
    hasVariants,
    isCreatingCatalogProduct,
    isProductCatalogOpen,
    items,
    key,
    list,
    pricingTier,
    productCatalogSearch,
    products,
    setAddCreatedProductToInvoice,
    setCatalogCategory,
    setCatalogOnlyInStock,
    setEditProductForm,
    setIsCatalogCodeManual,
    setIsProductCatalogOpen,
    setProductCatalogSearch,
    setVariantPickerProduct,
    setViewingCatalogProduct,
    settings,
    textarea,
    variantPickerProduct,
    viewingCatalogProduct,
  } = ctx;

  return (
    <>
      {/* MODAL 1: PRODUCT CATALOG SELECTION (انتخاب کالا از انبار - بهینه برای موبایل و دسکتاپ) */}
      {isProductCatalogOpen && (
        <div
          id="product-catalog-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsProductCatalogOpen(false);
          }}
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
        >
          <div
            id="product-catalog-modal"
            className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl w-full sm:max-w-2xl lg:max-w-3xl xl:max-w-4xl shadow-2xl border-t sm:border border-slate-200 dark:border-slate-700/80 h-[92dvh] sm:h-auto sm:max-h-[88vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150"
          >
            {/* Mobile Sheet Handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 bg-white dark:bg-slate-900 shrink-0">
              <span className="w-10 h-1 rounded-full bg-slate-300/90" />
            </div>

            {/* Compact Minimal Header */}
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 sm:px-5 sm:py-3.5 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 sm:border-slate-200 shrink-0">
              <div className="flex items-baseline gap-2 min-w-0">
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-[15px] sm:text-base tracking-tight truncate">
                  <span className="sm:hidden">انتخاب کالا</span>
                  <span className="hidden sm:inline">انتخاب کالا از انبار</span>
                </h3>
                <span className="text-xs text-slate-400 sm:text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
                  <span className="sm:hidden">{toPersianDigits(filteredProducts.length)}</span>
                  <span className="hidden sm:inline">
                    {toPersianDigits(filteredProducts.length)} از {toPersianDigits(products.length)}
                  </span>
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {canEditCatalogProducts && products.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRenumberAllProductsByCategory}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="شماره‌گذاری خودکار همه کالاها بر اساس کد دسته‌بندی (مثلاً ۰۱-۰۱، ۰۲-۰۱)"
                  >
                    <Hash className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span>کدگذاری دسته‌ای</span>
                  </button>
                )}

                {canEditCatalogProducts && (
                  <button
                    type="button"
                    id="catalog-new-product-btn"
                    onClick={() => handleOpenCreateCatalogProduct('')}
                    className="h-9 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-xl sm:rounded-lg text-xs font-bold bg-slate-900 dark:bg-slate-800 hover:bg-emerald-600 active:bg-emerald-600 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="تعریف کالای جدید در انبار"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                    <span className="sm:hidden">جدید</span>
                    <span className="hidden sm:inline">کالای جدید</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsProductCatalogOpen(false)}
                  className="w-9 h-9 sm:w-8 sm:h-8 rounded-xl sm:rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                  title="بستن پنجره"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Clean Search & Category Strip */}
            <div className="px-4 py-2.5 sm:px-5 sm:py-3 bg-white dark:bg-slate-900 sm:bg-slate-50/70 border-b border-slate-200/80 dark:border-slate-700/80 space-y-2 shrink-0">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={productCatalogSearch}
                    onChange={(e) => setProductCatalogSearch(e.target.value)}
                    placeholder="جستجوی نام یا کد کالا..."
                    className="w-full h-10 sm:h-9 bg-slate-50 dark:bg-slate-800/70 sm:bg-white border border-slate-200 dark:border-slate-700/80 rounded-xl sm:rounded-lg pr-9 pl-8 text-sm sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 focus:outline-none transition-all"
                  />
                  {productCatalogSearch && (
                    <button
                      type="button"
                      onClick={() => setProductCatalogSearch('')}
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      title="پاک کردن جستجو"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setCatalogOnlyInStock(!catalogOnlyInStock)}
                  className={`h-10 sm:h-9 inline-flex items-center gap-1.5 px-3 rounded-xl sm:rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    catalogOnlyInStock
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-800 dark:text-emerald-300'
                      : 'bg-slate-50 dark:bg-slate-800/70 sm:bg-white border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300'
                  }`}
                >
                  <Check className={`w-3.5 h-3.5 shrink-0 ${catalogOnlyInStock ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-300'}`} />
                  <span>فقط موجود</span>
                </button>
              </div>

              {/* Clean Category Filter Strip with Category Codes */}
              {categories.length > 0 && (
                <div className="flex items-center gap-1.5 sm:gap-1 overflow-x-auto pb-0.5 text-xs no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setCatalogCategory('all')}
                    className={`h-8 sm:h-auto px-3 sm:px-2.5 py-1 rounded-lg sm:rounded-md font-semibold whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0 ${
                      catalogCategory === 'all'
                        ? 'bg-slate-900 dark:bg-slate-800 text-white'
                        : 'bg-slate-100/80 dark:bg-slate-800/80 sm:bg-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span>همه</span>
                    <span
                      className={`hidden sm:inline text-[11px] font-mono tabular-nums ${
                        catalogCategory === 'all' ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {toPersianDigits(products.length)}
                    </span>
                  </button>

                  {categories.map((cat: any) => {
                    const catKeyNorm = categoryKey(cat);
                    const count = products.filter((p: any) => categoryKey(p.category || 'عمومی') === catKeyNorm).length;
                    const catCode = categoryCodeMap[normalizeCategoryCodeKey(cat)] || '01';
                    const isActive = categoryKey(catalogCategory) === catKeyNorm;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCatalogCategory(cat)}
                        className={`h-8 sm:h-auto px-3 sm:px-2.5 py-1 rounded-lg sm:rounded-md font-semibold whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0 ${
                          isActive
                            ? 'bg-slate-900 dark:bg-slate-800 text-white'
                            : 'bg-slate-100/80 dark:bg-slate-800/80 sm:bg-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <span
                          dir="ltr"
                          className={`text-[11px] font-mono tabular-nums ${
                            isActive ? 'text-emerald-300' : 'text-slate-400'
                          }`}
                        >
                          {toPersianDigits(catCode)}
                        </span>
                        <span>{cat}</span>
                        <span
                          className={`hidden sm:inline text-[11px] font-mono tabular-nums ${
                            isActive ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          ({toPersianDigits(count)})
                        </span>
                      </button>
                    );
                  })}

                  {/* Mobile-only clean renumber action tucked at end of strip */}
                  {canEditCatalogProducts && products.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRenumberAllProductsByCategory}
                      className="sm:hidden h-8 px-2.5 rounded-lg font-semibold text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 whitespace-nowrap inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Hash className="w-3 h-3" />
                      <span>کدگذاری دسته‌ای</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Minimal Single-Elevation Product List */}
            <div className="flex-1 overflow-y-auto overscroll-contain bg-white dark:bg-slate-900">
              {filteredProducts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-14 px-5 text-center">
                  <Package className="w-8 h-8 text-slate-300 stroke-[1.5] mb-3" />
                  <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-1">کالایی پیدا نشد</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mb-4 leading-relaxed">
                    جستجو یا دسته را تغییر دهید یا همین حالا کالای جدید ثبت کنید.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {canEditCatalogProducts && (
                      <button
                        type="button"
                        onClick={() => handleOpenCreateCatalogProduct(productCatalogSearch)}
                        className="h-10 sm:h-9 inline-flex items-center gap-1.5 px-4 rounded-xl sm:rounded-lg text-xs font-bold bg-slate-900 dark:bg-slate-800 hover:bg-emerald-600 text-white transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>
                          {productCatalogSearch.trim()
                            ? `تعریف «${productCatalogSearch.trim()}»`
                            : 'تعریف کالای جدید'}
                        </span>
                      </button>
                    )}
                    {(productCatalogSearch || catalogCategory !== 'all' || catalogOnlyInStock) && (
                      <button
                        type="button"
                        onClick={() => {
                          setProductCatalogSearch('');
                          setCatalogCategory('all');
                          setCatalogOnlyInStock(false);
                        }}
                        className="h-10 sm:h-9 px-4 rounded-xl sm:rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        حذف فیلترها
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredProducts.map((p: any) => {
                    const invoiceItemsForProduct = items.filter((it: any) => it.productId === p.id);
                    const totalQtyInInvoice = invoiceItemsForProduct.reduce((sum: any, it: any) => sum + it.quantity, 0);
                    const inInvoice = totalQtyInInvoice > 0;
                    const hasVariants = Boolean(p.hasVariants && p.variants && p.variants.length > 0);
                    const catName = p.category?.trim() || 'عمومی';
                    const catCode = categoryCodeMap[normalizeCategoryCodeKey(catName)] || '01';
                    const effectivePrice = getEffectiveProductPrice(p, undefined, pricingTier);
                    const effectiveStock = getProductEffectiveStock(p);
                    const isOutOfStock = effectiveStock <= 0;
                    const isLowStock = !isOutOfStock && effectiveStock <= (p.minStockAlert || 0);
                    const displayCode = toPersianDigits(p.code || `${catCode}-00`);

                    return (
                      <div
                        key={p.id}
                        id={`catalog-product-${p.id}`}
                        className={`px-4 sm:px-5 py-3 flex items-center justify-between gap-3 sm:gap-4 transition-colors select-none ${
                          inInvoice
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/35 border-r-2 border-r-emerald-600'
                            : 'bg-white dark:bg-slate-900 active:bg-slate-50 sm:hover:bg-slate-50/80 border-r-2 border-r-transparent'
                        }`}
                      >
                        {/* Clickable Row Main Content */}
                        <div
                          onClick={() => handleToggleCatalogProduct(p)}
                          className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer group"
                          title={inInvoice && !hasVariants ? 'کلیک مجدد برای حذف از لیست فاکتور' : 'کلیک برای افزودن به فاکتور'}
                        >
                          {/* Desktop-only Product Code Column (on mobile code sits inline to save width) */}
                          <span
                            dir="ltr"
                            className={`hidden sm:inline-block font-mono tabular-nums text-xs font-bold w-16 shrink-0 text-right transition-colors ${
                              inInvoice ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-400 group-hover:text-slate-600'
                            }`}
                          >
                            {displayCode}
                          </span>

                          {/* Readable Name + Single Calm Metadata Line */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span className="font-bold text-slate-900 dark:text-slate-100 text-[14px] sm:text-sm leading-snug group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors line-clamp-2 sm:line-clamp-none sm:truncate">
                                {p.name}
                              </span>
                              {hasVariants && (
                                <span className="hidden sm:inline text-[11px] text-purple-700 dark:text-purple-300 font-semibold shrink-0">
                                  ({toPersianDigits(p.variants!.length)} تنوع)
                                </span>
                              )}
                            </div>

                            {/* Mobile Single-Line Metadata: Price · Stock · Code */}
                            <div className="sm:hidden flex items-center gap-1.5 mt-1 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                                {formatPrice(effectivePrice)}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span
                                className={`font-mono tabular-nums ${
                                  isOutOfStock
                                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                    : isLowStock
                                    ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {isOutOfStock ? 'ناموجود' : `موجودی ${toPersianDigits(effectiveStock)}`}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span dir="ltr" className="font-mono tabular-nums text-[11px] text-slate-400">
                                {displayCode}
                              </span>
                            </div>

                            {/* Desktop Metadata: Category · Stock · Price */}
                            <div className="hidden sm:flex items-center flex-wrap gap-x-1.5 gap-y-0.5 mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              <span className="truncate max-w-[160px]">
                                <span dir="ltr" className="font-mono tabular-nums text-slate-400">
                                  {toPersianDigits(catCode)}
                                </span>{' '}
                                {catName}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span
                                className={`font-mono tabular-nums ${
                                  isOutOfStock
                                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                    : isLowStock
                                    ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                    : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {isOutOfStock
                                  ? 'ناموجود'
                                  : `موجودی: ${toPersianDigits(effectiveStock)} ${p.unit || 'عدد'}`}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-100">
                                {formatPrice(effectivePrice, '')} {settings.currency}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Minimal Row Controls (Mobile: quiet Info + 1 touch CTA; Desktop: Details, Edit, CTA) */}
                        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewingCatalogProduct(p);
                            }}
                            className="w-9 h-9 sm:w-8 sm:h-8 rounded-xl sm:rounded-lg text-slate-300 sm:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                            title="جزئیات و ویرایش کالا"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {canEditCatalogProducts && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenEditProduct(p);
                              }}
                              className="hidden sm:flex w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 items-center justify-center transition-colors cursor-pointer shrink-0"
                              title="ویرایش مشخصات کالا"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {hasVariants ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setVariantPickerProduct(p);
                              }}
                              className={`h-10 sm:h-8 inline-flex items-center justify-center gap-1 px-3 sm:px-2.5 rounded-xl sm:rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                totalQtyInInvoice > 0
                                  ? 'bg-purple-600 text-white border-purple-600 hover:bg-purple-700'
                                  : 'bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/70 hover:bg-purple-50 dark:hover:bg-purple-950/60'
                              }`}
                              title="انتخاب تنوع"
                            >
                              <Layers className="w-3.5 h-3.5 shrink-0" />
                              <span>تنوع</span>
                              {totalQtyInInvoice > 0 && (
                                <span className="font-mono tabular-nums">
                                  ({toPersianDigits(totalQtyInInvoice)})
                                </span>
                              )}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleCatalogProduct(p);
                              }}
                              className={`w-10 h-10 sm:w-auto sm:h-8 inline-flex items-center justify-center gap-1 sm:px-3 rounded-xl sm:rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                inInvoice
                                  ? 'bg-emerald-600 hover:bg-rose-600 active:bg-rose-600 text-white'
                                  : 'bg-slate-900 dark:bg-slate-800 hover:bg-emerald-600 active:bg-emerald-600 text-white'
                              }`}
                              title={inInvoice ? 'کلیک مجدد برای حذف از لیست' : 'افزودن به فاکتور'}
                              aria-label={inInvoice ? `حذف ${p.name} از لیست` : `افزودن ${p.name}`}
                            >
                              {inInvoice ? (
                                <>
                                  <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 stroke-[2.5] shrink-0" />
                                  <span className="hidden sm:inline">افزوده شد</span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5 stroke-[2.5] shrink-0" />
                                  <span className="hidden sm:inline">افزودن</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Single-Row Thumb-Zone Bottom Bar on Mobile / Clean Summary Bar on Desktop */}
            <div className="px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3 bg-white dark:bg-slate-900 sm:bg-slate-50/70 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-3 shrink-0">
              {/* Mobile Stacked Compact Summary */}
              <div className="sm:hidden min-w-0">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                  {toPersianDigits(items.length)} ردیف · {toPersianDigits(items.reduce((s: any, it: any) => s + it.quantity, 0))} قلم
                </div>
                <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                  {formatPrice(finalTotal, '')} <span className="text-[11px] font-sans font-medium text-slate-500 dark:text-slate-400">{settings.currency}</span>
                </div>
              </div>

              {/* Desktop Inline Summary */}
              <div className="hidden sm:flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-semibold">
                  انتخاب‌شده:{' '}
                  <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                    {toPersianDigits(items.length)} ردیف
                  </strong>{' '}
                  <span className="text-slate-400 font-mono tabular-nums">
                    ({toPersianDigits(items.reduce((s: any, it: any) => s + it.quantity, 0))} قلم)
                  </span>
                </span>
                <span className="text-slate-300">·</span>
                <span className="font-semibold">
                  جمع:{' '}
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatPrice(finalTotal, '')}
                  </strong>{' '}
                  <span className="text-slate-500 dark:text-slate-400">{settings.currency}</span>
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsProductCatalogOpen(false)}
                  className="hidden sm:inline-flex px-4 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer whitespace-nowrap"
                >
                  بستن
                </button>
                <button
                  type="button"
                  onClick={() => setIsProductCatalogOpen(false)}
                  className="h-11 sm:h-auto inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold text-xs sm:text-xs px-5 sm:px-4 py-2 rounded-xl sm:rounded-lg transition-all cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4 stroke-[2.5] shrink-0" />
                  <span className="sm:hidden">
                    {items.length > 0 ? `تایید (${toPersianDigits(items.length)})` : 'تایید'}
                  </span>
                  <span className="hidden sm:inline">تایید و بازگشت به فاکتور</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRODUCT DETAILS (پنجره جداگانه جزئیات کامل کالا) */}
      {viewingCatalogProduct && (
        <div
          id="product-details-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingCatalogProduct(null);
          }}
          className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-150"
        >
          <div
            id="product-details-modal"
            className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-lg shadow-2xl border border-slate-200/80 dark:border-slate-700/80 max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-3.5 py-3 sm:px-5 sm:py-3.5 bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-700/80 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 flex items-center justify-center shadow-2xs shrink-0">
                  <Eye className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-slate-900 dark:text-slate-100 text-sm sm:text-base leading-tight truncate">
                    جزئیات و مشخصات کالا
                  </h3>
                  <span className="text-[11px] text-slate-400 font-medium truncate block">
                    اطلاعات انبار و قیمت‌گذاری
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingCatalogProduct(null)}
                className="w-8 h-8 rounded-full bg-slate-200/70 dark:bg-slate-700/70 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                title="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3 sm:space-y-4">
              {/* Product Title Card */}
              <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3">
                <div className="space-y-1 flex-1 min-w-0">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    نام محصول
                  </span>
                  <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 leading-snug break-words">
                    {viewingCatalogProduct.name}
                  </h4>
                </div>
                <div className="shrink-0 flex items-center sm:flex-col sm:items-end gap-1.5 flex-wrap">
                  {viewingCatalogProduct.category && (
                    <span className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-bold shadow-2xs">
                      {viewingCatalogProduct.category}
                    </span>
                  )}
                  {viewingCatalogProduct.stock <= 0 ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 px-2 py-0.5 rounded-lg">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      ناموجود
                    </span>
                  ) : viewingCatalogProduct.stock <= (viewingCatalogProduct.minStockAlert || 5) ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 px-2 py-0.5 rounded-lg">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      موجودی رو به اتمام
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 px-2 py-0.5 rounded-lg">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      موجود در انبار
                    </span>
                  )}
                </div>
              </div>

              {/* Specs Grid */}
              <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                {/* Sell Price */}
                <div className="p-3 rounded-2xl bg-emerald-50/50 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-800/60 space-y-1">
                  <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    قیمت فروش:
                  </span>
                  <div className="text-xs sm:text-base font-black text-emerald-700 dark:text-emerald-300 font-mono">
                    {formatPrice(viewingCatalogProduct.sellPrice, '')} <span className="text-[11px] font-bold text-emerald-800/80">{settings.currency}</span>
                  </div>
                </div>

                {/* Wholesale Price */}
                <div className="p-3 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/70 space-y-1">
                  <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                    <Tag className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    قیمت فروش همکار/عمده:
                  </span>
                  <div className="text-xs sm:text-base font-black text-indigo-900 dark:text-indigo-200 font-mono">
                    {viewingCatalogProduct.wholesalePrice ? (
                      <>
                        {formatPrice(viewingCatalogProduct.wholesalePrice, '')}{' '}
                        <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">{settings.currency}</span>
                      </>
                    ) : (
                      <span className="text-xs font-normal text-slate-400">تعریف نشده</span>
                    )}
                  </div>
                </div>

                {/* Buy Price */}
                {canUserViewBuyPrices(currentUser) && (
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1">
                        <Banknote className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        قیمت خرید:
                      </span>
                      {viewingCatalogProduct.buyPrice > 0 && viewingCatalogProduct.sellPrice > 0 && (
                        <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 px-1.5 py-0.2 rounded font-mono">
                          سود: {toPersianDigits(Math.round(((viewingCatalogProduct.sellPrice - viewingCatalogProduct.buyPrice) / viewingCatalogProduct.buyPrice) * 100))}٪
                        </span>
                      )}
                    </span>
                    <div className="text-xs sm:text-base font-black text-slate-800 dark:text-slate-100 font-mono">
                      {viewingCatalogProduct.buyPrice ? formatPrice(viewingCatalogProduct.buyPrice, '') : '۰'} <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{settings.currency}</span>
                    </div>
                  </div>
                )}

                {/* Stock */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <Boxes className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    موجودی فعلی انبار:
                  </span>
                  <div className="text-xs sm:text-base font-black text-slate-900 dark:text-slate-100 font-mono">
                    {toPersianDigits(viewingCatalogProduct.stock)} <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{viewingCatalogProduct.unit || 'عدد'}</span>
                  </div>
                </div>

                {/* Min Stock Alert */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    حداقل هشدار موجودی:
                  </span>
                  <div className="text-xs sm:text-base font-black text-slate-800 dark:text-slate-100 font-mono">
                    {toPersianDigits(viewingCatalogProduct.minStockAlert || 0)} <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{viewingCatalogProduct.unit || 'عدد'}</span>
                  </div>
                </div>

                {/* Code */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <Hash className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    کد کالا:
                  </span>
                  <div className="text-xs sm:text-sm font-black font-mono text-slate-800 dark:text-slate-100 truncate">
                    {toPersianDigits(viewingCatalogProduct.code)}
                  </div>
                </div>

                {/* Unit */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <Boxes className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    واحد سنجش:
                  </span>
                  <div className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100 truncate">
                    {viewingCatalogProduct.unit || 'عدد'}
                  </div>
                </div>
              </div>

              {/* Description if available */}
              {viewingCatalogProduct.description && (
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">توضیحات و مشخصات تکمیلی:</span>
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                    {viewingCatalogProduct.description}
                  </p>
                </div>
              )}

              {/* Variants List if available */}
              {viewingCatalogProduct.hasVariants && viewingCatalogProduct.variants && viewingCatalogProduct.variants.length > 0 && (
                <div className="p-3 sm:p-3.5 rounded-2xl bg-purple-50/50 dark:bg-purple-950/35 border border-purple-200/80 dark:border-purple-800/70 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-purple-900 dark:text-purple-200">
                    <span className="flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                      تنوع‌های رنگ و مدل تعریف‌شده ({toPersianDigits(viewingCatalogProduct.variants.length)} مورد):
                    </span>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {viewingCatalogProduct.variants.map((v: any) => (
                      <div
                        key={v.id}
                        className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-purple-100 dark:border-purple-900/50 flex items-center justify-between text-xs gap-2"
                      >
                        <span className="font-bold text-slate-800 dark:text-slate-100 truncate">{v.name}</span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            موجودی: <strong className="text-slate-800 dark:text-slate-100 font-mono">{toPersianDigits(v.stock)}</strong>
                          </span>
                          <span className="text-[11px] font-black text-emerald-700 dark:text-emerald-300 font-mono">
                            {formatPrice(getEffectiveProductPrice(viewingCatalogProduct, v, pricingTier), '')} {settings.currency}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Purchase Price History inside Catalog Details Modal */}
              {canUserViewBuyPrices(currentUser) && viewingCatalogProduct.priceHistory && viewingCatalogProduct.priceHistory.length > 0 && (
                <div className="p-3 sm:p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
                    <span className="flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      تاریخچه تغییرات قیمت خرید ({toPersianDigits(viewingCatalogProduct.priceHistory.length)} مورد):
                    </span>
                  </div>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {[...viewingCatalogProduct.priceHistory].reverse().map((ph, idx) => (
                      <div key={ph.id || idx} className="bg-white dark:bg-slate-900 p-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                            {toPersianDigits(ph.date)}
                          </span>
                          <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                            {ph.supplierName ? `تامین: ${ph.supplierName}` : ph.note || 'ثبت قیمت خرید'}
                          </span>
                        </div>
                        <span className="font-mono font-black text-slate-900 dark:text-slate-100 text-xs">
                          {formatPrice(ph.buyPrice, '')} {settings.currency}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 bg-slate-50/80 dark:bg-slate-800/70 border-t border-slate-200/80 dark:border-slate-700/80 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
              {canEditCatalogProducts ? (
                <button
                  type="button"
                  onClick={() => {
                    const p = viewingCatalogProduct;
                    setViewingCatalogProduct(null);
                    handleOpenEditProduct(p);
                  }}
                  className="flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 transition-all cursor-pointer shadow-2xs active:scale-[0.98]"
                >
                  <Pencil className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>ویرایش این کالا</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewingCatalogProduct(null)}
                  className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer text-center"
                >
                  بستن
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (viewingCatalogProduct.hasVariants && viewingCatalogProduct.variants && viewingCatalogProduct.variants.length > 0) {
                      setVariantPickerProduct(viewingCatalogProduct);
                    } else {
                      handleAddProduct(viewingCatalogProduct);
                    }
                    setViewingCatalogProduct(null);
                  }}
                  className="flex-2 sm:flex-none flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-4 py-2.5 sm:py-2 rounded-xl transition-all shadow-xs cursor-pointer active:scale-[0.98]"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>افزودن به فاکتور</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRODUCT QUICK CREATE / EDIT (تعریف یا ویرایش سریع کالا در پنجره انتخاب کالا) */}
      {(editingCatalogProduct || isCreatingCatalogProduct) && (
        <div
          id="product-edit-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseCatalogProductModal();
          }}
          className="fixed inset-0 z-70 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-150"
        >
          <div
            id="product-edit-modal"
            className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg shadow-2xl border border-slate-200 dark:border-slate-700/80 max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3.5 sm:px-5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700/80 shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm sm:text-base leading-tight truncate">
                  {isCreatingCatalogProduct ? 'تعریف کالای جدید در انبار' : 'ویرایش مشخصات کالا'}
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate block mt-0.5">
                  {isCreatingCatalogProduct
                    ? 'کد کالا به صورت خودکار بر اساس کد دسته‌بندی تولید می‌شود'
                    : 'بروزرسانی مستقیم نام، کد، قیمت و موجودی انبار'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCloseCatalogProductModal}
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                title="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveProductEdit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
                {/* Product Name (الزامی) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    نام کالا *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={editProductForm.name}
                    onChange={(e) => setEditProductForm({ ...editProductForm, name: e.target.value })}
                    placeholder="نام کامل کالا..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all"
                  />
                </div>

                {/* Category + Auto-Assigned Category-Based Code */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  {/* Category */}
                  <div className="sm:col-span-7">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        دسته‌بندی
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        کد دسته: {toPersianDigits(getCategoryCode(editProductForm.category || 'عمومی', categories, products))}
                      </span>
                    </div>
                    <input
                      type="text"
                      list="catalog-categories-datalist"
                      value={editProductForm.category}
                      onChange={(e) => handleCatalogProductCategoryChange(e.target.value)}
                      placeholder="انتخاب یا تایپ دسته جدید..."
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all"
                    />
                    <datalist id="catalog-categories-datalist">
                      {categories.map((cat: any) => (
                        <option key={cat} value={cat} />
                      ))}
                    </datalist>
                  </div>

                  {/* Category-Based Product Code */}
                  <div className="sm:col-span-5">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        کد کالا
                      </label>
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        بر اساس دسته
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        dir="ltr"
                        value={editProductForm.code}
                        onChange={(e) => {
                          setIsCatalogCodeManual(true);
                          setEditProductForm({ ...editProductForm, code: e.target.value });
                        }}
                        placeholder="01-01"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 pl-8 text-xs sm:text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all text-left"
                      />
                      <button
                        type="button"
                        onClick={handleRegenerateCatalogCode}
                        className="absolute left-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                        title="تولید مجدد کد کالا بر اساس دسته‌بندی"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Quick Category Picker Strip */}
                {categories.length > 0 && (
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
                    {categories.slice(0, 12).map((cat: any) => {
                      const catCode = categoryCodeMap[normalizeCategoryCodeKey(cat)] || '01';
                      const isPicked = categoryKey(editProductForm.category || 'عمومی') === categoryKey(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => handleCatalogProductCategoryChange(cat)}
                          className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer inline-flex items-center gap-1 ${
                            isPicked
                              ? 'bg-slate-900 dark:bg-slate-800 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <span dir="ltr" className={`font-mono tabular-nums ${isPicked ? 'text-emerald-300' : 'text-slate-400'}`}>
                            {toPersianDigits(catCode)}
                          </span>
                          <span>{cat}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Unit + Stock Row */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      واحد
                    </label>
                    <select
                      value={editProductForm.unit}
                      onChange={(e) => setEditProductForm({ ...editProductForm, unit: e.target.value })}
                      className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 text-xs font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all cursor-pointer"
                    >
                      <option value="عدد">عدد</option>
                      <option value="دستگاه">دستگاه</option>
                      <option value="بسته">بسته</option>
                      <option value="کیلوگرم">کیلوگرم</option>
                      <option value="متر">متر</option>
                      <option value="کارتن">کارتن</option>
                      <option value="جفت">جفت</option>
                      <option value="لیتر">لیتر</option>
                      <option value="قوطی">قوطی</option>
                      <option value="شاخه">شاخه</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      موجودی ({editProductForm.unit})
                    </label>
                    <NumericInput
                      min={0}
                      value={editProductForm.stock}
                      onChange={(num) => setEditProductForm({ ...editProductForm, stock: num })}
                      className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all text-center"
                      textAlign="center"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      حداقل هشدار
                    </label>
                    <NumericInput
                      min={0}
                      value={editProductForm.minStockAlert}
                      onChange={(num) => setEditProductForm({ ...editProductForm, minStockAlert: num })}
                      className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all text-center"
                      textAlign="center"
                    />
                  </div>
                </div>

                {/* Pricing Section */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                    قیمت‌گذاری ({settings.currency})
                  </span>
                  <div className={`grid grid-cols-1 ${canUserViewBuyPrices(currentUser) ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2.5`}>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        قیمت فروش عادی *
                      </label>
                      <NumericInput
                        min={0}
                        value={editProductForm.sellPrice}
                        onChange={(num) => setEditProductForm({ ...editProductForm, sellPrice: num })}
                        className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 text-xs font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-300 outline-none focus:ring-2 focus:ring-emerald-500/15 focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        قیمت همکار / عمده
                      </label>
                      <NumericInput
                        min={0}
                        value={editProductForm.wholesalePrice}
                        onChange={(num) => setEditProductForm({ ...editProductForm, wholesalePrice: num })}
                        placeholder="اختیاری..."
                        className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 text-xs font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-300 outline-none focus:ring-2 focus:ring-indigo-500/15 focus:border-indigo-500"
                      />
                    </div>
                    {canUserViewBuyPrices(currentUser) && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          قیمت خرید
                        </label>
                        <NumericInput
                          min={0}
                          value={editProductForm.buyPrice}
                          onChange={(num) => setEditProductForm({ ...editProductForm, buyPrice: num })}
                          className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 text-xs font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-emerald-500/15 focus:border-emerald-600"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    توضیحات (اختیاری)
                  </label>
                  <textarea
                    rows={2}
                    value={editProductForm.description}
                    onChange={(e) => setEditProductForm({ ...editProductForm, description: e.target.value })}
                    placeholder="مشخصات فنی، محل قفسه یا یادداشت..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all resize-none"
                  />
                </div>

                {/* Auto-add toggle for new product */}
                {isCreatingCatalogProduct && (
                  <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={addCreatedProductToInvoice}
                      onChange={(e) => setAddCreatedProductToInvoice(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      بلافاصله پس از ثبت در انبار، به فاکتور اضافه شود
                    </span>
                  </label>
                )}
              </div>

              {/* Footer */}
              <div className="px-4 py-3 sm:px-5 bg-slate-50/80 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCloseCatalogProductModal}
                  className="flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer text-center"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="flex-2 sm:flex-none inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-5 py-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4 stroke-[2.5] shrink-0" />
                  <span>
                    {isCreatingCatalogProduct
                      ? addCreatedProductToInvoice
                        ? 'ثبت کالا و افزودن به فاکتور'
                        : 'ثبت کالای جدید در انبار'
                      : 'ذخیره تغییرات کالا'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VARIANT SELECTION MODAL (انتخاب تنوع و رنگ کالا) */}
      {variantPickerProduct && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-4 sm:p-5 shadow-2xl space-y-3.5 sm:space-y-4 max-h-[88vh] sm:max-h-[85vh] flex flex-col animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-purple-100 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-slate-900 dark:text-slate-100 text-sm sm:text-base leading-tight truncate">
                    {variantPickerProduct.name}
                  </h3>
                  <span className="text-[11px] text-purple-700 dark:text-purple-300 font-medium truncate block">
                    انتخاب رنگ و مدل جهت درج در فاکتور
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVariantPickerProduct(null)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-500 dark:text-slate-400">
              این کالا دارای تنوع‌های مختلف است. رنگ یا مدل مورد نظرتان را برای افزودن به فاکتور انتخاب نمایید:
            </div>

            {/* List of variants */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
              {(variantPickerProduct.variants || []).map((v: any) => {
                const inInvoice = items.find(
                  (it: any) => it.productId === variantPickerProduct.id && it.variantId === v.id
                );
                const isOutOfStock = v.stock <= 0;
                const price = getEffectiveProductPrice(variantPickerProduct, v, pricingTier);

                return (
                  <div
                    key={v.id}
                    onClick={() => handleAddProduct(variantPickerProduct, v)}
                    className={`p-3 sm:p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                      inInvoice
                        ? 'border-purple-500 bg-purple-50/50 dark:bg-purple-950/35 shadow-xs'
                        : 'border-slate-200 dark:border-slate-700/80 hover:border-purple-300 dark:hover:border-purple-700 hover:bg-purple-50/20 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                          {v.name}
                        </span>
                        {v.code && (
                          <span className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded-md font-mono">
                            {v.code}
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                        <span>
                          موجودی:{' '}
                          <strong className={isOutOfStock ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-800 dark:text-slate-100 font-mono'}>
                            {toPersianDigits(v.stock)} {variantPickerProduct.unit}
                          </strong>
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="font-extrabold text-emerald-700 dark:text-emerald-300 font-mono">
                          {formatPrice(price, '')} {settings.currency}
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {inInvoice ? (
                        <div className="flex items-center gap-1 bg-purple-600 text-white text-xs font-black px-2.5 py-1 rounded-xl shadow-xs">
                          <Check className="w-3.5 h-3.5" />
                          <span>{toPersianDigits(inInvoice.quantity)}</span>
                        </div>
                      ) : (
                        <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 flex items-center justify-center hover:bg-purple-600 hover:text-white transition-colors">
                          <Plus className="w-4 h-4 stroke-[2.5]" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                موجودی کل کالا: <strong className="text-slate-800 dark:text-slate-100 font-mono">{toPersianDigits(getProductEffectiveStock(variantPickerProduct))} {variantPickerProduct.unit}</strong>
              </span>
              <button
                type="button"
                onClick={() => setVariantPickerProduct(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition-colors cursor-pointer"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}

    </>
  );
}
