import React, { useState, useMemo } from 'react';
import type { ItemTypeFilter, ItemSortMode } from '../ReportsDashboard';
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

export function renderReportsProfitabilityTab(ctx: any) {
  const {
    activeSubTab,
    canViewBuyPrices,
    handleInspectProductBuyers,
    itemSearchQuery,
    itemSortMode,
    itemTypeFilter,
    key,
    profitPage,
    profitPageSize,
    setItemSearchQuery,
    setItemSortMode,
    setItemTypeFilter,
    setProfitPage,
    setProfitPageSize,
    settings,
    sortedItems,
  } = ctx;

  return (
    <>
      {activeSubTab === 'profitability' && canViewBuyPrices && (
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100">
                جدول تحلیل سودآوری تفکیکی کالاها و خدمات فروخته‌شده
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                مبالغ فروش پس از کسر تخفیف ردیف و سهم تخفیف کلی فاکتور محاسبه شده‌اند (با کلیک روی «خریداران» لیست اشخاص خریدار هر کالا را ببینید)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Search Box */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={itemSearchQuery}
                  onChange={(e) => setItemSearchQuery(e.target.value)}
                  placeholder="جستجوی نام یا کد کالا..."
                  className="pr-8 pl-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 outline-none w-48"
                />
              </div>

              {/* Type Filter */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                {(
                  [
                    { id: 'all', label: 'همه' },
                    { id: 'goods', label: 'کالاها' },
                    { id: 'services', label: 'خدمات' },
                  ] as { id: ItemTypeFilter; label: string }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setItemTypeFilter(t.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      itemTypeFilter === t.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Sort Mode */}
              <select
                value={itemSortMode}
                onChange={(e) => setItemSortMode(e.target.value as ItemSortMode)}
                className="px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
              >
                <option value="profit">مرتب‌سازی: بیشترین سود خالص</option>
                <option value="revenue">مرتب‌سازی: بیشترین مبلغ فروش</option>
                <option value="quantity">مرتب‌سازی: بیشترین تعداد فروش</option>
                <option value="margin">مرتب‌سازی: بالاترین درصد حاشیه سود</option>
              </select>
            </div>
          </div>

          {sortedItems.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-xs">
              موردی مطابق با فیلتر انتخابی یافت نشد.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 bg-slate-50/80 dark:bg-slate-800/70">
                    <th className="py-3 px-3 font-bold w-10">#</th>
                    <th className="py-3 px-3 font-bold">شرح کالا / خدمت</th>
                    <th className="py-3 px-3 font-bold">تعداد فروش</th>
                    <th className="py-3 px-3 font-bold">فروش خالص ({settings.currency})</th>
                    <th className="py-3 px-3 font-bold">بهای تمام‌شده ({settings.currency})</th>
                    <th className="py-3 px-3 font-bold">سود خالص ({settings.currency})</th>
                    <th className="py-3 px-3 font-bold w-32">حاشیه سود</th>
                    <th className="py-3 px-3 font-bold text-center">خریداران</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {paginateArray(sortedItems, profitPage, profitPageSize).map((item: any, idx: number) => {
                    const globalIndex = profitPageSize > 0 ? (profitPage - 1) * profitPageSize + idx : idx;
                    return (
                    <tr key={item.key} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition-colors">
                      <td className="py-3 px-3 font-bold text-slate-400">
                        {toPersianDigits(globalIndex + 1)}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-800 dark:text-slate-100">{item.name}</div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                          <span>کد: {item.code}</span>
                          <span>·</span>
                          <span>{item.isService ? 'خدمات' : 'کالای فیزیکی'}</span>
                          <span>·</span>
                          <span>در {toPersianDigits(item.invoiceCount)} فاکتور</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-700 dark:text-slate-200">
                        {toPersianDigits(item.quantity)} <span className="font-normal text-slate-500 dark:text-slate-400">{item.unit}</span>
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-800 dark:text-slate-100">
                        {formatPrice(item.netRevenue, '')}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {formatPrice(item.totalCost, '')}
                      </td>
                      <td
                        className={`py-3 px-3 font-black ${
                          item.netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatPrice(item.netProfit, '')}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                          <span className={item.marginPercent >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}>
                            {toPersianDigits(item.marginPercent)}٪
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              item.marginPercent >= 25
                                ? 'bg-emerald-500'
                                : item.marginPercent > 0
                                ? 'bg-blue-500'
                                : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(4, Math.abs(item.marginPercent)))}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleInspectProductBuyers(item.key)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold transition-colors cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>{toPersianDigits(item.uniqueBuyersCount)} شخص</span>
                        </button>
                      </td>
                    </tr>
                  );
                  })}
                </tbody>
              </table>
              <div className="mt-3">
                <SmartPagination
                  currentPage={profitPage}
                  totalItems={sortedItems.length}
                  pageSize={profitPageSize}
                  onPageChange={setProfitPage}
                  onPageSizeChange={setProfitPageSize}
                  itemLabel="کالا / خدمت"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          SUB-TAB 4: CASH FLOW & RECEIVABLES (جریان نقدینگی و مطالبات)
         =================================================================== */}

    </>
  );
}
