import React, { useState, useMemo } from 'react';
import type { DcStatusFilter, DcRoleFilter, DcSortMode } from '../ReportsDashboard';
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

export function renderReportsDebtorsCreditorsTab(ctx: any) {
  const {
    activeSubTab,
    dcPage,
    dcPageSize,
    dcRoleFilter,
    dcSearchQuery,
    dcSortMode,
    dcStatusFilter,
    dcViewLayout,
    debtorsCreditorsAnalytics,
    entry,
    expandedDcPartyKey,
    handleExportDebtorsCreditorsExcel,
    key,
    onViewInvoice,
    setDcPage,
    setDcPageSize,
    setDcRoleFilter,
    setDcSearchQuery,
    setDcSortMode,
    setDcStatusFilter,
    setDcViewLayout,
    setExpandedDcPartyKey,
    setViewingPurchaseInvoice,
    settings,
  } = ctx;

  return (
    <>
      {activeSubTab === 'debtors_creditors' && (
        <div className="space-y-5">
          {/* 4 Top KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* 1. Total Receivables from Debtors */}
            <div
              onClick={() => setDcStatusFilter('debtors')}
              className={`p-5 rounded-2xl border transition-all cursor-pointer ${
                dcStatusFilter === 'debtors'
                  ? 'bg-rose-50/80 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700/80 ring-2 ring-rose-500/20 shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700/80 shadow-xs hover:border-rose-200'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  {debtorsCreditorsAnalytics.isFiltered ? 'مطالبات فیلتر شده (طلب ما)' : 'مجموع مطالبات از بدهکاران (طلب ما)'}
                </span>
                <div className="p-2 bg-rose-100/80 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 rounded-xl">
                  <ArrowUpRight className="w-4 h-4" />
                </div>
              </div>
              <div className="text-xl font-black text-rose-600 dark:text-rose-400">
                {formatPrice(
                  debtorsCreditorsAnalytics.isFiltered
                    ? debtorsCreditorsAnalytics.filteredReceivables
                    : debtorsCreditorsAnalytics.totalReceivablesFromDebtors,
                  settings.currency
                )}
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px]">
                <span className="font-bold text-rose-700 dark:text-rose-300 bg-rose-100/80 dark:bg-rose-950/70 px-2 py-0.5 rounded-md">
                  {toPersianDigits(
                    debtorsCreditorsAnalytics.isFiltered
                      ? debtorsCreditorsAnalytics.filteredDebtors.length
                      : debtorsCreditorsAnalytics.debtorsCount
                  )} طرف‌حساب بدهکار
                </span>
                <span className="text-slate-400">
                  {debtorsCreditorsAnalytics.isFiltered ? 'براساس جستجو' : 'اشخاص بدهکار به مجموعه'}
                </span>
              </div>
            </div>

            {/* 2. Total Payables to Creditors */}
            <div
              onClick={() => setDcStatusFilter('creditors')}
              className={`p-5 rounded-2xl border transition-all cursor-pointer ${
                dcStatusFilter === 'creditors'
                  ? 'bg-emerald-50/80 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700/80 ring-2 ring-emerald-500/20 shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700/80 shadow-xs hover:border-emerald-200'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  {debtorsCreditorsAnalytics.isFiltered ? 'بدهی‌های فیلتر شده (طلب از ما)' : 'مجموع بدهی به بستانکاران (طلب از ما)'}
                </span>
                <div className="p-2 bg-emerald-100/80 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 rounded-xl">
                  <ArrowDownLeft className="w-4 h-4" />
                </div>
              </div>
              <div className="text-xl font-black text-emerald-600 dark:text-emerald-400">
                {formatPrice(
                  debtorsCreditorsAnalytics.isFiltered
                    ? debtorsCreditorsAnalytics.filteredPayables
                    : debtorsCreditorsAnalytics.totalPayablesToCreditors,
                  settings.currency
                )}
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px]">
                <span className="font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-950/70 px-2 py-0.5 rounded-md">
                  {toPersianDigits(
                    debtorsCreditorsAnalytics.isFiltered
                      ? debtorsCreditorsAnalytics.filteredCreditors.length
                      : debtorsCreditorsAnalytics.creditorsCount
                  )} طرف‌حساب بستانکار
                </span>
                <span className="text-slate-400">
                  {debtorsCreditorsAnalytics.isFiltered ? 'براساس جستجو' : 'تامین‌کنندگان و بستانکاران'}
                </span>
              </div>
            </div>

            {/* 3. Net Overall Balance */}
            {(() => {
              const currentNetBalance = debtorsCreditorsAnalytics.isFiltered
                ? debtorsCreditorsAnalytics.filteredReceivables - debtorsCreditorsAnalytics.filteredPayables
                : debtorsCreditorsAnalytics.netOverallBalance;
              return (
                <div
                  onClick={() => setDcStatusFilter('all_active')}
                  className={`p-5 rounded-2xl border transition-all cursor-pointer ${
                    dcStatusFilter === 'all_active'
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/45 border-indigo-300 dark:border-indigo-700/80 ring-2 ring-indigo-500/20 shadow-sm'
                      : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700/80 shadow-xs hover:border-indigo-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                      {debtorsCreditorsAnalytics.isFiltered ? 'تراز خالص نتایج جستجو' : 'تراز خالص مطالبات و بدهی‌ها'}
                    </span>
                    <div className="p-2 bg-indigo-100/80 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 rounded-xl">
                      <Scale className="w-4 h-4" />
                    </div>
                  </div>
                  <div className={`text-xl font-black ${
                    currentNetBalance >= 0 ? 'text-indigo-700 dark:text-indigo-300' : 'text-amber-600 dark:text-amber-400'
                  }`}>
                    {formatPrice(Math.abs(currentNetBalance), settings.currency)}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[11px]">
                    <span className={`font-bold px-2 py-0.5 rounded-md ${
                      currentNetBalance > 0
                        ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                        : currentNetBalance < 0
                        ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}>
                      {currentNetBalance > 0
                        ? 'طلب خالص مجموعه'
                        : currentNetBalance < 0
                        ? 'بدهی خالص مجموعه'
                        : 'تراز خالص صفر'}
                    </span>
                    <span className="text-slate-400">
                      {debtorsCreditorsAnalytics.isFiltered ? 'بر اساس فیلتر جاری' : 'مطالبات منهای بدهی‌ها'}
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* 4. Settled Accounts */}
            <div
              onClick={() => setDcStatusFilter('settled')}
              className={`p-5 rounded-2xl border transition-all cursor-pointer ${
                dcStatusFilter === 'settled'
                  ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 ring-2 ring-slate-400/20 shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700/80 shadow-xs hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">طرف‌حساب‌های تسویه شده</span>
                <div className="p-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              <div className="text-xl font-black text-slate-700 dark:text-slate-200">
                {toPersianDigits(
                  debtorsCreditorsAnalytics.isFiltered
                    ? debtorsCreditorsAnalytics.filteredSettledCount
                    : debtorsCreditorsAnalytics.settledCount
                )} <span className="text-xs font-bold text-slate-400">نفر</span>
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px]">
                <span className="font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                  مانده حساب صفر
                </span>
                <span className="text-slate-400">
                  {debtorsCreditorsAnalytics.isFiltered
                    ? `از ${toPersianDigits(debtorsCreditorsAnalytics.filteredParties.length)} طرف‌حساب فیلتر شده`
                    : `از کل ${toPersianDigits(debtorsCreditorsAnalytics.allParties.length)} طرف‌حساب`}
                </span>
              </div>
            </div>
          </div>

          {/* Filter & Action Toolbar */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <Scale className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>گزارش جامع بدهکاران و بستانکاران (تراز حساب اشخاص، مشتریان و تامین‌کنندگان)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  محاسبه خودکار بر اساس کلیه فاکتورهای فروش، فاکتورهای خرید و خدمات، پرداخت‌ها، پیش‌پرداخت‌ها و ثبت‌های بدهکاری/بستانکاری
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Layout Toggle */}
                <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
                  <button
                    type="button"
                    onClick={() => setDcViewLayout('split')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      dcViewLayout === 'split'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-slate-100'
                    }`}
                  >
                    نمای تفکیکی (بدهکاران | بستانکاران)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDcViewLayout('table')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      dcViewLayout === 'table'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-slate-100'
                    }`}
                  >
                    جدول یکپارچه تراز حساب‌ها
                  </button>
                </div>

                {/* Excel Export Button */}
                <button
                  type="button"
                  onClick={handleExportDebtorsCreditorsExcel}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors shadow-xs cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>خروجی اکسل بدهکاران و بستانکاران</span>
                </button>
              </div>
            </div>

            {/* Filters Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
              {/* Search Box */}
              <div className="lg:col-span-4 relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={dcSearchQuery}
                  onChange={(e) => setDcSearchQuery(e.target.value)}
                  placeholder="جستجوی نام مشتری، تامین‌کننده، شماره تماس یا کد ملی..."
                  className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700/80 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 outline-none"
                />
              </div>

              {/* Status Filter Pills */}
              <div className="lg:col-span-4 flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl overflow-x-auto">
                {[
                  { id: 'all_active', label: 'بدهکاران و بستانکاران' },
                  { id: 'debtors', label: `فقط بدهکاران (${toPersianDigits(debtorsCreditorsAnalytics.debtorsCount)})` },
                  { id: 'creditors', label: `فقط بستانکاران (${toPersianDigits(debtorsCreditorsAnalytics.creditorsCount)})` },
                  { id: 'settled', label: 'تسویه‌شده' },
                  { id: 'all', label: 'همه' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDcStatusFilter(tab.id as DcStatusFilter)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                      dcStatusFilter === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Role Filter */}
              <div className="lg:col-span-2">
                <select
                  value={dcRoleFilter}
                  onChange={(e) => setDcRoleFilter(e.target.value as DcRoleFilter)}
                  className="w-full px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl outline-none focus:border-indigo-500"
                >
                  <option value="all">همه نقش‌ها (مشتری و تامین‌کننده)</option>
                  <option value="customer">فقط مشتریان (خریدار)</option>
                  <option value="supplier">فقط تامین‌کنندگان / خدماتی</option>
                </select>
              </div>

              {/* Sort Mode */}
              <div className="lg:col-span-2">
                <select
                  value={dcSortMode}
                  onChange={(e) => setDcSortMode(e.target.value as DcSortMode)}
                  className="w-full px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl outline-none focus:border-indigo-500"
                >
                  <option value="balance_abs">بیشترین مبلغ مانده</option>
                  <option value="debt_desc">بیشترین بدهکاری به ما</option>
                  <option value="credit_desc">بیشترین بستانکاری از ما</option>
                  <option value="turnover_desc">بیشترین حجم گردش مالی</option>
                  <option value="name_asc">حروف الفبا (نام)</option>
                </select>
              </div>
            </div>
          </div>

          {/* VIEW LAYOUT 1: SPLIT SIDE-BY-SIDE (DEBTORS vs CREDITORS) */}
          {dcViewLayout === 'split' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Right Column: DEBTORS (بدهکاران به مجموعه - طلب ما) */}
              {(dcStatusFilter === 'all_active' || dcStatusFilter === 'debtors' || dcStatusFilter === 'all') && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-rose-200/80 dark:border-rose-800/70 shadow-xs overflow-hidden flex flex-col">
                  <div className="p-4 sm:p-5 bg-gradient-to-l from-rose-50/90 dark:from-rose-950/50 to-white dark:to-slate-900 border-b border-rose-100 dark:border-rose-900/50 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2.5 bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 rounded-xl">
                        <ArrowUpRight className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-black text-rose-950 dark:text-rose-200 flex items-center gap-2">
                          <span>لیست بدهکاران (مطالبات ما از اشخاص)</span>
                          <span className="px-2 py-0.5 text-[11px] font-black rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300">
                            {toPersianDigits(debtorsCreditorsAnalytics.filteredDebtors.length)} نفر
                          </span>
                        </h4>
                        <p className="text-[11px] text-rose-700/80 mt-0.5">
                          اشخاص و مشتریانی که بابت فاکتورهای فروش یا بدهی ثبت‌شده به مجموعه بدهکارند
                        </p>
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="text-[10px] font-bold text-rose-600/80">جمع کل مطالبات نمایش داده شده</div>
                      <div className="text-sm sm:text-base font-black text-rose-700 dark:text-rose-300">
                        {formatPrice(
                          debtorsCreditorsAnalytics.filteredDebtors.reduce((s: any, p: any) => s + p.netBalance, 0),
                          settings.currency
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[680px] overflow-y-auto">
                    {debtorsCreditorsAnalytics.filteredDebtors.length === 0 ? (
                      <div className="p-10 text-center text-slate-400">
                        <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                        <p className="text-xs font-bold">هیچ طرف‌حساب بدهکاری با فیلترهای فعلی یافت نشد.</p>
                      </div>
                    ) : (
                      debtorsCreditorsAnalytics.filteredDebtors.map((party: any, idx: any) => {
                        const isExpanded = expandedDcPartyKey === party.key;
                        const sharePercent =
                          debtorsCreditorsAnalytics.totalReceivablesFromDebtors > 0
                            ? Math.round((party.netBalance / debtorsCreditorsAnalytics.totalReceivablesFromDebtors) * 100)
                            : 0;

                        return (
                          <div key={party.key} className="transition-colors hover:bg-rose-50/20 dark:hover:bg-rose-950/25">
                            <div
                              onClick={() => setExpandedDcPartyKey(isExpanded ? null : party.key)}
                              className="p-4 flex items-center justify-between gap-3 cursor-pointer"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <span className="w-6 h-6 rounded-lg bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                                  {toPersianDigits(idx + 1)}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-black text-slate-800 dark:text-slate-100 truncate">{party.name}</span>
                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                      {party.roleLabel}
                                    </span>
                                    {party.nationalId && (
                                      <span className="text-[10px] font-mono text-slate-400">کد: {toPersianDigits(party.nationalId)}</span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap">
                                    {party.phone && (
                                      <span className="inline-flex items-center gap-1">
                                        <Phone className="w-3 h-3 text-slate-400" />
                                        <span dir="ltr">{toPersianDigits(party.phone)}</span>
                                      </span>
                                    )}
                                    {party.salesCount > 0 && (
                                      <span>{toPersianDigits(party.salesCount)} فاکتور فروش</span>
                                    )}
                                    {party.lastActivityDate && (
                                      <span>آخرین گردش: {toPersianDigits(party.lastActivityDate)}</span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <div className="text-left">
                                  <div className="text-sm font-black text-rose-600 dark:text-rose-400">
                                    {formatPrice(party.netBalance, settings.currency)}
                                  </div>
                                  <div className="text-[10px] font-bold text-slate-400 flex items-center justify-end gap-1.5">
                                    <span>بدهکار ({toPersianDigits(sharePercent)}٪ از کل طلب)</span>
                                  </div>
                                </div>
                                <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                  {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                </div>
                              </div>
                            </div>

                            {/* Expandable Ledger Entries */}
                            {isExpanded && (
                              <div className="px-4 pb-4 pt-2 bg-slate-50/80 dark:bg-slate-800/70 border-t border-slate-100 dark:border-slate-800 space-y-3">
                                <div className="grid grid-cols-3 gap-2 text-center bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-700/70 text-xs">
                                  <div>
                                    <div className="text-[10px] text-slate-400 font-bold">جمع بدهکار (فاکتور فروش/بدهی)</div>
                                    <div className="font-black text-rose-600 dark:text-rose-400 mt-0.5">
                                      {formatPrice(party.totalDebit, settings.currency)}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[10px] text-slate-400 font-bold">جمع بستانکار (پرداختی/خرید)</div>
                                    <div className="font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                                      {formatPrice(party.totalCredit, settings.currency)}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[10px] text-slate-400 font-bold">مانده نهایی بدهکاری</div>
                                    <div className="font-black text-rose-700 dark:text-rose-300 mt-0.5">
                                      {formatPrice(party.netBalance, settings.currency)}
                                    </div>
                                  </div>
                                </div>

                                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-between">
                                  <span>ریز گردش حساب ({toPersianDigits(party.entries.length)} ردیف)</span>
                                  <span className="text-[10px] text-slate-400">نمایش گردش حساب طرف‌حساب</span>
                                </div>

                                <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                                  {[...party.entries].reverse().slice(0, 25).map((entry) => (
                                    <div
                                      key={entry.id}
                                      className="p-2.5 text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                                    >
                                      <div className="min-w-0">
                                        <div className="font-bold text-slate-700 dark:text-slate-200 truncate">{entry.description}</div>
                                        <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
                                          <span>{toPersianDigits(entry.date)}</span>
                                          {entry.paymentMethod && <span>• {entry.paymentMethod}</span>}
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0">
                                        <div className="text-left">
                                          {entry.debit > 0 ? (
                                            <span className="font-black text-rose-600 dark:text-rose-400">
                                              +{formatPrice(entry.debit, settings.currency)} (بدهکار)
                                            </span>
                                          ) : (
                                            <span className="font-black text-emerald-600 dark:text-emerald-400">
                                              -{formatPrice(entry.credit, settings.currency)} (بستانکار)
                                            </span>
                                          )}
                                          <div className="text-[10px] text-slate-400">
                                            مانده: {formatPrice(Math.abs(entry.balance), settings.currency)}{' '}
                                            {entry.balance > 0 ? 'بد' : entry.balance < 0 ? 'بس' : 'تسویه'}
                                          </div>
                                        </div>
                                        {entry.rawInvoice && onViewInvoice && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onViewInvoice(entry.rawInvoice!);
                                            }}
                                            className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer"
                                            title="مشاهده فاکتور فروش"
                                          >
                                            <Eye className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                        {entry.rawPurchaseInvoice && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setViewingPurchaseInvoice(entry.rawPurchaseInvoice!);
                                            }}
                                            className="p-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 cursor-pointer"
                                            title="مشاهده فاکتور خرید / خدمات"
                                          >
                                            <ReceiptText className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Left Column: CREDITORS (بستانکاران از مجموعه - بدهی ما) */}
              {(dcStatusFilter === 'all_active' || dcStatusFilter === 'creditors' || dcStatusFilter === 'all') && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/70 shadow-xs overflow-hidden flex flex-col">
                  <div className="p-4 sm:p-5 bg-gradient-to-l from-emerald-50/90 dark:from-emerald-950/50 to-white dark:to-slate-900 border-b border-emerald-100 dark:border-emerald-900/50 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2.5 bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 rounded-xl">
                        <ArrowDownLeft className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-black text-emerald-950 dark:text-emerald-200 flex items-center gap-2">
                          <span>لیست بستانکاران (بدهی ما به اشخاص و تامین‌کنندگان)</span>
                          <span className="px-2 py-0.5 text-[11px] font-black rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                            {toPersianDigits(debtorsCreditorsAnalytics.filteredCreditors.length)} نفر
                          </span>
                        </h4>
                        <p className="text-[11px] text-emerald-700/80 mt-0.5">
                          تامین‌کنندگان کالا/خدمات یا مشتریانی که دارای پیش‌پرداخت و طلب از مجموعه هستند
                        </p>
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="text-[10px] font-bold text-emerald-600/80">جمع کل بدهی نمایش داده شده</div>
                      <div className="text-sm sm:text-base font-black text-emerald-700 dark:text-emerald-300">
                        {formatPrice(
                          debtorsCreditorsAnalytics.filteredCreditors.reduce((s: any, p: any) => s + p.absBalance, 0),
                          settings.currency
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[680px] overflow-y-auto">
                    {debtorsCreditorsAnalytics.filteredCreditors.length === 0 ? (
                      <div className="p-10 text-center text-slate-400">
                        <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                        <p className="text-xs font-bold">هیچ طرف‌حساب بستانکاری با فیلترهای فعلی یافت نشد.</p>
                      </div>
                    ) : (
                      debtorsCreditorsAnalytics.filteredCreditors.map((party: any, idx: any) => {
                        const isExpanded = expandedDcPartyKey === party.key;
                        const absBalance = party.absBalance;
                        const sharePercent =
                          debtorsCreditorsAnalytics.totalPayablesToCreditors > 0
                            ? Math.round((absBalance / debtorsCreditorsAnalytics.totalPayablesToCreditors) * 100)
                            : 0;

                        return (
                          <div key={party.key} className="transition-colors hover:bg-emerald-50/20 dark:hover:bg-emerald-950/25">
                            <div
                              onClick={() => setExpandedDcPartyKey(isExpanded ? null : party.key)}
                              className="p-4 flex items-center justify-between gap-3 cursor-pointer"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <span className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                                  {toPersianDigits(idx + 1)}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-black text-slate-800 dark:text-slate-100 truncate">{party.name}</span>
                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                      {party.roleLabel}
                                    </span>
                                    {party.nationalId && (
                                      <span className="text-[10px] font-mono text-slate-400">کد: {toPersianDigits(party.nationalId)}</span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap">
                                    {party.phone && (
                                      <span className="inline-flex items-center gap-1">
                                        <Phone className="w-3 h-3 text-slate-400" />
                                        <span dir="ltr">{toPersianDigits(party.phone)}</span>
                                      </span>
                                    )}
                                    {party.purchasesCount > 0 && (
                                      <span>{toPersianDigits(party.purchasesCount)} فاکتور خرید/خدمات</span>
                                    )}
                                    {party.lastActivityDate && (
                                      <span>آخرین گردش: {toPersianDigits(party.lastActivityDate)}</span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <div className="text-left">
                                  <div className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                                    {formatPrice(absBalance, settings.currency)}
                                  </div>
                                  <div className="text-[10px] font-bold text-slate-400 flex items-center justify-end gap-1.5">
                                    <span>بستانکار ({toPersianDigits(sharePercent)}٪ از کل بدهی)</span>
                                  </div>
                                </div>
                                <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                  {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                </div>
                              </div>
                            </div>

                            {/* Expandable Ledger Entries */}
                            {isExpanded && (
                              <div className="px-4 pb-4 pt-2 bg-slate-50/80 dark:bg-slate-800/70 border-t border-slate-100 dark:border-slate-800 space-y-3">
                                <div className="grid grid-cols-3 gap-2 text-center bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-700/70 text-xs">
                                  <div>
                                    <div className="text-[10px] text-slate-400 font-bold">جمع بستانکار (فاکتور خرید/واریزی)</div>
                                    <div className="font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                                      {formatPrice(party.totalCredit, settings.currency)}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[10px] text-slate-400 font-bold">جمع بدهکار (پرداختی ما/فروش)</div>
                                    <div className="font-black text-rose-600 dark:text-rose-400 mt-0.5">
                                      {formatPrice(party.totalDebit, settings.currency)}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[10px] text-slate-400 font-bold">مانده نهایی بستانکاری</div>
                                    <div className="font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                                      {formatPrice(absBalance, settings.currency)}
                                    </div>
                                  </div>
                                </div>

                                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-between">
                                  <span>ریز گردش حساب ({toPersianDigits(party.entries.length)} ردیف)</span>
                                  <span className="text-[10px] text-slate-400">نمایش گردش حساب طرف‌حساب</span>
                                </div>

                                <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                                  {[...party.entries].reverse().slice(0, 25).map((entry) => (
                                    <div
                                      key={entry.id}
                                      className="p-2.5 text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                                    >
                                      <div className="min-w-0">
                                        <div className="font-bold text-slate-700 dark:text-slate-200 truncate">{entry.description}</div>
                                        <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
                                          <span>{toPersianDigits(entry.date)}</span>
                                          {entry.paymentMethod && <span>• {entry.paymentMethod}</span>}
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0">
                                        <div className="text-left">
                                          {entry.credit > 0 ? (
                                            <span className="font-black text-emerald-600 dark:text-emerald-400">
                                              +{formatPrice(entry.credit, settings.currency)} (بستانکار)
                                            </span>
                                          ) : (
                                            <span className="font-black text-rose-600 dark:text-rose-400">
                                              -{formatPrice(entry.debit, settings.currency)} (بدهکار)
                                            </span>
                                          )}
                                          <div className="text-[10px] text-slate-400">
                                            مانده: {formatPrice(Math.abs(entry.balance), settings.currency)}{' '}
                                            {entry.balance > 0 ? 'بد' : entry.balance < 0 ? 'بس' : 'تسویه'}
                                          </div>
                                        </div>
                                        {entry.rawInvoice && onViewInvoice && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onViewInvoice(entry.rawInvoice!);
                                            }}
                                            className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer"
                                            title="مشاهده فاکتور فروش"
                                          >
                                            <Eye className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                        {entry.rawPurchaseInvoice && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setViewingPurchaseInvoice(entry.rawPurchaseInvoice!);
                                            }}
                                            className="p-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 cursor-pointer"
                                            title="مشاهده فاکتور خرید / خدمات"
                                          >
                                            <ReceiptText className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* VIEW LAYOUT 2: UNIFIED TABLE VIEW (جدول یکپارچه تراز حساب‌ها) OR SETTLED FILTER */}
          {(dcViewLayout === 'table' || dcStatusFilter === 'settled') && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-black text-slate-800 dark:text-slate-100">
                    جدول جامع تراز حساب اشخاص ({toPersianDigits(debtorsCreditorsAnalytics.filteredParties.length)} طرف‌حساب)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    برای مشاهده ریز فاکتورها و گردش حساب هر شخص، روی ردیف مربوطه کلیک کنید
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-700/80 text-[11px] font-black text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4 w-12">#</th>
                      <th className="py-3 px-4">نام طرف‌حساب</th>
                      <th className="py-3 px-4">نقش / ارتباط</th>
                      <th className="py-3 px-4">شماره تماس</th>
                      <th className="py-3 px-4">جمع بدهکار</th>
                      <th className="py-3 px-4">جمع بستانکار</th>
                      <th className="py-3 px-4">مانده نهایی</th>
                      <th className="py-3 px-4">وضعیت حساب</th>
                      <th className="py-3 px-4">آخرین تراکنش</th>
                      <th className="py-3 px-4 text-center">ریز گردش</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {debtorsCreditorsAnalytics.filteredParties.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-12 text-center text-slate-400 font-bold">
                          هیچ طرف‌حسابی با فیلترهای انتخابی یافت نشد.
                        </td>
                      </tr>
                    ) : (
                      paginateArray(debtorsCreditorsAnalytics.filteredParties, dcPage, dcPageSize).map((party: any, idx: number) => {
                        const globalIndex = dcPageSize > 0 ? (dcPage - 1) * dcPageSize + idx : idx;
                        const isExpanded = expandedDcPartyKey === party.key;
                        return (
                          <React.Fragment key={party.key}>
                            <tr
                              onClick={() => setExpandedDcPartyKey(isExpanded ? null : party.key)}
                              className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                            >
                              <td className="py-3.5 px-4 font-bold text-slate-400">{toPersianDigits(globalIndex + 1)}</td>
                              <td className="py-3.5 px-4">
                                <div className="font-black text-slate-800 dark:text-slate-100">{party.name}</div>
                                {party.address && <div className="text-[10px] text-slate-400 truncate max-w-[180px]">{party.address}</div>}
                              </td>
                              <td className="py-3.5 px-4">
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  {party.roleLabel}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 font-mono text-slate-600 dark:text-slate-300" dir="ltr">
                                {party.phone ? toPersianDigits(party.phone) : '—'}
                              </td>
                              <td className="py-3.5 px-4 font-bold text-rose-600 dark:text-rose-400">
                                {formatPrice(party.totalDebit, settings.currency)}
                              </td>
                              <td className="py-3.5 px-4 font-bold text-emerald-600 dark:text-emerald-400">
                                {formatPrice(party.totalCredit, settings.currency)}
                              </td>
                              <td className="py-3.5 px-4 font-black">
                                <span
                                  className={
                                    party.status === 'debtor'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : party.status === 'creditor'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }
                                >
                                  {formatPrice(party.absBalance, settings.currency)}
                                </span>
                              </td>
                              <td className="py-3.5 px-4">
                                {party.status === 'debtor' ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300">
                                    بدهکار (طلب ما)
                                  </span>
                                ) : party.status === 'creditor' ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                                    بستانکار (بدهی ما)
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                    تسویه شده
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400">
                                {party.lastActivityDate ? toPersianDigits(party.lastActivityDate) : '—'}
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-600 dark:text-slate-300 hover:text-indigo-600 text-[11px] font-bold transition-colors cursor-pointer"
                                >
                                  <span>{toPersianDigits(party.entries.length)} گردش</span>
                                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                </button>
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-slate-50/90 dark:bg-slate-800/70">
                                <td colSpan={10} className="p-4">
                                  <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden">
                                    <div className="px-4 py-2.5 bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                                      <span>ریز گردش حساب و فاکتورهای «{party.name}»</span>
                                      <span>تعداد کل تراکنش‌ها: {toPersianDigits(party.entries.length)}</span>
                                    </div>
                                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                                      {[...party.entries].reverse().map((entry) => (
                                        <div
                                          key={entry.id}
                                          className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70"
                                        >
                                          <div>
                                            <div className="font-bold text-slate-800 dark:text-slate-100">{entry.description}</div>
                                            <div className="text-[10px] text-slate-400 mt-0.5">
                                              تاریخ: {toPersianDigits(entry.date)}
                                              {entry.paymentMethod ? ` • روش: ${entry.paymentMethod}` : ''}
                                            </div>
                                          </div>
                                          <div className="flex items-center gap-3">
                                            <div className="text-left">
                                              {entry.debit > 0 ? (
                                                <span className="font-black text-rose-600 dark:text-rose-400">
                                                  بدهکار: {formatPrice(entry.debit, settings.currency)}
                                                </span>
                                              ) : (
                                                <span className="font-black text-emerald-600 dark:text-emerald-400">
                                                  بستانکار: {formatPrice(entry.credit, settings.currency)}
                                                </span>
                                              )}
                                              <div className="text-[10px] text-slate-400">
                                                مانده خطی: {formatPrice(Math.abs(entry.balance), settings.currency)}{' '}
                                                ({entry.balance > 0 ? 'بد' : entry.balance < 0 ? 'بس' : 'تسویه'})
                                              </div>
                                            </div>
                                            {entry.rawInvoice && onViewInvoice && (
                                              <button
                                                type="button"
                                                onClick={() => onViewInvoice(entry.rawInvoice!)}
                                                className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                              >
                                                <Eye className="w-3.5 h-3.5" />
                                                <span>فاکتور فروش</span>
                                              </button>
                                            )}
                                            {entry.rawPurchaseInvoice && (
                                              <button
                                                type="button"
                                                onClick={() => setViewingPurchaseInvoice(entry.rawPurchaseInvoice!)}
                                                className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                              >
                                                <ReceiptText className="w-3.5 h-3.5" />
                                                <span>فاکتور خرید/خدمات</span>
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {debtorsCreditorsAnalytics.filteredParties.length > 0 && (
                <div className="p-3 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40">
                  <SmartPagination
                    currentPage={dcPage}
                    totalItems={debtorsCreditorsAnalytics.filteredParties.length}
                    pageSize={dcPageSize}
                    onPageChange={setDcPage}
                    onPageSizeChange={setDcPageSize}
                    itemLabel="طرف‌حساب"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          SUB-TAB 2: PRODUCT-TO-CUSTOMER SALES MATRIX (گزارش فروش کالا به اشخاص)
         =================================================================== */}

    </>
  );
}
