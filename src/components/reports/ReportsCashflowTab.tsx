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

export function renderReportsCashflowTab(ctx: any) {
  const {
    activeSubTab,
    financialAnalytics,
    key,
    setActiveSubTab,
    setMatrixViewMode,
    setSelectedCustomerKey,
    setSelectedProductKey,
    settings,
  } = ctx;

  return (
    <>
      {activeSubTab === 'cashflow' && (
        <div className="space-y-5">
          {/* Payment Status Breakdown Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">فاکتورهای تسویه کامل</div>
                <div className="text-lg font-black text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
                  {toPersianDigits(financialAnalytics.paidInvoicesCount)} فاکتور
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                  مجموع وصولی کل: {formatPrice(financialAnalytics.totalCollected, settings.currency)}
                </div>
              </div>
              <span className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-5 h-5" />
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">فاکتورهای دارای پرداخت جزئی</div>
                <div className="text-lg font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                  {toPersianDigits(financialAnalytics.partialInvoicesCount)} فاکتور
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  بخشی نقد و بخشی در حساب بدهکاری
                </div>
              </div>
              <span className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400">
                <Clock className="w-5 h-5" />
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">فاکتورهای نسیه / تسویه‌نشده</div>
                <div className="text-lg font-black text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
                  {toPersianDigits(financialAnalytics.unpaidInvoicesCount)} فاکتور
                </div>
                <div className="text-[11px] text-rose-600 dark:text-rose-400 font-bold mt-0.5 tabular-nums">
                  مانده مطالبات: {formatPrice(financialAnalytics.totalReceivables, settings.currency)}
                </div>
              </div>
              <span className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Payment Methods Breakdown */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">تفکیک روش‌های پرداخت در فاکتورها</h3>
                <span className="text-xs text-slate-400">بر اساس مبلغ فاکتورهای قطعی</span>
              </div>

              {financialAnalytics.paymentMethodList.length === 0 ? (
                <div className="text-center py-8 text-slate-400 text-xs">
                  فاکتوری در این بازه ثبت نشده است.
                </div>
              ) : (
                <div className="space-y-3 tabular-nums">
                  {financialAnalytics.paymentMethodList.map((pm: any) => {
                    const share =
                      financialAnalytics.grossSalesTotal > 0
                        ? Math.round((pm.amount / financialAnalytics.grossSalesTotal) * 100)
                        : 0;
                    return (
                      <div key={pm.label} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-700/60">
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            {pm.label}{' '}
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              ({toPersianDigits(pm.count)} فاکتور)
                            </span>
                          </span>
                          <span className="font-black text-slate-900 dark:text-slate-100">
                            {formatPrice(pm.amount, settings.currency)} ({toPersianDigits(share)}٪)
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-600 rounded-full"
                            style={{ width: `${Math.max(3, share)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Top Customers & Debtors */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">مشتریان برتر و وضعیت بدهی فاکتورها</h3>
                </div>
                <span className="text-xs text-slate-400">بر اساس حجم خرید در دوره</span>
              </div>

              {financialAnalytics.topCustomers.length === 0 ? (
                <div className="text-center py-8 text-slate-400 text-xs">
                  سابقه‌ای برای مشتریان در این بازه ثبت نشده است.
                </div>
              ) : (
                <div className="space-y-2.5 tabular-nums">
                  {financialAnalytics.topCustomers.slice(0, 6).map((cust: any, i: any) => (
                    <div
                      key={cust.id}
                      className="flex items-center justify-between p-3 rounded-xl bg-slate-50/70 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                          {toPersianDigits(i + 1)}. {cust.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                          <span>
                            {toPersianDigits(cust.invoicesCount)} فاکتور · دریافتی:{' '}
                            {formatPrice(cust.totalPaid, settings.currency)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomerKey(cust.id);
                              setSelectedProductKey('ALL');
                              setMatrixViewMode('by_customer');
                              setActiveSubTab('product_customer');
                            }}
                            className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200 font-bold underline cursor-pointer"
                          >
                            اقلام خریداری‌شده
                          </button>
                        </div>
                      </div>
                      <div className="text-left shrink-0 mr-2">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          خرید: {formatPrice(cust.totalPurchased, settings.currency)}
                        </div>
                        <div
                          className={`text-[11px] font-bold mt-0.5 ${
                            cust.totalDebt > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {cust.totalDebt > 0
                            ? `مانده بدهی: ${formatPrice(cust.totalDebt, settings.currency)}`
                            : 'تسویه کامل'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          SUB-TAB 5: WAREHOUSE VALUATION & HEALTH (ارزش‌گذاری و سلامت انبار)
         =================================================================== */}

    </>
  );
}
