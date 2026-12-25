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

export function renderInventoryExitSlipsTab(ctx: any) {
  const {
    activeSubTab,
    deliveredSlipsCount,
    exitSlipFilter,
    exitSlipLogs,
    exitSlipSearch,
    exitSlipSort,
    filteredExitSlips,
    getResolvedSlipLog,
    handleOpenExitSlip,
    invoices,
    isWarehouse,
    partialDeliverySlipsCount,
    pendingDeliverySlipsCount,
    products,
    regularInvoices,
    searchQuery,
    setCustomerExportSelected,
    setDetailSlipInvoice,
    setExitSlipFilter,
    setExitSlipSearch,
    setExitSlipSort,
    setIsCustomerExportModalOpen,
    setSlipsPage,
    setSlipsPageSize,
    settings,
    slipsPage,
    slipsPageSize,
    unprintedSlipsCount,
  } = ctx;

  return (
    <>
      {activeSubTab === 'exit-slips' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs overflow-hidden">
          {/* Unified Filter, Search & Export Toolbar */}
          <div className="p-3 sm:p-3.5 border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center justify-between">
            {/* Search & Status Pills */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="exit-slip-search-input"
                  type="text"
                  placeholder="جستجو در حواله، مشتری، کالا، راننده..."
                  value={exitSlipSearch}
                  onChange={(e) => setExitSlipSearch(e.target.value)}
                  className="w-full pr-9 pl-7 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 rounded-xl text-xs focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all shadow-2xs"
                />
                {exitSlipSearch && (
                  <button
                    type="button"
                    onClick={() => setExitSlipSearch('')}
                    className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex bg-slate-200/60 dark:bg-slate-700/60 p-1 rounded-xl text-xs font-bold overflow-x-auto no-scrollbar gap-1">
                <button
                  id="filter-all-slips"
                  onClick={() => setExitSlipFilter('all')}
                  className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    exitSlipFilter === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  همه ({toPersianDigits(regularInvoices.length)})
                </button>
                <button
                  id="filter-pending-delivery-slips"
                  onClick={() => setExitSlipFilter('pending_delivery')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    exitSlipFilter === 'pending_delivery' ? 'bg-amber-500 text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>منتظر تحویل ({toPersianDigits(pendingDeliverySlipsCount)})</span>
                </button>
                <button
                  id="filter-partial-delivery-slips"
                  onClick={() => setExitSlipFilter('partial_delivery')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    exitSlipFilter === 'partial_delivery' ? 'bg-sky-600 text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>تحویل جزئی ({toPersianDigits(partialDeliverySlipsCount)})</span>
                </button>
                <button
                  id="filter-delivered-slips"
                  onClick={() => setExitSlipFilter('delivered')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    exitSlipFilter === 'delivered' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>تحویل شده ({toPersianDigits(deliveredSlipsCount)})</span>
                </button>
                <button
                  id="filter-unprinted-slips"
                  onClick={() => setExitSlipFilter('unprinted')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    exitSlipFilter === 'unprinted' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>منتظر چاپ ({toPersianDigits(unprintedSlipsCount)})</span>
                </button>
              </div>
            </div>

            {/* Compact Sort & Export Controls */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <div
                className={`flex items-center gap-1 text-xs rounded-xl px-2 py-1.5 shadow-2xs border transition-colors ${
                  exitSlipSort !== 'newest'
                    ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-300 dark:border-blue-700/80 text-blue-800 dark:text-blue-200'
                    : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'
                }`}
              >
                <ArrowUpDown
                  className={`w-3.5 h-3.5 shrink-0 ${
                    exitSlipSort !== 'newest' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                  }`}
                />
                <select
                  id="exit-slip-sort-select"
                  value={exitSlipSort}
                  onChange={(e) => setExitSlipSort(e.target.value)}
                  className="bg-transparent font-medium outline-none cursor-pointer text-xs truncate"
                  title="مرتب‌سازی حواله‌های خروج"
                >
                  <option value="newest">مرتب‌سازی: جدیدترین</option>
                  <option value="oldest">قدیمی‌ترین</option>
                  <option value="slip_desc">شماره حواله (نزولی)</option>
                  <option value="slip_asc">شماره حواله (صعودی)</option>
                  <option value="customer_asc">نام مشتری (الف تا ی)</option>
                  <option value="qty_desc">بیشترین تعداد کالا</option>
                  <option value="prints_desc">بیشترین چاپ</option>
                </select>
              </div>

              <button
                type="button"
                id="direct-export-slips-excel-btn"
                onClick={() => {
                  exportExitSlipsListToExcel(invoices, exitSlipLogs, settings, {
                    filter: exitSlipFilter,
                    searchQuery: exitSlipSearch,
                    products,
                  });
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
                title="دانلود مستقیم فایل اکسل حواله‌های خروج انبار"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>اکسل حواله‌ها</span>
              </button>

              {!isWarehouse && (
                <button
                  type="button"
                  id="export-customer-slips-from-inventory-btn"
                  onClick={() => {
                    setCustomerExportSelected(null);
                    setIsCustomerExportModalOpen(true);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
                  title="اکسپورت اکسل و PDF فاکتورها و حواله‌های خروج"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>گزارش فاکتورها و حواله‌ها</span>
                </button>
              )}
            </div>
          </div>

            {filteredExitSlips.length === 0 ? (
              <div className="text-center py-12 text-slate-400 p-4 space-y-2">
                <Truck className="w-10 h-10 mx-auto text-slate-300 stroke-1" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">هیچ برگ خروجی با این مشخصات یافت نشد.</p>
                <p className="text-xs text-slate-400">
                  {invoices.length === 0
                    ? 'ابتدا در بخش صدور فاکتور، یک فاکتور صادر نمایید تا برگ خروج آن در این قسمت ایجاد شود.'
                    : 'فیلتر جستجو را پاک کنید تا کلیه حواله‌ها نمایش داده شوند.'}
                </p>
              </div>
            ) : (
              <>
                {/* Mobile View: Ultra-Clean 2-Row Cards */}
                <div className="block sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
                  {paginateArray(filteredExitSlips, slipsPage, slipsPageSize).map((inv: any) => {
                    const slipLog = getResolvedSlipLog(inv);
                    const slipProgress = getExitSlipItemProgress(inv, slipLog, products);
                    const isDelivered = slipProgress.status === 'delivered';
                    const isPartial = slipProgress.status === 'partial';
                    const slipNumber = slipLog.slipNumber || inv.invoiceNumber;

                    return (
                      <div 
                        key={inv.id} 
                        onClick={() => setDetailSlipInvoice(inv)}
                        className="p-3.5 space-y-2.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer active:bg-slate-100"
                      >
                        {/* Row 1: Number, Date, and Delivery Status */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-black text-slate-900 dark:text-slate-100 text-sm bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700/80" title="شماره حواله">
                              {toPersianDigits(slipNumber)}
                            </span>
                            {slipLog.slipNumber && slipLog.slipNumber !== inv.invoiceNumber && (
                              <span className="text-[10px] text-slate-400 font-mono">
                                (فاکتور: {toPersianDigits(inv.invoiceNumber)})
                              </span>
                            )}
                            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                              {toPersianDigits(inv.date)}
                            </span>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded-full font-bold text-[10px] flex items-center gap-1 border shrink-0 ${
                              isDelivered
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80'
                                : isPartial
                                  ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-700/80'
                                  : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/80'
                            }`}
                          >
                            {isDelivered ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                <span>تحویل شد</span>
                              </>
                            ) : isPartial ? (
                              <>
                                <Layers className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                                <span>جزئی ({toPersianDigits(slipProgress.totalDelivered)}/{toPersianDigits(slipProgress.totalOrdered)})</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                <span>در انتظار تحویل</span>
                              </>
                            )}
                          </span>
                        </div>

                        {/* Row 2: Customer Name and Details Button */}
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-xs">
                          <div className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[200px]" title={inv.customerName}>
                            {inv.customerName}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDetailSlipInvoice(inv);
                              }}
                              className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>جزئیات</span>
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenExitSlip(inv);
                              }}
                              title="چاپ برگه خروج"
                              className="p-1 text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded-lg transition-colors cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop View: Ultra-Clean Single-Row Table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80 select-none">
                        <th className="py-3.5 px-3 font-bold text-center w-12">#</th>
                        <th className="py-3.5 px-3 font-bold">شماره حواله</th>
                        <th className="py-3.5 px-3 font-bold">خریدار / تحویل‌گیرنده</th>
                        <th className="py-3.5 px-3 font-bold">تاریخ صدور</th>
                        <th className="py-3.5 px-3 font-bold text-center">وضعیت تحویل بار</th>
                        <th className="py-3.5 px-3 font-bold text-center w-36">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paginateArray(filteredExitSlips, slipsPage, slipsPageSize).map((inv: any, index: number) => {
                        const globalIndex = slipsPageSize > 0 ? (slipsPage - 1) * slipsPageSize + index : index;
                        const slipLog = getResolvedSlipLog(inv);
                        const slipProgress = getExitSlipItemProgress(inv, slipLog, products);
                        const isDelivered = slipProgress.status === 'delivered';
                        const isPartial = slipProgress.status === 'partial';
                        const slipNumber = slipLog.slipNumber || inv.invoiceNumber;

                        return (
                          <tr 
                            key={inv.id} 
                            onClick={() => setDetailSlipInvoice(inv)}
                            className={`${globalIndex % 2 === 1 ? 'bg-slate-50/70 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'} hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer group`}
                          >
                            {/* Row index */}
                            <td className="py-3.5 px-3 text-center text-slate-400 font-mono font-bold text-[11px]">
                              {toPersianDigits(globalIndex + 1)}
                            </td>

                            {/* Slip Number */}
                            <td className="py-3.5 px-3">
                              <div className="flex items-center gap-1.5 font-mono font-black text-slate-900 dark:text-slate-100 text-xs">
                                <span className="bg-slate-100 dark:bg-slate-800 group-hover:bg-white dark:group-hover:bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700/80">
                                  {toPersianDigits(slipNumber)}
                                </span>
                                {slipLog.slipNumber && slipLog.slipNumber !== inv.invoiceNumber && (
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    (فاکتور: {toPersianDigits(inv.invoiceNumber)})
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Customer Name */}
                            <td className="py-3.5 px-3">
                              <div className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-xs" title={inv.customerName}>
                                {inv.customerName}
                              </div>
                            </td>

                            {/* Issue Date */}
                            <td className="py-3.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap text-xs">
                              {toPersianDigits(inv.date)}
                            </td>

                            {/* Delivery Status */}
                            <td className="py-3.5 px-3 text-center whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold text-[11px] border ${
                                  isDelivered
                                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80'
                                    : isPartial
                                      ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-700/80'
                                      : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/80'
                                }`}
                              >
                                {isDelivered ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                    <span>تحویل شد</span>
                                  </>
                                ) : isPartial ? (
                                  <>
                                    <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                                    <span>تحویل جزئی ({toPersianDigits(slipProgress.totalDelivered)} از {toPersianDigits(slipProgress.totalOrdered)})</span>
                                  </>
                                ) : (
                                  <>
                                    <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                    <span>در انتظار تحویل</span>
                                  </>
                                )}
                              </span>
                            </td>

                            {/* Actions */}
                            <td className="py-3.5 px-3 text-center whitespace-nowrap">
                              <div className="flex items-center justify-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={() => setDetailSlipInvoice(inv)}
                                  className="px-2.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                                  title="مشاهده جزئیات کامل، خودرو و اقلام حواله خروج"
                                >
                                  <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                  <span>مشاهده جزئیات</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleOpenExitSlip(inv)}
                                  className="p-2 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                                  title="چاپ برگه خروج"
                                >
                                  <Printer className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {filteredExitSlips.length > 0 && (
                  <div className="p-3 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40">
                    <SmartPagination
                      currentPage={slipsPage}
                      totalItems={filteredExitSlips.length}
                      pageSize={slipsPageSize}
                      onPageChange={setSlipsPage}
                      onPageSizeChange={setSlipsPageSize}
                      itemLabel="حواله خروج"
                    />
                  </div>
                )}
              </>
            )}
        </div>
      )}

    </>
  );
}
