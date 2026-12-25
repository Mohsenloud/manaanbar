import React, { useState, useMemo } from 'react';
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

export function renderReportsWarehouseTab(ctx: any) {
  const {
    activeSubTab,
    canViewBuyPrices,
    key,
    setWarehouseHealthFilter,
    settings,
    warehouseAnalytics,
    warehouseHealthFilter,
  } = ctx;

  return (
    <>
      {activeSubTab === 'warehouse' && (
        <div className="space-y-5">
          {/* Warehouse Health Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 tabular-nums">
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400">کالاهای دارای موجودی کافی</div>
              <div className="text-lg font-black text-emerald-700 dark:text-emerald-300 mt-1">
                {toPersianDigits(warehouseAnalytics.healthyCount)} قلم کالا
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                مجموع واحد فیزیکی: {toPersianDigits(warehouseAnalytics.totalPhysicalUnits)}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400">کمبود موجودی (زیر نقطه سفارش)</div>
              <div className="text-lg font-black text-amber-600 dark:text-amber-400 mt-1">
                {toPersianDigits(warehouseAnalytics.lowStockOnlyCount)} قلم کالا
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">نیازمند سفارش‌گذاری</div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400">کالاهای ناموجود (موجودی صفر)</div>
              <div className="text-lg font-black text-rose-600 dark:text-rose-400 mt-1">
                {toPersianDigits(warehouseAnalytics.outOfStockCount)} قلم کالا
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">اتمام موجودی در انبار</div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400">کالاهای راکد (بدون سابقه فروش)</div>
              <div className="text-lg font-black text-purple-700 dark:text-purple-300 mt-1">
                {toPersianDigits(warehouseAnalytics.stagnantList.length)} قلم کالا
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">دارای موجودی اما بدون فروش</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Category Valuation Breakdown */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">
                  ارزش‌گذاری موجودی انبار به تفکیک دسته‌بندی
                </h3>
                <span className="text-xs text-slate-400">
                  {canViewBuyPrices ? 'بر اساس قیمت خرید و فروش' : 'بر اساس قیمت فروش'}
                </span>
              </div>

              {warehouseAnalytics.categoryBreakdown.length === 0 ? (
                <div className="text-center py-8 text-slate-400 text-xs">
                  کالای فیزیکی در انبار ثبت نشده است.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70">
                        <th className="py-2.5 px-2.5 font-bold">دسته‌بندی</th>
                        <th className="py-2.5 px-2.5 font-bold">اقلام</th>
                        {canViewBuyPrices && <th className="py-2.5 px-2.5 font-bold">ارزش خرید</th>}
                        <th className="py-2.5 px-2.5 font-bold">ارزش فروش</th>
                        {canViewBuyPrices && <th className="py-2.5 px-2.5 font-bold">سود بالقوه</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {warehouseAnalytics.categoryBreakdown.map((cat: any) => (
                        <tr key={cat.category} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/60">
                          <td className="py-2.5 px-2.5 font-bold text-slate-800 dark:text-slate-100">{cat.category}</td>
                          <td className="py-2.5 px-2.5 text-slate-600 dark:text-slate-300">
                            {toPersianDigits(cat.skuCount)} کالا ({toPersianDigits(cat.totalStock)})
                          </td>
                          {canViewBuyPrices && (
                            <td className="py-2.5 px-2.5 font-bold text-slate-800 dark:text-slate-100">
                              {formatPrice(cat.costValue, '')}
                            </td>
                          )}
                          <td className="py-2.5 px-2.5 text-slate-600 dark:text-slate-300">
                            {formatPrice(cat.salesValue, '')}
                          </td>
                          {canViewBuyPrices && (
                            <td className="py-2.5 px-2.5 font-bold text-emerald-700 dark:text-emerald-300">
                              {formatPrice(cat.potentialProfit, '')}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Actionable Stock Health List (Low Stock / Out of Stock / Stagnant) */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">بررسی وضعیت کالاهای خاص انبار</h3>
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setWarehouseHealthFilter('low_stock')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      warehouseHealthFilter === 'low_stock'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    کسری و ناموجود ({toPersianDigits(warehouseAnalytics.lowStockList.length)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWarehouseHealthFilter('stagnant')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      warehouseHealthFilter === 'stagnant'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    راکد بدون فروش ({toPersianDigits(warehouseAnalytics.stagnantList.length)})
                  </button>
                </div>
              </div>

              {warehouseHealthFilter === 'low_stock' ? (
                warehouseAnalytics.lowStockList.length === 0 ? (
                  <div className="text-center py-8 text-emerald-600 dark:text-emerald-400 text-xs">
                    هیچ کالایی دارای کسری موجودی نیست.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto pl-1 tabular-nums">
                    {warehouseAnalytics.lowStockList.map((item: any) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-800 dark:text-slate-100">{item.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            کد: {item.code} · حداقل مجاز: {toPersianDigits(item.minStockAlert)} {item.unit}
                          </div>
                        </div>
                        <span
                          className={`font-bold ${
                            item.stock === 0 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {item.stock === 0
                            ? 'ناموجود (۰)'
                            : `${toPersianDigits(item.stock)} ${item.unit}`}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              ) : warehouseAnalytics.stagnantList.length === 0 ? (
                <div className="text-center py-8 text-emerald-600 dark:text-emerald-400 text-xs">
                  تمامی کالاهای موجود در انبار حداقل یک بار سابقه فروش داشته‌اند.
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pl-1 tabular-nums">
                  {warehouseAnalytics.stagnantList.map((item: any) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-800 dark:text-slate-100">{item.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          کد: {item.code} · موجودی: {toPersianDigits(item.stock)} {item.unit}
                        </div>
                      </div>
                      <div className="text-left">
                        {canViewBuyPrices ? (
                          <div className="font-bold text-purple-700 dark:text-purple-300">
                            سرمایه: {formatPrice(item.tiedCapital, settings.currency)}
                          </div>
                        ) : (
                          <div className="text-slate-400 font-medium">محرمانه</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </>
  );
}
