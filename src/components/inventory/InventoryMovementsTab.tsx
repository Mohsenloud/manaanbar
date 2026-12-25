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

export function renderInventoryMovementsTab(ctx: any) {
  const {
    activeSubTab,
    movements,
    movementsPage,
    movementsPageSize,
    movementSort,
    setMovementSort,
    setMovementsPage,
    setMovementsPageSize,
    sortedMovements,
  } = ctx;

  return (
    <>
      {activeSubTab === 'movements' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="p-3.5 sm:p-4 border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">کاردکس و لاگ گردش انبار</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">تمامی ورود، خروج و کسر خودکار انبار توسط فاکتورها</p>
            </div>
            <div
              className={`flex items-center gap-1 text-xs rounded-xl px-2.5 py-1.5 shadow-2xs border transition-colors self-start sm:self-auto ${
                movementSort !== 'newest'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700/80 text-emerald-800 dark:text-emerald-200'
                  : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'
              }`}
            >
              <ArrowUpDown
                className={`w-3.5 h-3.5 shrink-0 ${
                  movementSort !== 'newest' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                }`}
              />
              <select
                id="movement-sort-select"
                value={movementSort}
                onChange={(e) => setMovementSort(e.target.value)}
                className="bg-transparent font-medium outline-none cursor-pointer text-xs truncate"
                title="مرتب‌سازی گردش انبار"
              >
                <option value="newest">مرتب‌سازی: جدیدترین</option>
                <option value="oldest">قدیمی‌ترین</option>
                <option value="product_asc">نام کالا (الف تا ی)</option>
                <option value="qty_desc">بیشترین تغییر مقدار</option>
                <option value="qty_asc">کمترین تغییر مقدار</option>
                <option value="stock_desc">بیشترین مانده انبار</option>
                <option value="type_asc">نوع تراکنش</option>
              </select>
            </div>
          </div>

          {/* Mobile View: Movements Cards (Hidden on Desktop) */}
          <div className="block sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {movements.length === 0 ? (
              <div className="text-center py-8 text-slate-400 p-4">
                هیچ تراکنشی در انبار ثبت نشده است.
              </div>
            ) : (
              paginateArray(sortedMovements, movementsPage, movementsPageSize).map((mov: any, index: number) => {
                const isPositive = mov.quantity > 0;
                return (
                  <div key={mov.id} className={`p-3.5 space-y-2 ${index % 2 === 1 ? 'bg-slate-50/85 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'} hover:bg-slate-100/60 dark:hover:bg-slate-800 transition-colors`}>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-xs">{mov.productName}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold text-[10px] ${
                          mov.type === 'sale'
                            ? 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300'
                            : mov.type === 'purchase'
                            ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                            : mov.type === 'return'
                            ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {mov.type === 'sale'
                          ? 'کسر با فروش'
                          : mov.type === 'purchase'
                          ? 'ورود (خرید)'
                          : mov.type === 'return'
                          ? 'مرجوعی'
                          : 'تعدیل دستی'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800/70 p-2 rounded-lg border border-slate-100 dark:border-slate-800">
                      <div>
                        <span className="text-[10px] text-slate-400 block">تغییر موجودی:</span>
                        <span className={`font-black font-mono ${isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {isPositive ? `+${toPersianDigits(mov.quantity)}` : toPersianDigits(mov.quantity)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block">مانده انبار:</span>
                        <span className="font-bold font-mono text-slate-800 dark:text-slate-100">
                          {toPersianDigits(mov.remainingStock)}
                        </span>
                      </div>
                      <div className="text-left">
                        <span className="text-[10px] text-slate-400 block">تاریخ:</span>
                        <span className="font-mono text-slate-600 dark:text-slate-300 text-[11px]">
                          {mov.date}
                        </span>
                      </div>
                    </div>

                    {(mov.invoiceNumber || mov.note) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between pt-0.5">
                        {mov.invoiceNumber && (
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            فاکتور شماره: {toPersianDigits(mov.invoiceNumber)}
                          </span>
                        )}
                        {mov.note && <span className="text-slate-400 truncate">{mov.note}</span>}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop View: Table (Hidden on Mobile) */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                  <th className="p-3.5 font-bold">تاریخ</th>
                  <th className="p-3.5 font-bold">نام کالا</th>
                  <th className="p-3.5 font-bold">نوع تراکنش</th>
                  <th className="p-3.5 font-bold text-center">تعداد تغییر</th>
                  <th className="p-3.5 font-bold text-center">مانده موجودی</th>
                  <th className="p-3.5 font-bold">ارجاع / فاکتور</th>
                  <th className="p-3.5 font-bold">توضیحات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-slate-400">
                      هیچ تراکنشی در انبار ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  paginateArray(sortedMovements, movementsPage, movementsPageSize).map((mov: any, index: number) => {
                    const isPositive = mov.quantity > 0;
                    return (
                      <tr key={mov.id} className={`${index % 2 === 1 ? 'bg-slate-50/80 dark:bg-slate-800/70' : 'bg-white dark:bg-slate-900'} hover:bg-slate-100/70 dark:hover:bg-slate-800 transition-colors`}>
                        <td className="p-3.5 text-slate-600 dark:text-slate-300 font-mono">{mov.date}</td>
                        <td className="p-3.5 font-bold text-slate-900 dark:text-slate-100">{mov.productName}</td>
                        <td className="p-3.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-md font-semibold text-[11px] ${
                              mov.type === 'sale'
                                ? 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300'
                                : mov.type === 'purchase'
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                : mov.type === 'return'
                                ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {mov.type === 'sale'
                              ? 'کسر با فروش'
                              : mov.type === 'purchase'
                              ? 'ورود به انبار (خرید)'
                              : mov.type === 'return'
                              ? 'مرجوعی به انبار'
                              : 'تعدیل دستی'}
                          </span>
                        </td>
                        <td className="p-3.5 text-center font-bold font-mono">
                          <span className={isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            {isPositive ? `+${toPersianDigits(mov.quantity)}` : toPersianDigits(mov.quantity)}
                          </span>
                        </td>
                        <td className="p-3.5 text-center font-bold text-slate-800 dark:text-slate-100 font-mono">
                          {toPersianDigits(mov.remainingStock)}
                        </td>
                        <td className="p-3.5 text-slate-600 dark:text-slate-300">
                          {mov.invoiceNumber ? (
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              فاکتور {toPersianDigits(mov.invoiceNumber)}
                            </span>
                          ) : (
                            '---'
                          )}
                        </td>
                        <td className="p-3.5 text-slate-500 dark:text-slate-400 text-[11px]">{mov.note}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {movements.length > 0 && (
            <div className="p-3 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40">
              <SmartPagination
                currentPage={movementsPage}
                totalItems={movements.length}
                pageSize={movementsPageSize}
                onPageChange={setMovementsPage}
                onPageSizeChange={setMovementsPageSize}
                itemLabel="تراکنش"
              />
            </div>
          )}
        </div>
      )}

    </>
  );
}
