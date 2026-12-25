import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Product, ProductVariant, StockMovement, StoreSettings, AppUser, Invoice, ExitSlipData, InboundReceipt, InboundReceiptItem, InboundReceiptVerificationUpdates, PurchaseInvoice, DirectTransfer, Customer } from '../../types';
import { toPersianDigits, toEnglishDigits, getCurrentJalaliDate, getCurrentJalaliTime, formatPrice, formatNumber, formatThousands } from '../../utils/jalali';
import { StorageService, canUserViewBuyPrices, normalizeCategoryName, categoryKey } from '../../utils/storage';
import { isReadOnlyUser, isWarehouseUser, canUserOperateWarehouseVouchers } from '../../utils/permissions';
import { exportProductsToExcel, exportExitSlipsListToExcel } from '../../utils/excelHelper';
import { ExcelImportModal } from '../ExcelImportModal';
import { ExitSlipModal } from '../ExitSlipModal';
import { ExitSlipDeliveryModal, ExitSlipDeliverySavePayload } from '../ExitSlipDeliveryModal';
import { ExitSlipDetailsModal } from '../ExitSlipDetailsModal';
import { CustomerExportModal } from '../CustomerExportModal';
import { InboundReceiptsList } from '../InboundReceiptsList';
import { DirectTransfersList } from '../DirectTransfersList';
import { CategoryManagerModal } from '../CategoryManagerModal';
import { ProductDetailsModal } from '../ProductDetailsModal';
import { ProductModal } from '../ProductModal';
import { WarehouseStatsModal } from '../WarehouseStatsModal';
import { SmartPagination, paginateArray } from '../SmartPagination';
import { autoSendExitSlipReportToTelegram } from '../../utils/telegramService';
import { hasPhysicalGoods } from '../../utils/serviceHelper';
import { getExitSlipItemProgress } from '../../utils/exitSlipHelper';
import { confirmAction } from '../../utils/confirmDialog';
import { compareExitSlipItemsDesc, compareStockMovementsDesc } from '../../utils/voucherSort';
import { ErrorBoundary } from '../ErrorBoundary';
import { NumericInput } from '../NumericInput';
import { 
  Plus, 
  Search, 
  AlertTriangle, 
  ArrowDownRight, 
  ArrowUpLeft, 
  ArrowLeftRight,
  Edit3, 
  Trash2, 
  History, 
  PackageCheck, 
  Boxes,
  Filter,
  CheckCircle2,
  X,
  Printer,
  FileText,
  Clock,
  Truck,
  AlertCircle,
  Eye,
  Check,
  Layers,
  FileSpreadsheet,
  Download,
  Upload,
  Sparkles,
  SlidersHorizontal,
  Barcode,
  RefreshCw,
  Hash,
  FolderTree,
  Tag,
  BarChart3,
  ChevronDown,
  ArrowUpDown
} from 'lucide-react';
import {
  generateNextProductCode,
  generateProductBarcode,
  generateVariantCode,
  generateVariantBarcode,
} from '../../utils/codeGenerator';

export function renderInventoryItemsTab(ctx: any) {
  const {
    activeSubTab,
    canMutateInventory,
    categories,
    categoryCountsMap,
    filteredProducts,
    handleSetProductTableView,
    isMobileFilterDropdownOpen,
    isWarehouse,
    itemsPage,
    itemsPageSize,
    lowStockCount,
    mobileFilterDropdownRef,
    out,
    outOfStockCount,
    productSort,
    productTableView,
    products,
    searchQuery,
    selectedCategory,
    setDetailProduct,
    setIsCategoryModalOpen,
    setIsMobileFilterDropdownOpen,
    setItemsPage,
    setItemsPageSize,
    setProductSort,
    setSearchQuery,
    setSelectedCategory,
    setStockStatusFilter,
    stockStatusFilter,
  } = ctx;

  return (
    <>
      {!isWarehouse && activeSubTab === 'items' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs overflow-hidden">
          {/* Filters Bar */}
          <div className="p-2.5 sm:p-3.5 border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60 flex flex-col md:flex-row gap-2 sm:gap-2.5 md:gap-3 items-stretch md:items-center justify-between">
            {/* Search */}
            <div className="flex items-center gap-2 flex-1 max-w-sm">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  id="inventory-search-input"
                  placeholder="جستجو در کالاها (نام یا کد)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 rounded-xl pr-9 pl-8 py-1.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all shadow-2xs"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs p-0.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="پاک کردن جستجو"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Category & Status & Layout Controls Group */}
            {/* Desktop Controls (hidden on mobile, visible on sm/md and up) */}
            <div className="hidden sm:flex flex-wrap items-center gap-1.5 sm:gap-2">
              {/* Category Dropdown (Compact) */}
              <div className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 rounded-xl px-2 py-1.5 shadow-2xs">
                <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  id="inventory-category-select"
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="bg-transparent font-medium text-slate-700 dark:text-slate-200 outline-none cursor-pointer text-xs max-w-[130px] sm:max-w-none truncate"
                >
                  <option value="all">همه دسته‌ها ({toPersianDigits(products.length)})</option>
                  {categories.map((c: any) => (
                    <option key={c} value={c}>
                      {c} ({toPersianDigits(products.filter((p: any) => p.category === c).length)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Sort Dropdown (Newest / Oldest / Updated / Default) */}
              <div
                className={`flex items-center gap-1 text-xs rounded-xl px-2 py-1.5 shadow-2xs border transition-colors ${
                  productSort !== 'default'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700/80 text-emerald-800 dark:text-emerald-200'
                    : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'
                }`}
              >
                <ArrowUpDown
                  className={`w-3.5 h-3.5 shrink-0 ${
                    productSort !== 'default' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <select
                  id="inventory-sort-select"
                  value={productSort}
                  onChange={(e) => setProductSort(e.target.value)}
                  className="bg-transparent font-medium outline-none cursor-pointer text-xs truncate"
                  title="مرتب‌سازی لیست کالاها"
                >
                  <option value="default">مرتب‌سازی: پیش‌فرض</option>
                  <option value="newest">تازه‌ترین ثبت‌شده</option>
                  <option value="updated">آخرین بروزرسانی</option>
                  <option value="oldest">قدیمی‌ترین ثبت‌شده</option>
                  <option value="name_asc">نام کالا (الف تا ی)</option>
                  <option value="name_desc">نام کالا (ی تا الف)</option>
                  <option value="stock_desc">بیشترین موجودی</option>
                  <option value="stock_asc">کمترین موجودی</option>
                  <option value="code_asc">کد کالا (صعودی)</option>
                </select>
              </div>

              {/* Status Pills (Compact Segmented) */}
              <div className="flex bg-slate-200/60 dark:bg-slate-700/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl p-0.5 text-xs shadow-2xs overflow-x-auto no-scrollbar">
                <button
                  id="filter-stock-all"
                  onClick={() => setStockStatusFilter('all')}
                  className={`px-2 py-1 rounded-lg transition-all cursor-pointer font-medium whitespace-nowrap ${
                    stockStatusFilter === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs font-bold' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  همه
                </button>
                <button
                  id="filter-stock-in"
                  onClick={() => setStockStatusFilter('in_stock')}
                  className={`px-2 py-1 rounded-lg transition-all cursor-pointer font-medium whitespace-nowrap ${
                    stockStatusFilter === 'in_stock' ? 'bg-emerald-600 text-white shadow-2xs font-bold' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  موجود
                </button>
                <button
                  id="filter-stock-low"
                  onClick={() => setStockStatusFilter('low_stock')}
                  className={`px-2 py-1 rounded-lg transition-all cursor-pointer font-medium whitespace-nowrap ${
                    stockStatusFilter === 'low_stock' ? 'bg-amber-500 text-white shadow-2xs font-bold' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  رو به اتمام ({toPersianDigits(lowStockCount)})
                </button>
                <button
                  id="filter-stock-out"
                  onClick={() => setStockStatusFilter('out_of_stock')}
                  className={`px-2 py-1 rounded-lg transition-all cursor-pointer font-medium whitespace-nowrap ${
                    stockStatusFilter === 'out_of_stock' ? 'bg-rose-600 text-white shadow-2xs font-bold' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  ناموجود ({toPersianDigits(outOfStockCount)})
                </button>
              </div>

              {/* Layout Mode Switcher (Clean & Compact) */}
              <div className="flex bg-slate-200/60 dark:bg-slate-700/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl p-0.5 text-xs shadow-2xs shrink-0">
                <button
                  type="button"
                  id="view-mode-single-row"
                  onClick={() => handleSetProductTableView('single_row')}
                  className={`px-2 py-1 rounded-lg transition-all font-medium cursor-pointer flex items-center gap-1 ${
                    productTableView === 'single_row'
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs font-bold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                  title="جدول تک‌ردیفه (نام و دسته‌بندی)"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>تک‌ردیفه</span>
                </button>
                <button
                  type="button"
                  id="view-mode-double-row"
                  onClick={() => handleSetProductTableView('double_row')}
                  className={`px-2 py-1 rounded-lg transition-all font-medium cursor-pointer flex items-center gap-1 ${
                    productTableView === 'double_row'
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs font-bold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                  title="نمای دو ردیفه فشرده"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>دو ردیفه</span>
                </button>
              </div>
            </div>

            {/* Mobile Unified Filter & Layout Dropdown (sm:hidden) */}
            <div className="sm:hidden relative" ref={mobileFilterDropdownRef}>
              <button
                type="button"
                id="mobile-inventory-filter-dropdown-btn"
                onClick={() => setIsMobileFilterDropdownOpen(!isMobileFilterDropdownOpen)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                  stockStatusFilter !== 'all' || selectedCategory !== 'all' || productSort !== 'default'
                    ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700/80 text-indigo-800 dark:text-indigo-300 shadow-2xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 shadow-2xs hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center gap-1.5 truncate">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="truncate">
                    فیلتر و چیدمان: {
                      stockStatusFilter === 'all' ? 'همه' :
                      stockStatusFilter === 'in_stock' ? 'موجود' :
                      stockStatusFilter === 'low_stock' ? 'رو به اتمام' : 'ناموجود'
                    } • {selectedCategory === 'all' ? 'همه کالاها' : selectedCategory}{
                      productSort === 'newest'
                        ? ' • تازه‌ترین'
                        : productSort === 'updated'
                        ? ' • آخرین بروزرسانی'
                        : productSort === 'oldest'
                        ? ' • قدیمی‌ترین'
                        : productSort === 'name_asc'
                        ? ' • نام (الف-ی)'
                        : productSort === 'name_desc'
                        ? ' • نام (ی-الف)'
                        : productSort === 'stock_desc'
                        ? ' • بیشترین موجودی'
                        : productSort === 'stock_asc'
                        ? ' • کمترین موجودی'
                        : productSort === 'code_asc'
                        ? ' • کد کالا'
                        : ''
                    } • {productTableView === 'single_row' ? 'تک‌ردیفه' : 'دو ردیفه'}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {(stockStatusFilter !== 'all' || selectedCategory !== 'all' || productSort !== 'default') && (
                    <span className="w-2 h-2 rounded-full bg-indigo-600 ring-2 ring-indigo-200"></span>
                  )}
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${isMobileFilterDropdownOpen ? 'rotate-180 text-indigo-600 dark:text-indigo-400' : ''}`} />
                </div>
              </button>

              {/* Dropdown Menu Modal/Popover */}
              {isMobileFilterDropdownOpen && (
                <div className="absolute top-full left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-xl z-50 p-3 space-y-3.5 animate-in fade-in slide-in-from-top-2">
                  {/* Section 1: Stock Status Filter */}
                  <div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1">
                      <Filter className="w-3 h-3 text-slate-400" />
                      <span>وضعیت موجودی کالا:</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => {
                          setStockStatusFilter('all');
                        }}
                        className={`py-1.5 text-center text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          stockStatusFilter === 'all'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        همه
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStockStatusFilter('in_stock');
                        }}
                        className={`py-1.5 text-center text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          stockStatusFilter === 'in_stock'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        موجود
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStockStatusFilter('low_stock');
                        }}
                        className={`py-1.5 text-center text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          stockStatusFilter === 'low_stock'
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        رو به اتمام
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStockStatusFilter('out_of_stock');
                        }}
                        className={`py-1.5 text-center text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          stockStatusFilter === 'out_of_stock'
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        ناموجود
                      </button>
                    </div>
                  </div>

                  {/* Section 1.5: Sort Order */}
                  <div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1">
                      <ArrowUpDown className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      <span>مرتب‌سازی لیست:</span>
                    </div>
                    <select
                      value={productSort}
                      onChange={(e) => setProductSort(e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      <option value="default">ترتیب پیش‌فرض</option>
                      <option value="newest">تازه‌ترین ثبت‌شده</option>
                      <option value="updated">آخرین بروزرسانی</option>
                      <option value="oldest">قدیمی‌ترین ثبت‌شده</option>
                      <option value="name_asc">نام کالا (الف تا ی)</option>
                      <option value="name_desc">نام کالا (ی تا الف)</option>
                      <option value="stock_desc">بیشترین موجودی</option>
                      <option value="stock_asc">کمترین موجودی</option>
                      <option value="code_asc">کد کالا (صعودی)</option>
                    </select>
                  </div>

                  {/* Section 2: Layout Table View Mode */}
                  <div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1">
                      <Layers className="w-3 h-3 text-slate-400" />
                      <span>نوع نمایش جدول:</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => {
                          handleSetProductTableView('single_row');
                        }}
                        className={`py-1.5 px-2 flex items-center justify-center gap-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          productTableView === 'single_row'
                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>تک‌ردیفه</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleSetProductTableView('double_row');
                        }}
                        className={`py-1.5 px-2 flex items-center justify-center gap-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          productTableView === 'double_row'
                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>دو ردیفه</span>
                      </button>
                    </div>
                  </div>

                  {/* Section 3: Categories Selection */}
                  <div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 flex items-center justify-between">
                      <div className="flex items-center gap-1">
                        <FolderTree className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        <span>دسته‌ها:</span>
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {toPersianDigits(categories.length)} دسته
                      </span>
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1 p-1 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategory('all');
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          selectedCategory === 'all'
                            ? 'bg-slate-900 dark:bg-slate-800 text-white shadow-xs'
                            : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80'
                        }`}
                      >
                        <span>همه کالاها</span>
                        <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                          selectedCategory === 'all' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}>
                          {toPersianDigits(products.length)}
                        </span>
                      </button>

                      {categories.map((cat: any) => {
                        const catCount = categoryCountsMap[categoryKey(cat)] || 0;
                        const isSelected = categoryKey(selectedCategory) === categoryKey(cat);
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => {
                              setSelectedCategory(cat);
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-indigo-600 text-white shadow-xs'
                                : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80'
                            }`}
                          >
                            <span>{cat}</span>
                            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono tabular-nums font-bold ${
                              isSelected ? 'bg-indigo-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}>
                              {toPersianDigits(catCount)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Close & Action Buttons */}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setStockStatusFilter('all');
                        setSelectedCategory('all');
                        setProductSort('default');
                      }}
                      className="text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-rose-600 transition-colors cursor-pointer py-1 px-1.5"
                    >
                      تنظیم مجدد به همه
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsMobileFilterDropdownOpen(false)}
                      className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer transition-all"
                    >
                      تأیید و بستن
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Visual Category Quick-Filter Bar with Horizontal Scroll (hidden on mobile, visible on sm and up) */}
          <div className="hidden sm:flex px-4 py-2.5 bg-slate-100/70 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-700/80 items-center gap-2 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0 flex items-center gap-1">
              <FolderTree className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>دسته‌ها:</span>
            </span>

            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === 'all'
                  ? 'bg-slate-900 dark:bg-slate-800 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/90 dark:border-slate-700/80'
              }`}
            >
              <span>همه کالاها</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                selectedCategory === 'all' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}>
                {toPersianDigits(products.length)}
              </span>
            </button>

            {categories.map((cat: any) => {
              const catCount = categoryCountsMap[categoryKey(cat)] || 0;
              const isSelected = categoryKey(selectedCategory) === categoryKey(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-indigo-600 text-white shadow-xs ring-2 ring-indigo-500/20'
                      : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-900 dark:hover:text-indigo-200 border border-slate-200/90 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700'
                  }`}
                >
                  <span>{cat}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono tabular-nums font-bold ${
                    isSelected ? 'bg-indigo-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}>
                    {toPersianDigits(catCount)}
                  </span>
                </button>
              );
            })}

            {canMutateInventory && (
              <button
                type="button"
                onClick={() => setIsCategoryModalOpen(true)}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/90 transition-all shrink-0 cursor-pointer flex items-center gap-1 shadow-2xs"
                title="مدیریت و تعریف دسته‌بندی جدید"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>تعریف دسته جدید</span>
              </button>
            )}
          </div>

          {/* Active Category Information Banner */}
          {selectedCategory !== 'all' && (
            <div className="mx-4 mt-3 mb-1 p-3 bg-gradient-to-r from-indigo-50/90 via-blue-50/70 to-indigo-50/90 dark:from-indigo-950/50 dark:via-blue-950/40 dark:to-indigo-950/50 border border-indigo-200/90 dark:border-indigo-800/70 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs animate-in fade-in">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
                  <FolderTree className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <span className="text-slate-500 dark:text-slate-400 font-normal">دسته‌بندی فیلتر شده:</span>
                    <span className="text-indigo-900 dark:text-indigo-200 bg-white dark:bg-slate-900 px-2.5 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800/70 font-black shadow-2xs">
                      {selectedCategory}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap items-center gap-2">
                    <span>
                      <strong>{toPersianDigits(filteredProducts.length)}</strong> قلم کالا
                    </span>
                    <span>•</span>
                    <span>
                      مجموع موجودی فیزیکی این دسته: <strong className="font-mono font-bold text-indigo-950 dark:text-indigo-200">{formatNumber(filteredProducts.reduce((s: any, p: any) => s + (Number(p.stock) || 0), 0))}</strong> عدد
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {canMutateInventory && (
                  <button
                    type="button"
                    onClick={() => setIsCategoryModalOpen(true)}
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>مدیریت این دسته</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                >
                  <X className="w-3.5 h-3.5 text-slate-400" />
                  <span>نمایش همه کالاها</span>
                </button>
              </div>
            </div>
          )}

          {/* PRODUCT LIST VIEWS (تک ردیفه یا دو ردیفه بر اساس انتخاب کاربر) */}
          {productTableView === 'single_row' ? (
            /* 1. SINGLE-ROW TABLE (فقط نام و دسته‌بندی - اطلاعات کالا در صفحه جداگانه) */
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                    <th className="p-3.5 font-bold w-16 text-center">ردیف</th>
                    <th className="p-3.5 font-bold">نام کالا</th>
                    <th className="p-3.5 font-bold w-56">دسته‌بندی</th>
                    <th className="p-3.5 font-bold text-center w-48">اطلاعات کالا</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="text-center py-12 text-slate-400">
                        هیچ کالایی با معیارهای جستجو یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    paginateArray(filteredProducts, itemsPage, itemsPageSize).map((prod: any, index: number) => {
                      const globalIndex = itemsPageSize > 0 ? (itemsPage - 1) * itemsPageSize + index : index;
                      return (
                      <tr
                        key={prod.id}
                        onClick={() => setDetailProduct(prod)}
                        className={`cursor-pointer transition-colors ${
                          globalIndex % 2 === 1 ? 'bg-slate-50/60 dark:bg-slate-800/50' : 'bg-white dark:bg-slate-900'
                        } hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30`}
                        title="جهت مشاهده تمام اطلاعات این کالا کلیک کنید"
                      >
                        {/* 1. Index */}
                        <td className="p-3.5 text-center text-slate-400 font-mono text-xs">
                          {toPersianDigits(globalIndex + 1)}
                        </td>

                        {/* 2. Product Name */}
                        <td className="p-3.5">
                          <div className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm flex items-center gap-2">
                            <span>{prod.name}</span>
                            {prod.hasVariants && prod.variants && prod.variants.length > 0 && (
                              <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/70 px-2 py-0.5 rounded-md">
                                {toPersianDigits(prod.variants.length)} تنوع
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 3. Category */}
                        <td className="p-3.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedCategory(prod.category);
                            }}
                            className="bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 px-3 py-1 rounded-lg font-bold text-xs transition-colors cursor-pointer"
                            title={`فیلتر بر اساس دسته «${prod.category}»`}
                          >
                            {prod.category}
                          </button>
                        </td>

                        {/* 4. Complete Details Button */}
                        <td className="p-3.5 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailProduct(prod);
                            }}
                            className="px-3.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                          >
                            <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>مشاهده صفحه کالا</span>
                          </button>
                        </td>
                      </tr>
                    );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            /* 2. DOUBLE-ROW STREAMLINED VIEW (جدول / نمای دو ردیفه) */
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredProducts.length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  هیچ کالایی با معیارهای جستجو یافت نشد.
                </div>
              ) : (
                paginateArray(filteredProducts, itemsPage, itemsPageSize).map((prod: any, index: number) => {
                  const globalIndex = itemsPageSize > 0 ? (itemsPage - 1) * itemsPageSize + index : index;
                  return (
                  <div
                    key={prod.id}
                    onClick={() => setDetailProduct(prod)}
                    className={`p-3.5 space-y-2 cursor-pointer transition-colors hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 active:bg-slate-100 dark:active:bg-slate-800 ${
                      globalIndex % 2 === 1 ? 'bg-slate-50/60 dark:bg-slate-800/50' : 'bg-white dark:bg-slate-900'
                    }`}
                    title="جهت مشاهده تمام اطلاعات این کالا کلیک کنید"
                  >
                    {/* Row 1: Index & Product Name */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-slate-400 text-xs w-6 text-center shrink-0">
                          {toPersianDigits(globalIndex + 1)}.
                        </span>
                        <span className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm truncate">
                          {prod.name}
                        </span>
                        {prod.hasVariants && prod.variants && prod.variants.length > 0 && (
                          <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/70 px-1.5 py-0.2 rounded shrink-0">
                            {toPersianDigits(prod.variants.length)} تنوع
                          </span>
                        )}
                      </div>

                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700/80 shrink-0">
                        کد: {toPersianDigits(prod.code)}
                      </span>
                    </div>

                    {/* Row 2: Category & Complete Details Button */}
                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100/90 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-slate-400 text-[11px]">دسته‌بندی:</span>
                        <span className="bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 px-2.5 py-0.5 rounded-lg font-bold text-xs truncate">
                          {prod.category}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailProduct(prod);
                        }}
                        className="px-3.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>مشاهده صفحه جزئیات کالا</span>
                      </button>
                    </div>
                  </div>
                );
                })
              )}
            </div>
          )}

          {filteredProducts.length > 0 && (
            <div className="p-3 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40">
              <SmartPagination
                currentPage={itemsPage}
                totalItems={filteredProducts.length}
                pageSize={itemsPageSize}
                onPageChange={setItemsPage}
                onPageSizeChange={setItemsPageSize}
                itemLabel="کالا"
              />
            </div>
          )}
        </div>
      )}

    </>
  );
}
