import React, { useState, useMemo, useEffect } from 'react';
import { 
  PurchaseInvoice, 
  Product, 
  InboundReceipt, 
  StoreSettings, 
  AppUser,
  PaymentStatus,
  PaymentMethod,
  Customer,
  Invoice,
  CustomerTransaction
} from '../types';
import { toPersianDigits, toEnglishDigits, formatPrice, getCurrentJalaliDate } from '../utils/jalali';
import { NewPurchaseInvoiceModal } from './NewPurchaseInvoiceModal';
import { PurchaseInvoiceViewModal } from './PurchaseInvoiceViewModal';
import { NumericInput } from './NumericInput';
import { isPureServicePurchaseInvoice, hasServicePurchaseItems, isServiceItem } from '../utils/serviceHelper';
import { StorageService, PAYMENT_METHOD_LABELS, canUserViewBuyPrices } from '../utils/storage';
import { computePurchaseInvoicesDebtMap, PurchaseInvoiceDebtSummary } from '../utils/purchaseDebtHelper';
import { canUserCreatePurchase, canUserSettleInvoice, canUserDeleteInvoice } from '../utils/permissions';
import { 
  Plus, 
  Search, 
  ShoppingBag, 
  Clock, 
  CheckCircle2, 
  AlertTriangle, 
  Eye, 
  Trash2, 
  PackageCheck,
  Edit3,
  BarChart3,
  Package,
  ChevronDown,
  ChevronUp,
  X,
  Wrench,
  CreditCard,
  Check,
  ShieldCheck,
  UserCheck,
  Building2,
  Calendar,
  Hash
} from 'lucide-react';

interface PurchaseInvoiceManagerProps {
  purchaseInvoices: PurchaseInvoice[];
  products: Product[];
  inboundReceipts: InboundReceipt[];
  customers?: Customer[];
  invoices?: Invoice[];
  transactions?: CustomerTransaction[];
  settings: StoreSettings;
  currentUser?: AppUser;
  onSavePurchaseInvoice: (
    invoice: PurchaseInvoice,
    receipt: InboundReceipt | null,
    newProducts: Product[],
    updatedProducts?: Product[]
  ) => void;
  onDeletePurchaseInvoice: (invoiceId: string) => void;
  onNavigateToWarehouseReceipt?: (receiptId: string) => void;
}

export const PurchaseInvoiceManager: React.FC<PurchaseInvoiceManagerProps> = ({
  purchaseInvoices,
  products,
  customers,
  invoices,
  transactions,
  settings,
  currentUser,
  onSavePurchaseInvoice,
  onDeletePurchaseInvoice,
  onNavigateToWarehouseReceipt,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending_receipt' | 'completed' | 'has_discrepancy' | 'unpaid' | 'services'>('all');
  const [creatorFilter, setCreatorFilter] = useState<string>('all');
  const [showStats, setShowStats] = useState(false);
  const [productStatsSearch, setProductStatsSearch] = useState('');
  const [productStatsSort, setProductStatsSort] = useState<'totalSpent' | 'totalQty' | 'invoiceCount' | 'lastDate'>('totalSpent');
  const [expandedStatProductKey, setExpandedStatProductKey] = useState<string | null>(null);

  // Modals
  const [isNewPurchaseModalOpen, setIsNewPurchaseModalOpen] = useState(false);
  const [newModalInitialMode, setNewModalInitialMode] = useState<'product' | 'service'>('product');
  const [editingPurchaseInvoice, setEditingPurchaseInvoice] = useState<PurchaseInvoice | null>(null);
  const [viewingPurchaseInvoice, setViewingPurchaseInvoice] = useState<PurchaseInvoice | null>(null);
  const [invoiceToDelete, setInvoiceToDelete] = useState<PurchaseInvoice | null>(null);

  // Permission flags
  const canCreatePurchase = !currentUser || canUserCreatePurchase(currentUser);
  const canViewBuyPrices = !currentUser || canUserViewBuyPrices(currentUser);
  const canSettlePurchase = canViewBuyPrices && (!currentUser || canUserSettleInvoice(currentUser));
  const canDeletePurchase = !currentUser || canUserDeleteInvoice(currentUser);
  const currencyLabel = settings.currency || 'تومان';

  // Quick Payment / Service Cost Settlement Modal State
  const [settlingInvoice, setSettlingInvoice] = useState<PurchaseInvoice | null>(null);
  const [settleStatus, setSettleStatus] = useState<PaymentStatus>('paid');
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('transfer');
  const [settlePaidAmount, setSettlePaidAmount] = useState<number>(0);
  const [settleTrackingDesc, setSettleTrackingDesc] = useState<string>('');
  const [settleChequeNumber, setSettleChequeNumber] = useState<string>('');
  const [settleChequeDueDate, setSettleChequeDueDate] = useState<string>('');

  const [storageVersion, setStorageVersion] = useState(0);
  useEffect(() => {
    if (customers !== undefined && invoices !== undefined && transactions !== undefined) return;
    return StorageService.subscribe(() => setStorageVersion((v) => v + 1));
  }, [customers, invoices, transactions]);

  const handleOpenSettleModal = (inv: PurchaseInvoice) => {
    if (!canSettlePurchase || !canViewBuyPrices) return;
    const debtInfo = getInvoiceDebtInfo(inv);
    const currentRem = debtInfo.remainingDebt;
    const maxDirectForFull = Math.max(0, (inv.finalTotal || 0) - debtInfo.ledgerAllocated);
    setSettlingInvoice(inv);
    setSettleStatus(
      debtInfo.effectivePaymentStatus === 'unpaid' || currentRem <= 0
        ? 'paid'
        : debtInfo.effectivePaymentStatus
    );
    setSettleMethod(inv.paymentMethod && inv.paymentMethod !== 'credit' ? inv.paymentMethod : 'transfer');
    setSettlePaidAmount(
      debtInfo.effectivePaymentStatus === 'unpaid' || currentRem <= 0
        ? maxDirectForFull
        : Math.min(maxDirectForFull, Math.max(0, inv.paidAmount || 0))
    );
    setSettleTrackingDesc(inv.transferDescription || '');
    setSettleChequeNumber(inv.chequeNumber || '');
    setSettleChequeDueDate(inv.chequeDueDate || '');
  };

  const handleSaveQuickSettlement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingInvoice || !canSettlePurchase || !canViewBuyPrices) return;
    const debtInfo = getInvoiceDebtInfo(settlingInvoice);
    const ledgerAllocated = debtInfo.ledgerAllocated;
    const directNeededForFull = Math.max(0, (settlingInvoice.finalTotal || 0) - ledgerAllocated);
    const finalPaid =
      settleStatus === 'paid'
        ? directNeededForFull
        : settleStatus === 'unpaid'
        ? 0
        : Math.min(directNeededForFull, Math.max(0, settlePaidAmount));
    const totalEffectiveAfter = finalPaid + ledgerAllocated;
    const effectiveStatus: PaymentStatus =
      settleStatus === 'unpaid'
        ? 'unpaid'
        : settleStatus === 'paid'
        ? ledgerAllocated > 0 && finalPaid < settlingInvoice.finalTotal
          ? finalPaid <= 0
            ? 'unpaid'
            : 'partial'
          : 'paid'
        : totalEffectiveAfter >= settlingInvoice.finalTotal && settlingInvoice.finalTotal > 0
        ? ledgerAllocated > 0 && finalPaid < settlingInvoice.finalTotal
          ? finalPaid <= 0
            ? 'unpaid'
            : 'partial'
          : 'paid'
        : finalPaid <= 0
        ? 'unpaid'
        : 'partial';
    const effectiveMethod: PaymentMethod =
      effectiveStatus === 'unpaid'
        ? 'credit'
        : settleMethod === 'credit'
        ? 'transfer'
        : settleMethod;
    const updatedInvoice: PurchaseInvoice = {
      ...settlingInvoice,
      paymentStatus: effectiveStatus,
      paymentMethod: effectiveMethod,
      paidAmount: finalPaid,
      transferDescription: effectiveStatus !== 'unpaid' ? settleTrackingDesc.trim() || undefined : undefined,
      chequeNumber: effectiveStatus !== 'unpaid' && effectiveMethod === 'cheque' ? settleChequeNumber.trim() || undefined : settlingInvoice.chequeNumber,
      chequeDueDate: effectiveStatus !== 'unpaid' && effectiveMethod === 'cheque' ? settleChequeDueDate.trim() || undefined : settlingInvoice.chequeDueDate,
      updatedAt: getCurrentJalaliDate(),
    };
    const existingReceipt = settlingInvoice.inboundReceiptId
      ? StorageService.getInboundReceipts().find((r) => r.id === settlingInvoice.inboundReceiptId) || null
      : null;
    onSavePurchaseInvoice(updatedInvoice, existingReceipt, []);
    setSettlingInvoice(null);
  };

  const previousSuppliers = Array.from(
    new Set(purchaseInvoices.map((inv) => inv.supplierName).filter(Boolean))
  );

  // Extract unique creators from purchase/service invoices for filter dropdown
  const availableCreators = useMemo(() => {
    const map = new Map<string, string>();
    purchaseInvoices.forEach((inv) => {
      const id = inv.createdById || inv.createdByName || 'system';
      const name = inv.createdByName || 'مدیر سیستم';
      if (!map.has(id)) {
        map.set(id, name);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [purchaseInvoices]);

  const resolvedCustomers = useMemo(
    () => (customers !== undefined ? customers : StorageService.getCustomers()),
    [customers, storageVersion]
  );
  const resolvedInvoices = useMemo(
    () => (invoices !== undefined ? invoices : StorageService.getInvoices()),
    [invoices, storageVersion]
  );
  const resolvedTransactions = useMemo(
    () => (transactions !== undefined ? transactions : StorageService.getCustomerTransactions()),
    [transactions, storageVersion]
  );

  // Reconciled debt summary per purchase invoice (direct paid + counterparty paid/received ledger)
  const purchaseDebtMap = useMemo(
    () =>
      computePurchaseInvoicesDebtMap(
        purchaseInvoices,
        resolvedCustomers,
        resolvedInvoices,
        resolvedTransactions
      ),
    [purchaseInvoices, resolvedCustomers, resolvedInvoices, resolvedTransactions]
  );

  const getInvoiceDebtInfo = (inv: PurchaseInvoice): PurchaseInvoiceDebtSummary => {
    const found = purchaseDebtMap.get(inv.id);
    if (found) return found;
    const finalTotal = Math.max(0, Number(inv.finalTotal) || 0);
    const rawPaid = Math.max(0, Number(inv.paidAmount) || 0);
    const directPaid =
      inv.paymentStatus === 'paid' ? Math.max(finalTotal, rawPaid) : Math.min(finalTotal, rawPaid);
    const remainingDebt = inv.paymentStatus === 'paid' ? 0 : Math.max(0, finalTotal - directPaid);
    return {
      invoiceId: inv.id,
      finalTotal,
      directPaid,
      ledgerAllocated: 0,
      effectivePaid: directPaid,
      remainingDebt,
      effectivePaymentStatus: remainingDebt <= 0 ? 'paid' : directPaid > 0 ? 'partial' : 'unpaid',
      partyTotalPurchased: finalTotal,
      partyTotalPaidOut: directPaid,
      partyTotalReceivedIn: 0,
      partyNetBalance: directPaid - finalTotal,
      settledViaLedger: false,
    };
  };

  const getInvoiceRemainingDebt = (inv: PurchaseInvoice): number => {
    return getInvoiceDebtInfo(inv).remainingDebt;
  };

  const normalizeJalaliDateKey = (dateStr?: string): string => {
    const clean = toEnglishDigits(dateStr || '').trim().replace(/-/g, '/');
    const parts = clean.split('/');
    if (parts.length === 3) {
      const y = parts[0].padStart(4, '0');
      const m = parts[1].padStart(2, '0');
      const d = parts[2].padStart(2, '0');
      return `${y}/${m}/${d}`;
    }
    return clean;
  };

  const getPurchaseInvoiceTimestamp = (inv: PurchaseInvoice): number => {
    if (inv.createdAt) {
      const parsed = Date.parse(toEnglishDigits(inv.createdAt));
      if (!Number.isNaN(parsed)) return parsed;
    }
    const idMatch = (inv.id || '').match(/(\d{10,})/);
    if (idMatch) {
      return Number(idMatch[1]) || 0;
    }
    return 0;
  };

  const filteredInvoices = useMemo(() => {
    const originalIndexMap = new Map<string, number>();
    purchaseInvoices.forEach((inv, idx) => {
      originalIndexMap.set(inv.id, idx);
    });

    return purchaseInvoices
      .filter((inv) => {
        const q = searchQuery.toLowerCase();
        const creatorName = (inv.createdByName || 'مدیر سیستم').toLowerCase();
        const creatorRole = (inv.createdByRole || '').toLowerCase();
        const matchesSearch =
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.supplierName.toLowerCase().includes(q) ||
          creatorName.includes(q) ||
          creatorRole.includes(q) ||
          (inv.notes && inv.notes.toLowerCase().includes(q)) ||
          inv.items.some((i) => i.productName.toLowerCase().includes(q));

        let matchesStatus = true;
        if (statusFilter === 'pending_receipt') {
          matchesStatus = inv.status === 'pending_receipt';
        } else if (statusFilter === 'completed') {
          matchesStatus = inv.status === 'completed';
        } else if (statusFilter === 'has_discrepancy') {
          matchesStatus = inv.status === 'has_discrepancy';
        } else if (statusFilter === 'unpaid') {
          matchesStatus = (purchaseDebtMap.get(inv.id)?.remainingDebt ?? getInvoiceRemainingDebt(inv)) > 0;
        } else if (statusFilter === 'services') {
          matchesStatus = hasServicePurchaseItems(inv, products);
        }

        let matchesCreator = true;
        if (creatorFilter !== 'all') {
          const invCreatorKey = inv.createdById || inv.createdByName || 'system';
          matchesCreator = invCreatorKey === creatorFilter || inv.createdByName === creatorFilter;
        }

        return matchesSearch && matchesStatus && matchesCreator;
      })
      .sort((a, b) => {
        const dateA = normalizeJalaliDateKey(a.date);
        const dateB = normalizeJalaliDateKey(b.date);
        if (dateA !== dateB) {
          return dateB.localeCompare(dateA);
        }

        const timeA = getPurchaseInvoiceTimestamp(a);
        const timeB = getPurchaseInvoiceTimestamp(b);
        if (timeA !== timeB) {
          return timeB - timeA;
        }

        const createdStrA = toEnglishDigits(a.createdAt || '');
        const createdStrB = toEnglishDigits(b.createdAt || '');
        if (createdStrA !== createdStrB) {
          return createdStrB.localeCompare(createdStrA);
        }

        const numCmp = toEnglishDigits(b.invoiceNumber || '').localeCompare(
          toEnglishDigits(a.invoiceNumber || ''),
          undefined,
          { numeric: true }
        );
        if (numCmp !== 0) return numCmp;

        return (originalIndexMap.get(a.id) ?? 0) - (originalIndexMap.get(b.id) ?? 0);
      });
  }, [purchaseInvoices, products, searchQuery, statusFilter, creatorFilter, purchaseDebtMap]);

  const activePurchaseInvoices = useMemo(
    () => purchaseInvoices.filter((inv) => inv.status !== 'cancelled'),
    [purchaseInvoices]
  );
  const totalPurchasesAmount = activePurchaseInvoices.reduce((sum, inv) => sum + inv.finalTotal, 0);
  const serviceInvoicesCount = activePurchaseInvoices.filter((inv) => hasServicePurchaseItems(inv, products)).length;
  const totalServicesSpent = activePurchaseInvoices.reduce((sum, inv) => {
    const srvSum = (inv.items || [])
      .filter((it) => isServiceItem(it, products))
      .reduce((s, it) => s + (it.total || 0), 0);
    return sum + srvSum;
  }, 0);
  const pendingReceiptCount = activePurchaseInvoices.filter((inv) => inv.status === 'pending_receipt').length;
  const discrepancyCount = activePurchaseInvoices.filter((inv) => inv.status === 'has_discrepancy').length;
  const unpaidCount = activePurchaseInvoices.filter((inv) => getInvoiceRemainingDebt(inv) > 0).length;
  const totalRemainingDebtAll = activePurchaseInvoices.reduce((sum, inv) => sum + getInvoiceRemainingDebt(inv), 0);
  const totalFilteredAmount = filteredInvoices
    .filter((inv) => inv.status !== 'cancelled')
    .reduce((sum, inv) => sum + (inv.finalTotal || 0), 0);
  const totalFilteredRemainingDebt = filteredInvoices
    .filter((inv) => inv.status !== 'cancelled')
    .reduce((sum, inv) => sum + getInvoiceRemainingDebt(inv), 0);

  // Per-Product Purchase Report Aggregation
  const productPurchaseStats = useMemo(() => {
    interface ProductPurchaseRecord {
      invoiceId: string;
      invoiceNumber: string;
      date: string;
      supplierName: string;
      quantity: number;
      buyPrice: number;
      total: number;
      invoiceRef: PurchaseInvoice;
    }

    interface ProductStatEntry {
      key: string;
      productId: string;
      productName: string;
      productCode: string;
      unit: string;
      currentStock?: number;
      totalQuantity: number;
      totalSpent: number;
      invoiceCount: number;
      minBuyPrice: number;
      maxBuyPrice: number;
      lastBuyPrice: number;
      lastPurchaseDate: string;
      lastPurchaseTimestamp: number;
      lastSupplierName: string;
      records: ProductPurchaseRecord[];
    }

    const map = new Map<string, ProductStatEntry>();

    // Sort active invoices chronologically ascending so the latest processed updates lastPurchaseDate & lastBuyPrice
    const sortedInvoices = activePurchaseInvoices.slice().sort((a, b) => {
      const dateA = normalizeJalaliDateKey(a.date);
      const dateB = normalizeJalaliDateKey(b.date);
      if (dateA !== dateB) return dateA.localeCompare(dateB);

      const timeA = getPurchaseInvoiceTimestamp(a);
      const timeB = getPurchaseInvoiceTimestamp(b);
      if (timeA !== timeB) return timeA - timeB;

      return toEnglishDigits(a.invoiceNumber || '').localeCompare(
        toEnglishDigits(b.invoiceNumber || ''),
        undefined,
        { numeric: true }
      );
    });

    sortedInvoices.forEach((inv) => {
      const invTime = getPurchaseInvoiceTimestamp(inv);
      inv.items.forEach((item) => {
        const key = item.productId || item.productName.trim().toLowerCase();
        if (!key) return;

        const matchedProduct = products.find(
          (p) => p.id === item.productId || p.name.trim().toLowerCase() === item.productName.trim().toLowerCase()
        );

        const existing = map.get(key);
        const qty = Number(item.quantity) || 0;
        const price = Number(item.buyPrice) || 0;
        const rowTotal = Number(item.total) || qty * price;

        const record: ProductPurchaseRecord = {
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          date: inv.date,
          supplierName: inv.supplierName || 'نامشخص',
          quantity: qty,
          buyPrice: price,
          total: rowTotal,
          invoiceRef: inv,
        };

        if (!existing) {
          map.set(key, {
            key,
            productId: item.productId || matchedProduct?.id || '',
            productName: matchedProduct?.name || item.productName,
            productCode: matchedProduct?.code || item.productCode || '---',
            unit: matchedProduct?.unit || item.unit || 'عدد',
            currentStock: matchedProduct?.stock,
            totalQuantity: qty,
            totalSpent: rowTotal,
            invoiceCount: 1,
            minBuyPrice: price,
            maxBuyPrice: price,
            lastBuyPrice: price,
            lastPurchaseDate: inv.date,
            lastPurchaseTimestamp: invTime,
            lastSupplierName: inv.supplierName || 'نامشخص',
            records: [record],
          });
        } else {
          existing.totalQuantity += qty;
          existing.totalSpent += rowTotal;
          existing.invoiceCount += 1;
          if (price > 0) {
            existing.minBuyPrice = existing.minBuyPrice > 0 ? Math.min(existing.minBuyPrice, price) : price;
            existing.maxBuyPrice = Math.max(existing.maxBuyPrice, price);
            existing.lastBuyPrice = price;
          }
          existing.lastPurchaseDate = inv.date;
          existing.lastPurchaseTimestamp = invTime;
          existing.lastSupplierName = inv.supplierName || existing.lastSupplierName;
          existing.records.unshift(record); // newest first in records list
        }
      });
    });

    const q = toEnglishDigits(productStatsSearch.trim()).toLowerCase();
    let list = Array.from(map.values());

    if (q) {
      list = list.filter(
        (it) =>
          it.productName.toLowerCase().includes(q) ||
          toEnglishDigits(it.productCode).toLowerCase().includes(q) ||
          it.lastSupplierName.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      if (productStatsSort === 'totalQty') return b.totalQuantity - a.totalQuantity;
      if (productStatsSort === 'invoiceCount') return b.invoiceCount - a.invoiceCount;
      if (productStatsSort === 'lastDate') {
        const dA = normalizeJalaliDateKey(a.lastPurchaseDate);
        const dB = normalizeJalaliDateKey(b.lastPurchaseDate);
        if (dA !== dB) return dB.localeCompare(dA);
        return b.lastPurchaseTimestamp - a.lastPurchaseTimestamp;
      }
      if (canViewBuyPrices) return b.totalSpent - a.totalSpent;
      return b.totalQuantity - a.totalQuantity;
    });

    return list;
  }, [activePurchaseInvoices, products, productStatsSearch, productStatsSort, canViewBuyPrices]);

  const handleConfirmDelete = () => {
    if (invoiceToDelete) {
      onDeletePurchaseInvoice(invoiceToDelete.id);
      setInvoiceToDelete(null);
    }
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Responsive Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 flex items-center justify-center shrink-0">
              <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-sm sm:text-lg font-black text-slate-900 dark:text-slate-100 truncate">
                فاکتورهای خرید کالا و خدمات
              </h1>
              <span className="text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-2 py-0.5 rounded-full font-bold shrink-0">
                {toPersianDigits(purchaseInvoices.length)} سند
              </span>
            </div>
          </div>

          {/* Mobile-only quick stats toggle right in top row */}
          <button
            type="button"
            onClick={() => setShowStats(!showStats)}
            className={`sm:hidden flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer shrink-0 ${
              showStats
                ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900'
                : 'bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
            }`}
            title="نمایش / پنهان کردن خلاصه آمار خرید"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>آمار خرید</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowStats(!showStats)}
            className={`hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
              showStats
                ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900'
                : 'bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
            }`}
            title="نمایش / پنهان کردن خلاصه آمار خرید"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>آمار خرید</span>
          </button>

          {canCreatePurchase ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setNewModalInitialMode('service');
                  setIsNewPurchaseModalOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2.5 sm:py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-sm active:scale-95 transition-all cursor-pointer"
                title="ثبت فاکتور خرید خدمات و پرداخت هزینه خدمات"
              >
                <Wrench className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">ثبت خرید خدمات / هزینه</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setNewModalInitialMode('product');
                  setIsNewPurchaseModalOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2.5 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm active:scale-95 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="truncate">ثبت فاکتور خرید کالا</span>
              </button>
            </>
          ) : (
            <div className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-950/50 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-800/70 text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
              <span>{canSettlePurchase ? 'مشاهده و تسویه مالی' : 'دسترسی فقط مشاهده'}</span>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible KPI Strip + Per-Product Purchase Report */}
      {showStats && (
        <div className="space-y-3 animate-in fade-in duration-150">
          {/* 5 Summary KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xs">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {canViewBuyPrices ? 'مجموع کل خریدها:' : 'تعداد کل فاکتورها:'}
              </div>
              <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 font-mono mt-0.5">
                {canViewBuyPrices ? (
                  <>
                    {toPersianDigits(formatPrice(totalPurchasesAmount, ''))}{' '}
                    <span className="text-[10px] font-normal">{currencyLabel}</span>
                  </>
                ) : (
                  <>
                    {toPersianDigits(activePurchaseInvoices.length)}{' '}
                    <span className="text-[10px] font-normal">سند</span>
                  </>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-amber-200 dark:border-amber-800/70 shadow-2xs">
              <div className="text-[11px] text-amber-700 dark:text-amber-300">خرید خدمات و هزینه‌ها:</div>
              <div className="text-xs sm:text-sm font-black text-amber-900 dark:text-amber-200 font-mono mt-0.5">
                {canViewBuyPrices ? (
                  <>
                    {toPersianDigits(formatPrice(totalServicesSpent, ''))}{' '}
                    <span className="text-[10px] font-normal">{currencyLabel} ({toPersianDigits(serviceInvoicesCount)} سند)</span>
                  </>
                ) : (
                  <>
                    {toPersianDigits(serviceInvoicesCount)} <span className="text-[10px] font-normal">سند</span>
                  </>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-blue-200 dark:border-blue-800/70 shadow-2xs">
              <div className="text-[11px] text-blue-700 dark:text-blue-300">در انتظار ورود به انبار:</div>
              <div className="text-xs sm:text-sm font-black text-blue-900 dark:text-blue-200 font-mono mt-0.5">
                {toPersianDigits(pendingReceiptCount)} <span className="text-[10px] font-normal">حواله</span>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-orange-200 dark:border-orange-800/70 shadow-2xs">
              <div className="text-[11px] text-orange-700 dark:text-orange-300">دارای مغایرت شمارش:</div>
              <div className="text-xs sm:text-sm font-black text-orange-900 dark:text-orange-200 font-mono mt-0.5">
                {toPersianDigits(discrepancyCount)} <span className="text-[10px] font-normal">مورد</span>
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1 bg-white dark:bg-slate-900 p-3 rounded-2xl border border-rose-200 dark:border-rose-800/70 shadow-2xs flex sm:block items-center justify-between">
              <div className="text-[11px] text-rose-700 dark:text-rose-300">
                {canViewBuyPrices ? 'مانده بدهی به فروشندگان:' : 'فاکتورهای تسویه‌نشده:'}
              </div>
              <div className="text-xs sm:text-sm font-black text-rose-900 dark:text-rose-200 font-mono tabular-nums sm:mt-0.5">
                {canViewBuyPrices ? (
                  <>
                    {toPersianDigits(formatPrice(totalRemainingDebtAll, ''))}{' '}
                    <span className="text-[10px] font-normal">{currencyLabel} ({toPersianDigits(unpaidCount)} فاکتور)</span>
                  </>
                ) : (
                  <>
                    {toPersianDigits(unpaidCount)} <span className="text-[10px] font-normal">فاکتور</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Per-Product Purchase Statistics & Report */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="p-3 sm:p-3.5 bg-slate-50/80 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <Package className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100">
                      گزارش آمار خرید به تفکیک هر کالا / خدمات
                    </h2>
                    <span className="text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 px-2 py-0.5 rounded-full">
                      {toPersianDigits(productPurchaseStats.length)} مورد
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {canViewBuyPrices
                      ? 'مجموع تعداد خریداری‌شده، میانگین و آخرین قیمت خرید هر کالا یا خدمات (روی هر ردیف کلیک کنید)'
                      : 'مجموع تعداد خریداری‌شده و دفعات خرید هر کالا یا خدمات (روی هر ردیف کلیک کنید)'}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                {/* Search inside product report */}
                <div className="relative flex-1 sm:w-56">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={productStatsSearch}
                    onChange={(e) => setProductStatsSearch(e.target.value)}
                    placeholder="جستجوی نام کالا، خدمات یا تامین‌کننده..."
                    className="w-full h-9 sm:h-8 pr-8 pl-7 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 focus:outline-none focus:border-emerald-500"
                  />
                  {productStatsSearch && (
                    <button
                      type="button"
                      onClick={() => setProductStatsSearch('')}
                      className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Sort selector */}
                <select
                  value={canViewBuyPrices || productStatsSort !== 'totalSpent' ? productStatsSort : 'totalQty'}
                  onChange={(e) => setProductStatsSort(e.target.value as any)}
                  className="h-9 sm:h-8 px-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  {canViewBuyPrices && <option value="totalSpent">مرتب‌سازی: بیشترین مبلغ خرید</option>}
                  <option value="totalQty">مرتب‌سازی: بیشترین تعداد خرید</option>
                  <option value="invoiceCount">مرتب‌سازی: بیشترین دفعات خرید</option>
                  <option value="lastDate">مرتب‌سازی: جدیدترین خرید</option>
                </select>
              </div>
            </div>

            {productPurchaseStats.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                هیچ سابقه خریدی یافت نشد.
              </div>
            ) : (
              <>
                {/* Mobile Cards for Product Purchase Stats */}
                <div className="block sm:hidden divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
                  {productPurchaseStats.map((stat, idx) => {
                    const avgPrice = stat.totalQuantity > 0 ? Math.round(stat.totalSpent / stat.totalQuantity) : 0;
                    const isExpanded = expandedStatProductKey === stat.key;
                    const sharePercent =
                      totalPurchasesAmount > 0
                        ? Math.min(100, Math.round((stat.totalSpent / totalPurchasesAmount) * 100))
                        : 0;

                    return (
                      <div key={stat.key} className="p-3 space-y-2">
                        <div
                          onClick={() => setExpandedStatProductKey(isExpanded ? null : stat.key)}
                          className="cursor-pointer space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                                {toPersianDigits(idx + 1)}
                              </span>
                              <span className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">{stat.productName}</span>
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                {toPersianDigits(stat.productCode)}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-bold shrink-0"
                            >
                              <span>{toPersianDigits(stat.invoiceCount)} فاکتور</span>
                              {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </button>
                          </div>

                          <div className={`grid ${canViewBuyPrices ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5 bg-slate-50 dark:bg-slate-800/70 p-2 rounded-xl border border-slate-200/60 dark:border-slate-700/60 text-[11px]`}>
                            <div>
                              <span className="text-[10px] text-slate-400 block">مجموع خرید:</span>
                              <span className="font-mono font-black text-emerald-700 dark:text-emerald-300">
                                {toPersianDigits(stat.totalQuantity)} {stat.unit}
                              </span>
                            </div>
                            {canViewBuyPrices ? (
                              <>
                                <div>
                                  <span className="text-[10px] text-slate-400 block">میانگین فی:</span>
                                  <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                                    {toPersianDigits(formatPrice(avgPrice, currencyLabel))}
                                  </span>
                                </div>
                                <div className="text-left">
                                  <span className="text-[10px] text-slate-400 block">مبلغ کل ({toPersianDigits(sharePercent)}٪):</span>
                                  <span className="font-mono font-black text-slate-900 dark:text-slate-100">
                                    {toPersianDigits(formatPrice(stat.totalSpent, currencyLabel))}
                                  </span>
                                </div>
                              </>
                            ) : (
                              <div className="text-left">
                                <span className="text-[10px] text-slate-400 block">آخرین خرید:</span>
                                <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                                  {toPersianDigits(stat.lastPurchaseDate)}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                            {stat.records.map((rec, rIdx) => (
                              <div
                                key={`${rec.invoiceId}-${rIdx}`}
                                className="p-2 rounded-lg bg-emerald-50/40 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-between gap-2 text-[11px]"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono font-black text-slate-900 dark:text-slate-100">{toPersianDigits(rec.invoiceNumber)}</span>
                                    <span className="text-slate-400 font-mono text-[10px]">{toPersianDigits(rec.date)}</span>
                                  </div>
                                  <div className="text-slate-600 dark:text-slate-300 truncate text-[10px]">{rec.supplierName}</div>
                                  <div className="font-mono text-[10px] text-emerald-900 dark:text-emerald-200 font-bold">
                                    {canViewBuyPrices
                                      ? `${toPersianDigits(rec.quantity)} ${stat.unit} × ${toPersianDigits(formatPrice(rec.buyPrice, ''))} = ${toPersianDigits(formatPrice(rec.total, ''))} ${currencyLabel}`
                                      : `${toPersianDigits(rec.quantity)} ${stat.unit}`}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setViewingPurchaseInvoice(rec.invoiceRef)}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-bold text-[10px] shrink-0 flex items-center gap-1"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>فاکتور</span>
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table for Product Purchase Stats */}
                <div className="hidden sm:block overflow-x-auto max-h-96">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                      <tr>
                        <th className="py-2.5 px-3 font-bold text-center w-9">#</th>
                        <th className="py-2.5 px-3 font-bold">نام و کد کالا / خدمات</th>
                        <th className="py-2.5 px-3 font-bold text-center">دفعات خرید</th>
                        <th className="py-2.5 px-3 font-bold text-center">مجموع تعداد خرید</th>
                        {canViewBuyPrices && (
                          <>
                            <th className="py-2.5 px-3 font-bold text-center">میانگین قیمت واحد</th>
                            <th className="py-2.5 px-3 font-bold text-center">آخرین قیمت خرید</th>
                            <th className="py-2.5 px-3 font-bold text-left">مجموع مبلغ خرید</th>
                          </>
                        )}
                        <th className="py-2.5 px-3 font-bold text-center w-20">ریز خرید</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {productPurchaseStats.map((stat, idx) => {
                        const avgPrice = stat.totalQuantity > 0 ? Math.round(stat.totalSpent / stat.totalQuantity) : 0;
                        const isExpanded = expandedStatProductKey === stat.key;
                        const sharePercent =
                          totalPurchasesAmount > 0
                            ? Math.min(100, Math.round((stat.totalSpent / totalPurchasesAmount) * 100))
                            : 0;

                        return (
                          <React.Fragment key={stat.key}>
                            <tr
                              onClick={() => setExpandedStatProductKey(isExpanded ? null : stat.key)}
                              className={`transition-colors cursor-pointer ${
                                isExpanded
                                  ? 'bg-emerald-50/70 dark:bg-emerald-950/45'
                                  : idx % 2 === 1
                                  ? 'bg-slate-50/50 dark:bg-slate-800/40 hover:bg-emerald-50/30 dark:hover:bg-emerald-950/30'
                                  : 'bg-white dark:bg-slate-900 hover:bg-emerald-50/30 dark:hover:bg-emerald-950/30'
                              }`}
                            >
                              <td className="py-2.5 px-3 text-center font-mono text-slate-400 font-bold text-[11px]">
                                {toPersianDigits(idx + 1)}
                              </td>

                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 shrink-0">
                                    {toPersianDigits(stat.productCode)}
                                  </span>
                                  <span className="font-bold text-slate-900 dark:text-slate-100">{stat.productName}</span>
                                  {typeof stat.currentStock === 'number' && (
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                                      موجودی فعلی: <strong className="font-mono text-slate-800 dark:text-slate-100">{toPersianDigits(stat.currentStock)}</strong> {stat.unit}
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <span className="font-mono font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                  {toPersianDigits(stat.invoiceCount)} فاکتور
                                </span>
                              </td>

                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <span className="font-mono font-black text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-0.5 rounded-lg">
                                  {toPersianDigits(stat.totalQuantity)} <span className="font-normal text-[10px]">{stat.unit}</span>
                                </span>
                              </td>

                              {canViewBuyPrices && (
                                <>
                                  <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                    {toPersianDigits(formatPrice(avgPrice, ''))} <span className="text-[10px] font-normal text-slate-400">{currencyLabel}</span>
                                  </td>

                                  <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                    <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                      {toPersianDigits(formatPrice(stat.lastBuyPrice, ''))} <span className="text-[10px] font-normal text-slate-400">{currencyLabel}</span>
                                    </div>
                                    <div className="text-[10px] text-slate-400">
                                      {toPersianDigits(stat.lastPurchaseDate)} • {stat.lastSupplierName}
                                    </div>
                                  </td>

                                  <td className="py-2.5 px-3 text-left whitespace-nowrap">
                                    <div className="flex items-center justify-end gap-1.5">
                                      <span className="font-mono font-black text-slate-900 dark:text-slate-100">
                                        {toPersianDigits(formatPrice(stat.totalSpent, ''))} <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">{currencyLabel}</span>
                                      </span>
                                      <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/70">
                                        {toPersianDigits(sharePercent)}٪
                                      </span>
                                    </div>
                                  </td>
                                </>
                              )}

                              <td className="py-2.5 px-3 text-center">
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-slate-700 dark:text-slate-200 hover:text-emerald-900 dark:hover:text-emerald-200 text-[11px] font-bold transition-colors cursor-pointer"
                                >
                                  <span>سوابق</span>
                                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                </button>
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80">
                                <td colSpan={canViewBuyPrices ? 8 : 5} className="p-3">
                                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-emerald-200 dark:border-emerald-800/70 p-2.5 space-y-2">
                                    <div className="flex items-center justify-between text-[11px] font-bold text-emerald-900 dark:text-emerald-200 border-b border-slate-100 dark:border-slate-800 pb-1.5">
                                      <span>
                                        ریز فاکتورهای خرید «{stat.productName}» ({toPersianDigits(stat.records.length)} مورد)
                                      </span>
                                      {canViewBuyPrices && (
                                        <span className="text-slate-500 dark:text-slate-400 font-normal">
                                          کمترین قیمت: <strong className="font-mono text-slate-800 dark:text-slate-100">{toPersianDigits(formatPrice(stat.minBuyPrice, ''))}</strong> {currencyLabel} | بیشترین قیمت: <strong className="font-mono text-slate-800 dark:text-slate-100">{toPersianDigits(formatPrice(stat.maxBuyPrice, ''))}</strong> {currencyLabel}
                                        </span>
                                      )}
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                      {stat.records.map((rec, rIdx) => (
                                        <div
                                          key={`${rec.invoiceId}-${rIdx}`}
                                          className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-2 text-[11px]"
                                        >
                                          <div className="min-w-0 space-y-0.5">
                                            <div className="flex items-center gap-1.5">
                                              <span className="font-mono font-black text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700/80">
                                                {toPersianDigits(rec.invoiceNumber)}
                                              </span>
                                              <span className="font-mono text-slate-500 dark:text-slate-400">
                                                {toPersianDigits(rec.date)}
                                              </span>
                                            </div>
                                            <div className="text-slate-700 dark:text-slate-200 font-bold truncate">
                                              تامین‌کننده: {rec.supplierName}
                                            </div>
                                            <div className="text-slate-500 dark:text-slate-400 font-mono">
                                              {canViewBuyPrices ? (
                                                <>
                                                  {toPersianDigits(rec.quantity)} {stat.unit} × {toPersianDigits(formatPrice(rec.buyPrice, ''))} ={' '}
                                                  <strong className="text-emerald-800 dark:text-emerald-300">{toPersianDigits(formatPrice(rec.total, ''))} {currencyLabel}</strong>
                                                </>
                                              ) : (
                                                <span>
                                                  تعداد: <strong className="text-emerald-800 dark:text-emerald-300">{toPersianDigits(rec.quantity)} {stat.unit}</strong>
                                                </span>
                                              )}
                                            </div>
                                          </div>

                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setViewingPurchaseInvoice(rec.invoiceRef);
                                            }}
                                            className="px-2 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-bold text-[10px] shrink-0 cursor-pointer flex items-center gap-1"
                                          >
                                            <Eye className="w-3 h-3" />
                                            <span>فاکتور</span>
                                          </button>
                                        </div>
                                      ))}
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
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Main Container: Unified Toolbar + Table/Cards */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs overflow-hidden">
        {/* Filter and Search Bar */}
        <div className="p-3 sm:p-3.5 border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 max-w-2xl">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجوی شماره فاکتور، تامین‌کننده، ثبت‌کننده، کالا یا خدمات..."
                className="w-full h-9 sm:h-auto pr-9 pl-8 py-1.5 text-xs rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {availableCreators.length > 0 && (
              <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 rounded-xl px-2.5 h-9 sm:h-auto sm:py-1 shadow-2xs shrink-0">
                <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <select
                  aria-label="فیلتر بر اساس کاربر ثبت‌کننده"
                  value={creatorFilter}
                  onChange={(e) => setCreatorFilter(e.target.value)}
                  className="w-full bg-transparent text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                >
                  <option value="all">همه ثبت‌کنندگان</option>
                  {availableCreators.map((c) => (
                    <option key={c.id} value={c.id}>
                      ثبت توسط: {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Status Filters */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar bg-slate-200/60 dark:bg-slate-700/60 p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              همه ({toPersianDigits(purchaseInvoices.length)})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('services')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer flex items-center gap-1 ${
                statusFilter === 'services'
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'text-amber-800 dark:text-amber-300 hover:text-amber-950'
              }`}
            >
              <Wrench className="w-3 h-3" />
              <span>خدمات و هزینه‌ها ({toPersianDigits(serviceInvoicesCount)})</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('pending_receipt')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                statusFilter === 'pending_receipt'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              منتظر ورود ({toPersianDigits(pendingReceiptCount)})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('completed')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                statusFilter === 'completed'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              تایید شده
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('has_discrepancy')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                statusFilter === 'has_discrepancy'
                  ? 'bg-orange-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              دارای مغایرت ({toPersianDigits(discrepancyCount)})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('unpaid')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                statusFilter === 'unpaid'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              نسیه / تسویه نشده ({toPersianDigits(unpaidCount)})
            </button>
          </div>
        </div>

        {/* Invoices List */}
        {filteredInvoices.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-2.5">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-slate-700 dark:text-slate-200 text-sm">
              فاکتور خریدی یافت نشد
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              {searchQuery
                ? 'موردی با مشخصات جستجو شده پیدا نشد.'
                : 'هنوز فاکتور خریدی ثبت نشده است.'}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile & Tablet Portrait View: Rich Touch-Friendly Cards */}
            <div className="block md:hidden divide-y divide-slate-200/70 dark:divide-slate-700/70">
              {filteredInvoices.map((inv, index) => {
                const hasDiscrepancy = inv.status === 'has_discrepancy';
                const isPending = inv.status === 'pending_receipt';
                const debtInfo = getInvoiceDebtInfo(inv);
                const isPaid = debtInfo.effectivePaymentStatus === 'paid';
                const isPartial = debtInfo.effectivePaymentStatus === 'partial';
                const remainingDebt = debtInfo.remainingDebt;
                const isServiceOnly = isPureServicePurchaseInvoice(inv, products);
                const hasServices = hasServicePurchaseItems(inv, products);

                return (
                  <div
                    key={inv.id}
                    onClick={() => setViewingPurchaseInvoice(inv)}
                    className={`p-3.5 space-y-2.5 transition-colors cursor-pointer active:bg-slate-100/80 ${
                      index % 2 === 1 ? 'bg-slate-50/50 dark:bg-slate-800/40' : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    {/* Top Row: Invoice Number, Date & Warehouse/Service Status */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="font-mono font-black text-xs text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700/80">
                          {toPersianDigits(inv.invoiceNumber)}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          {toPersianDigits(inv.date)}
                        </span>
                        {isServiceOnly ? (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 flex items-center gap-0.5">
                            <Wrench className="w-2.5 h-2.5" />
                            <span>خرید خدمات</span>
                          </span>
                        ) : hasServices ? (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70">
                            کالا + خدمات
                          </span>
                        ) : null}
                      </div>

                      {isServiceOnly ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 shrink-0">
                          ثبت قطعی خدمات
                        </span>
                      ) : isPending ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70 shrink-0">
                          منتظر ورود انبار
                        </span>
                      ) : hasDiscrepancy ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80 shrink-0">
                          دارای مغایرت
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 shrink-0">
                          تایید انبار
                        </span>
                      )}
                    </div>

                    {/* Middle Row: Supplier Name, Creator & Financial Box */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="font-black text-sm text-slate-900 dark:text-slate-100 truncate">
                          {inv.supplierName || 'تامین‌کننده ثبت‌نشده'}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                            {toPersianDigits(inv.items.length)} قلم
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded-md border border-slate-200/70 dark:border-slate-700/70">
                            <UserCheck className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                            <span className="truncate max-w-[110px]">{inv.createdByName || 'مدیر سیستم'}</span>
                          </span>
                        </div>
                        {/* Brief Items Preview on Mobile */}
                        {inv.items.length > 0 && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[220px] sm:max-w-xs">
                            {inv.items.slice(0, 2).map((it) => it.productName).join('، ')}
                            {inv.items.length > 2 ? ` و ${toPersianDigits(inv.items.length - 2)} مورد دیگر` : ''}
                          </div>
                        )}
                      </div>

                      {/* Financial & Payment Status Summary */}
                      <div className="text-left shrink-0 space-y-1">
                        {canViewBuyPrices ? (
                          <div className="font-mono font-black text-sm text-slate-900 dark:text-slate-100">
                            {toPersianDigits(formatPrice(inv.finalTotal, ''))}{' '}
                            <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">{currencyLabel}</span>
                          </div>
                        ) : (
                          <div className="text-[11px] font-bold text-slate-400">مبلغ محرمانه</div>
                        )}
                        <div className="flex flex-col items-end gap-0.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              isPaid
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                                : isPartial
                                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                                : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                            }`}
                          >
                            {isPaid ? 'تسویه شده' : isPartial ? 'بیعانه / بخشی' : 'نسیه / پرداخت‌نشده'}
                          </span>
                          {canViewBuyPrices && (
                            remainingDebt > 0 ? (
                              <>
                                <span className="text-[10px] font-mono tabular-nums font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 px-1.5 py-0.5 rounded-md border border-rose-200 dark:border-rose-800/70">
                                  مانده بدهی: {toPersianDigits(formatPrice(remainingDebt, ''))} {currencyLabel}
                                </span>
                                {debtInfo.effectivePaid > 0 && (
                                  <span className="text-[9.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                    {debtInfo.settledViaLedger ? 'پرداختی و تهاتر: ' : 'پرداختی: '}
                                    {toPersianDigits(formatPrice(debtInfo.effectivePaid, ''))} {currencyLabel}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                {debtInfo.settledViaLedger ? 'تسویه (با احتساب حساب طرف‌حساب)' : `مانده بدهی: ۰ ${currencyLabel}`}
                              </span>
                            )
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Bottom Action Bar (Touch-Friendly Buttons) */}
                    <div
                      className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setViewingPurchaseInvoice(inv)}
                          className="h-8 px-3 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>مشاهده و چاپ</span>
                        </button>

                        {canSettlePurchase && (
                          <button
                            type="button"
                            onClick={() => handleOpenSettleModal(inv)}
                            className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                              isPaid
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                            }`}
                            title="ثبت پرداخت / تسویه هزینه"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>{isPaid ? 'پرداختی' : 'ثبت پرداخت'}</span>
                          </button>
                        )}

                        {inv.inboundReceiptId && !isServiceOnly && onNavigateToWarehouseReceipt && (
                          <button
                            type="button"
                            onClick={() => onNavigateToWarehouseReceipt(inv.inboundReceiptId!)}
                            className="h-8 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            title="مشاهده حواله ورود انبار"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            <span>حواله</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {canCreatePurchase && (
                          <button
                            type="button"
                            onClick={() => setEditingPurchaseInvoice(inv)}
                            className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
                            title="ویرایش فاکتور خرید"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {canDeletePurchase && (
                          <button
                            type="button"
                            onClick={() => setInvoiceToDelete(inv)}
                            className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center cursor-pointer"
                            title="حذف فاکتور خرید"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop View: Ultra-Clean Responsive Table (Optimized for all desktop & laptop sizes) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80 select-none text-[11px]">
                    <th className="py-2.5 px-2.5 font-bold text-center w-10">#</th>
                    <th className="py-2.5 px-3 font-bold w-36">
                      <div className="flex items-center gap-1.5">
                        <Hash className="w-3.5 h-3.5 text-slate-400" />
                        <span>فاکتور و نوع</span>
                      </div>
                    </th>
                    <th className="py-2.5 px-3 font-bold min-w-[180px]">
                      <div className="flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-slate-400" />
                        <span>تامین‌کننده / مجری</span>
                      </div>
                    </th>
                    <th className="py-2.5 px-3 font-bold text-center w-28">
                      <div className="flex items-center justify-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>تاریخ</span>
                      </div>
                    </th>
                    <th className="py-2.5 px-2 font-bold text-center w-16" title="تعداد اقلام فاکتور">
                      <div className="flex items-center justify-center gap-1">
                        <Package className="w-3.5 h-3.5 text-slate-400" />
                        <span>اقلام</span>
                      </div>
                    </th>
                    <th className="py-2.5 px-3 font-bold text-left w-40">
                      <div className="flex items-center justify-end gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                        <span>مبلغ و تسویه</span>
                      </div>
                    </th>
                    <th className="py-2.5 px-3 font-bold text-left w-40" title="مانده بدهی به فروشنده / تامین‌کننده">
                      <div className="flex items-center justify-end gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                        <span>مانده بدهی</span>
                      </div>
                    </th>
                    <th className="py-2.5 px-2 font-bold text-center w-20" title="وضعیت رسید ورود انبار / خدمات">
                      <div className="flex items-center justify-center gap-1">
                        <PackageCheck className="w-3.5 h-3.5 text-slate-400" />
                        <span>انبار</span>
                      </div>
                    </th>
                    <th className="py-2.5 px-3 font-bold text-center w-40">
                      <span>عملیات</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredInvoices.map((inv, index) => {
                    const hasDiscrepancy = inv.status === 'has_discrepancy';
                    const isPending = inv.status === 'pending_receipt';
                    const debtInfo = getInvoiceDebtInfo(inv);
                    const isPaid = debtInfo.effectivePaymentStatus === 'paid';
                    const isPartial = debtInfo.effectivePaymentStatus === 'partial';
                    const isServiceOnly = isPureServicePurchaseInvoice(inv, products);
                    const hasServices = hasServicePurchaseItems(inv, products);
                    const remainingDebt = debtInfo.remainingDebt;

                    const itemsTooltip = inv.items && inv.items.length > 0
                      ? inv.items.map((i, idx) => `${toPersianDigits(idx + 1)}. ${i.productName} (${toPersianDigits(i.quantity)} ${i.unit || ''})`).join('\n')
                      : 'بدون اقلام';

                    return (
                      <tr
                        key={inv.id}
                        onClick={() => setViewingPurchaseInvoice(inv)}
                        className={`${
                          index % 2 === 1 ? 'bg-slate-50/50 dark:bg-slate-800/40' : 'bg-white dark:bg-slate-900'
                        } hover:bg-emerald-50/30 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer group`}
                      >
                        {/* Index */}
                        <td className="py-2.5 px-2 text-center font-mono text-slate-400 font-bold text-[11px]">
                          {toPersianDigits(index + 1)}
                        </td>

                        {/* Invoice Number + Type Icon Badge */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-black text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 group-hover:bg-white px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700/80 text-xs">
                              {toPersianDigits(inv.invoiceNumber)}
                            </span>
                            {isServiceOnly ? (
                              <span
                                className="w-6 h-6 rounded-lg bg-violet-100 dark:bg-violet-950/70 text-violet-800 dark:text-violet-300 border border-violet-200 dark:border-violet-800/70 flex items-center justify-center shrink-0"
                                title="خرید خدمات و هزینه (بی‌نیاز از انبار)"
                              >
                                <Wrench className="w-3 h-3" />
                              </span>
                            ) : hasServices ? (
                              <span
                                className="w-6 h-6 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 flex items-center justify-center shrink-0"
                                title="خرید ترکیبی کالا و خدمات"
                              >
                                <Wrench className="w-3 h-3 text-amber-700 dark:text-amber-300" />
                              </span>
                            ) : (
                              <span
                                className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 flex items-center justify-center shrink-0"
                                title="خرید کالا (ورود به انبار)"
                              >
                                <ShoppingBag className="w-3 h-3 text-emerald-700 dark:text-emerald-300" />
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Supplier / Service Provider + Creator Subtitle */}
                        <td className="py-2.5 px-3 min-w-[180px]">
                          <div className="min-w-0">
                            <div className="font-black text-slate-900 dark:text-slate-100 truncate max-w-[220px]" title={inv.supplierName}>
                              {inv.supplierName || 'تامین‌کننده ثبت‌نشده'}
                            </div>
                            <div
                              className="flex items-center gap-1 text-[10px] text-slate-400 mt-0.5"
                              title={`ثبت‌کننده: ${inv.createdByName || 'مدیر سیستم'}${inv.createdByRole ? ` (${inv.createdByRole})` : ''}${inv.updatedByName ? ` • آخرین ویرایش: ${inv.updatedByName}` : ''}`}
                            >
                              <UserCheck className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                              <span className="truncate max-w-[160px]">{inv.createdByName || 'مدیر سیستم'}</span>
                            </div>
                          </div>
                        </td>

                        {/* Date */}
                        <td className="py-2.5 px-3 text-center font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap text-xs">
                          {toPersianDigits(inv.date)}
                        </td>

                        {/* Items Count Badge */}
                        <td className="py-2.5 px-2 text-center whitespace-nowrap">
                          <span
                            className="inline-flex items-center justify-center gap-1 font-mono font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700/80 text-[11px] cursor-help"
                            title={itemsTooltip}
                          >
                            <Package className="w-3 h-3 text-slate-400" />
                            <span>{toPersianDigits(inv.items.length)}</span>
                          </span>
                        </td>

                        {/* Total Amount + Payment Status Icon Badge */}
                        <td className="py-2.5 px-3 text-left whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            {canViewBuyPrices ? (
                              <span className="font-black font-mono text-slate-900 dark:text-slate-100 text-xs">
                                {toPersianDigits(formatPrice(inv.finalTotal, ''))}{' '}
                                <span className="text-[10px] font-normal text-slate-400">{currencyLabel}</span>
                              </span>
                            ) : (
                              <span className="text-[11px] font-bold text-slate-400">محرمانه</span>
                            )}
                            <button
                              type="button"
                              disabled={!canSettlePurchase}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (canSettlePurchase) {
                                  handleOpenSettleModal(inv);
                                }
                              }}
                              className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border transition-all ${
                                canSettlePurchase ? 'hover:scale-110 cursor-pointer shadow-2xs' : 'cursor-default'
                              } ${
                                isPaid
                                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80'
                                  : isPartial
                                  ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/80'
                                  : 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700/80'
                              }`}
                              title={
                                !canViewBuyPrices
                                  ? isPaid
                                    ? 'تسویه کامل شده'
                                    : isPartial
                                    ? 'پرداخت / تهاتر بخشی'
                                    : 'نسیه / حساب دفتری'
                                  : isPaid
                                  ? debtInfo.settledViaLedger
                                    ? 'تسویه کامل شده (با احتساب مبالغ پرداختی و دریافتی طرف‌حساب)'
                                    : 'تسویه کامل شده (کلیک برای مشاهده/ویرایش پرداخت)'
                                  : isPartial
                                  ? `پرداخت / تهاتر بخشی (${toPersianDigits(formatPrice(debtInfo.effectivePaid, ''))} ${currencyLabel}) — مانده بدهی: ${toPersianDigits(formatPrice(remainingDebt, ''))} ${currencyLabel}`
                                  : `نسیه / حساب دفتری (بدهکار: ${toPersianDigits(formatPrice(remainingDebt, ''))} ${currencyLabel})`
                              }
                            >
                              {isPaid ? (
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                              ) : isPartial ? (
                                <Clock className="w-3.5 h-3.5" />
                              ) : (
                                <AlertTriangle className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>

                        {/* Remaining Debt to Seller (مانده بدهی به فروشنده) */}
                        <td className="py-2.5 px-3 text-left whitespace-nowrap">
                          {!canViewBuyPrices ? (
                            <span className="text-[11px] font-bold text-slate-400">
                              {remainingDebt > 0 ? 'دارای مانده' : 'تسویه'}
                            </span>
                          ) : remainingDebt > 0 ? (
                            <div className="flex flex-col items-end">
                              <button
                                type="button"
                                disabled={!canSettlePurchase}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (canSettlePurchase) {
                                    handleOpenSettleModal(inv);
                                  }
                                }}
                                title={
                                  canSettlePurchase
                                    ? `بدهی به ${inv.supplierName || 'فروشنده'}: ${toPersianDigits(formatPrice(remainingDebt, ''))} ${currencyLabel}${debtInfo.settledViaLedger ? ` (با کسر ${toPersianDigits(formatPrice(debtInfo.ledgerAllocated, ''))} ${currencyLabel} از پرداختی/دریافتی حساب)` : ''} — کلیک برای ثبت پرداخت`
                                    : `مانده بدهی به ${inv.supplierName || 'فروشنده'}: ${toPersianDigits(formatPrice(remainingDebt, ''))} ${currencyLabel}`
                                }
                                className={`inline-flex items-center gap-1 font-mono tabular-nums font-black text-xs px-2 py-0.5 rounded-lg border transition-colors ${
                                  isPartial
                                    ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                                    : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70 hover:bg-rose-100 dark:hover:bg-rose-900/60'
                                } ${canSettlePurchase ? 'cursor-pointer' : 'cursor-default'}`}
                              >
                                <span>{toPersianDigits(formatPrice(remainingDebt, ''))}</span>
                                <span className="text-[10px] font-normal opacity-80">{currencyLabel}</span>
                              </button>
                              {debtInfo.effectivePaid > 0 && (
                                <span className="text-[10px] font-mono tabular-nums text-slate-400 mt-0.5">
                                  {debtInfo.ledgerAllocated > 0 && debtInfo.directPaid > 0
                                    ? `پرداختی و تهاتر: ${toPersianDigits(formatPrice(debtInfo.effectivePaid, ''))} ${currencyLabel}`
                                    : debtInfo.ledgerAllocated > 0
                                    ? `پرداخت / تهاتر حساب: ${toPersianDigits(formatPrice(debtInfo.ledgerAllocated, ''))} ${currencyLabel}`
                                    : `پرداختی: ${toPersianDigits(formatPrice(debtInfo.directPaid, ''))} ${currencyLabel}`}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-col items-end">
                              <span
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 px-2 py-0.5 rounded-lg"
                                title={
                                  debtInfo.settledViaLedger
                                    ? `بدهی این فاکتور با احتساب مبالغ پرداخت‌شده و دریافت‌شده طرف‌حساب (${toPersianDigits(formatPrice(debtInfo.ledgerAllocated, ''))} ${currencyLabel} از گردش حساب) تسویه شده است`
                                    : 'بدهی این فاکتور به فروشنده به‌طور کامل تسویه شده است'
                                }
                              >
                                <Check className="w-3 h-3 stroke-[2.5]" />
                                <span>تسویه</span>
                              </span>
                              {debtInfo.settledViaLedger && (
                                <span className="text-[9.5px] text-emerald-700/80 font-medium mt-0.5">
                                  تسویه از گردش حساب
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Warehouse / Service Status Icon Badge */}
                        <td className="py-2.5 px-2 text-center whitespace-nowrap">
                          {isServiceOnly ? (
                            <span
                              className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800/70"
                              title="خرید خدمات و هزینه (بی‌نیاز از انبار)"
                            >
                              <Wrench className="w-3.5 h-3.5" />
                            </span>
                          ) : isPending ? (
                            <span
                              className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70"
                              title="در انتظار ورود به انبار و تایید اقلام"
                            >
                              <Clock className="w-3.5 h-3.5" />
                            </span>
                          ) : hasDiscrepancy ? (
                            <span
                              className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80"
                              title="دارای مغایرت در تحویل کالا به انبار"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70"
                              title="تحویل کامل و تایید انبار"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </td>

                        {/* Actions: Icon-Only Touch/Click Buttons with Tooltips */}
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
                            {canSettlePurchase && (
                              <button
                                type="button"
                                onClick={() => handleOpenSettleModal(inv)}
                                className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-all cursor-pointer ${
                                  isPaid
                                    ? 'bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300 border-slate-200 dark:border-slate-700/80'
                                    : 'bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                                }`}
                                title={isPaid ? 'مشاهده و ویرایش تسویه فاکتور' : 'ثبت پرداخت وجه و تسویه'}
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {inv.inboundReceiptId && !isServiceOnly && onNavigateToWarehouseReceipt && (
                              <button
                                type="button"
                                onClick={() => onNavigateToWarehouseReceipt(inv.inboundReceiptId!)}
                                className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 flex items-center justify-center transition-all cursor-pointer"
                                title="مشاهده حواله ورود در انبار"
                              >
                                <PackageCheck className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setViewingPurchaseInvoice(inv)}
                              className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                              title="مشاهده و چاپ فاکتور خرید"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {canCreatePurchase && (
                              <button
                                type="button"
                                onClick={() => setEditingPurchaseInvoice(inv)}
                                className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300 border border-slate-200 dark:border-slate-700/80 flex items-center justify-center transition-all cursor-pointer"
                                title="ویرایش فاکتور خرید"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {canDeletePurchase && (
                              <button
                                type="button"
                                onClick={() => setInvoiceToDelete(inv)}
                                className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-400 hover:text-rose-600 border border-slate-200 dark:border-slate-700/80 flex items-center justify-center transition-all cursor-pointer"
                                title="حذف فاکتور خرید"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <td colSpan={5} className="py-2.5 px-3 text-right">
                      جمع کل ({toPersianDigits(filteredInvoices.length)} فاکتور نمایش‌داده‌شده)
                    </td>
                    <td className="py-2.5 px-3 text-left whitespace-nowrap font-mono tabular-nums font-black text-slate-900 dark:text-slate-100">
                      {canViewBuyPrices ? (
                        <>
                          {toPersianDigits(formatPrice(totalFilteredAmount, ''))}{' '}
                          <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">{currencyLabel}</span>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-left whitespace-nowrap font-mono tabular-nums font-black">
                      {canViewBuyPrices ? (
                        <>
                          <span className={totalFilteredRemainingDebt > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}>
                            {toPersianDigits(formatPrice(totalFilteredRemainingDebt, ''))}
                          </span>{' '}
                          <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">{currencyLabel}</span>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </div>

      {/* New / Edit Purchase Invoice Modal */}
      {canCreatePurchase && (isNewPurchaseModalOpen || editingPurchaseInvoice) && (
        <NewPurchaseInvoiceModal
          products={products}
          settings={settings}
          currentUser={currentUser}
          previousSuppliers={previousSuppliers}
          editingInvoice={editingPurchaseInvoice}
          initialMode={newModalInitialMode}
          onClose={() => {
            setIsNewPurchaseModalOpen(false);
            setEditingPurchaseInvoice(null);
          }}
          onSavePurchase={(savedInv, savedRec, newProds, updatedProds) => {
            onSavePurchaseInvoice(savedInv, savedRec, newProds, updatedProds);
            setIsNewPurchaseModalOpen(false);
            setEditingPurchaseInvoice(null);
          }}
        />
      )}

      {/* Quick Payment / Service Cost Settlement Modal */}
      {settlingInvoice && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-4 sm:p-5 max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200 dark:border-slate-700/80 animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700/80 pb-3 mb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-slate-900 dark:text-slate-100 text-xs sm:text-sm truncate">
                    ثبت پرداخت و تسویه فاکتور {toPersianDigits(settlingInvoice.invoiceNumber)}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {settlingInvoice.supplierName}{canViewBuyPrices ? ` • مبلغ کل: ${toPersianDigits(formatPrice(settlingInvoice.finalTotal, ''))} ${currencyLabel}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSettlingInvoice(null)}
                className="p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const settleDebtInfo = getInvoiceDebtInfo(settlingInvoice);
              const targetDirectFull = Math.max(0, (settlingInvoice.finalTotal || 0) - settleDebtInfo.ledgerAllocated);
              return (
                <>
                  {settleDebtInfo.ledgerAllocated > 0 && (
                    <div className="mb-3 p-2.5 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 text-[11px] text-indigo-900 dark:text-indigo-200 space-y-1">
                      <div className="font-bold">
                        مبلغ {toPersianDigits(formatPrice(settleDebtInfo.ledgerAllocated, ''))} {currencyLabel} از مانده این فاکتور از طریق پرداختی‌ها/دریافتی‌های ثبت‌شده در حساب «{settlingInvoice.supplierName}» پوشش داده شده است.
                      </div>
                      <div className="text-[10.5px] text-indigo-700 dark:text-indigo-300">
                        مانده بدهی فعلی فاکتور: <strong className="font-mono">{toPersianDigits(formatPrice(settleDebtInfo.remainingDebt, ''))}</strong> {currencyLabel}
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleSaveQuickSettlement} className="space-y-3.5 text-xs">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">وضعیت پرداخت هزینه / فاکتور:</label>
                      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSettleStatus('paid');
                            setSettlePaidAmount(targetDirectFull);
                          }}
                          className={`py-2 px-1.5 rounded-xl font-bold border text-center cursor-pointer transition-all ${
                            settleStatus === 'paid'
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          تسویه کامل
                        </button>
                        <button
                          type="button"
                          onClick={() => setSettleStatus('partial')}
                          className={`py-2 px-1.5 rounded-xl font-bold border text-center cursor-pointer transition-all ${
                            settleStatus === 'partial'
                              ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          پرداخت بخشی
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSettleStatus('unpaid');
                            setSettlePaidAmount(0);
                          }}
                          className={`py-2 px-1.5 rounded-xl font-bold border text-center cursor-pointer transition-all ${
                            settleStatus === 'unpaid'
                              ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          نسیه (دفتری)
                        </button>
                      </div>
                    </div>

                    {settleStatus !== 'unpaid' && (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">روش پرداخت وجه:</label>
                            <select
                              value={settleMethod}
                              onChange={(e) => setSettleMethod(e.target.value as PaymentMethod)}
                              className="w-full h-10 sm:h-9 px-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                            >
                              {Object.entries(PAYMENT_METHOD_LABELS)
                                .filter(([k]) => k !== 'credit')
                                .map(([key, label]) => (
                                  <option key={key} value={key}>
                                    {label}
                                  </option>
                                ))}
                            </select>
                          </div>

                          <div>
                            <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">مبلغ پرداختی ({currencyLabel}):</label>
                            <NumericInput
                              value={settleStatus === 'paid' ? targetDirectFull : settlePaidAmount}
                              disabled={settleStatus === 'paid'}
                              onChange={(val) => setSettlePaidAmount(val)}
                              className="w-full h-10 sm:h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono font-bold text-emerald-700 dark:text-emerald-300 text-left disabled:bg-slate-100"
                            />
                          </div>
                        </div>

                        {settleStatus === 'partial' && (
                          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-[11px]">
                            <span className="font-bold text-rose-800 dark:text-rose-300">مانده بدهی پس از این پرداخت:</span>
                            <span className="font-mono font-black text-rose-700 dark:text-rose-300">
                              {toPersianDigits(
                                formatPrice(
                                  Math.max(0, settlingInvoice.finalTotal - settleDebtInfo.ledgerAllocated - settlePaidAmount),
                                  ''
                                )
                              )}{' '}
                              {currencyLabel}
                            </span>
                          </div>
                        )}

                  {settleMethod === 'cheque' && (
                    <div className="grid grid-cols-2 gap-2 p-2.5 bg-amber-50/70 dark:bg-amber-950/45 rounded-xl border border-amber-200 dark:border-amber-800/70">
                      <div>
                        <label className="block text-[11px] font-bold text-amber-900 dark:text-amber-200 mb-1">شماره چک:</label>
                        <input
                          type="text"
                          value={settleChequeNumber}
                          onChange={(e) => setSettleChequeNumber(e.target.value)}
                          placeholder="شماره صیادی/چک..."
                          className="w-full h-9 sm:h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-700/80 bg-white dark:bg-slate-900 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-amber-900 dark:text-amber-200 mb-1">تاریخ سررسید:</label>
                        <input
                          type="text"
                          value={settleChequeDueDate}
                          onChange={(e) => setSettleChequeDueDate(e.target.value)}
                          placeholder="1404/02/15"
                          className="w-full h-9 sm:h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-700/80 bg-white dark:bg-slate-900 text-xs font-mono text-center"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">شماره پیگیری / شرح پرداخت هزینه:</label>
                    <input
                      type="text"
                      value={settleTrackingDesc}
                      onChange={(e) => setSettleTrackingDesc(e.target.value)}
                      placeholder="شماره فیش، کارت به کارت، شبا یا توضیحات پرداخت..."
                      className="w-full h-10 sm:h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                <button
                  type="button"
                  onClick={() => setSettlingInvoice(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>ذخیره اطلاعات پرداخت</span>
                </button>
              </div>
            </form>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Viewing & Printing Modal */}
      {viewingPurchaseInvoice && (
        <PurchaseInvoiceViewModal
          invoice={viewingPurchaseInvoice}
          settings={settings}
          currentUser={currentUser}
          debtSummary={purchaseDebtMap.get(viewingPurchaseInvoice.id)}
          onClose={() => setViewingPurchaseInvoice(null)}
          onEdit={
            canCreatePurchase
              ? (inv) => {
                  setViewingPurchaseInvoice(null);
                  setEditingPurchaseInvoice(inv);
                }
              : undefined
          }
          onOpenReceipt={(receiptId) => {
            if (onNavigateToWarehouseReceipt) {
              onNavigateToWarehouseReceipt(receiptId);
            }
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {invoiceToDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 dark:border-slate-700/80">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto mb-3">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-center text-slate-900 dark:text-slate-100 text-sm">
              حذف فاکتور خرید {toPersianDigits(invoiceToDelete.invoiceNumber)}
            </h3>
            <p className="text-xs text-center text-slate-500 dark:text-slate-400 mt-1">
              آیا از حذف این فاکتور خرید اطمینان دارید؟
            </p>
            <div className="flex items-center gap-2 mt-5">
              <button
                type="button"
                onClick={() => setInvoiceToDelete(null)}
                className="flex-1 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="flex-1 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 shadow-xs cursor-pointer"
              >
                بله، حذف شود
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
