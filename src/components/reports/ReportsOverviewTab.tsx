import React, { useState, useMemo } from 'react';
import type { ItemSortMode } from '../ReportsDashboard';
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

export function renderReportsOverviewTab(ctx: any) {
  const {
    activeSubTab,
    canViewBuyPrices,
    currentUser,
    debtorsCreditorsAnalytics,
    financialAnalytics,
    handleInspectProductBuyers,
    itemSortMode,
    key,
    onOpenInventory,
    periodPurchaseInvoices,
    proformaInvoices,
    setActiveSubTab,
    setDcStatusFilter,
    setItemSortMode,
    settings,
    sortedItems,
    warehouseAnalytics,
  } = ctx;

  return (
    <>
      {activeSubTab === 'overview' && (
        <div className="space-y-5">
          {/* Secondary Operational Strip */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-100 dark:divide-slate-800">
            <div className="flex items-center justify-between sm:px-3 pt-2 sm:pt-0">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">تفکیک فروش کالا و خدمات</div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 mt-1 tabular-nums">
                  کالا: {formatPrice(financialAnalytics.goodsRevenue, settings.currency)}
                </div>
                <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold mt-0.5 tabular-nums">
                  خدمات: {formatPrice(financialAnalytics.serviceRevenue, settings.currency)}
                </div>
              </div>
              <ShoppingBag className="w-4 h-4 text-slate-400 shrink-0" />
            </div>

            <div className="flex items-center justify-between sm:px-3 pt-2 sm:pt-0">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">تخفیفات و مالیات دوره</div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 mt-1 tabular-nums">
                  تخفیف: {formatPrice(financialAnalytics.totalDiscountsGiven, settings.currency)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  مالیات: {formatPrice(financialAnalytics.totalTaxCollected, settings.currency)}
                </div>
              </div>
              <PieChart className="w-4 h-4 text-slate-400 shrink-0" />
            </div>

            <div className="flex items-center justify-between sm:px-3 pt-2 sm:pt-0">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">پیش‌فاکتورهای باز (تبدیل‌نشده)</div>
                <div className="text-xs font-bold text-amber-700 dark:text-amber-300 mt-1 tabular-nums">
                  {formatPrice(financialAnalytics.proformaTotalValue, settings.currency)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  تعداد: {toPersianDigits(proformaInvoices.length)} پیش‌فاکتور در انتظار
                </div>
              </div>
              <FileText className="w-4 h-4 text-amber-500 shrink-0" />
            </div>

            <div className="flex items-center justify-between sm:px-3 pt-2 sm:pt-0">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">فاکتورهای خرید تامین‌کنندگان</div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 mt-1 tabular-nums">
                  {canViewBuyPrices ? formatPrice(financialAnalytics.totalPurchaseSpend, settings.currency) : 'محرمانه'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  ثبت‌شده: {toPersianDigits(periodPurchaseInvoices.length)} فاکتور خرید
                </div>
              </div>
              <Layers className="w-4 h-4 text-slate-400 shrink-0" />
            </div>
          </div>

          {/* Two Column Section: Top Products & Critical Low Stock */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Top Selling & Most Profitable Products */}
            <div
              id="reports-top-selling-card"
              className="p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex flex-col justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-500" />
                    <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">برترین اقلام فروش‌رفته</h3>
                  </div>

                  <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
                    {(
                      [
                        ...(canViewBuyPrices ? [{ id: 'profit' as ItemSortMode, label: 'بیشترین سود' }] : []),
                        { id: 'revenue', label: 'مبلغ فروش' },
                        { id: 'quantity', label: 'تعداد' },
                      ] as { id: ItemSortMode; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setItemSortMode(m.id)}
                        className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                          itemSortMode === m.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {sortedItems.length === 0 ? (
                  <div className="text-center py-10 text-slate-400 text-xs">
                    در این بازه زمانی هنوز فاکتور فروش قطعی ثبت نشده است.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {sortedItems.slice(0, 6).map((item: any, idx: any) => (
                      <div
                        key={item.key}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50/70 dark:bg-slate-800/60 hover:bg-slate-100/80 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 transition-colors text-xs"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-6 h-6 rounded-lg bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center text-[11px] shrink-0 tabular-nums">
                            {toPersianDigits(idx + 1)}
                          </span>
                          <div className="min-w-0">
                            <h4 className="font-bold text-slate-800 dark:text-slate-100 truncate">{item.name}</h4>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                              <span>
                                فروش: <strong className="text-slate-700 dark:text-slate-200">{toPersianDigits(item.quantity)}</strong> {item.unit}
                              </span>
                              <span>·</span>
                              <span>به {toPersianDigits(item.uniqueBuyersCount)} شخص</span>
                              <span>·</span>
                              <button
                                type="button"
                                onClick={() => handleInspectProductBuyers(item.key)}
                                className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200 font-bold underline cursor-pointer"
                              >
                                مشاهده خریداران
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="text-left shrink-0 mr-2 tabular-nums">
                          {canViewBuyPrices ? (
                            <>
                              <div className="font-bold text-emerald-700 dark:text-emerald-300">
                                سود: {formatPrice(item.netProfit, settings.currency)}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                حاشیه سود: {toPersianDigits(item.marginPercent)}٪
                              </div>
                            </>
                          ) : (
                            <div className="font-bold text-slate-800 dark:text-slate-100">
                              فروش: {formatPrice(item.netRevenue, settings.currency)}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {sortedItems.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('product_customer')}
                    className="text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 transition-colors cursor-pointer"
                  >
                    گزارش فروش هر کالا به اشخاص ←
                  </button>
                  {canViewBuyPrices && (
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('profitability')}
                      className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200 transition-colors cursor-pointer"
                    >
                      جدول کامل سودآوری ({toPersianDigits(sortedItems.length)} مورد) ←
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Low Stock Warning & Replenish List (Physical Goods Only) */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-100 dark:border-rose-900/50 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className="font-extrabold text-slate-800 dark:text-slate-100 text-sm">
                        کالاهای نیازمند تامین فوری انبار
                      </h3>
                      <span className="text-[11px] text-slate-400 font-medium">
                        فقط کالاهای فیزیکی که موجودی آن‌ها به زیر حداقل مجاز رسیده است
                      </span>
                    </div>
                  </div>
                  {(!currentUser || isTabPermitted('inventory', currentUser, settings)) && (
                    <button
                      type="button"
                      onClick={onOpenInventory}
                      className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 px-3 py-1.5 rounded-xl transition-colors cursor-pointer shrink-0"
                    >
                      {isReadOnlyUser(currentUser) ? 'مشاهده انبار' : 'مدیریت انبار'}
                    </button>
                  )}
                </div>

                {warehouseAnalytics.lowStockList.length === 0 ? (
                  <div className="text-center py-10 text-emerald-600 dark:text-emerald-400 text-xs font-medium">
                    تمامی کالاهای فیزیکی انبار موجودی کافی و بالاتر از نقطه سفارش دارند.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {warehouseAnalytics.lowStockList.slice(0, 6).map((prod: any) => (
                      <div
                        key={prod.id}
                        className="flex items-center justify-between p-3 rounded-xl bg-amber-50/40 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/70 text-xs"
                      >
                        <div className="min-w-0">
                          <h4 className="font-bold text-slate-800 dark:text-slate-100 truncate">{prod.name}</h4>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            <span>کد: {prod.code}</span>
                            <span>·</span>
                            <span>
                              حداقل مجاز: {toPersianDigits(prod.minStockAlert)} {prod.unit}
                            </span>
                          </div>
                        </div>

                        <div className="text-left shrink-0 mr-2 tabular-nums">
                          <span
                            className={`font-bold text-xs ${
                              prod.stock === 0 ? 'text-rose-700 dark:text-rose-300' : 'text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {prod.stock === 0
                              ? 'ناموجود (۰)'
                              : `مانده: ${toPersianDigits(prod.stock)} ${prod.unit}`}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {warehouseAnalytics.lowStockList.length > 6 && (
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('warehouse')}
                    className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200 transition-colors cursor-pointer"
                  >
                    مشاهده تمام {toPersianDigits(warehouseAnalytics.lowStockList.length)} کالای دارای کسری ←
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Quick Summary Card for Debtors & Creditors in Overview */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 rounded-xl">
                  <Scale className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-800 dark:text-slate-100">وضعیت کلی بدهکاران و بستانکاران (کل دوره فعالیت)</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    تراز لحظه‌ای مطالبات از مشتریان بدهکار و بدهی به تامین‌کنندگان و اشخاص بستانکار
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveSubTab('debtors_creditors')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200/60 transition-colors cursor-pointer self-start sm:self-auto"
              >
                <Scale className="w-3.5 h-3.5" />
                <span>مشاهده لیست کامل بدهکاران و بستانکاران ←</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
              <div
                onClick={() => {
                  setDcStatusFilter('debtors');
                  setActiveSubTab('debtors_creditors');
                }}
                className="p-4 rounded-xl bg-rose-50/60 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-800/60 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-rose-800 dark:text-rose-300">مجموع مطالبات از بدهکاران (طلب ما)</span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300">
                    {toPersianDigits(debtorsCreditorsAnalytics.debtorsCount)} نفر
                  </span>
                </div>
                <div className="text-lg font-black text-rose-700 dark:text-rose-300">
                  {formatPrice(debtorsCreditorsAnalytics.totalReceivablesFromDebtors, settings.currency)}
                </div>
              </div>

              <div
                onClick={() => {
                  setDcStatusFilter('creditors');
                  setActiveSubTab('debtors_creditors');
                }}
                className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/60 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">مجموع بدهی به بستانکاران (بدهی ما)</span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                    {toPersianDigits(debtorsCreditorsAnalytics.creditorsCount)} نفر
                  </span>
                </div>
                <div className="text-lg font-black text-emerald-700 dark:text-emerald-300">
                  {formatPrice(debtorsCreditorsAnalytics.totalPayablesToCreditors, settings.currency)}
                </div>
              </div>

              <div
                onClick={() => {
                  setDcStatusFilter('all_active');
                  setActiveSubTab('debtors_creditors');
                }}
                className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 hover:bg-slate-100/70 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">تراز خالص (مطالبات منهای بدهی‌ها)</span>
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                    debtorsCreditorsAnalytics.netOverallBalance >= 0
                      ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                      : 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300'
                  }`}>
                    {debtorsCreditorsAnalytics.netOverallBalance > 0
                      ? 'تراز مثبت (طلبکاریم)'
                      : debtorsCreditorsAnalytics.netOverallBalance < 0
                      ? 'تراز منفی (بدهکاریم)'
                      : 'تراز صفر'}
                  </span>
                </div>
                <div className={`text-lg font-black ${
                  debtorsCreditorsAnalytics.netOverallBalance >= 0 ? 'text-indigo-700 dark:text-indigo-300' : 'text-amber-700 dark:text-amber-300'
                }`}>
                  {formatPrice(Math.abs(debtorsCreditorsAnalytics.netOverallBalance), settings.currency)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          SUB-TAB: DEBTORS & CREDITORS LIST (لیست بدهکاران و بستانکاران)
         =================================================================== */}

    </>
  );
}
