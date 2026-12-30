import React, { useMemo, useState, useEffect } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import {
  BarChart3,
  TrendingUp,
  TrendingDown,
  FileSpreadsheet,
  Award,
  Layers,
  CreditCard,
  ArrowUpRight,
  ArrowDownRight,
  Calendar,
} from 'lucide-react';
import { Invoice, PurchaseInvoice, Product, StoreSettings, InvoiceItem } from '../../types';
import {
  JALALI_MONTH_NAMES,
  formatPrice,
  toPersianDigits,
  toEnglishDigits,
  getCurrentJalaliDate,
} from '../../utils/jalali';
import { isServiceItem } from '../../utils/serviceHelper';
import { createExcelWorkbook, appendSheet, downloadExcelWorkbook } from '../../utils/excelWorkbook';
import { safeJsonToSheet } from '../../utils/excelHelper';

interface ReportsChartsTabProps {
  invoices: Invoice[];
  purchaseInvoices: PurchaseInvoice[];
  products: Product[];
  settings: StoreSettings;
  canViewBuyPrices: boolean;
  onInspectProductBuyers: (productKey: string) => void;
  onOpenNewInvoice?: () => void;
}

type YearSelection = 'last12' | 'all' | string;
type ChartDisplayMode = 'composed' | 'area';
type ProductMetricMode = 'revenue' | 'profit' | 'quantity';
type ProductKindFilter = 'all' | 'goods' | 'services';
type TopNCount = 5 | 10 | 15;

interface MonthlyBucket {
  key: string; // e.g. "1404/07"
  year: number;
  month: number;
  label: string; // e.g. "مهر" or "مهر ۰۴"
  fullLabel: string; // e.g. "مهر ۱۴۰۴"
  invoiceCount: number;
  grossSales: number;
  netSales: number;
  discounts: number;
  taxCollected: number;
  cogs: number;
  grossProfit: number;
  goodsPurchase: number;
  operatingExpenses: number; // Service/expense purchase items + shippingCost
  netOperatingProfit: number;
  collected: number;
  receivables: number;
  marginPercent: number;
  momGrowthPercent: number | null;
}

interface TopItemDatum {
  key: string;
  code: string;
  name: string;
  shortName: string;
  unit: string;
  isService: boolean;
  quantity: number;
  revenue: number;
  cost: number;
  profit: number;
  marginPercent: number;
  invoiceCount: number;
  value: number;
}

function parseJalaliYearMonth(dateStr?: string): { year: number; month: number } | null {
  if (!dateStr) return null;
  const clean = toEnglishDigits(dateStr).replace(/[^\d/]/g, '').trim();
  const parts = clean.split('/').map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
  let year = parts[0];
  if (year < 100) year += 1400;
  const month = parts[1];
  if (month < 1 || month > 12 || year < 1300 || year > 1500) return null;
  return { year, month };
}

function makeMonthKey(year: number, month: number): string {
  return `${year}/${month < 10 ? `0${month}` : month}`;
}

function resolveUnitCost(item: InvoiceItem, products: Product[]): number {
  const direct = Number(item.buyPrice) || 0;
  if (direct > 0) return direct;
  if (!products.length) return 0;

  const matched = products.find(
    (p) =>
      (item.productId && p.id === item.productId) ||
      (p.code && (item.productCode || item.code) && p.code.trim() === (item.productCode || item.code || '').trim())
  );
  if (!matched) return 0;

  if (matched.hasVariants && matched.variants?.length) {
    const v = matched.variants.find(
      (variant) =>
        (item.variantId && variant.id === item.variantId) ||
        (item.variantName && variant.name.trim() === item.variantName.trim())
    );
    if (v && Number(v.buyPrice) > 0) return Number(v.buyPrice);
  }
  return Number(matched.buyPrice || matched.purchasePrice) || 0;
}

function resolvePaidAndRemaining(inv: Invoice): { paid: number; remaining: number } {
  const finalTotal = Math.max(0, Number(inv.finalTotal) || 0);
  if (inv.paymentStatus === 'paid') return { paid: finalTotal, remaining: 0 };
  if (inv.paymentStatus === 'unpaid') return { paid: 0, remaining: finalTotal };
  const paid = Math.min(finalTotal, Math.max(0, Number(inv.paidAmount) || 0));
  return { paid, remaining: Math.max(0, finalTotal - paid) };
}

function formatCompactAxis(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    const num = (abs / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1).replace(/\.0$/, '');
    return toPersianDigits(`${sign}${num} م.د`);
  }
  if (abs >= 1_000_000) {
    const num = (abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1).replace(/\.0$/, '');
    return toPersianDigits(`${sign}${num} م`);
  }
  if (abs >= 1_000) {
    const num = Math.round(abs / 1_000);
    return toPersianDigits(`${sign}${num} هـ`);
  }
  return toPersianDigits(String(Math.round(value)));
}

function truncateText(text: string, max = 20): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

function useIsDarkMode(): boolean {
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const root = document.documentElement;
    const update = () => setIsDark(root.classList.contains('dark'));
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

const PAYMENT_LABELS: Record<string, { label: string; color: string }> = {
  cash: { label: 'نقدی', color: '#059669' },
  pos: { label: 'کارتخوان (POS)', color: '#0284c7' },
  transfer: { label: 'واریز / کارت به کارت', color: '#4f46e5' },
  cheque: { label: 'چک بانکی', color: '#d97706' },
  credit: { label: 'نسیه / اعتباری', color: '#e11d48' },
};

export const ReportsChartsTab: React.FC<ReportsChartsTabProps> = ({
  invoices,
  purchaseInvoices,
  products,
  settings,
  canViewBuyPrices,
  onInspectProductBuyers,
  onOpenNewInvoice,
}) => {
  const isDark = useIsDarkMode();

  const currentYM = useMemo(() => {
    return parseJalaliYearMonth(getCurrentJalaliDate()) || { year: 1405, month: 1 };
  }, []);

  // Determine available Jalali years from actual invoices & purchase invoices
  const availableYears = useMemo(() => {
    const years = new Set<number>();
    invoices.forEach((inv) => {
      if (inv.isProforma) return;
      const ym = parseJalaliYearMonth(inv.date);
      if (ym) years.add(ym.year);
    });
    purchaseInvoices.forEach((pi) => {
      if (pi.status === 'cancelled') return;
      const ym = parseJalaliYearMonth(pi.date);
      if (ym) years.add(ym.year);
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [invoices, purchaseInvoices]);

  const [yearMode, setYearMode] = useState<YearSelection>(() => {
    if (availableYears.includes(currentYM.year)) return String(currentYM.year);
    if (availableYears.length > 0) return String(availableYears[0]);
    return 'last12';
  });

  // Ensure valid default if data loads asynchronously
  useEffect(() => {
    if (yearMode !== 'last12' && yearMode !== 'all') {
      const yNum = Number(yearMode);
      if (availableYears.length > 0 && !availableYears.includes(yNum)) {
        setYearMode(String(availableYears[0]));
      }
    }
  }, [availableYears, yearMode]);

  const [chartMode, setChartMode] = useState<ChartDisplayMode>('composed');
  const [productMetric, setProductMetric] = useState<ProductMetricMode>(() =>
    canViewBuyPrices ? 'revenue' : 'revenue'
  );
  const [productKind, setProductKind] = useState<ProductKindFilter>('all');
  const [topN, setTopN] = useState<TopNCount>(10);

  // Build normalized month buckets + scoped sales/purchase totals + top items
  const analytics = useMemo(() => {
    const confirmedAll = invoices.filter((inv) => !inv.isProforma);
    const activePurchasesAll = purchaseInvoices.filter((pi) => pi.status !== 'cancelled');

    // Determine target month key range
    const allowedMonthKeys = new Set<string>();
    const orderedKeys: string[] = [];

    if (yearMode === 'last12') {
      let y = currentYM.year;
      let m = currentYM.month;
      for (let i = 0; i < 12; i++) {
        const k = makeMonthKey(y, m);
        orderedKeys.unshift(k);
        allowedMonthKeys.add(k);
        m--;
        if (m < 1) {
          m = 12;
          y--;
        }
      }
    } else if (yearMode === 'all') {
      const seen = new Set<string>();
      confirmedAll.forEach((inv) => {
        const ym = parseJalaliYearMonth(inv.date);
        if (ym) seen.add(makeMonthKey(ym.year, ym.month));
      });
      activePurchasesAll.forEach((pi) => {
        const ym = parseJalaliYearMonth(pi.date);
        if (ym) seen.add(makeMonthKey(ym.year, ym.month));
      });
      const sorted = Array.from(seen).sort();
      sorted.forEach((k) => {
        orderedKeys.push(k);
        allowedMonthKeys.add(k);
      });
    } else {
      const y = Number(yearMode) || currentYM.year;
      for (let m = 1; m <= 12; m++) {
        const k = makeMonthKey(y, m);
        orderedKeys.push(k);
        allowedMonthKeys.add(k);
      }
    }

    const showYearSuffix = yearMode === 'last12' || yearMode === 'all';
    const bucketsMap = new Map<string, MonthlyBucket>();

    orderedKeys.forEach((key) => {
      const [yStr, mStr] = key.split('/');
      const y = Number(yStr);
      const m = Number(mStr);
      const monthName = JALALI_MONTH_NAMES[m - 1] || mStr;
      const shortYear = toPersianDigits(String(y).slice(-2));
      bucketsMap.set(key, {
        key,
        year: y,
        month: m,
        label: showYearSuffix ? `${monthName} ${shortYear}` : monthName,
        fullLabel: `${monthName} ${toPersianDigits(y)}`,
        invoiceCount: 0,
        grossSales: 0,
        netSales: 0,
        discounts: 0,
        taxCollected: 0,
        cogs: 0,
        grossProfit: 0,
        goodsPurchase: 0,
        operatingExpenses: 0,
        netOperatingProfit: 0,
        collected: 0,
        receivables: 0,
        marginPercent: 0,
        momGrowthPercent: null,
      });
    });

    const itemMap = new Map<
      string,
      {
        key: string;
        code: string;
        name: string;
        unit: string;
        isService: boolean;
        quantity: number;
        revenue: number;
        cost: number;
        invoiceIds: Set<string>;
      }
    >();

    const paymentAgg: Record<string, { name: string; value: number; count: number; color: string }> = {};
    let goodsNetRevenue = 0;
    let serviceNetRevenue = 0;
    let scopedInvoicesCount = 0;

    confirmedAll.forEach((inv) => {
      const ym = parseJalaliYearMonth(inv.date);
      if (!ym) return;
      const key = makeMonthKey(ym.year, ym.month);
      if (!allowedMonthKeys.has(key)) return;
      const bucket = bucketsMap.get(key);
      if (!bucket) return;

      scopedInvoicesCount += 1;
      const finalTotal = Math.max(0, Number(inv.finalTotal) || 0);
      const taxAmount = Math.max(0, Number(inv.taxAmount) || 0);
      const invoiceDiscount = Math.max(0, Number(inv.totalDiscount) || 0);
      const netExclTax = Math.max(0, finalTotal - taxAmount);
      const { paid, remaining } = resolvePaidAndRemaining(inv);

      bucket.invoiceCount += 1;
      bucket.grossSales += finalTotal;
      bucket.netSales += netExclTax;
      bucket.taxCollected += taxAmount;
      bucket.collected += paid;
      bucket.receivables += remaining;

      const methodKey = inv.paymentMethod && PAYMENT_LABELS[inv.paymentMethod] ? inv.paymentMethod : 'cash';
      if (!paymentAgg[methodKey]) {
        paymentAgg[methodKey] = {
          name: PAYMENT_LABELS[methodKey].label,
          value: 0,
          count: 0,
          color: PAYMENT_LABELS[methodKey].color,
        };
      }
      paymentAgg[methodKey].value += finalTotal;
      paymentAgg[methodKey].count += 1;

      const rowsSubtotal = inv.items.reduce((sum, it) => {
        const q = Math.max(0, Number(it.quantity) || 0);
        const up = Math.max(0, Number(it.unitPrice ?? it.price) || 0);
        const rd = Math.max(0, Number(it.discount) || 0);
        return sum + (Number(it.total) || Math.max(0, q * up - rd));
      }, 0);

      let rowDiscountsSum = 0;

      inv.items.forEach((item) => {
        const qty = Math.max(0, Number(item.quantity) || 0);
        const unitPrice = Math.max(0, Number(item.unitPrice ?? item.price) || 0);
        const rowDiscount = Math.max(0, Number(item.discount) || 0);
        rowDiscountsSum += rowDiscount;

        const rawRowTotal = Number(item.total) || Math.max(0, qty * unitPrice - rowDiscount);
        const discountShare = rowsSubtotal > 0 ? (rawRowTotal / rowsSubtotal) * invoiceDiscount : 0;
        const itemNetRev = Math.max(0, rawRowTotal - discountShare);
        const unitCost = resolveUnitCost(item, products);
        const itemCost = qty * unitCost;
        const serviceFlag = isServiceItem(item, products);

        bucket.cogs += itemCost;
        if (serviceFlag) serviceNetRevenue += itemNetRev;
        else goodsNetRevenue += itemNetRev;

        const pid =
          item.productId || item.productCode || item.code || (item.productName || item.name || 'item').trim();
        const itemKey = item.variantId ? `${pid}_${item.variantId}` : pid;
        const variantSuffix = item.variantName ? ` (${item.variantName})` : '';
        const displayName = `${item.productName || item.name || 'بدون نام'}${variantSuffix}`;

        let entry = itemMap.get(itemKey);
        if (!entry) {
          entry = {
            key: itemKey,
            code: item.productCode || item.code || '-',
            name: displayName,
            unit: item.unit || 'عدد',
            isService: serviceFlag,
            quantity: 0,
            revenue: 0,
            cost: 0,
            invoiceIds: new Set<string>(),
          };
          itemMap.set(itemKey, entry);
        }
        entry.quantity += qty;
        entry.revenue += itemNetRev;
        entry.cost += itemCost;
        entry.invoiceIds.add(inv.id);
      });

      bucket.discounts += invoiceDiscount + rowDiscountsSum;
    });

    // Include purchase invoices split into goods vs. operating expenses (services + shipping)
    activePurchasesAll.forEach((pi) => {
      const ym = parseJalaliYearMonth(pi.date);
      if (!ym) return;
      const key = makeMonthKey(ym.year, ym.month);
      if (!allowedMonthKeys.has(key)) return;
      const bucket = bucketsMap.get(key);
      if (!bucket) return;

      const finalTotal = Math.max(0, Number(pi.finalTotal) || 0);
      const taxAmount = Math.max(0, Number(pi.taxAmount) || 0);
      const invDiscount = Math.max(0, Number(pi.totalDiscount) || 0);
      const shippingCost = Math.max(0, Number(pi.shippingCost) || 0);
      const netExclTax = Math.max(0, finalTotal - taxAmount);

      const rowsSubtotal = pi.items.reduce((sum, it) => {
        const q = Math.max(0, Number(it.quantity) || 0);
        const bp = Math.max(0, Number(it.buyPrice) || 0);
        const d = Math.max(0, Number(it.discount) || 0);
        return sum + (Number(it.total) || Math.max(0, q * bp - d));
      }, 0);

      let serviceItemsCost = 0;
      let goodsItemsCost = 0;
      pi.items.forEach((it) => {
        const q = Math.max(0, Number(it.quantity) || 0);
        const bp = Math.max(0, Number(it.buyPrice) || 0);
        const d = Math.max(0, Number(it.discount) || 0);
        const raw = Number(it.total) || Math.max(0, q * bp - d);
        const discShare = rowsSubtotal > 0 ? (raw / rowsSubtotal) * invDiscount : 0;
        const net = Math.max(0, raw - discShare);
        if (it.isService === true || it.itemType === 'service') {
          serviceItemsCost += net;
        } else {
          goodsItemsCost += net;
        }
      });

      const expenses = serviceItemsCost + shippingCost;
      bucket.operatingExpenses += expenses;
      bucket.goodsPurchase += goodsItemsCost > 0 ? goodsItemsCost : Math.max(0, netExclTax - expenses);
    });

    // Finalize monthly derived figures & month-over-month sales growth
    const monthlySeries: MonthlyBucket[] = [];
    let prevActiveNetSales: number | null = null;
    orderedKeys.forEach((key) => {
      const b = bucketsMap.get(key)!;
      b.grossProfit = b.netSales - b.cogs;
      b.netOperatingProfit = b.grossProfit - b.operatingExpenses;
      b.marginPercent = b.netSales > 0 ? Math.round((b.netOperatingProfit / b.netSales) * 100) : 0;
      if (b.netSales > 0) {
        if (prevActiveNetSales !== null && prevActiveNetSales > 0) {
          b.momGrowthPercent = Math.round(((b.netSales - prevActiveNetSales) / prevActiveNetSales) * 100);
        }
        prevActiveNetSales = b.netSales;
      }
      monthlySeries.push(b);
    });

    // Totals
    const totals = monthlySeries.reduce(
      (acc, b) => {
        acc.invoiceCount += b.invoiceCount;
        acc.grossSales += b.grossSales;
        acc.netSales += b.netSales;
        acc.discounts += b.discounts;
        acc.taxCollected += b.taxCollected;
        acc.cogs += b.cogs;
        acc.grossProfit += b.grossProfit;
        acc.goodsPurchase += b.goodsPurchase;
        acc.operatingExpenses += b.operatingExpenses;
        acc.netOperatingProfit += b.netOperatingProfit;
        acc.collected += b.collected;
        acc.receivables += b.receivables;
        return acc;
      },
      {
        invoiceCount: 0,
        grossSales: 0,
        netSales: 0,
        discounts: 0,
        taxCollected: 0,
        cogs: 0,
        grossProfit: 0,
        goodsPurchase: 0,
        operatingExpenses: 0,
        netOperatingProfit: 0,
        collected: 0,
        receivables: 0,
      }
    );

    const grossMarginPercent = totals.netSales > 0 ? Math.round((totals.grossProfit / totals.netSales) * 100) : 0;
    const netMarginPercent =
      totals.netSales > 0 ? Math.round((totals.netOperatingProfit / totals.netSales) * 100) : 0;
    const collectionRate = totals.grossSales > 0 ? Math.round((totals.collected / totals.grossSales) * 100) : 0;

    // Best month & latest active MoM growth
    const activeMonths = monthlySeries.filter((b) => b.netSales > 0);
    const bestMonth = activeMonths.reduce<MonthlyBucket | null>(
      (best, cur) => (!best || cur.netSales > best.netSales ? cur : best),
      null
    );
    const latestActiveMonth = activeMonths.length > 0 ? activeMonths[activeMonths.length - 1] : null;

    // Cumulative series (for cash & sales/profit curve)
    let cumSales = 0;
    let cumNetProfit = 0;
    let cumCollected = 0;
    const cumulativeSeries = monthlySeries.map((b) => {
      cumSales += b.netSales;
      cumNetProfit += b.netOperatingProfit;
      cumCollected += b.collected;
      return {
        label: b.label,
        fullLabel: b.fullLabel,
        cumSales,
        cumNetProfit,
        cumCollected,
        goodsPurchase: b.goodsPurchase,
        netSales: b.netSales,
      };
    });

    // Top-selling items
    const allItems = Array.from(itemMap.values()).map((it) => {
      const profit = it.revenue - it.cost;
      const marginPercent = it.revenue > 0 ? Math.round((profit / it.revenue) * 100) : 0;
      return {
        key: it.key,
        code: it.code,
        name: it.name,
        shortName: truncateText(it.name, 20),
        unit: it.unit,
        isService: it.isService,
        quantity: it.quantity,
        revenue: Math.round(it.revenue),
        cost: Math.round(it.cost),
        profit: Math.round(profit),
        marginPercent,
        invoiceCount: it.invoiceIds.size,
      };
    });

    const filteredTopItems: TopItemDatum[] = allItems
      .filter((it) => {
        if (productKind === 'goods' && it.isService) return false;
        if (productKind === 'services' && !it.isService) return false;
        return true;
      })
      .map((it) => ({
        ...it,
        value:
          productMetric === 'profit' && canViewBuyPrices
            ? it.profit
            : productMetric === 'quantity'
            ? it.quantity
            : it.revenue,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, topN);

    // P&L waterfall-style summary bars
    const pnlBreakdown = [
      { name: 'فروش خالص', amount: Math.round(totals.netSales), fill: '#059669' },
      { name: 'بهای تمام‌شده', amount: Math.round(totals.cogs), fill: '#d97706' },
      { name: 'سود ناخالص', amount: Math.round(totals.grossProfit), fill: '#0284c7' },
      { name: 'هزینه خدمات و حمل', amount: Math.round(totals.operatingExpenses), fill: '#e11d48' },
      {
        name: totals.netOperatingProfit >= 0 ? 'سود خالص عملیاتی' : 'زیان خالص عملیاتی',
        amount: Math.round(totals.netOperatingProfit),
        fill: totals.netOperatingProfit >= 0 ? '#4f46e5' : '#dc2626',
      },
    ];

    const paymentMethodSeries = Object.values(paymentAgg)
      .filter((m) => m.value > 0)
      .sort((a, b) => b.value - a.value);

    const hasAnyActivity = scopedInvoicesCount > 0 || totals.goodsPurchase > 0 || totals.operatingExpenses > 0;

    return {
      monthlySeries,
      cumulativeSeries,
      totals,
      grossMarginPercent,
      netMarginPercent,
      collectionRate,
      bestMonth,
      latestActiveMonth,
      filteredTopItems,
      allItems,
      pnlBreakdown,
      paymentMethodSeries,
      goodsNetRevenue,
      serviceNetRevenue,
      hasAnyActivity,
      activeMonthsCount: activeMonths.length,
    };
  }, [invoices, purchaseInvoices, products, yearMode, currentYM, productKind, productMetric, topN, canViewBuyPrices]);

  const axisTickColor = isDark ? '#94a3b8' : '#475569';
  const gridStroke = isDark ? '#334155' : '#e2e8f0';
  const tooltipContainerClass =
    'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-3 text-xs text-slate-800 dark:text-slate-100 min-w-[190px]';

  const handleExportChartsExcel = () => {
    const wb = createExcelWorkbook();

    const monthlyRows = analytics.monthlySeries.map((b) => ({
      'ماه': b.fullLabel,
      'تعداد فاکتور فروش': b.invoiceCount,
      'فروش کل (با مالیات)': Math.round(b.grossSales),
      'فروش خالص (بدون مالیات)': Math.round(b.netSales),
      'تخفیفات': Math.round(b.discounts),
      'مالیات بر ارزش افزوده': Math.round(b.taxCollected),
      'وصول‌شده': Math.round(b.collected),
      'مانده طلب': Math.round(b.receivables),
      ...(canViewBuyPrices
        ? {
            'بهای تمام‌شده (COGS)': Math.round(b.cogs),
            'سود ناخالص فروش': Math.round(b.grossProfit),
            'خرید کالا': Math.round(b.goodsPurchase),
            'هزینه خدمات و حمل': Math.round(b.operatingExpenses),
            'سود/زیان خالص عملیاتی': Math.round(b.netOperatingProfit),
            'حاشیه سود (%)': `${b.marginPercent}%`,
          }
        : {}),
      'رشد نسبت به ماه قبل (%)': b.momGrowthPercent === null ? '-' : `${b.momGrowthPercent}%`,
    }));
    appendSheet(wb, safeJsonToSheet(monthlyRows), 'روند ماهانه سود و زیان');

    const topRows = analytics.filteredTopItems.map((it, idx) => ({
      'رتبه': idx + 1,
      'کد': it.code,
      'نام کالا / خدمت': it.name,
      'نوع': it.isService ? 'خدمات' : 'کالا',
      'تعداد فروش': it.quantity,
      'واحد': it.unit,
      'تعداد فاکتور': it.invoiceCount,
      'فروش خالص': it.revenue,
      ...(canViewBuyPrices
        ? {
            'بهای تمام‌شده': it.cost,
            'سود خالص': it.profit,
            'حاشیه سود (%)': `${it.marginPercent}%`,
          }
        : {}),
    }));
    if (topRows.length > 0) {
      appendSheet(wb, safeJsonToSheet(topRows), 'پرفروش‌ترین کالاها');
    }

    const paymentRows = analytics.paymentMethodSeries.map((p) => ({
      'روش پرداخت': p.name,
      'تعداد فاکتور': p.count,
      'مبلغ کل': Math.round(p.value),
    }));
    if (paymentRows.length > 0) {
      appendSheet(wb, safeJsonToSheet(paymentRows), 'ترکیب روش پرداخت');
    }

    const stamp = toEnglishDigits(getCurrentJalaliDate()).replace(/\//g, '-');
    downloadExcelWorkbook(wb, `تحلیل_نموداری_سود_و_زیان_${stamp}.xlsx`);
  };

  const currency = settings.currency;
  const effectiveProductMetric: ProductMetricMode =
    !canViewBuyPrices && productMetric === 'profit' ? 'revenue' : productMetric;

  const yearLabel =
    yearMode === 'last12'
      ? '۱۲ ماه اخیر'
      : yearMode === 'all'
      ? 'تمام سال‌ها'
      : `سال ${toPersianDigits(yearMode)}`;

  const totalPaymentValue = analytics.paymentMethodSeries.reduce((s, p) => s + p.value, 0);
  const totalGoodsAndServices = analytics.goodsNetRevenue + analytics.serviceNetRevenue;
  const goodsSharePercent =
    totalGoodsAndServices > 0 ? Math.round((analytics.goodsNetRevenue / totalGoodsAndServices) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Control Toolbar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5 ml-1">
            <Calendar className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            بازه نمودارها:
          </span>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto max-w-full">
            {availableYears.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setYearMode(String(yr))}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  yearMode === String(yr)
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                سال {toPersianDigits(yr)}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setYearMode('last12')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                yearMode === 'last12'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              ۱۲ ماه اخیر
            </button>
            <button
              type="button"
              onClick={() => setYearMode('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                yearMode === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              همه سال‌ها
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setChartMode('composed')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartMode === 'composed'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              میله‌ای ترکیبی
            </button>
            <button
              type="button"
              onClick={() => setChartMode('area')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartMode === 'area'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              منحنی روند
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportChartsExcel}
            disabled={!analytics.hasAnyActivity}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>خروجی اکسل نمودارها</span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {!analytics.hasAnyActivity ? (
        <div className="bg-white dark:bg-slate-900 p-10 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            <BarChart3 className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
            داده‌ای برای {yearLabel} ثبت نشده است
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            پس از صدور فاکتور فروش قطعی یا ثبت فاکتور خرید در این بازه، نمودارهای سود و زیان، روند فروش ماهانه و پرفروش‌ترین کالاها به‌صورت خودکار رسم می‌شوند.
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            {yearMode !== 'all' && availableYears.length > 0 && (
              <button
                type="button"
                onClick={() => setYearMode('all')}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold cursor-pointer hover:opacity-90 transition-opacity"
              >
                نمایش تمام سال‌ها
              </button>
            )}
            {onOpenNewInvoice && (
              <button
                type="button"
                onClick={onOpenNewInvoice}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                صدور اولین فاکتور
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Focused KPI Summary Row for Selected Chart Range */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewBuyPrices ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3.5`}>
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                فروش خالص ({yearLabel})
              </div>
              <div className="text-lg font-black text-slate-900 dark:text-slate-100 mt-1.5 tabular-nums">
                {formatPrice(analytics.totals.netSales, currency)}
              </div>
              <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span>{toPersianDigits(analytics.totals.invoiceCount)} فاکتور</span>
                {analytics.latestActiveMonth?.momGrowthPercent !== null &&
                  analytics.latestActiveMonth?.momGrowthPercent !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-0.5 font-bold ${
                          analytics.latestActiveMonth.momGrowthPercent >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {analytics.latestActiveMonth.momGrowthPercent >= 0 ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        )}
                        {toPersianDigits(Math.abs(analytics.latestActiveMonth.momGrowthPercent))}٪ رشد ماه آخر
                      </span>
                    </>
                  )}
              </div>
            </div>

            {canViewBuyPrices ? (
              <>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
                  <div className="text-xs font-bold text-slate-500 dark:text-slate-400">سود ناخالص فروش</div>
                  <div
                    className={`text-lg font-black mt-1.5 tabular-nums ${
                      analytics.totals.grossProfit >= 0
                        ? 'text-sky-700 dark:text-sky-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatPrice(analytics.totals.grossProfit, currency)}
                  </div>
                  <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    حاشیه ناخالص: {toPersianDigits(analytics.grossMarginPercent)}٪ · COGS:{' '}
                    {formatPrice(analytics.totals.cogs, '')}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                      {analytics.totals.netOperatingProfit >= 0 ? 'سود خالص عملیاتی' : 'زیان خالص عملیاتی'}
                    </span>
                    {analytics.totals.netOperatingProfit >= 0 ? (
                      <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                    )}
                  </div>
                  <div
                    className={`text-lg font-black mt-1.5 tabular-nums ${
                      analytics.totals.netOperatingProfit >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatPrice(analytics.totals.netOperatingProfit, currency)}
                  </div>
                  <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    حاشیه خالص: {toPersianDigits(analytics.netMarginPercent)}٪ · هزینه خدمات/حمل:{' '}
                    {formatPrice(analytics.totals.operatingExpenses, '')}
                  </div>
                </div>
              </>
            ) : (
              <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">وصولی کل دوره</div>
                <div className="text-lg font-black text-emerald-700 dark:text-emerald-400 mt-1.5 tabular-nums">
                  {formatPrice(analytics.totals.collected, currency)}
                </div>
                <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  نرخ وصولی: {toPersianDigits(analytics.collectionRate)}٪ · مانده طلب:{' '}
                  {formatPrice(analytics.totals.receivables, '')}
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">پرفروش‌ترین ماه</span>
                <Award className="w-4 h-4 text-amber-500" />
              </div>
              <div className="text-lg font-black text-slate-900 dark:text-slate-100 mt-1.5">
                {analytics.bestMonth ? analytics.bestMonth.fullLabel : '—'}
              </div>
              <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {analytics.bestMonth
                  ? `${formatPrice(analytics.bestMonth.netSales, currency)} · ${toPersianDigits(analytics.bestMonth.invoiceCount)} فاکتور`
                  : 'بدون فروش قطعی'}
              </div>
            </div>
          </div>

          {/* 1. Primary Hero Chart: Monthly Sales Trend & Profit/Loss */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-black text-slate-800 dark:text-slate-100">
                  {canViewBuyPrices
                    ? `روند ماهانه فروش، بهای تمام‌شده، هزینه‌ها و سود و زیان (${yearLabel})`
                    : `روند ماهانه فروش و وصولی (${yearLabel})`}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {canViewBuyPrices
                    ? 'مبالغ فروش و خرید بدون احتساب مالیات ارزش افزوده و پس از کسر تخفیفات محاسبه شده‌اند.'
                    : 'مقایسه فروش خالص ماهانه با مبالغ وصول‌شده در بازه انتخابی.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" aria-hidden="true" />
                  فروش خالص
                </span>
                {canViewBuyPrices && (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" aria-hidden="true" />
                      بهای تمام‌شده
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" aria-hidden="true" />
                      هزینه خدمات و حمل
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-0.5 bg-indigo-600 dark:bg-indigo-400" aria-hidden="true" />
                      سود/زیان خالص
                    </span>
                  </>
                )}
                {!canViewBuyPrices && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-sky-600 dark:bg-sky-400" aria-hidden="true" />
                    وصولی
                  </span>
                )}
              </div>
            </div>

            <div className="h-[340px] w-full min-w-0 pt-4" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'composed' ? (
                  <ComposedChart
                    data={analytics.monthlySeries}
                    margin={{ top: 10, right: 12, left: 6, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: axisTickColor, fontSize: 11, fontWeight: 600 }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                      interval={0}
                      angle={analytics.monthlySeries.length > 9 ? -22 : 0}
                      textAnchor={analytics.monthlySeries.length > 9 ? 'end' : 'middle'}
                      height={analytics.monthlySeries.length > 9 ? 46 : 28}
                    />
                    <YAxis
                      tickFormatter={formatCompactAxis}
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={60}
                    />
                    <ReferenceLine y={0} stroke={isDark ? '#64748b' : '#94a3b8'} />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as MonthlyBucket;
                        return (
                          <div className={tooltipContainerClass} dir="rtl">
                            <div className="font-black text-slate-900 dark:text-slate-100 pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
                              <span>{row.fullLabel}</span>
                              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                                {toPersianDigits(row.invoiceCount)} فاکتور
                              </span>
                            </div>
                            <div className="space-y-1 tabular-nums">
                              <div className="flex justify-between gap-4">
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">فروش خالص</span>
                                <span className="font-bold">{formatPrice(row.netSales, currency)}</span>
                              </div>
                              {canViewBuyPrices && (
                                <>
                                  <div className="flex justify-between gap-4">
                                    <span className="text-amber-600 dark:text-amber-400 font-semibold">بهای تمام‌شده</span>
                                    <span className="font-bold">{formatPrice(row.cogs, currency)}</span>
                                  </div>
                                  <div className="flex justify-between gap-4">
                                    <span className="text-rose-600 dark:text-rose-400 font-semibold">هزینه خدمات/حمل</span>
                                    <span className="font-bold">{formatPrice(row.operatingExpenses, currency)}</span>
                                  </div>
                                  <div className="flex justify-between gap-4 pt-1 mt-1 border-t border-slate-100 dark:border-slate-800">
                                    <span className="text-indigo-700 dark:text-indigo-400 font-bold">
                                      {row.netOperatingProfit >= 0 ? 'سود خالص' : 'زیان خالص'}
                                    </span>
                                    <span
                                      className={`font-black ${
                                        row.netOperatingProfit >= 0
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-rose-600 dark:text-rose-400'
                                      }`}
                                    >
                                      {formatPrice(row.netOperatingProfit, currency)} ({toPersianDigits(row.marginPercent)}٪)
                                    </span>
                                  </div>
                                </>
                              )}
                              <div className="flex justify-between gap-4">
                                <span className="text-sky-700 dark:text-sky-400 font-semibold">وصولی</span>
                                <span className="font-bold">{formatPrice(row.collected, currency)}</span>
                              </div>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="netSales" name="فروش خالص" fill="#059669" radius={[5, 5, 0, 0]} maxBarSize={28} />
                    {canViewBuyPrices && (
                      <Bar dataKey="cogs" name="بهای تمام‌شده" fill="#d97706" radius={[5, 5, 0, 0]} maxBarSize={24} />
                    )}
                    {canViewBuyPrices && (
                      <Bar
                        dataKey="operatingExpenses"
                        name="هزینه خدمات و حمل"
                        fill="#e11d48"
                        radius={[5, 5, 0, 0]}
                        maxBarSize={20}
                      />
                    )}
                    {canViewBuyPrices ? (
                      <Line
                        type="monotone"
                        dataKey="netOperatingProfit"
                        name="سود/زیان خالص"
                        stroke={isDark ? '#818cf8' : '#4f46e5'}
                        strokeWidth={2.5}
                        dot={{ r: 3.5, fill: isDark ? '#818cf8' : '#4f46e5' }}
                        activeDot={{ r: 5.5 }}
                      />
                    ) : (
                      <Line
                        type="monotone"
                        dataKey="collected"
                        name="وصولی"
                        stroke={isDark ? '#38bdf8' : '#0284c7'}
                        strokeWidth={2.5}
                        dot={{ r: 3.5, fill: isDark ? '#38bdf8' : '#0284c7' }}
                        activeDot={{ r: 5.5 }}
                      />
                    )}
                  </ComposedChart>
                ) : (
                  <AreaChart
                    data={analytics.monthlySeries}
                    margin={{ top: 10, right: 12, left: 6, bottom: 8 }}
                  >
                    <defs>
                      <linearGradient id="salesFillGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#059669" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="profitFillGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.24} />
                        <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: axisTickColor, fontSize: 11, fontWeight: 600 }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                      interval={0}
                      angle={analytics.monthlySeries.length > 9 ? -22 : 0}
                      textAnchor={analytics.monthlySeries.length > 9 ? 'end' : 'middle'}
                      height={analytics.monthlySeries.length > 9 ? 46 : 28}
                    />
                    <YAxis
                      tickFormatter={formatCompactAxis}
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={60}
                    />
                    <ReferenceLine y={0} stroke={isDark ? '#64748b' : '#94a3b8'} />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as MonthlyBucket;
                        return (
                          <div className={tooltipContainerClass} dir="rtl">
                            <div className="font-black pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800">
                              {row.fullLabel}
                            </div>
                            <div className="space-y-1 tabular-nums">
                              <div className="flex justify-between gap-4">
                                <span className="text-emerald-700 dark:text-emerald-400">فروش خالص</span>
                                <span className="font-bold">{formatPrice(row.netSales, currency)}</span>
                              </div>
                              {canViewBuyPrices && (
                                <div className="flex justify-between gap-4">
                                  <span className="text-indigo-700 dark:text-indigo-400">
                                    {row.netOperatingProfit >= 0 ? 'سود خالص' : 'زیان خالص'}
                                  </span>
                                  <span className="font-bold">{formatPrice(row.netOperatingProfit, currency)}</span>
                                </div>
                              )}
                              <div className="flex justify-between gap-4">
                                <span className="text-sky-700 dark:text-sky-400">وصولی</span>
                                <span className="font-bold">{formatPrice(row.collected, currency)}</span>
                              </div>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="netSales"
                      stroke="#059669"
                      strokeWidth={2.5}
                      fill="url(#salesFillGrad)"
                    />
                    {canViewBuyPrices ? (
                      <Area
                        type="monotone"
                        dataKey="netOperatingProfit"
                        stroke={isDark ? '#818cf8' : '#4f46e5'}
                        strokeWidth={2.2}
                        fill="url(#profitFillGrad)"
                      />
                    ) : (
                      <Area
                        type="monotone"
                        dataKey="collected"
                        stroke={isDark ? '#38bdf8' : '#0284c7'}
                        strokeWidth={2.2}
                        fill="url(#profitFillGrad)"
                      />
                    )}
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* 2. Balanced Split: Top-Selling Products & P&L Structure */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Top-Selling Products / Services */}
            <div
              className={`bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 flex flex-col ${
                canViewBuyPrices ? 'lg:col-span-7' : 'lg:col-span-7'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3.5 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-amber-500" />
                    پرفروش‌ترین کالاها و خدمات
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    برای مشاهده خریداران هر کالا، روی میله آن کلیک کنید.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    {(
                      [
                        { id: 'revenue', label: 'فروش', show: true },
                        { id: 'profit', label: 'سود', show: canViewBuyPrices },
                        { id: 'quantity', label: 'تعداد', show: true },
                      ] as const
                    )
                      .filter((m) => m.show)
                      .map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setProductMetric(m.id)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            effectiveProductMetric === m.id
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                  </div>

                  <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    {(
                      [
                        { id: 'all', label: 'همه' },
                        { id: 'goods', label: 'کالا' },
                        { id: 'services', label: 'خدمات' },
                      ] as const
                    ).map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() => setProductKind(k.id)}
                        className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          productKind === k.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {k.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    {([5, 10, 15] as TopNCount[]).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setTopN(n)}
                        className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors tabular-nums cursor-pointer ${
                          topN === n
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {toPersianDigits(n)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {analytics.filteredTopItems.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-12 text-xs text-slate-500 dark:text-slate-400">
                  کالا یا خدمتی مطابق این فیلتر در بازه انتخابی فروخته نشده است.
                </div>
              ) : (
                <div
                  className="w-full min-w-0 pt-3 flex-1"
                  style={{ height: `${Math.max(290, analytics.filteredTopItems.length * 34 + 32)}px` }}
                  dir="ltr"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analytics.filteredTopItems}
                      layout="vertical"
                      margin={{ top: 4, right: 20, left: 6, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                      <XAxis
                        type="number"
                        tickFormatter={effectiveProductMetric === 'quantity' ? (v) => toPersianDigits(v) : formatCompactAxis}
                        tick={{ fill: axisTickColor, fontSize: 11 }}
                        axisLine={{ stroke: gridStroke }}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="shortName"
                        width={130}
                        tick={{ fill: axisTickColor, fontSize: 11, fontWeight: 600 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const item = payload[0].payload as TopItemDatum;
                          return (
                            <div className={tooltipContainerClass} dir="rtl">
                              <div className="font-black pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800">
                                {item.name}
                              </div>
                              <div className="space-y-1 tabular-nums">
                                <div className="flex justify-between gap-4">
                                  <span className="text-slate-500 dark:text-slate-400">تعداد فروش</span>
                                  <span className="font-bold">
                                    {toPersianDigits(item.quantity)} {item.unit}
                                  </span>
                                </div>
                                <div className="flex justify-between gap-4">
                                  <span className="text-emerald-700 dark:text-emerald-400">فروش خالص</span>
                                  <span className="font-bold">{formatPrice(item.revenue, currency)}</span>
                                </div>
                                {canViewBuyPrices && (
                                  <>
                                    <div className="flex justify-between gap-4">
                                      <span className="text-indigo-700 dark:text-indigo-400">سود خالص</span>
                                      <span
                                        className={`font-bold ${
                                          item.profit >= 0
                                            ? 'text-emerald-700 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                      >
                                        {formatPrice(item.profit, currency)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between gap-4">
                                      <span className="text-slate-500 dark:text-slate-400">حاشیه سود</span>
                                      <span className="font-bold">{toPersianDigits(item.marginPercent)}٪</span>
                                    </div>
                                  </>
                                )}
                                <div className="flex justify-between gap-4 text-[11px] text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                                  <span>تعداد فاکتور</span>
                                  <span>{toPersianDigits(item.invoiceCount)}</span>
                                </div>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Bar
                        dataKey="value"
                        radius={[0, 6, 6, 0]}
                        maxBarSize={24}
                        className="cursor-pointer"
                        onClick={(data) => {
                          const targetKey = (data as { payload?: { key?: string }; key?: string } | undefined)?.payload?.key ?? (data as { key?: string } | undefined)?.key;
                          if (targetKey) onInspectProductBuyers(String(targetKey));
                        }}
                      >
                        {analytics.filteredTopItems.map((entry, index) => {
                          let color = '#059669';
                          if (effectiveProductMetric === 'profit' && entry.value < 0) color = '#dc2626';
                          else if (entry.isService) color = '#4f46e5';
                          else if (index >= 3) color = isDark ? '#10b981' : '#34d399';
                          return <Cell key={entry.key} fill={color} />;
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Right Panel: P&L Breakdown (for canViewBuyPrices) OR Payment Mix (for non-cost roles) */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 lg:col-span-5 flex flex-col">
              {canViewBuyPrices ? (
                <>
                  <div className="pb-3.5 border-b border-slate-100 dark:border-slate-800">
                    <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      ساختار سود و زیان ({yearLabel})
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      تفکیک درآمد، بهای تمام‌شده و هزینه‌های خدمات و حمل تا سود عملیاتی
                    </p>
                  </div>

                  <div className="h-[260px] w-full min-w-0 pt-3" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={analytics.pnlBreakdown}
                        margin={{ top: 10, right: 8, left: 4, bottom: 26 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                        <XAxis
                          dataKey="name"
                          tick={{ fill: axisTickColor, fontSize: 10, fontWeight: 600 }}
                          axisLine={{ stroke: gridStroke }}
                          tickLine={false}
                          interval={0}
                          angle={-18}
                          textAnchor="end"
                        />
                        <YAxis
                          tickFormatter={formatCompactAxis}
                          tick={{ fill: axisTickColor, fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          width={56}
                        />
                        <ReferenceLine y={0} stroke={isDark ? '#64748b' : '#94a3b8'} />
                        <Tooltip
                          cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const d = payload[0].payload as { name: string; amount: number };
                            const pct =
                              analytics.totals.netSales > 0
                                ? Math.round((d.amount / analytics.totals.netSales) * 100)
                                : 0;
                            return (
                              <div className={tooltipContainerClass} dir="rtl">
                                <div className="font-bold pb-1 mb-1 border-b border-slate-100 dark:border-slate-800">
                                  {d.name}
                                </div>
                                <div className="tabular-nums font-black">{formatPrice(d.amount, currency)}</div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                  نسبت به فروش خالص: {toPersianDigits(pct)}٪
                                </div>
                              </div>
                            );
                          }}
                        />
                        <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={38}>
                          {analytics.pnlBreakdown.map((item) => (
                            <Cell key={item.name} fill={item.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">فروش کل (با مالیات و بعد از تخفیف)</span>
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        {formatPrice(analytics.totals.grossSales, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">مجموع تخفیفات اعطایی</span>
                      <span className="font-bold text-amber-600 dark:text-amber-400">
                        {formatPrice(analytics.totals.discounts, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">خرید کالای دوره (بدون مالیات)</span>
                      <span className="font-bold text-slate-700 dark:text-slate-200">
                        {formatPrice(analytics.totals.goodsPurchase, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">نسبت فروش کالا به خدمات</span>
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        {toPersianDigits(goodsSharePercent)}٪ کالا · {toPersianDigits(100 - goodsSharePercent)}٪ خدمات
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="pb-3.5 border-b border-slate-100 dark:border-slate-800">
                    <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      ترکیب روش‌های پرداخت ({yearLabel})
                    </h3>
                  </div>
                  <div className="h-[250px] w-full min-w-0 pt-2" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={analytics.paymentMethodSeries}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={88}
                          paddingAngle={2}
                        >
                          {analytics.paymentMethodSeries.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const d = payload[0].payload as { name: string; value: number; count: number };
                            return (
                              <div className={tooltipContainerClass} dir="rtl">
                                <div className="font-bold">{d.name}</div>
                                <div className="mt-1 tabular-nums font-black">{formatPrice(d.value, currency)}</div>
                                <div className="text-[11px] text-slate-500 tabular-nums">
                                  {toPersianDigits(d.count)} فاکتور
                                </div>
                              </div>
                            );
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs tabular-nums">
                    {analytics.paymentMethodSeries.map((entry) => {
                      const pct = totalPaymentValue > 0 ? Math.round((entry.value / totalPaymentValue) * 100) : 0;
                      return (
                        <div key={entry.name} className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                            <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: entry.color }} />
                            {entry.name}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {formatPrice(entry.value, '')} · {toPersianDigits(pct)}٪
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* 3. Secondary Split (when canViewBuyPrices): Sales vs Purchases + Payment Method Donut */}
          {canViewBuyPrices && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 lg:col-span-7 flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm font-black text-slate-800 dark:text-slate-100">
                      مقایسه تجمعی فروش، سود و وصولی
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      شتاب انباشته فروش و سود خالص عملیاتی در طول {yearLabel}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-0.5 bg-emerald-600" aria-hidden="true" />
                      فروش تجمعی
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-0.5 bg-sky-600" aria-hidden="true" />
                      وصولی تجمعی
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-0.5 bg-indigo-600" aria-hidden="true" />
                      سود تجمعی
                    </span>
                  </div>
                </div>
                <div className="h-[250px] w-full min-w-0 pt-3 flex-1" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={analytics.cumulativeSeries}
                      margin={{ top: 8, right: 10, left: 4, bottom: 8 }}
                    >
                      <defs>
                        <linearGradient id="cumSalesGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#059669" stopOpacity={0.2} />
                          <stop offset="95%" stopColor="#059669" stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: axisTickColor, fontSize: 10, fontWeight: 600 }}
                        axisLine={{ stroke: gridStroke }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={formatCompactAxis}
                        tick={{ fill: axisTickColor, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={58}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const d = payload[0].payload;
                          return (
                            <div className={tooltipContainerClass} dir="rtl">
                              <div className="font-bold pb-1 mb-1 border-b border-slate-100 dark:border-slate-800">
                                {d.fullLabel}
                              </div>
                              <div className="space-y-1 tabular-nums">
                                <div className="flex justify-between gap-4">
                                  <span className="text-emerald-700 dark:text-emerald-400">فروش تجمعی</span>
                                  <span className="font-bold">{formatPrice(d.cumSales, currency)}</span>
                                </div>
                                <div className="flex justify-between gap-4">
                                  <span className="text-sky-700 dark:text-sky-400">وصولی تجمعی</span>
                                  <span className="font-bold">{formatPrice(d.cumCollected, currency)}</span>
                                </div>
                                <div className="flex justify-between gap-4">
                                  <span className="text-indigo-700 dark:text-indigo-400">سود تجمعی</span>
                                  <span className="font-bold">{formatPrice(d.cumNetProfit, currency)}</span>
                                </div>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="cumSales"
                        stroke="#059669"
                        strokeWidth={2}
                        fill="url(#cumSalesGrad)"
                      />
                      <Line
                        type="monotone"
                        dataKey="cumCollected"
                        stroke="#0284c7"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="cumNetProfit"
                        stroke={isDark ? '#818cf8' : '#4f46e5'}
                        strokeWidth={2}
                        dot={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 lg:col-span-5 flex flex-col">
                <div className="pb-3.5 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <CreditCard className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    ترکیب روش‌های پرداخت ({yearLabel})
                  </h3>
                </div>
                {analytics.paymentMethodSeries.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-8 text-xs text-slate-500">
                    تراکنش فروشی در این بازه ثبت نشده است.
                  </div>
                ) : (
                  <>
                    <div className="h-[190px] w-full min-w-0 pt-2" dir="ltr">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={analytics.paymentMethodSeries}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={76}
                            paddingAngle={2}
                          >
                            {analytics.paymentMethodSeries.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const d = payload[0].payload as { name: string; value: number; count: number };
                              return (
                                <div className={tooltipContainerClass} dir="rtl">
                                  <div className="font-bold">{d.name}</div>
                                  <div className="mt-1 tabular-nums font-black">{formatPrice(d.value, currency)}</div>
                                  <div className="text-[11px] text-slate-500 tabular-nums">
                                    {toPersianDigits(d.count)} فاکتور
                                  </div>
                                </div>
                              );
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs tabular-nums">
                      {analytics.paymentMethodSeries.map((entry) => {
                        const pct = totalPaymentValue > 0 ? Math.round((entry.value / totalPaymentValue) * 100) : 0;
                        return (
                          <div key={entry.name} className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 truncate">
                              <span
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{ backgroundColor: entry.color }}
                                aria-hidden="true"
                              />
                              {entry.name}
                            </span>
                            <span className="font-bold text-slate-900 dark:text-slate-100 shrink-0">
                              {formatPrice(entry.value, '')} · {toPersianDigits(pct)}٪
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* 4. High-Density Monthly P&L Summary Table */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100">
                جدول تفصیلی سود و زیان ماهانه ({yearLabel})
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {toPersianDigits(analytics.activeMonthsCount)} ماه دارای گردش
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                  <tr className="border-b border-slate-200/80 dark:border-slate-700/80">
                    <th className="py-2.5 px-3 text-right font-bold whitespace-nowrap">ماه</th>
                    <th className="py-2.5 px-3 text-center font-bold whitespace-nowrap">فاکتور</th>
                    <th className="py-2.5 px-3 text-right font-bold whitespace-nowrap">فروش خالص</th>
                    {canViewBuyPrices && (
                      <>
                        <th className="py-2.5 px-3 text-right font-bold whitespace-nowrap">بهای تمام‌شده</th>
                        <th className="py-2.5 px-3 text-right font-bold whitespace-nowrap">هزینه خدمات/حمل</th>
                        <th className="py-2.5 px-3 text-right font-bold whitespace-nowrap">سود/زیان خالص</th>
                        <th className="py-2.5 px-3 text-center font-bold whitespace-nowrap">حاشیه</th>
                      </>
                    )}
                    <th className="py-2.5 px-3 text-right font-bold whitespace-nowrap">وصولی</th>
                    <th className="py-2.5 px-3 text-center font-bold whitespace-nowrap">رشد ماهانه</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {analytics.monthlySeries.map((b) => {
                    const isEmpty = b.invoiceCount === 0 && b.operatingExpenses === 0 && b.goodsPurchase === 0;
                    return (
                      <tr
                        key={b.key}
                        className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                          isEmpty ? 'text-slate-400 dark:text-slate-600' : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-bold whitespace-nowrap">{b.fullLabel}</td>
                        <td className="py-2.5 px-3 text-center">{toPersianDigits(b.invoiceCount)}</td>
                        <td className="py-2.5 px-3 font-semibold whitespace-nowrap">{formatPrice(b.netSales, '')}</td>
                        {canViewBuyPrices && (
                          <>
                            <td className="py-2.5 px-3 whitespace-nowrap">{formatPrice(b.cogs, '')}</td>
                            <td className="py-2.5 px-3 whitespace-nowrap">{formatPrice(b.operatingExpenses, '')}</td>
                            <td
                              className={`py-2.5 px-3 font-bold whitespace-nowrap ${
                                b.netOperatingProfit > 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : b.netOperatingProfit < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : ''
                              }`}
                            >
                              {formatPrice(b.netOperatingProfit, '')}
                            </td>
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              {b.netSales > 0 ? `${toPersianDigits(b.marginPercent)}٪` : '—'}
                            </td>
                          </>
                        )}
                        <td className="py-2.5 px-3 whitespace-nowrap">{formatPrice(b.collected, '')}</td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          {b.momGrowthPercent === null ? (
                            '—'
                          ) : (
                            <span
                              className={`font-bold ${
                                b.momGrowthPercent >= 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {b.momGrowthPercent >= 0 ? '+' : ''}
                              {toPersianDigits(b.momGrowthPercent)}٪
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 font-black text-slate-900 dark:text-slate-100 tabular-nums">
                  <tr>
                    <td className="py-3 px-3 whitespace-nowrap">جمع کل ({currency})</td>
                    <td className="py-3 px-3 text-center">{toPersianDigits(analytics.totals.invoiceCount)}</td>
                    <td className="py-3 px-3 whitespace-nowrap">{formatPrice(analytics.totals.netSales, '')}</td>
                    {canViewBuyPrices && (
                      <>
                        <td className="py-3 px-3 whitespace-nowrap">{formatPrice(analytics.totals.cogs, '')}</td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {formatPrice(analytics.totals.operatingExpenses, '')}
                        </td>
                        <td
                          className={`py-3 px-3 whitespace-nowrap ${
                            analytics.totals.netOperatingProfit >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatPrice(analytics.totals.netOperatingProfit, '')}
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {toPersianDigits(analytics.netMarginPercent)}٪
                        </td>
                      </>
                    )}
                    <td className="py-3 px-3 whitespace-nowrap">{formatPrice(analytics.totals.collected, '')}</td>
                    <td className="py-3 px-3 text-center">—</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
