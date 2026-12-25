import React, { useState, useMemo } from 'react';
import type { MatrixViewMode, MatrixSortMode } from '../ReportsDashboard';
import { createExcelWorkbook, appendSheet, downloadExcelWorkbook } from '../../utils/excelWorkbook';
import {
  Product,
  Invoice,
  InvoiceItem,
  PurchaseInvoice,
  Customer,
  CustomerTransaction,
  CustomerLedgerEntry,
  StoreSettings,
  AppUser,
} from '../../types';
import {
  formatPrice,
  toPersianDigits,
  toEnglishDigits,
  getCurrentJalaliDate,
  addDaysToJalali,
  getInvoiceDaysAge,
} from '../../utils/jalali';
import { isServiceItem } from '../../utils/serviceHelper';
import { StorageService, canUserViewBuyPrices } from '../../utils/storage';
import { safeJsonToSheet } from '../../utils/excelHelper';
import { normalizeSearchText } from '../../utils/searchHelper';
import { isTabPermitted, isReadOnlyUser } from '../../utils/permissions';
import { JalaliDatePicker } from '../JalaliDatePicker';
import { PurchaseInvoiceViewModal } from '../PurchaseInvoiceViewModal';
import { SmartPagination, paginateArray } from '../SmartPagination';
import {
  TrendingUp,
  DollarSign,
  Boxes,
  ShoppingBag,
  AlertTriangle,
  Award,
  ArrowUpRight,
  ArrowDownLeft,
  PieChart,
  Wallet,
  FileSpreadsheet,
  Search,
  Calendar,
  CheckCircle2,
  Clock,
  Layers,
  Users,
  BarChart3,
  FileText,
  UserCheck,
  PackageSearch,
  ChevronDown,
  ChevronUp,
  Eye,
  X,
  Filter,
  Scale,
  Phone,
  Building2,
  ReceiptText,
} from 'lucide-react';

export function renderReportsProductCustomerTab(ctx: any) {
  const {
    activeSubTab,
    canViewBuyPrices,
    expandedMatrixRowKey,
    financialAnalytics,
    handleExportMatrixExcel,
    invoices,
    key,
    matrixCustomerSearch,
    matrixPage,
    matrixPageSize,
    matrixProductSearch,
    matrixSortMode,
    matrixViewMode,
    onViewInvoice,
    productCustomerMatrix,
    selectedCustomerKey,
    selectedProductKey,
    setExpandedMatrixRowKey,
    setMatrixCustomerSearch,
    setMatrixPage,
    setMatrixPageSize,
    setMatrixProductSearch,
    setMatrixSortMode,
    setMatrixViewMode,
    setSelectedCustomerKey,
    setSelectedProductKey,
    settings,
  } = ctx;

  return (
    <>
      {activeSubTab === 'product_customer' && (
        <div className="space-y-4">
          {/* Filter & Control Deck */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <PackageSearch className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>گزارش تحلیلی فروش هر محصول به اشخاص (در بازه زمانی انتخابی)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  مشاهده دقیق اینکه از هر محصول یا خدمت، چه مقداری، با چه قیمتی و طی کدام فاکتورها به چه اشخاصی فروخته شده است
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* View Mode Toggle */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200/70 dark:border-slate-700/70">
                  {(
                    [
                      { id: 'by_product', label: 'تفکیک محصول ← خریداران' },
                      { id: 'by_customer', label: 'تفکیک شخص ← کالاهای خریداری‌شده' },
                      { id: 'flat_log', label: 'ریز فاکتور به فاکتور' },
                    ] as { id: MatrixViewMode; label: string }[]
                  ).map((vm) => (
                    <button
                      key={vm.id}
                      type="button"
                      onClick={() => setMatrixViewMode(vm.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        matrixViewMode === vm.id
                          ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {vm.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleExportMatrixExcel}
                  disabled={productCustomerMatrix.pairRows.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>اکسل این گزارش</span>
                </button>
              </div>
            </div>

            {/* Product & Customer Filters Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* 1. Select Specific Product */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  انتخاب محصول / کالا:
                </label>
                <select
                  value={selectedProductKey}
                  onChange={(e) => {
                    setSelectedProductKey(e.target.value);
                    setExpandedMatrixRowKey(null);
                  }}
                  className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
                >
                  <option value="ALL">
                    همه محصولات فروخته‌شده ({toPersianDigits(financialAnalytics.allSoldItems.length)} قلم)
                  </option>
                  {financialAnalytics.allSoldItems
                    .slice()
                    .sort((a: any, b: any) => a.name.localeCompare(b.name, 'fa'))
                    .map((prod: any) => (
                      <option key={prod.key} value={prod.key}>
                        {prod.name} (فروش کل: {toPersianDigits(prod.quantity)} {prod.unit} به{' '}
                        {toPersianDigits(prod.uniqueBuyersCount)} نفر)
                      </option>
                    ))}
                </select>
              </div>

              {/* 2. Select Specific Customer */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  انتخاب شخص / مشتری:
                </label>
                <select
                  value={selectedCustomerKey}
                  onChange={(e) => {
                    setSelectedCustomerKey(e.target.value);
                    setExpandedMatrixRowKey(null);
                  }}
                  className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
                >
                  <option value="ALL">
                    همه اشخاص / مشتریان ({toPersianDigits(financialAnalytics.topCustomers.length)} نفر)
                  </option>
                  {financialAnalytics.topCustomers.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({toPersianDigits(c.invoicesCount)} فاکتور)
                    </option>
                  ))}
                </select>
              </div>

              {/* 3. Live Search Product / Customer */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  جستجوی سریع نام کالا یا شخص:
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={matrixProductSearch || matrixCustomerSearch}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (matrixViewMode === 'by_customer') {
                        setMatrixCustomerSearch(val);
                        setMatrixProductSearch('');
                      } else {
                        setMatrixProductSearch(val);
                        setMatrixCustomerSearch('');
                      }
                    }}
                    placeholder={
                      matrixViewMode === 'by_customer'
                        ? 'جستجوی نام مشتری یا تلفن...'
                        : 'جستجوی نام یا کد محصول...'
                    }
                    className="w-full pr-8 pl-7 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none"
                  />
                  {(matrixProductSearch || matrixCustomerSearch) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMatrixProductSearch('');
                        setMatrixCustomerSearch('');
                      }}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* 4. Sort Matrix */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  مرتب‌سازی نتایج:
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    value={canViewBuyPrices || matrixSortMode !== 'profit' ? matrixSortMode : 'revenue'}
                    onChange={(e) => setMatrixSortMode(e.target.value as MatrixSortMode)}
                    className="flex-1 px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
                  >
                    <option value="quantity">بیشترین مقدار / تعداد خرید</option>
                    <option value="revenue">بیشترین مبلغ خرید</option>
                    {canViewBuyPrices && <option value="profit">بیشترین سود خالص</option>}
                    <option value="invoices">بیشترین دفعات خرید (فاکتور)</option>
                  </select>

                  {(selectedProductKey !== 'ALL' ||
                    selectedCustomerKey !== 'ALL' ||
                    matrixProductSearch ||
                    matrixCustomerSearch) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProductKey('ALL');
                        setSelectedCustomerKey('ALL');
                        setMatrixProductSearch('');
                        setMatrixCustomerSearch('');
                        setExpandedMatrixRowKey(null);
                      }}
                      className="px-2.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 text-xs font-bold transition-colors cursor-pointer shrink-0"
                      title="پاک کردن تمام فیلترها"
                    >
                      حذف فیلتر
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Summary Strip for Selected Filter */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 tabular-nums">
              <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/45 border border-indigo-100 dark:border-indigo-900/50">
                <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">مجموع مقدار فروخته‌شده</div>
                <div className="text-base sm:text-lg font-black text-indigo-950 dark:text-indigo-200 mt-0.5">
                  {toPersianDigits(productCustomerMatrix.totalQuantity)}{' '}
                  <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                    {productCustomerMatrix.dominantUnit}
                  </span>
                </div>
                <div className="text-[10px] text-indigo-600 dark:text-indigo-400 mt-0.5">
                  طی {toPersianDigits(productCustomerMatrix.uniqueInvoicesCount)} فاکتور فروش
                </div>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/45 border border-emerald-100 dark:border-emerald-900/50">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">تعداد اشخاص خریدار</div>
                <div className="text-base sm:text-lg font-black text-emerald-950 dark:text-emerald-200 mt-0.5">
                  {toPersianDigits(productCustomerMatrix.uniqueCustomersCount)}{' '}
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">شخص / مشتری</span>
                </div>
                <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                  برای {toPersianDigits(productCustomerMatrix.uniqueProductsCount)} نوع کالا/خدمت
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80">
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">مجموع مبلغ خالص فروش</div>
                <div className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatPrice(productCustomerMatrix.totalNetRevenue, settings.currency)}
                </div>
                {canViewBuyPrices && (
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                    سود خالص: {formatPrice(productCustomerMatrix.totalNetProfit, settings.currency)}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/45 border border-amber-100 dark:border-amber-900/50">
                <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">میانگین فی واحد فروش</div>
                <div className="text-base sm:text-lg font-black text-amber-950 dark:text-amber-200 mt-0.5">
                  {formatPrice(productCustomerMatrix.avgUnitPrice, settings.currency)}
                </div>
                <div className="text-[10px] text-amber-700 dark:text-amber-300 mt-0.5">
                  حداقل: {formatPrice(productCustomerMatrix.minUnitPrice, '')} | حداکثر:{' '}
                  {formatPrice(productCustomerMatrix.maxUnitPrice, '')}
                </div>
              </div>
            </div>
          </div>

          {/* Results Table */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
            {productCustomerMatrix.pairRows.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs">
                هیچ سابقه فروشی مطابق با فیلتر محصول، شخص و بازه زمانی انتخابی یافت نشد.
              </div>
            ) : matrixViewMode === 'flat_log' ? (
              /* MODE 3: Flat Invoice-by-Invoice Sales Log */
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70">
                      <th className="py-3 px-3 font-bold w-10">#</th>
                      <th className="py-3 px-3 font-bold">تاریخ</th>
                      <th className="py-3 px-3 font-bold">شماره فاکتور</th>
                      <th className="py-3 px-3 font-bold">نام شخص / مشتری</th>
                      <th className="py-3 px-3 font-bold">نام کالا / محصول</th>
                      <th className="py-3 px-3 font-bold">مقدار</th>
                      <th className="py-3 px-3 font-bold">فی واحد ({settings.currency})</th>
                      <th className="py-3 px-3 font-bold">مبلغ خالص ({settings.currency})</th>
                      {canViewBuyPrices && <th className="py-3 px-3 font-bold">سود ({settings.currency})</th>}
                      <th className="py-3 px-3 font-bold text-center">فاکتور</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {paginateArray(productCustomerMatrix.filteredRecords, matrixPage, matrixPageSize).map((rec: any, i: number) => {
                      const globalIndex = matrixPageSize > 0 ? (matrixPage - 1) * matrixPageSize + i : i;
                      return (
                      <tr key={`${rec.invoiceId}_${rec.productKey}_${i}`} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70">
                        <td className="py-2.5 px-3 text-slate-400 font-bold">{toPersianDigits(globalIndex + 1)}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-700 dark:text-slate-200">
                          {toPersianDigits(rec.date)}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-indigo-700 dark:text-indigo-300">
                          #{toPersianDigits(rec.invoiceNumber)}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-800 dark:text-slate-100">{rec.customerName}</td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-100">{rec.productName}</td>
                        <td className="py-2.5 px-3 font-black text-slate-900 dark:text-slate-100">
                          {toPersianDigits(rec.quantity)} <span className="font-normal text-slate-500 dark:text-slate-400">{rec.unit}</span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{formatPrice(rec.unitPrice, '')}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-slate-100">
                          {formatPrice(rec.netRevenue, '')}
                        </td>
                        {canViewBuyPrices && (
                          <td
                            className={`py-2.5 px-3 font-bold ${
                              rec.netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {formatPrice(rec.netProfit, '')}
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-center">
                          {onViewInvoice && (
                            <button
                              type="button"
                              onClick={() => onViewInvoice(rec.rawInvoice)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>مشاهده</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                </table>
                <div className="mt-3">
                  <SmartPagination
                    currentPage={matrixPage}
                    totalItems={productCustomerMatrix.filteredRecords.length}
                    pageSize={matrixPageSize}
                    onPageChange={setMatrixPage}
                    onPageSizeChange={setMatrixPageSize}
                    itemLabel="ردیف فروش"
                  />
                </div>
              </div>
            ) : (
              /* MODE 1 & MODE 2: Aggregated Product <-> Customer Matrix with Expandable Invoice Drill-down */
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70">
                      <th className="py-3 px-3 font-bold w-10">#</th>
                      {matrixViewMode === 'by_product' ? (
                        <>
                          <th className="py-3 px-3 font-bold">کالا / محصول</th>
                          <th className="py-3 px-3 font-bold">نام شخص / خریدار</th>
                        </>
                      ) : (
                        <>
                          <th className="py-3 px-3 font-bold">نام شخص / خریدار</th>
                          <th className="py-3 px-3 font-bold">کالا / محصول خریداری‌شده</th>
                        </>
                      )}
                      <th className="py-3 px-3 font-bold">مقدار کل خرید</th>
                      <th className="py-3 px-3 font-bold w-36">
                        {matrixViewMode === 'by_product' ? 'سهم از فروش این کالا' : 'سهم از خرید این شخص'}
                      </th>
                      <th className="py-3 px-3 font-bold">دفعات (فاکتور)</th>
                      <th className="py-3 px-3 font-bold">میانگین فی ({settings.currency})</th>
                      <th className="py-3 px-3 font-bold">مبلغ خالص ({settings.currency})</th>
                      {canViewBuyPrices && <th className="py-3 px-3 font-bold">سود خالص ({settings.currency})</th>}
                      <th className="py-3 px-3 font-bold">آخرین خرید</th>
                      <th className="py-3 px-3 font-bold text-center">ریز فاکتورها</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {paginateArray(productCustomerMatrix.pairRows, matrixPage, matrixPageSize).map((row: any, idx: number) => {
                      const globalIndex = matrixPageSize > 0 ? (matrixPage - 1) * matrixPageSize + idx : idx;
                      const isExpanded = expandedMatrixRowKey === row.pairKey;
                      const sharePercent =
                        matrixViewMode === 'by_product'
                          ? row.shareOfProductQtyPercent
                          : row.shareOfCustomerSpendPercent;

                      return (
                        <React.Fragment key={row.pairKey}>
                          <tr
                            onClick={() =>
                              setExpandedMatrixRowKey(isExpanded ? null : row.pairKey)
                            }
                            className={`transition-colors cursor-pointer ${
                              isExpanded ? 'bg-indigo-50/60 dark:bg-indigo-950/40' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/70'
                            }`}
                          >
                            <td className="py-3 px-3 font-bold text-slate-400">
                              {toPersianDigits(globalIndex + 1)}
                            </td>

                            {matrixViewMode === 'by_product' ? (
                              <>
                                <td className="py-3 px-3">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedProductKey(
                                        selectedProductKey === row.productKey ? 'ALL' : row.productKey
                                      );
                                    }}
                                    className="font-bold text-slate-800 dark:text-slate-100 hover:text-indigo-700 dark:hover:text-indigo-300 text-right cursor-pointer"
                                    title="فیلتر بر اساس این محصول"
                                  >
                                    {row.productName}
                                  </button>
                                  <div className="text-[11px] text-slate-400 mt-0.5">
                                    کد: {row.productCode}
                                  </div>
                                </td>
                                <td className="py-3 px-3">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedCustomerKey(
                                        selectedCustomerKey === row.customerId ? 'ALL' : row.customerId
                                      );
                                    }}
                                    className="font-black text-indigo-900 dark:text-indigo-200 hover:text-indigo-600 text-right cursor-pointer"
                                    title="فیلتر بر اساس این شخص"
                                  >
                                    {row.customerName}
                                  </button>
                                  {row.customerPhone && (
                                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                                      {toPersianDigits(row.customerPhone)}
                                    </div>
                                  )}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="py-3 px-3">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedCustomerKey(
                                        selectedCustomerKey === row.customerId ? 'ALL' : row.customerId
                                      );
                                    }}
                                    className="font-black text-indigo-900 dark:text-indigo-200 hover:text-indigo-600 text-right cursor-pointer"
                                  >
                                    {row.customerName}
                                  </button>
                                  {row.customerPhone && (
                                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                                      {toPersianDigits(row.customerPhone)}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-3">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedProductKey(
                                        selectedProductKey === row.productKey ? 'ALL' : row.productKey
                                      );
                                    }}
                                    className="font-bold text-slate-800 dark:text-slate-100 hover:text-indigo-700 dark:hover:text-indigo-300 text-right cursor-pointer"
                                  >
                                    {row.productName}
                                  </button>
                                  <div className="text-[11px] text-slate-400 mt-0.5">
                                    کد: {row.productCode}
                                  </div>
                                </td>
                              </>
                            )}

                            <td className="py-3 px-3">
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-200 font-black">
                                {toPersianDigits(row.quantity)}{' '}
                                <span className="font-semibold text-[11px] text-indigo-700 dark:text-indigo-300">
                                  {row.unit}
                                </span>
                              </span>
                            </td>

                            <td className="py-3 px-3">
                              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                                <span>{toPersianDigits(sharePercent)}٪</span>
                              </div>
                              <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-indigo-600 rounded-full"
                                  style={{ width: `${Math.min(100, Math.max(4, sharePercent))}%` }}
                                />
                              </div>
                            </td>

                            <td className="py-3 px-3 font-bold text-slate-700 dark:text-slate-200">
                              {toPersianDigits(row.invoicesCount)} فاکتور
                            </td>

                            <td className="py-3 px-3 text-slate-700 dark:text-slate-200">
                              <div className="font-bold">{formatPrice(row.avgUnitPrice, '')}</div>
                              {row.minUnitPrice !== row.maxUnitPrice && (
                                <div className="text-[10px] text-slate-400">
                                  {formatPrice(row.minUnitPrice, '')} تا {formatPrice(row.maxUnitPrice, '')}
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3 font-bold text-slate-900 dark:text-slate-100">
                              {formatPrice(row.netRevenue, '')}
                            </td>

                            {canViewBuyPrices && (
                              <td
                                className={`py-3 px-3 font-black ${
                                  row.netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {formatPrice(row.netProfit, '')}
                              </td>
                            )}

                            <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-300">
                              {toPersianDigits(row.lastDate)}
                            </td>

                            <td className="py-3 px-3 text-center">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedMatrixRowKey(isExpanded ? null : row.pairKey);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-slate-700 dark:text-slate-200 hover:text-indigo-800 dark:hover:text-indigo-200 font-bold transition-colors cursor-pointer"
                              >
                                <span>جزئیات</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </td>
                          </tr>

                          {/* Expandable Drill-down: Exact Invoices where this customer bought this product */}
                          {isExpanded && (
                            <tr className="bg-slate-50/90 dark:bg-slate-800/70">
                              <td colSpan={canViewBuyPrices ? 11 : 10} className="p-3 sm:p-4 border-b border-indigo-100 dark:border-indigo-900/50">
                                <div className="bg-white dark:bg-slate-900 rounded-xl border border-indigo-200/80 dark:border-indigo-800/70 p-3 space-y-2.5 shadow-2xs">
                                  <div className="flex items-center justify-between text-xs font-bold text-indigo-950 dark:text-indigo-200 pb-2 border-b border-slate-100 dark:border-slate-800">
                                    <span>
                                      ریز فاکتورهای خرید «{row.productName}» توسط «{row.customerName}» (
                                      {toPersianDigits(row.records.length)} ردیف)
                                    </span>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                      اولین خرید: {toPersianDigits(row.firstDate)} | آخرین خرید:{' '}
                                      {toPersianDigits(row.lastDate)}
                                    </span>
                                  </div>

                                  <div className="overflow-x-auto">
                                    <table className="w-full text-right text-[11px] border-collapse">
                                      <thead>
                                        <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                                          <th className="py-1.5 px-2">تاریخ</th>
                                          <th className="py-1.5 px-2">شماره فاکتور</th>
                                          <th className="py-1.5 px-2">مقدار</th>
                                          <th className="py-1.5 px-2">فی واحد ({settings.currency})</th>
                                          <th className="py-1.5 px-2">مبلغ خالص ردیف</th>
                                          {canViewBuyPrices && <th className="py-1.5 px-2">سود ردیف</th>}
                                          <th className="py-1.5 px-2 text-center">مشاهده سند</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {row.records.map((rec: any, rIdx: any) => (
                                          <tr key={`${rec.invoiceId}_${rIdx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                                            <td className="py-1.5 px-2 font-mono font-bold text-slate-700 dark:text-slate-200">
                                              {toPersianDigits(rec.date)}
                                            </td>
                                            <td className="py-1.5 px-2 font-mono font-bold text-indigo-700 dark:text-indigo-300">
                                              #{toPersianDigits(rec.invoiceNumber)}
                                            </td>
                                            <td className="py-1.5 px-2 font-black text-slate-900 dark:text-slate-100">
                                              {toPersianDigits(rec.quantity)} {rec.unit}
                                            </td>
                                            <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">
                                              {formatPrice(rec.unitPrice, '')}
                                            </td>
                                            <td className="py-1.5 px-2 font-bold text-slate-900 dark:text-slate-100">
                                              {formatPrice(rec.netRevenue, '')}
                                            </td>
                                            {canViewBuyPrices && (
                                              <td
                                                className={`py-1.5 px-2 font-bold ${
                                                  rec.netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
                                                }`}
                                              >
                                                {formatPrice(rec.netProfit, '')}
                                              </td>
                                            )}
                                            <td className="py-1.5 px-2 text-center">
                                              {onViewInvoice && (
                                                <button
                                                  type="button"
                                                  onClick={() => onViewInvoice(rec.rawInvoice)}
                                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold cursor-pointer"
                                                >
                                                  <Eye className="w-3 h-3" />
                                                  <span>نمایش فاکتور</span>
                                                </button>
                                              )}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
                <div className="mt-3">
                  <SmartPagination
                    currentPage={matrixPage}
                    totalItems={productCustomerMatrix.pairRows.length}
                    pageSize={matrixPageSize}
                    onPageChange={setMatrixPage}
                    onPageSizeChange={setMatrixPageSize}
                    itemLabel="ردیف"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          SUB-TAB 3: ITEM PROFITABILITY (تحلیل سودآوری اقلام و خدمات)
         =================================================================== */}

    </>
  );
}
