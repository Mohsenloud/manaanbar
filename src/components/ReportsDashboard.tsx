import React, { useState, useMemo } from 'react';
import { createExcelWorkbook, appendSheet, downloadExcelWorkbook } from '../utils/excelWorkbook';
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
} from '../types';
import {
  formatPrice,
  toPersianDigits,
  toEnglishDigits,
  getCurrentJalaliDate,
  addDaysToJalali,
  getInvoiceDaysAge,
} from '../utils/jalali';
import { isServiceItem } from '../utils/serviceHelper';
import { StorageService, canUserViewBuyPrices } from '../utils/storage';
import { safeJsonToSheet } from '../utils/excelHelper';
import { normalizeSearchText } from '../utils/searchHelper';
import { isTabPermitted, isReadOnlyUser } from '../utils/permissions';
import { JalaliDatePicker } from './JalaliDatePicker';
import { PurchaseInvoiceViewModal } from './PurchaseInvoiceViewModal';
import { SmartPagination, paginateArray } from './SmartPagination';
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
import { renderReportsOverviewTab } from './reports/ReportsOverviewTab';
import { renderReportsDebtorsCreditorsTab } from './reports/ReportsDebtorsCreditorsTab';
import { renderReportsProductCustomerTab } from './reports/ReportsProductCustomerTab';
import { renderReportsProfitabilityTab } from './reports/ReportsProfitabilityTab';
import { renderReportsCashflowTab } from './reports/ReportsCashflowTab';
import { renderReportsWarehouseTab } from './reports/ReportsWarehouseTab';
import { ReportsChartsTab } from './reports/ReportsChartsTab';

interface ReportsDashboardProps {
  products: Product[];
  invoices: Invoice[];
  purchaseInvoices?: PurchaseInvoice[];
  customers?: Customer[];
  transactions?: CustomerTransaction[];
  settings: StoreSettings;
  currentUser?: AppUser;
  onOpenNewInvoice: () => void;
  onOpenInventory: () => void;
  onViewInvoice?: (invoice: Invoice) => void;
}

type DatePeriodFilter = 'all' | 'today' | '7days' | '30days' | 'year' | 'custom';
type ReportSubTab =
  | 'overview'
  | 'charts'
  | 'debtors_creditors'
  | 'product_customer'
  | 'profitability'
  | 'cashflow'
  | 'warehouse';
export type ItemSortMode = 'profit' | 'revenue' | 'quantity' | 'margin';
export type ItemTypeFilter = 'all' | 'goods' | 'services';
export type WarehouseHealthFilter = 'low_stock' | 'out_of_stock' | 'stagnant';
export type MatrixViewMode = 'by_product' | 'by_customer' | 'flat_log';
export type MatrixSortMode = 'quantity' | 'revenue' | 'profit' | 'invoices';
export type DcStatusFilter = 'all_active' | 'debtors' | 'creditors' | 'settled' | 'all';
export type DcRoleFilter = 'all' | 'customer' | 'supplier';
export type DcSortMode = 'balance_abs' | 'debt_desc' | 'credit_desc' | 'turnover_desc' | 'name_asc';
export type DcViewLayout = 'split' | 'table';

/**
 * Normalizes any Jalali date string (e.g. "۱۴۰۳/۷/۵") to standard comparable "1403/07/05"
 */
function normalizeJalaliComparable(dateStr?: string): string {
  if (!dateStr) return '';
  const clean = toEnglishDigits(dateStr).replace(/[^\d/]/g, '').trim();
  const parts = clean.split('/').map(Number);
  if (parts.length < 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
    return clean;
  }
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${parts[0]}/${pad(parts[1])}/${pad(parts[2])}`;
}

/**
 * Checks whether a catalog product represents a non-physical service item.
 */
function isCatalogProductService(prod: Product): boolean {
  if (!prod) return false;
  if ((prod as any).isService === true || (prod as any).type === 'service') return true;
  const cat = (prod.category || '').trim().toLowerCase();
  if (cat === 'خدمات' || cat.includes('خدمات') || cat === 'service' || cat === 'services') {
    return true;
  }
  const code = (prod.code || '').trim().toUpperCase();
  if (code.startsWith('SRV-') || code.startsWith('SRV')) {
    return true;
  }
  return false;
}

/**
 * Resolves the unit cost (buyPrice) of an invoice item, falling back to the product/variant catalog
 * if the invoice item was saved with buyPrice = 0 or undefined.
 */
function resolveItemUnitCost(item: InvoiceItem, products: Product[]): number {
  const directBuyPrice = Number(item.buyPrice) || 0;
  if (directBuyPrice > 0) return directBuyPrice;

  if (!products || products.length === 0) return 0;

  const matchedProduct = products.find(
    (p) =>
      (item.productId && p.id === item.productId) ||
      (p.code && (item.productCode || item.code) && p.code.trim() === (item.productCode || item.code || '').trim())
  );

  if (!matchedProduct) return 0;

  if (matchedProduct.hasVariants && matchedProduct.variants && matchedProduct.variants.length > 0) {
    const matchedVariant = matchedProduct.variants.find(
      (v) =>
        (item.variantId && v.id === item.variantId) ||
        (item.variantName && v.name.trim() === item.variantName.trim())
    );
    if (matchedVariant && Number(matchedVariant.buyPrice) > 0) {
      return Number(matchedVariant.buyPrice);
    }
  }

  return Number(matchedProduct.buyPrice || matchedProduct.purchasePrice) || 0;
}

/**
 * Calculates the actual paid and remaining amounts for a confirmed invoice.
 */
function resolveInvoicePaymentBreakdown(inv: Invoice): { paid: number; remaining: number } {
  const finalTotal = Math.max(0, Number(inv.finalTotal) || 0);
  if (inv.paymentStatus === 'paid') {
    return { paid: finalTotal, remaining: 0 };
  }
  if (inv.paymentStatus === 'unpaid') {
    return { paid: 0, remaining: finalTotal };
  }
  // partial
  const paid = Math.min(finalTotal, Math.max(0, Number(inv.paidAmount) || 0));
  return { paid, remaining: Math.max(0, finalTotal - paid) };
}

export interface ProductCustomerSaleInvoiceRecord {
  invoiceId: string;
  invoiceNumber: string;
  date: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  productKey: string;
  productCode: string;
  productName: string;
  unit: string;
  isService: boolean;
  quantity: number;
  unitPrice: number;
  discountShare: number;
  netRevenue: number;
  totalCost: number;
  netProfit: number;
  paymentStatus: Invoice['paymentStatus'];
  rawInvoice: Invoice;
}

export const ReportsDashboard: React.FC<ReportsDashboardProps> = ({
  products,
  invoices,
  purchaseInvoices = [],
  customers = [],
  transactions = [],
  settings,
  currentUser,
  onOpenNewInvoice,
  onOpenInventory,
  onViewInvoice,
}) => {
  const [periodFilter, setPeriodFilter] = useState<DatePeriodFilter>('all');
  const [customFromDate, setCustomFromDate] = useState<string>(() => addDaysToJalali(-30));
  const [customToDate, setCustomToDate] = useState<string>(() => getCurrentJalaliDate());

  const canViewBuyPrices = canUserViewBuyPrices(currentUser);

  const [activeSubTab, setActiveSubTab] = useState<ReportSubTab>('overview');
  const [itemSortMode, setItemSortMode] = useState<ItemSortMode>(() =>
    canUserViewBuyPrices(currentUser) ? 'profit' : 'revenue'
  );
  const [itemTypeFilter, setItemTypeFilter] = useState<ItemTypeFilter>('all');
  const [itemSearchQuery, setItemSearchQuery] = useState<string>('');
  const [warehouseHealthFilter, setWarehouseHealthFilter] = useState<WarehouseHealthFilter>('low_stock');

  // Pagination states for heavy report tables
  const [dcPage, setDcPage] = useState(1);
  const [dcPageSize, setDcPageSize] = useState(50);
  const [matrixPage, setMatrixPage] = useState(1);
  const [matrixPageSize, setMatrixPageSize] = useState(50);
  const [profitPage, setProfitPage] = useState(1);
  const [profitPageSize, setProfitPageSize] = useState(50);

  // States for Product-to-Customer Matrix Report Tab
  const [matrixViewMode, setMatrixViewMode] = useState<MatrixViewMode>('by_product');
  const [matrixSortMode, setMatrixSortMode] = useState<MatrixSortMode>('quantity');
  const [selectedProductKey, setSelectedProductKey] = useState<string>('ALL');
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string>('ALL');
  const [matrixProductSearch, setMatrixProductSearch] = useState<string>('');
  const [matrixCustomerSearch, setMatrixCustomerSearch] = useState<string>('');
  const [expandedMatrixRowKey, setExpandedMatrixRowKey] = useState<string | null>(null);

  // States for Debtors & Creditors (لیست بدهکاران و بستانکاران) Report Tab
  const [dcViewLayout, setDcViewLayout] = useState<DcViewLayout>('split');
  const [dcStatusFilter, setDcStatusFilter] = useState<DcStatusFilter>('all_active');
  const [dcRoleFilter, setDcRoleFilter] = useState<DcRoleFilter>('all');
  const [dcSearchQuery, setDcSearchQuery] = useState<string>('');
  const [dcSortMode, setDcSortMode] = useState<DcSortMode>('balance_abs');
  const [expandedDcPartyKey, setExpandedDcPartyKey] = useState<string | null>(null);
  const [viewingPurchaseInvoice, setViewingPurchaseInvoice] = useState<PurchaseInvoice | null>(null);

  const currentJalaliYear = useMemo(() => {
    const today = toEnglishDigits(getCurrentJalaliDate());
    return today.split('/')[0] || '1404';
  }, []);

  // Filter helper by date period (including custom from/to Jalali range)
  const matchesPeriod = (dateStr?: string, createdAt?: string): boolean => {
    if (periodFilter === 'all') return true;
    if (periodFilter === 'custom') {
      const targetNorm = normalizeJalaliComparable(dateStr);
      if (!targetNorm) return false;
      const fromNorm = normalizeJalaliComparable(customFromDate);
      const toNorm = normalizeJalaliComparable(customToDate);
      if (fromNorm && targetNorm < fromNorm) return false;
      if (toNorm && targetNorm > toNorm) return false;
      return true;
    }
    const ageDays = getInvoiceDaysAge(dateStr, createdAt);
    if (periodFilter === 'today') return ageDays === 0;
    if (periodFilter === '7days') return ageDays <= 7;
    if (periodFilter === '30days') return ageDays <= 30;
    if (periodFilter === 'year') {
      const cleanDate = toEnglishDigits(dateStr || '').trim();
      if (cleanDate.startsWith(currentJalaliYear)) return true;
      return ageDays <= 365;
    }
    return true;
  };

  // Separate confirmed sales invoices from proforma quotes within the selected period
  const { confirmedInvoices, proformaInvoices, periodPurchaseInvoices, periodTransactions } = useMemo(() => {
    const filteredInvs = invoices.filter((inv) => matchesPeriod(inv.date, inv.createdAt));
    const confirmed = filteredInvs.filter((inv) => !inv.isProforma);
    const proformas = filteredInvs.filter((inv) => Boolean(inv.isProforma));
    const purchases = purchaseInvoices.filter(
      (pi) => pi.status !== 'cancelled' && matchesPeriod(pi.date, pi.createdAt)
    );
    const allTxns = transactions.length > 0 ? transactions : StorageService.getCustomerTransactions();
    const txns = allTxns.filter((t) => matchesPeriod(t.date, t.createdAt));
    return {
      confirmedInvoices: confirmed,
      proformaInvoices: proformas,
      periodPurchaseInvoices: purchases,
      periodTransactions: txns,
    };
  }, [invoices, purchaseInvoices, transactions, periodFilter, customFromDate, customToDate, currentJalaliYear]);

  // Comprehensive Financial, COGS, Profit, Item-Level & Product-to-Customer Matrix Analytics
  const financialAnalytics = useMemo(() => {
    let grossSalesTotal = 0; // Sum of finalTotal (includes tax, net of discounts)
    let netSalesExclTax = 0; // Revenue excluding VAT/Tax
    let totalTaxCollected = 0;
    let totalDiscountsGiven = 0;
    let totalCostOfGoodsSold = 0;
    let goodsRevenue = 0;
    let serviceRevenue = 0;
    let goodsCost = 0;
    let serviceCost = 0;

    let totalCollected = 0;
    let totalReceivables = 0;
    let paidInvoicesCount = 0;
    let partialInvoicesCount = 0;
    let unpaidInvoicesCount = 0;

    const paymentMethodTotals: Record<string, { label: string; amount: number; count: number }> = {
      cash: { label: 'نقدی', amount: 0, count: 0 },
      pos: { label: 'دستگاه کارتخوان (POS)', amount: 0, count: 0 },
      transfer: { label: 'واریز به حساب / کارت به کارت', amount: 0, count: 0 },
      cheque: { label: 'چک بانکی', amount: 0, count: 0 },
      credit: { label: 'نسیه / اعتباری', amount: 0, count: 0 },
    };

    const itemStatsMap: Record<
      string,
      {
        key: string;
        code: string;
        name: string;
        unit: string;
        isService: boolean;
        quantity: number;
        netRevenue: number;
        totalCost: number;
        netProfit: number;
        marginPercent: number;
        invoiceCount: number;
        uniqueBuyersCount: number;
      }
    > = {};

    const itemBuyersSetMap: Record<string, Set<string>> = {};

    const customerStatsMap: Record<
      string,
      {
        id: string;
        name: string;
        phone: string;
        invoicesCount: number;
        totalPurchased: number;
        totalPaid: number;
        totalDebt: number;
      }
    > = {};

    const saleRecords: ProductCustomerSaleInvoiceRecord[] = [];

    confirmedInvoices.forEach((inv) => {
      const invFinal = Math.max(0, Number(inv.finalTotal) || 0);
      const invTax = Math.max(0, Number(inv.taxAmount) || 0);
      const invInvoiceDiscount = Math.max(0, Number(inv.totalDiscount) || 0);
      const invNetExclTax = Math.max(0, invFinal - invTax);

      grossSalesTotal += invFinal;
      netSalesExclTax += invNetExclTax;
      totalTaxCollected += invTax;

      // Payment & Receivables breakdown
      const { paid, remaining } = resolveInvoicePaymentBreakdown(inv);
      totalCollected += paid;
      totalReceivables += remaining;

      if (inv.paymentStatus === 'paid') paidInvoicesCount++;
      else if (inv.paymentStatus === 'partial') partialInvoicesCount++;
      else unpaidInvoicesCount++;

      const methodKey = inv.paymentMethod && paymentMethodTotals[inv.paymentMethod] ? inv.paymentMethod : 'cash';
      paymentMethodTotals[methodKey].amount += invFinal;
      paymentMethodTotals[methodKey].count += 1;

      // Customer breakdown
      const custKey = (inv.customerId || inv.customerName || 'unknown').trim();
      const custName = (inv.customerName || 'مشتری عمومی').trim();
      const custPhone = (inv.customerPhone || '').trim();

      if (!customerStatsMap[custKey]) {
        customerStatsMap[custKey] = {
          id: custKey,
          name: custName,
          phone: custPhone,
          invoicesCount: 0,
          totalPurchased: 0,
          totalPaid: 0,
          totalDebt: 0,
        };
      }
      customerStatsMap[custKey].invoicesCount += 1;
      customerStatsMap[custKey].totalPurchased += invFinal;
      customerStatsMap[custKey].totalPaid += paid;
      customerStatsMap[custKey].totalDebt += remaining;

      // Calculate sum of line totals to distribute invoice-level discount proportionally
      const itemsSubtotalAfterRowDiscount = inv.items.reduce((acc, it) => {
        const qty = Math.max(0, Number(it.quantity) || 0);
        const unitPrice = Math.max(0, Number(it.unitPrice ?? it.price) || 0);
        const rowDisc = Math.max(0, Number(it.discount) || 0);
        const rowTotal = Number(it.total) || Math.max(0, qty * unitPrice - rowDisc);
        return acc + rowTotal;
      }, 0);

      let rowDiscountsSum = 0;
      const seenItemsInInvoice = new Set<string>();

      inv.items.forEach((item) => {
        const qty = Math.max(0, Number(item.quantity) || 0);
        const unitPrice = Math.max(0, Number(item.unitPrice ?? item.price) || 0);
        const rowDiscount = Math.max(0, Number(item.discount) || 0);
        rowDiscountsSum += rowDiscount;

        const rawRowTotal = Number(item.total) || Math.max(0, qty * unitPrice - rowDiscount);
        // Proportionally deduct invoice-level discount from each line item's net revenue
        const discountShare =
          itemsSubtotalAfterRowDiscount > 0
            ? (rawRowTotal / itemsSubtotalAfterRowDiscount) * invInvoiceDiscount
            : 0;
        const itemNetRevenue = Math.max(0, rawRowTotal - discountShare);

        const unitCost = resolveItemUnitCost(item, products);
        const itemTotalCost = qty * unitCost;
        const itemNetProfit = itemNetRevenue - itemTotalCost;
        const serviceFlag = isServiceItem(item, products);

        totalCostOfGoodsSold += itemTotalCost;

        if (serviceFlag) {
          serviceRevenue += itemNetRevenue;
          serviceCost += itemTotalCost;
        } else {
          goodsRevenue += itemNetRevenue;
          goodsCost += itemTotalCost;
        }

        const pid =
          item.productId ||
          item.productCode ||
          item.code ||
          (item.productName || item.name || 'item').trim();
        const variantSuffix = item.variantName ? ` (${item.variantName})` : '';
        const statKey = item.variantId ? `${pid}_${item.variantId}` : pid;
        const displayProductName = `${item.productName || item.name || 'بدون نام'}${variantSuffix}`;
        const displayProductCode = item.productCode || item.code || '-';
        const displayUnit = item.unit || 'عدد';

        if (!itemStatsMap[statKey]) {
          itemStatsMap[statKey] = {
            key: statKey,
            code: displayProductCode,
            name: displayProductName,
            unit: displayUnit,
            isService: serviceFlag,
            quantity: 0,
            netRevenue: 0,
            totalCost: 0,
            netProfit: 0,
            marginPercent: 0,
            invoiceCount: 0,
            uniqueBuyersCount: 0,
          };
          itemBuyersSetMap[statKey] = new Set<string>();
        }

        itemStatsMap[statKey].quantity += qty;
        itemStatsMap[statKey].netRevenue += itemNetRevenue;
        itemStatsMap[statKey].totalCost += itemTotalCost;
        itemBuyersSetMap[statKey].add(custKey);

        if (!seenItemsInInvoice.has(statKey)) {
          itemStatsMap[statKey].invoiceCount += 1;
          seenItemsInInvoice.add(statKey);
        }

        saleRecords.push({
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          date: inv.date,
          customerId: custKey,
          customerName: custName,
          customerPhone: custPhone,
          productKey: statKey,
          productCode: displayProductCode,
          productName: displayProductName,
          unit: displayUnit,
          isService: serviceFlag,
          quantity: qty,
          unitPrice,
          discountShare: rowDiscount + discountShare,
          netRevenue: itemNetRevenue,
          totalCost: itemTotalCost,
          netProfit: itemNetProfit,
          paymentStatus: inv.paymentStatus,
          rawInvoice: inv,
        });
      });

      totalDiscountsGiven += invInvoiceDiscount + rowDiscountsSum;
    });

    // Finalize item profit, margin, and unique buyers count
    const allSoldItems = Object.values(itemStatsMap).map((entry) => {
      const netProfit = entry.netRevenue - entry.totalCost;
      const marginPercent =
        entry.netRevenue > 0 ? Math.round((netProfit / entry.netRevenue) * 100) : 0;
      return {
        ...entry,
        netProfit,
        marginPercent,
        uniqueBuyersCount: itemBuyersSetMap[entry.key]?.size || 0,
      };
    });

    // Net operating profit = Net sales (excl. tax) - COGS
    const netProfit = netSalesExclTax - totalCostOfGoodsSold;
    const profitMargin =
      netSalesExclTax > 0 ? Math.round((netProfit / netSalesExclTax) * 100) : 0;

    const proformaTotalValue = proformaInvoices.reduce(
      (sum, inv) => sum + (Number(inv.finalTotal) || 0),
      0
    );

    const totalPurchaseSpend = periodPurchaseInvoices.reduce(
      (sum, pi) => sum + (Number(pi.finalTotal) || 0),
      0
    );

    const topCustomers = Object.values(customerStatsMap).sort(
      (a, b) => b.totalPurchased - a.totalPurchased
    );

    const debtorCustomers = Object.values(customerStatsMap)
      .filter((c) => c.totalDebt > 0)
      .sort((a, b) => b.totalDebt - a.totalDebt);

    return {
      grossSalesTotal,
      netSalesExclTax,
      totalTaxCollected,
      totalDiscountsGiven,
      totalCostOfGoodsSold,
      netProfit,
      profitMargin,
      goodsRevenue,
      serviceRevenue,
      goodsProfit: goodsRevenue - goodsCost,
      serviceProfit: serviceRevenue - serviceCost,
      totalCollected,
      totalReceivables,
      paidInvoicesCount,
      partialInvoicesCount,
      unpaidInvoicesCount,
      paymentMethodList: Object.values(paymentMethodTotals).filter((m) => m.count > 0),
      allSoldItems,
      proformaTotalValue,
      totalPurchaseSpend,
      topCustomers,
      debtorCustomers,
      saleRecords,
    };
  }, [confirmedInvoices, proformaInvoices, periodPurchaseInvoices, products]);

  // Product-to-Customer Matrix Analytics (کدام محصول به چه اشخاصی و به چه مقدار فروخته شده است)
  const productCustomerMatrix = useMemo(() => {
    const prodSearch = matrixProductSearch.trim().toLowerCase();
    const custSearch = matrixCustomerSearch.trim().toLowerCase();

    // Filter saleRecords by selected product, selected customer, and search queries
    const filteredRecords = financialAnalytics.saleRecords.filter((rec) => {
      if (selectedProductKey !== 'ALL' && rec.productKey !== selectedProductKey) return false;
      if (selectedCustomerKey !== 'ALL' && rec.customerId !== selectedCustomerKey) return false;
      if (prodSearch) {
        const matchProd =
          rec.productName.toLowerCase().includes(prodSearch) ||
          rec.productCode.toLowerCase().includes(prodSearch);
        if (!matchProd) return false;
      }
      if (custSearch) {
        const matchCust =
          rec.customerName.toLowerCase().includes(custSearch) ||
          rec.customerPhone.toLowerCase().includes(custSearch);
        if (!matchCust) return false;
      }
      return true;
    });

    // Summary metrics for filtered selection
    let totalQuantity = 0;
    let totalNetRevenue = 0;
    let totalNetProfit = 0;
    let minUnitPrice = Infinity;
    let maxUnitPrice = 0;
    const uniqueCustomersSet = new Set<string>();
    const uniqueProductsSet = new Set<string>();
    const uniqueInvoicesSet = new Set<string>();
    const unitsSet = new Set<string>();

    filteredRecords.forEach((rec) => {
      totalQuantity += rec.quantity;
      totalNetRevenue += rec.netRevenue;
      totalNetProfit += rec.netProfit;
      if (rec.unitPrice > 0) {
        if (rec.unitPrice < minUnitPrice) minUnitPrice = rec.unitPrice;
        if (rec.unitPrice > maxUnitPrice) maxUnitPrice = rec.unitPrice;
      }
      uniqueCustomersSet.add(rec.customerId);
      uniqueProductsSet.add(rec.productKey);
      uniqueInvoicesSet.add(rec.invoiceId);
      unitsSet.add(rec.unit);
    });

    if (minUnitPrice === Infinity) minUnitPrice = 0;
    const avgUnitPrice = totalQuantity > 0 ? Math.round(totalNetRevenue / totalQuantity) : 0;
    const dominantUnit = unitsSet.size === 1 ? Array.from(unitsSet)[0] : 'واحد';

    // Group 1: By Product -> Breakdown of Customers who bought that product (and also direct Customer rows when a product is selected)
    const productCustomerPairMap: Record<
      string,
      {
        pairKey: string;
        productKey: string;
        productCode: string;
        productName: string;
        unit: string;
        isService: boolean;
        customerId: string;
        customerName: string;
        customerPhone: string;
        quantity: number;
        netRevenue: number;
        totalCost: number;
        netProfit: number;
        minUnitPrice: number;
        maxUnitPrice: number;
        avgUnitPrice: number;
        firstDate: string;
        lastDate: string;
        invoicesCount: number;
        invoiceIds: Set<string>;
        records: ProductCustomerSaleInvoiceRecord[];
      }
    > = {};

    // Total quantity per product (to calculate each customer's percentage share of that product)
    const productTotalQtyMap: Record<string, number> = {};
    const customerTotalSpentMap: Record<string, number> = {};

    filteredRecords.forEach((rec) => {
      productTotalQtyMap[rec.productKey] = (productTotalQtyMap[rec.productKey] || 0) + rec.quantity;
      customerTotalSpentMap[rec.customerId] =
        (customerTotalSpentMap[rec.customerId] || 0) + rec.netRevenue;

      const pairKey = `${rec.productKey}__${rec.customerId}`;
      if (!productCustomerPairMap[pairKey]) {
        productCustomerPairMap[pairKey] = {
          pairKey,
          productKey: rec.productKey,
          productCode: rec.productCode,
          productName: rec.productName,
          unit: rec.unit,
          isService: rec.isService,
          customerId: rec.customerId,
          customerName: rec.customerName,
          customerPhone: rec.customerPhone,
          quantity: 0,
          netRevenue: 0,
          totalCost: 0,
          netProfit: 0,
          minUnitPrice: rec.unitPrice > 0 ? rec.unitPrice : Infinity,
          maxUnitPrice: rec.unitPrice > 0 ? rec.unitPrice : 0,
          avgUnitPrice: 0,
          firstDate: rec.date,
          lastDate: rec.date,
          invoicesCount: 0,
          invoiceIds: new Set<string>(),
          records: [],
        };
      }

      const entry = productCustomerPairMap[pairKey];
      entry.quantity += rec.quantity;
      entry.netRevenue += rec.netRevenue;
      entry.totalCost += rec.totalCost;
      entry.netProfit += rec.netProfit;
      if (rec.unitPrice > 0) {
        if (rec.unitPrice < entry.minUnitPrice) entry.minUnitPrice = rec.unitPrice;
        if (rec.unitPrice > entry.maxUnitPrice) entry.maxUnitPrice = rec.unitPrice;
      }

      const recNorm = normalizeJalaliComparable(rec.date);
      if (recNorm < normalizeJalaliComparable(entry.firstDate)) {
        entry.firstDate = rec.date;
      }
      if (recNorm > normalizeJalaliComparable(entry.lastDate)) {
        entry.lastDate = rec.date;
      }

      entry.invoiceIds.add(rec.invoiceId);
      entry.invoicesCount = entry.invoiceIds.size;
      entry.records.push(rec);
    });

    const pairRows = Object.values(productCustomerPairMap)
      .map((entry) => {
        const avg = entry.quantity > 0 ? Math.round(entry.netRevenue / entry.quantity) : 0;
        const prodTotalQty = productTotalQtyMap[entry.productKey] || 1;
        const shareOfProductQtyPercent = Math.round((entry.quantity / prodTotalQty) * 100);
        const custTotalSpent = customerTotalSpentMap[entry.customerId] || 1;
        const shareOfCustomerSpendPercent = Math.round((entry.netRevenue / custTotalSpent) * 100);

        return {
          ...entry,
          minUnitPrice: entry.minUnitPrice === Infinity ? 0 : entry.minUnitPrice,
          avgUnitPrice: avg,
          shareOfProductQtyPercent,
          shareOfCustomerSpendPercent,
        };
      })
      .sort((a, b) => {
        if (matrixSortMode === 'quantity') return b.quantity - a.quantity;
        if (matrixSortMode === 'revenue') return b.netRevenue - a.netRevenue;
        if (matrixSortMode === 'profit' && canViewBuyPrices) return b.netProfit - a.netProfit;
        return b.invoicesCount - a.invoicesCount;
      });

    return {
      filteredRecords,
      pairRows,
      totalQuantity,
      totalNetRevenue,
      totalNetProfit,
      minUnitPrice,
      maxUnitPrice,
      avgUnitPrice,
      dominantUnit,
      uniqueCustomersCount: uniqueCustomersSet.size,
      uniqueProductsCount: uniqueProductsSet.size,
      uniqueInvoicesCount: uniqueInvoicesSet.size,
    };
  }, [
    financialAnalytics.saleRecords,
    selectedProductKey,
    selectedCustomerKey,
    matrixProductSearch,
    matrixCustomerSearch,
    matrixSortMode,
    canViewBuyPrices,
  ]);

  // Physical Inventory Valuation & Health Analysis (Excludes non-physical Services & handles Variants)
  const warehouseAnalytics = useMemo(() => {
    const physicalProducts = products.filter((p) => !isCatalogProductService(p));

    // Track which product IDs have ever been sold in any confirmed invoice (all-time)
    const everSoldProductIds = new Set<string>();
    const everSoldProductCodes = new Set<string>();
    invoices.forEach((inv) => {
      if (inv.isProforma) return;
      inv.items.forEach((it) => {
        if (it.productId) everSoldProductIds.add(it.productId);
        if (it.productCode) everSoldProductCodes.add(it.productCode.trim());
      });
    });

    let inventoryCostValue = 0;
    let inventorySalesValue = 0;
    let totalPhysicalUnits = 0;

    const categoryMap: Record<
      string,
      {
        category: string;
        skuCount: number;
        totalStock: number;
        costValue: number;
        salesValue: number;
        potentialProfit: number;
      }
    > = {};

    const lowStockList: Array<{
      id: string;
      code: string;
      name: string;
      category: string;
      unit: string;
      stock: number;
      minStockAlert: number;
      buyPrice: number;
    }> = [];

    const stagnantList: Array<{
      id: string;
      code: string;
      name: string;
      category: string;
      unit: string;
      stock: number;
      tiedCapital: number;
    }> = [];

    let healthyCount = 0;
    let lowStockOnlyCount = 0;
    let outOfStockCount = 0;

    physicalProducts.forEach((p) => {
      const catName = (p.category || 'عمومی / دسته‌بندی نشده').trim();
      if (!categoryMap[catName]) {
        categoryMap[catName] = {
          category: catName,
          skuCount: 0,
          totalStock: 0,
          costValue: 0,
          salesValue: 0,
          potentialProfit: 0,
        };
      }
      categoryMap[catName].skuCount += 1;

      let prodCostVal = 0;
      let prodSalesVal = 0;
      let prodStock = 0;

      if (p.hasVariants && p.variants && p.variants.length > 0) {
        p.variants.forEach((v) => {
          const vStock = Math.max(0, Number(v.stock) || 0);
          const vBuy = Number(v.buyPrice) > 0 ? Number(v.buyPrice) : Number(p.buyPrice) || 0;
          const vSell = Number(v.sellPrice) > 0 ? Number(v.sellPrice) : Number(p.sellPrice) || 0;
          prodStock += vStock;
          prodCostVal += vStock * vBuy;
          prodSalesVal += vStock * vSell;
        });
      } else {
        prodStock = Math.max(0, Number(p.stock) || 0);
        prodCostVal = prodStock * (Number(p.buyPrice) || 0);
        prodSalesVal = prodStock * (Number(p.sellPrice) || 0);
      }

      inventoryCostValue += prodCostVal;
      inventorySalesValue += prodSalesVal;
      totalPhysicalUnits += prodStock;

      categoryMap[catName].totalStock += prodStock;
      categoryMap[catName].costValue += prodCostVal;
      categoryMap[catName].salesValue += prodSalesVal;
      categoryMap[catName].potentialProfit += Math.max(0, prodSalesVal - prodCostVal);

      const minAlert = Math.max(0, Number(p.minStockAlert) || 0);
      if (prodStock === 0) {
        outOfStockCount++;
        lowStockList.push({
          id: p.id,
          code: p.code,
          name: p.name,
          category: catName,
          unit: p.unit,
          stock: prodStock,
          minStockAlert: minAlert,
          buyPrice: Number(p.buyPrice) || 0,
        });
      } else if (prodStock <= minAlert) {
        lowStockOnlyCount++;
        lowStockList.push({
          id: p.id,
          code: p.code,
          name: p.name,
          category: catName,
          unit: p.unit,
          stock: prodStock,
          minStockAlert: minAlert,
          buyPrice: Number(p.buyPrice) || 0,
        });
      } else {
        healthyCount++;
      }

      // Check stagnant / dead stock (has stock in warehouse, never sold)
      const wasSold =
        everSoldProductIds.has(p.id) || (p.code && everSoldProductCodes.has(p.code.trim()));
      if (prodStock > 0 && !wasSold) {
        stagnantList.push({
          id: p.id,
          code: p.code,
          name: p.name,
          category: catName,
          unit: p.unit,
          stock: prodStock,
          tiedCapital: prodCostVal,
        });
      }
    });

    lowStockList.sort((a, b) => a.stock - b.stock);
    stagnantList.sort((a, b) => b.tiedCapital - a.tiedCapital);

    const categoryBreakdown = Object.values(categoryMap).sort(
      (a, b) => b.costValue - a.costValue
    );

    return {
      physicalProductsCount: physicalProducts.length,
      totalPhysicalUnits,
      inventoryCostValue,
      inventorySalesValue,
      potentialInventoryProfit: Math.max(0, inventorySalesValue - inventoryCostValue),
      healthyCount,
      lowStockOnlyCount,
      outOfStockCount,
      lowStockList,
      stagnantList,
      categoryBreakdown,
    };
  }, [products, invoices]);

  // Comprehensive Debtors & Creditors (لیست بدهکاران و بستانکاران) Analytics
  const debtorsCreditorsAnalytics = useMemo(() => {
    interface PartyBalanceRecord {
      key: string;
      customerObj: Customer;
      name: string;
      phone: string;
      nationalId: string;
      address: string;
      hasSales: boolean;
      hasPurchases: boolean;
      salesCount: number;
      purchasesCount: number;
      roleType: 'customer' | 'supplier' | 'both';
      roleLabel: string;
      totalDebit: number; // بدهکار شده (خرید از ما / دریافت وجه از ما)
      totalCredit: number; // بستانکار شده (واریز به ما / فروش کالا یا خدمات به ما)
      netBalance: number; // مثبت = بدهکار به ما (طلب ما) | منفی = بستانکار از ما (بدهی ما)
      absBalance: number;
      status: 'debtor' | 'creditor' | 'settled';
      unpaidDocsCount: number;
      lastActivityDate: string;
      entries: CustomerLedgerEntry[];
    }

    const allConfirmedSales = invoices.filter((inv) => !inv.isProforma);
    const allActivePurchases = purchaseInvoices.filter((pi) => pi.status !== 'cancelled');
    const allTxns = transactions.length > 0 ? transactions : StorageService.getCustomerTransactions();

    const normPhoneKey = (phone?: string): string => {
      const digits = toEnglishDigits(phone || '').replace(/[^\d]/g, '');
      return digits.length >= 10 ? digits.slice(-10) : digits;
    };

    const partyMap = new Map<string, Customer>();
    const allRegisteredCustomers = customers.length > 0 ? customers : StorageService.getCustomers();
    const registeredById = new Map<string, Customer>();
    const registeredByNormName = new Map<string, Customer[]>();

    allRegisteredCustomers.forEach((c) => {
      registeredById.set(c.id, c);
      partyMap.set(`cust:${c.id}`, c);
      const norm = normalizeSearchText(c.name);
      if (norm) {
        const list = registeredByNormName.get(norm) || [];
        list.push(c);
        registeredByNormName.set(norm, list);
      }
    });

    const findMatchingRegisteredCustomer = (
      idCandidate?: string,
      nameCandidate?: string,
      phoneCandidate?: string
    ): boolean => {
      if (idCandidate && registeredById.has(idCandidate)) return true;
      const norm = normalizeSearchText(nameCandidate);
      if (!norm) return false;
      const matches = registeredByNormName.get(norm) || [];
      if (matches.length === 0) return false;
      const cleanPhone = normPhoneKey(phoneCandidate);
      if (matches.length === 1) {
        const regPhone = normPhoneKey(matches[0].phone);
        if (cleanPhone && regPhone && cleanPhone !== regPhone) return false;
        return true;
      }
      if (cleanPhone) {
        return matches.some((m) => normPhoneKey(m.phone) === cleanPhone);
      }
      return true;
    };

    // Also include any ad-hoc customers from sales invoices
    allConfirmedSales.forEach((inv) => {
      const cleanName = (inv.customerName || '').trim();
      if (!cleanName) return;
      if (findMatchingRegisteredCustomer(inv.customerId, cleanName, inv.customerPhone)) return;
      const norm = normalizeSearchText(cleanName);
      const key = `adhoc:${norm}`;
      if (!partyMap.has(key)) {
        partyMap.set(key, {
          id: inv.customerId && inv.customerId !== 'guest' ? inv.customerId : key,
          name: cleanName,
          phone: inv.customerPhone || '',
          address: inv.customerAddress || '',
          nationalId: inv.customerNationalId || '',
          createdAt: inv.date || '',
        });
      }
    });

    // Also include any ad-hoc suppliers / service providers from purchase invoices
    allActivePurchases.forEach((pi) => {
      const cleanName = (pi.supplierName || '').trim();
      if (!cleanName) return;
      if (findMatchingRegisteredCustomer(undefined, cleanName, pi.supplierPhone)) return;
      const norm = normalizeSearchText(cleanName);
      const key = `adhoc:${norm}`;
      if (!partyMap.has(key)) {
        partyMap.set(key, {
          id: key,
          name: cleanName,
          phone: pi.supplierPhone || '',
          address: pi.supplierAddress || '',
          nationalId: pi.supplierEconomicCode || '',
          createdAt: pi.date || '',
        });
      } else {
        const existing = partyMap.get(key)!;
        if (!existing.phone && pi.supplierPhone) existing.phone = pi.supplierPhone;
        if (!existing.address && pi.supplierAddress) existing.address = pi.supplierAddress;
      }
    });

    // Also include any ad-hoc parties from standalone transactions
    allTxns.forEach((tx) => {
      const cleanName = (tx.customerName || '').trim();
      if (!cleanName) return;
      if (findMatchingRegisteredCustomer(tx.customerId, cleanName)) return;
      const norm = normalizeSearchText(cleanName);
      const key = `adhoc:${norm}`;
      if (!partyMap.has(key)) {
        partyMap.set(key, {
          id: tx.customerId && tx.customerId !== 'guest' ? tx.customerId : key,
          name: cleanName,
          phone: '',
          createdAt: tx.date || '',
        });
      }
    });

    const allParties: PartyBalanceRecord[] = [];
    let totalReceivablesFromDebtors = 0; // مجموع طلب ما از بدهکاران
    let totalPayablesToCreditors = 0; // مجموع بدهی ما به بستانکاران
    let debtorsCount = 0;
    let creditorsCount = 0;
    let settledCount = 0;

    partyMap.forEach((custObj, key) => {
      const ledger = StorageService.buildCustomerLedger(
        custObj,
        allConfirmedSales,
        allTxns,
        allActivePurchases
      );

      // Skip registered parties that have zero activity and zero balance across all history
      if (ledger.entries.length === 0 && ledger.netBalance === 0) {
        return;
      }

      const salesCount = ledger.entries.filter((e) => e.documentType === 'invoice').length;
      const purchasesCount = ledger.entries.filter((e) => e.documentType === 'purchase_invoice').length;
      const hasSales = salesCount > 0 || ledger.entries.some((e) => e.documentType === 'deposit' || e.documentType === 'debt');
      const hasPurchases = purchasesCount > 0;

      const roleType: 'customer' | 'supplier' | 'both' =
        hasSales && hasPurchases ? 'both' : hasPurchases ? 'supplier' : 'customer';

      const roleLabel =
        roleType === 'both'
          ? 'مشتری و تامین‌کننده'
          : roleType === 'supplier'
          ? 'تامین‌کننده / مجری خدمات'
          : 'مشتری / خریدار';

      const lastEntry = ledger.entries[ledger.entries.length - 1];
      const lastActivityDate = lastEntry?.date || custObj.createdAt || '—';

      if (ledger.balanceStatus === 'debtor') {
        totalReceivablesFromDebtors += ledger.netBalance;
        debtorsCount++;
      } else if (ledger.balanceStatus === 'creditor') {
        totalPayablesToCreditors += Math.abs(ledger.netBalance);
        creditorsCount++;
      } else {
        settledCount++;
      }

      allParties.push({
        key,
        customerObj: custObj,
        name: custObj.name,
        phone: custObj.phone || '',
        nationalId: custObj.nationalId || '',
        address: custObj.address || '',
        hasSales,
        hasPurchases,
        salesCount,
        purchasesCount,
        roleType,
        roleLabel,
        totalDebit: ledger.totalDebit,
        totalCredit: ledger.totalCredit,
        netBalance: ledger.netBalance,
        absBalance: Math.abs(ledger.netBalance),
        status: ledger.balanceStatus,
        unpaidDocsCount: ledger.unpaidInvoicesCount,
        lastActivityDate,
        entries: ledger.entries,
      });
    });

    const debtorsList = allParties
      .filter((p) => p.status === 'debtor')
      .sort((a, b) => b.netBalance - a.netBalance);

    const creditorsList = allParties
      .filter((p) => p.status === 'creditor')
      .sort((a, b) => b.absBalance - a.absBalance);

    const q = dcSearchQuery.trim().toLowerCase();
    const filteredParties = allParties
      .filter((p) => {
        if (dcStatusFilter === 'all_active' && p.status === 'settled') return false;
        if (dcStatusFilter === 'debtors' && p.status !== 'debtor') return false;
        if (dcStatusFilter === 'creditors' && p.status !== 'creditor') return false;
        if (dcStatusFilter === 'settled' && p.status !== 'settled') return false;

        if (dcRoleFilter === 'customer' && p.roleType === 'supplier') return false;
        if (dcRoleFilter === 'supplier' && p.roleType === 'customer') return false;

        if (q) {
          const matchName = p.name.toLowerCase().includes(q);
          const matchPhone = p.phone.toLowerCase().includes(q);
          const matchNid = p.nationalId.toLowerCase().includes(q);
          const matchAddr = p.address.toLowerCase().includes(q);
          if (!matchName && !matchPhone && !matchNid && !matchAddr) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (dcSortMode === 'debt_desc') return b.netBalance - a.netBalance;
        if (dcSortMode === 'credit_desc') return a.netBalance - b.netBalance;
        if (dcSortMode === 'turnover_desc') return b.totalDebit + b.totalCredit - (a.totalDebit + a.totalCredit);
        if (dcSortMode === 'name_asc') return a.name.localeCompare(b.name, 'fa');
        return b.absBalance - a.absBalance;
      });

    const filteredDebtors = filteredParties
      .filter((p) => p.status === 'debtor')
      .sort((a, b) => b.netBalance - a.netBalance);

    const filteredCreditors = filteredParties
      .filter((p) => p.status === 'creditor')
      .sort((a, b) => b.absBalance - a.absBalance);

    const filteredReceivables = filteredDebtors.reduce((s, p) => s + p.netBalance, 0);
    const filteredPayables = filteredCreditors.reduce((s, p) => s + p.absBalance, 0);
    const filteredSettledCount = filteredParties.filter((p) => p.status === 'settled').length;
    const isFiltered = Boolean(
      dcSearchQuery.trim() ||
      dcRoleFilter !== 'all' ||
      (dcStatusFilter !== 'all_active' && dcStatusFilter !== 'all')
    );

    return {
      allParties,
      debtorsList,
      creditorsList,
      filteredParties,
      filteredDebtors,
      filteredCreditors,
      totalReceivablesFromDebtors,
      totalPayablesToCreditors,
      netOverallBalance: totalReceivablesFromDebtors - totalPayablesToCreditors,
      debtorsCount,
      creditorsCount,
      settledCount,
      filteredReceivables,
      filteredPayables,
      filteredSettledCount,
      isFiltered,
    };
  }, [
    customers,
    invoices,
    purchaseInvoices,
    transactions,
    dcStatusFilter,
    dcRoleFilter,
    dcSearchQuery,
    dcSortMode,
  ]);

  // Filtered & sorted items for Profitability tab and Overview top list
  const sortedItems = useMemo(() => {
    const q = itemSearchQuery.trim().toLowerCase();
    return financialAnalytics.allSoldItems
      .filter((it) => {
        if (itemTypeFilter === 'goods' && it.isService) return false;
        if (itemTypeFilter === 'services' && !it.isService) return false;
        if (q) {
          return (
            it.name.toLowerCase().includes(q) ||
            it.code.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (itemSortMode === 'profit') return b.netProfit - a.netProfit;
        if (itemSortMode === 'revenue') return b.netRevenue - a.netRevenue;
        if (itemSortMode === 'margin') return b.marginPercent - a.marginPercent;
        return b.quantity - a.quantity;
      });
  }, [financialAnalytics.allSoldItems, itemTypeFilter, itemSearchQuery, itemSortMode]);

  // Helper to jump from any product row to its buyers report in the Product-Customer Matrix tab
  const handleInspectProductBuyers = (productKey: string) => {
    setSelectedProductKey(productKey);
    setSelectedCustomerKey('ALL');
    setMatrixProductSearch('');
    setMatrixCustomerSearch('');
    setMatrixViewMode('by_product');
    setActiveSubTab('product_customer');
  };

  // Export only the Product-to-Customer Matrix Excel
  const handleExportMatrixExcel = () => {
    const wb = createExcelWorkbook();
    const rows = productCustomerMatrix.pairRows.map((r, idx) => ({
      'ردیف': idx + 1,
      'کد کالا / خدمت': r.productCode,
      'نام کالا / محصول': r.productName,
      'نام شخص / مشتری': r.customerName,
      'تلفن مشتری': r.customerPhone || '-',
      'مقدار خریداری‌شده': r.quantity,
      'واحد': r.unit,
      'سهم از کل فروش این محصول (%)': `${r.shareOfProductQtyPercent}%`,
      'تعداد دفعات خرید (فاکتور)': r.invoicesCount,
      'میانگین فی فروش': r.avgUnitPrice,
      'کمترین فی': r.minUnitPrice,
      'بیشترین فی': r.maxUnitPrice,
      'مبلغ خالص فروش': Math.round(r.netRevenue),
      ...(canViewBuyPrices ? { 'سود خالص': Math.round(r.netProfit) } : {}),
      'اولین خرید در بازه': r.firstDate,
      'آخرین خرید در بازه': r.lastDate,
    }));

    const ws = safeJsonToSheet(rows);
    appendSheet(wb, ws, 'فروش کالا به اشخاص');

    const logRows = productCustomerMatrix.filteredRecords.map((rec, idx) => ({
      'ردیف': idx + 1,
      'تاریخ فاکتور': rec.date,
      'شماره فاکتور': rec.invoiceNumber,
      'نام مشتری / شخص': rec.customerName,
      'کد کالا': rec.productCode,
      'نام کالا / محصول': rec.productName,
      'مقدار': rec.quantity,
      'واحد': rec.unit,
      'فی واحد': rec.unitPrice,
      'مبلغ خالص ردیف': Math.round(rec.netRevenue),
      ...(canViewBuyPrices ? { 'سود ردیف': Math.round(rec.netProfit) } : {}),
    }));
    if (logRows.length > 0) {
      const wsLog = safeJsonToSheet(logRows);
      appendSheet(wb, wsLog, 'ریز فاکتورهای فروش کالا');
    }

    const dateStamp = toEnglishDigits(getCurrentJalaliDate()).replace(/\//g, '-');
    downloadExcelWorkbook(wb, `گزارش_فروش_کالا_به_اشخاص_${dateStamp}.xlsx`);
  };

  // Export comprehensive Excel workbook
  const handleExportExcelReport = () => {
    const wb = createExcelWorkbook();

    // 1. Summary Sheet
    const summaryRows = [
      { 'شاخص مالی و انبار': 'فروش قطعی کل (با احتساب مالیات)', 'مقدار / مبلغ': financialAnalytics.grossSalesTotal, 'واحد': settings.currency },
      { 'شاخص مالی و انبار': 'فروش خالص (بدون مالیات)', 'مقدار / مبلغ': financialAnalytics.netSalesExclTax, 'واحد': settings.currency },
      ...(canViewBuyPrices
        ? [
            { 'شاخص مالی و انبار': 'بهای تمام‌شده کالای فروش‌رفته (COGS)', 'مقدار / مبلغ': financialAnalytics.totalCostOfGoodsSold, 'واحد': settings.currency },
            { 'شاخص مالی و انبار': 'سود خالص عملیاتی فروش', 'مقدار / مبلغ': financialAnalytics.netProfit, 'واحد': settings.currency },
            { 'شاخص مالی و انبار': 'درصد حاشیه سود خالص', 'مقدار / مبلغ': `${financialAnalytics.profitMargin}%`, 'واحد': 'درصد' },
          ]
        : []),
      { 'شاخص مالی و انبار': 'مجموع تخفیفات اعطایی در فاکتورها', 'مقدار / مبلغ': financialAnalytics.totalDiscountsGiven, 'واحد': settings.currency },
      { 'شاخص مالی و انبار': 'مجموع مالیات بر ارزش افزوده', 'مقدار / مبلغ': financialAnalytics.totalTaxCollected, 'واحد': settings.currency },
      { 'شاخص مالی و انبار': 'مبالغ وصول‌شده (نقدی / تسویه‌شده)', 'مقدار / مبلغ': financialAnalytics.totalCollected, 'واحد': settings.currency },
      { 'شاخص مالی و انبار': 'مطالبات و مانده حساب‌های دریافتنی (نسیه)', 'مقدار / مبلغ': financialAnalytics.totalReceivables, 'واحد': settings.currency },
      { 'شاخص مالی و انبار': 'ارزش پیش‌فاکتورهای باز (تبدیل‌نشده)', 'مقدار / مبلغ': financialAnalytics.proformaTotalValue, 'واحد': settings.currency },
      ...(canViewBuyPrices
        ? [
            { 'شاخص مالی و انبار': 'سرمایه موجود در انبار (به قیمت خرید)', 'مقدار / مبلغ': warehouseAnalytics.inventoryCostValue, 'واحد': settings.currency },
          ]
        : []),
      { 'شاخص مالی و انبار': 'ارزش فروش موجودی انبار', 'مقدار / مبلغ': warehouseAnalytics.inventorySalesValue, 'واحد': settings.currency },
      ...(canViewBuyPrices
        ? [
            { 'شاخص مالی و انبار': 'سود بالقوه موجودی انبار', 'مقدار / مبلغ': warehouseAnalytics.potentialInventoryProfit, 'واحد': settings.currency },
          ]
        : []),
    ];
    const wsSummary = safeJsonToSheet(summaryRows);
    appendSheet(wb, wsSummary, canViewBuyPrices ? 'خلاصه مالی و سود' : 'خلاصه مالی و انبار');

    // 2. Product-to-Customer Matrix Sheet
    if (productCustomerMatrix.pairRows.length > 0) {
      const matrixRows = productCustomerMatrix.pairRows.map((r, idx) => ({
        'ردیف': idx + 1,
        'کد کالا': r.productCode,
        'نام محصول / خدمت': r.productName,
        'نام مشتری / شخص': r.customerName,
        'تلفن مشتری': r.customerPhone || '-',
        'مقدار خریداری‌شده': r.quantity,
        'واحد': r.unit,
        'سهم از کل فروش کالا (%)': `${r.shareOfProductQtyPercent}%`,
        'تعداد فاکتور': r.invoicesCount,
        'میانگین فی': r.avgUnitPrice,
        'مبلغ خالص فروش': Math.round(r.netRevenue),
        ...(canViewBuyPrices ? { 'سود خالص': Math.round(r.netProfit) } : {}),
        'آخرین خرید': r.lastDate,
      }));
      const wsMatrix = safeJsonToSheet(matrixRows);
      appendSheet(wb, wsMatrix, 'فروش هر کالا به اشخاص');
    }

    // 3. Item Profitability Sheet
    const itemRows = sortedItems.map((it, idx) => ({
      'رتبه': idx + 1,
      'کد کالا / خدمت': it.code,
      'شرح کالا یا خدمات': it.name,
      'نوع': it.isService ? 'خدمات' : 'کالای فیزیکی',
      'تعداد فروش': it.quantity,
      'واحد': it.unit,
      'تعداد خریداران یکتا': it.uniqueBuyersCount,
      'فروش خالص': Math.round(it.netRevenue),
      ...(canViewBuyPrices
        ? {
            'بهای تمام‌شده (خرید)': Math.round(it.totalCost),
            'سود خالص': Math.round(it.netProfit),
            'حاشیه سود (%)': `${it.marginPercent}%`,
          }
        : {}),
      'تعداد فاکتور': it.invoiceCount,
    }));
    if (itemRows.length > 0) {
      const wsItems = safeJsonToSheet(itemRows);
      appendSheet(wb, wsItems, canViewBuyPrices ? 'سودآوری تفکیکی اقلام' : 'فروش تفکیکی اقلام');
    }

    // 4. Warehouse Categories & Low Stock Sheet
    const warehouseRows = warehouseAnalytics.categoryBreakdown.map((cat) => ({
      'دسته‌بندی انبار': cat.category,
      'تعداد اقلام (SKU)': cat.skuCount,
      'مجموع موجودی': cat.totalStock,
      ...(canViewBuyPrices ? { 'ارزش خرید (سرمایه)': Math.round(cat.costValue) } : {}),
      'ارزش فروش': Math.round(cat.salesValue),
      ...(canViewBuyPrices ? { 'سود بالقوه': Math.round(cat.potentialProfit) } : {}),
    }));
    if (warehouseRows.length > 0) {
      const wsWarehouse = safeJsonToSheet(warehouseRows);
      appendSheet(wb, wsWarehouse, 'ارزش‌گذاری دسته‌بندی انبار');
    }

    if (warehouseAnalytics.lowStockList.length > 0) {
      const lowRows = warehouseAnalytics.lowStockList.map((p) => ({
        'کد کالا': p.code,
        'نام کالا': p.name,
        'دسته‌بندی': p.category,
        'موجودی فعلی': p.stock,
        'حداقل مجاز': p.minStockAlert,
        'واحد': p.unit,
        'وضعیت': p.stock === 0 ? 'ناموجود (اتمام)' : 'کمتر از نقطه سفارش',
      }));
      const wsLow = safeJsonToSheet(lowRows);
      appendSheet(wb, wsLow, 'کسری موجودی انبار');
    }

    // 5. Debtors & Creditors Sheet
    if (debtorsCreditorsAnalytics.allParties.length > 0) {
      const dcRows = debtorsCreditorsAnalytics.allParties.map((p, idx) => ({
        'ردیف': idx + 1,
        'نام شخص / طرف‌حساب': p.name,
        'شماره تماس': p.phone || '-',
        'نوع طرف‌حساب': p.roleLabel,
        'کل بدهکار (خرید از ما / دریافت وجه)': Math.round(p.totalDebit),
        'کل بستانکار (واریزی / فروش به ما)': Math.round(p.totalCredit),
        'مانده نهایی حساب': Math.round(p.absBalance),
        'وضعیت حساب':
          p.status === 'debtor'
            ? 'بدهکار (طلب ما)'
            : p.status === 'creditor'
            ? 'بستانکار (طلب از ما)'
            : 'تسویه شده',
        'آخرین فعالیت': p.lastActivityDate,
      }));
      const wsDc = safeJsonToSheet(dcRows);
      appendSheet(wb, wsDc, 'لیست بدهکاران و بستانکاران');
    }

    const dateStamp = toEnglishDigits(getCurrentJalaliDate()).replace(/\//g, '-');
    downloadExcelWorkbook(wb, `گزارش_مالی_و_تحلیل_انبار_${dateStamp}.xlsx`);
  };

  // Dedicated Excel export for Debtors & Creditors
  const handleExportDebtorsCreditorsExcel = () => {
    const wb = createExcelWorkbook();

    const debtorRows = debtorsCreditorsAnalytics.debtorsList.map((p, idx) => ({
      'رتبه': idx + 1,
      'نام بدهکار (مشتری / طرف‌حساب)': p.name,
      'تلفن تماس': p.phone || '-',
      'نقش': p.roleLabel,
      'کل مبلغ بدهکار (خرید / بدهی)': Math.round(p.totalDebit),
      'کل مبلغ پرداختی / بستانکار': Math.round(p.totalCredit),
      'مانده بدهی به ما (طلب ما)': Math.round(p.netBalance),
      'تعداد فاکتور فروش': p.salesCount,
      'آخرین فعالیت': p.lastActivityDate,
    }));
    const wsDebtors = safeJsonToSheet(
      debtorRows.length > 0
        ? debtorRows
        : [{ پیام: 'هیچ شخص بدهکاری در این بازه زمانی وجود ندارد.' }]
    );
    appendSheet(wb, wsDebtors, 'لیست بدهکاران (طلب ما)');

    const creditorRows = debtorsCreditorsAnalytics.creditorsList.map((p, idx) => ({
      'رتبه': idx + 1,
      'نام بستانکار (تامین‌کننده / شخص)': p.name,
      'تلفن تماس': p.phone || '-',
      'نقش': p.roleLabel,
      'کل مبلغ بستانکاری (فروش کالا یا خدمات به ما / واریزی)': Math.round(p.totalCredit),
      'کل مبلغ تسویه‌شده توسط ما': Math.round(p.totalDebit),
      'مانده طلب از ما (بدهی ما)': Math.round(p.absBalance),
      'تعداد فاکتور خرید/خدمات': p.purchasesCount,
      'آخرین فعالیت': p.lastActivityDate,
    }));
    const wsCreditors = safeJsonToSheet(
      creditorRows.length > 0
        ? creditorRows
        : [{ پیام: 'هیچ شخص یا تامین‌کننده بستانکاری در این بازه زمانی وجود ندارد.' }]
    );
    appendSheet(wb, wsCreditors, 'لیست بستانکاران (بدهی ما)');

    const allRows = debtorsCreditorsAnalytics.allParties.map((p, idx) => ({
      'ردیف': idx + 1,
      'نام طرف‌حساب': p.name,
      'تلفن': p.phone || '-',
      'نوع ارتباط': p.roleLabel,
      'جمع بدهکار': Math.round(p.totalDebit),
      'جمع بستانکار': Math.round(p.totalCredit),
      'مانده خالص': Math.round(p.absBalance),
      'وضعیت نهایی':
        p.status === 'debtor'
          ? 'بدهکار به ما'
          : p.status === 'creditor'
          ? 'بستانکار از ما'
          : 'تسویه کامل',
      'آخرین تراکنش': p.lastActivityDate,
    }));
    if (allRows.length > 0) {
      const wsAll = safeJsonToSheet(allRows);
      appendSheet(wb, wsAll, 'تراز کل طرف‌حساب‌ها');
    }

    const dateStamp = toEnglishDigits(getCurrentJalaliDate()).replace(/\//g, '-');
    downloadExcelWorkbook(wb, `لیست_بدهکاران_و_بستانکاران_${dateStamp}.xlsx`);
  };

  const collectionRatePercent =
    financialAnalytics.grossSalesTotal > 0
      ? Math.round((financialAnalytics.totalCollected / financialAnalytics.grossSalesTotal) * 100)
      : 100;

  const reportsCtx = {
    activeSubTab,
    canViewBuyPrices,
    currentUser,
    dcPage,
    dcPageSize,
    dcRoleFilter,
    dcSearchQuery,
    dcSortMode,
    dcStatusFilter,
    dcViewLayout,
    debtorsCreditorsAnalytics,
    expandedDcPartyKey,
    expandedMatrixRowKey,
    financialAnalytics,
    handleExportDebtorsCreditorsExcel,
    handleExportMatrixExcel,
    handleInspectProductBuyers,
    invoices,
    itemSearchQuery,
    itemSortMode,
    itemTypeFilter,
    matrixCustomerSearch,
    matrixPage,
    matrixPageSize,
    matrixProductSearch,
    matrixSortMode,
    matrixViewMode,
    onOpenInventory,
    onViewInvoice,
    periodPurchaseInvoices,
    productCustomerMatrix,
    profitPage,
    profitPageSize,
    proformaInvoices,
    selectedCustomerKey,
    selectedProductKey,
    setActiveSubTab,
    setDcPage,
    setDcPageSize,
    setDcRoleFilter,
    setDcSearchQuery,
    setDcSortMode,
    setDcStatusFilter,
    setDcViewLayout,
    setExpandedDcPartyKey,
    setExpandedMatrixRowKey,
    setItemSearchQuery,
    setItemSortMode,
    setItemTypeFilter,
    setMatrixCustomerSearch,
    setMatrixPage,
    setMatrixPageSize,
    setMatrixProductSearch,
    setMatrixSortMode,
    setMatrixViewMode,
    setProfitPage,
    setProfitPageSize,
    setSelectedCustomerKey,
    setSelectedProductKey,
    setViewingPurchaseInvoice,
    setWarehouseHealthFilter,
    settings,
    sortedItems,
    warehouseAnalytics,
    warehouseHealthFilter,
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-12">
      {/* Top Header & Time Period Controls */}
      <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs space-y-3.5">
        {/* Top Row: Title & Excel Export Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-900/50 shrink-0">
              <TrendingUp className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-slate-800 dark:text-slate-100">
                مرکز پیشرفته گزارشات مالی، فروش کالا به اشخاص و تحلیل انبار
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                گزارش‌گیری دقیق در بازه زمانی دلخواه، رهگیری فروش هر محصول به تفکیک خریدار، سود خالص و سلامت انبار
              </p>
            </div>
          </div>

          {/* Excel Export Button */}
          <button
            type="button"
            onClick={handleExportExcelReport}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer shadow-xs shrink-0 self-start sm:self-auto"
            title="دریافت فایل اکسل چندبرگی از گزارش مالی، ماتریس فروش کالا به اشخاص و وضعیت انبار"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>خروجی اکسل جامع</span>
          </button>
        </div>

        {/* Second Row: Period Filter Segmented Control (hidden on charts tab which uses Jalali year/month range) */}
        {activeSubTab !== 'charts' && (
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200/70 dark:border-slate-700/70 overflow-x-auto max-w-full">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 px-2.5 flex items-center gap-1.5 shrink-0">
                <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                بازه زمانی:
              </span>
              {(
                [
                  { id: 'all', label: 'همه زمان‌ها' },
                  { id: 'today', label: 'امروز' },
                  { id: '7days', label: '۷ روز اخیر' },
                  { id: '30days', label: '۳۰ روز اخیر' },
                  { id: 'year', label: `سال ${toPersianDigits(currentJalaliYear)}` },
                  { id: 'custom', label: 'بازه دلخواه (از / تا تاریخ)' },
                ] as { id: DatePeriodFilter; label: string }[]
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriodFilter(p.id)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer shrink-0 ${
                    periodFilter === p.id
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs border border-slate-200/80 dark:border-slate-700/80'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Custom Date Range Picker Bar (Shown when 'custom' is active) */}
        {activeSubTab !== 'charts' && periodFilter === 'custom' && (
          <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-extrabold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                انتخاب دوره زمانی دلخواه:
              </span>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">از تاریخ:</span>
                <div className="w-40">
                  <JalaliDatePicker
                    value={customFromDate}
                    onChange={(val) => setCustomFromDate(val)}
                    placeholder="۱۴۰۳/۰۱/۰۱"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">تا تاریخ:</span>
                <div className="w-40">
                  <JalaliDatePicker
                    value={customToDate}
                    onChange={(val) => setCustomToDate(val)}
                    placeholder="۱۴۰۳/۱۲/۲۹"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 text-indigo-800 dark:text-indigo-300 font-bold tabular-nums">
                {toPersianDigits(confirmedInvoices.length)} فاکتور قطعی در این بازه
              </span>
              <button
                type="button"
                onClick={() => {
                  setCustomFromDate(`${currentJalaliYear}/01/01`);
                  setCustomToDate(getCurrentJalaliDate());
                }}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 font-bold transition-colors cursor-pointer"
              >
                ابتدای سال تا امروز
              </button>
            </div>
          </div>
        )}

        {/* Sub-Navigation Tabs */}
        <div className="flex items-center gap-1.5 pt-3 border-t border-slate-100 dark:border-slate-800 overflow-x-auto">
          {(
            [
              { id: 'overview', label: 'نمای کلی و شاخص‌ها', icon: BarChart3, show: true },
              {
                id: 'charts',
                label: 'نمودارها و سود و زیان',
                icon: PieChart,
                show: true,
              },
              {
                id: 'debtors_creditors',
                label: `لیست بدهکاران و بستانکاران (${toPersianDigits(
                  debtorsCreditorsAnalytics.debtorsCount + debtorsCreditorsAnalytics.creditorsCount
                )})`,
                icon: Scale,
                show: true,
              },
              {
                id: 'product_customer',
                label: 'فروش کالا به اشخاص (محصول ⇄ مشتری)',
                icon: UserCheck,
                show: true,
              },
              {
                id: 'profitability',
                label: `تحلیل سودآوری اقلام (${toPersianDigits(financialAnalytics.allSoldItems.length)})`,
                icon: Award,
                show: canViewBuyPrices,
              },
              {
                id: 'cashflow',
                label: 'جریان نقدینگی و مطالبات',
                icon: Wallet,
                show: true,
              },
              {
                id: 'warehouse',
                label: `ارزش‌گذاری و سلامت انبار (${toPersianDigits(warehouseAnalytics.physicalProductsCount)})`,
                icon: Boxes,
                show: true,
              },
            ] as const
          ).filter((t) => t.show).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-slate-900 dark:bg-slate-800 text-white shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white border border-slate-200/60 dark:border-slate-700/60'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main KPI Cards (hidden on charts tab which shows period-scoped KPI cards) */}
      {activeSubTab !== 'charts' && (
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewBuyPrices ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3.5`}>
        {/* 1. Confirmed Sales Revenue */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
              <span className="text-xs font-bold">فروش قطعی (درآمد کل)</span>
              <span className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
                <DollarSign className="w-4 h-4" />
              </span>
            </div>
            <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 tabular-nums">
              {formatPrice(financialAnalytics.grossSalesTotal, settings.currency)}
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{toPersianDigits(confirmedInvoices.length)} فاکتور قطعی</span>
            <span>·</span>
            <span>خالص: {formatPrice(financialAnalytics.netSalesExclTax, settings.currency)}</span>
          </div>
        </div>

        {/* 2. Net Operating Profit & Margin (Only for users with canViewBuyPrices) */}
        {canViewBuyPrices && (
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                <span className="text-xs font-bold">سود خالص فروش</span>
                <span className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
                  <TrendingUp className="w-4 h-4" />
                </span>
              </div>
              <div
                className={`text-lg sm:text-xl font-black tabular-nums ${
                  financialAnalytics.netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatPrice(financialAnalytics.netProfit, settings.currency)}
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-0.5">
                <ArrowUpRight className="w-3.5 h-3.5" />
                حاشیه سود: {toPersianDigits(financialAnalytics.profitMargin)}٪
              </span>
              <span className="text-slate-400">
                بهای تمام‌شده: {formatPrice(financialAnalytics.totalCostOfGoodsSold, '')}
              </span>
            </div>
          </div>
        )}

        {/* 3. Cash Collected vs. Receivables */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
              <span className="text-xs font-bold">وصولی و مطالبات فاکتورها</span>
              <span className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400">
                <Wallet className="w-4 h-4" />
              </span>
            </div>
            <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 tabular-nums">
              {formatPrice(financialAnalytics.totalCollected, settings.currency)}
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] tabular-nums">
            <span className="text-slate-500 dark:text-slate-400">
              وصولی: <strong className="text-emerald-700 dark:text-emerald-300">{toPersianDigits(collectionRatePercent)}٪</strong>
            </span>
            <span className="text-rose-600 dark:text-rose-400 font-bold">
              مانده طلب: {formatPrice(financialAnalytics.totalReceivables, settings.currency)}
            </span>
          </div>
        </div>

        {/* 4. Physical Stock Capital Value */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
              <span className="text-xs font-bold">
                {canViewBuyPrices ? 'سرمایه موجودی انبار (خرید)' : 'ارزش موجودی انبار (فروش)'}
              </span>
              <span className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400">
                <Boxes className="w-4 h-4" />
              </span>
            </div>
            <div className="text-lg sm:text-xl font-black text-purple-700 dark:text-purple-300 tabular-nums">
              {formatPrice(
                canViewBuyPrices ? warehouseAnalytics.inventoryCostValue : warehouseAnalytics.inventorySalesValue,
                settings.currency
              )}
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            <span>ارزش فروش: {formatPrice(warehouseAnalytics.inventorySalesValue, '')}</span>
            {canViewBuyPrices && (
              <span className="text-purple-700 dark:text-purple-300 font-bold">
                سود انبار: {formatPrice(warehouseAnalytics.potentialInventoryProfit, '')}
              </span>
            )}
          </div>
        </div>
      </div>
      )}

      {/* ===================================================================
          SUB-TAB 1: OVERVIEW (نمای کلی و شاخص‌ها)
         =================================================================== */}
      {renderReportsOverviewTab(reportsCtx)}
      {activeSubTab === 'charts' && (
        <ReportsChartsTab
          invoices={invoices}
          purchaseInvoices={purchaseInvoices}
          products={products}
          settings={settings}
          canViewBuyPrices={canViewBuyPrices}
          onInspectProductBuyers={handleInspectProductBuyers}
          onOpenNewInvoice={onOpenNewInvoice}
        />
      )}
      {renderReportsDebtorsCreditorsTab(reportsCtx)}
      {renderReportsProductCustomerTab(reportsCtx)}
      {renderReportsProfitabilityTab(reportsCtx)}
      {renderReportsCashflowTab(reportsCtx)}
      {renderReportsWarehouseTab(reportsCtx)}

      {/* Modal for viewing purchase/service invoice directly from Debtors/Creditors ledger */}
      {viewingPurchaseInvoice && (
        <PurchaseInvoiceViewModal
          invoice={viewingPurchaseInvoice}
          settings={settings}
          currentUser={currentUser}
          onClose={() => setViewingPurchaseInvoice(null)}
        />
      )}
    </div>
  );
};

