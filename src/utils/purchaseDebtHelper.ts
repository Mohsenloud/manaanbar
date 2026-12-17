import {
  Customer,
  CustomerTransaction,
  Invoice,
  PaymentStatus,
  PurchaseInvoice,
} from '../types';
import { toEnglishDigits } from './jalali';
import { normalizeSearchText } from './searchHelper';

export interface PurchaseInvoiceDebtSummary {
  invoiceId: string;
  finalTotal: number;
  directPaid: number;
  ledgerAllocated: number;
  effectivePaid: number;
  remainingDebt: number;
  effectivePaymentStatus: PaymentStatus;
  partyTotalPurchased: number;
  partyTotalPaidOut: number;
  partyTotalReceivedIn: number;
  partyNetBalance: number;
  settledViaLedger: boolean;
}

function normalizePhoneDigits(phone?: string): string {
  const digits = toEnglishDigits(phone || '').replace(/[^\d]/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

function normalizeJalaliSortKey(dateStr?: string): string {
  const clean = toEnglishDigits(dateStr || '').trim();
  const parts = clean.split(/[/-]/);
  if (parts.length === 3) {
    return `${parts[0].padStart(4, '0')}/${parts[1].padStart(2, '0')}/${parts[2].padStart(2, '0')}`;
  }
  return clean;
}

function getPurchaseTimestamp(inv: PurchaseInvoice): number {
  if (inv.createdAt) {
    const parsed = Date.parse(toEnglishDigits(inv.createdAt));
    if (!Number.isNaN(parsed)) return parsed;
  }
  const match = (inv.id || '').match(/(\d{10,})/);
  if (match) return Number(match[1]) || 0;
  return 0;
}

/**
 * محاسبه دقیق «مانده بدهی» و «مبلغ پرداخت‌شده موثر» برای هر فاکتور خرید کالا و خدمات
 * با بررسی:
 * ۱. پرداخت‌های مستقیم ثبت‌شده روی خود فاکتور خرید (paidAmount / paymentStatus)
 * ۲. پرداخت‌های ثبت‌شده به طرف‌حساب در بخش دریافت‌ها و پرداخت‌ها / دفتر حساب (CustomerTransaction type='debt')
 * ۳. مبالغ دریافت‌شده و فاکتورهای فروش همان طرف‌حساب (Invoices & CustomerTransaction type='deposit')
 *    تا تراز واقعی بدهکار/بستانکار و تهاتر حساب طرف‌حساب (مشابه buildCustomerLedger) لحاظ شود.
 */
export function computePurchaseInvoicesDebtMap(
  purchaseInvoices: PurchaseInvoice[],
  customers: Customer[] = [],
  invoices: Invoice[] = [],
  transactions: CustomerTransaction[] = []
): Map<string, PurchaseInvoiceDebtSummary> {
  const result = new Map<string, PurchaseInvoiceDebtSummary>();
  if (!Array.isArray(purchaseInvoices) || purchaseInvoices.length === 0) {
    return result;
  }

  // Index customers by normalized name and unique phone
  const customersByNormName = new Map<string, Customer[]>();
  const customersByPhone = new Map<string, Customer[]>();

  customers.forEach((cust) => {
    const normName = normalizeSearchText(cust.name);
    if (normName) {
      const list = customersByNormName.get(normName) || [];
      list.push(cust);
      customersByNormName.set(normName, list);
    }
    const normPhone = normalizePhoneDigits(cust.phone);
    if (normPhone.length >= 10) {
      const list = customersByPhone.get(normPhone) || [];
      list.push(cust);
      customersByPhone.set(normPhone, list);
    }
  });

  interface PartyGroup {
    key: string;
    normNames: Set<string>;
    customerIds: Set<string>;
    purchases: PurchaseInvoice[];
    salesInvoices: Invoice[];
    transactions: CustomerTransaction[];
  }

  const partyGroups = new Map<string, PartyGroup>();

  const resolvePartyKeyForPurchase = (pur: PurchaseInvoice): {
    key: string;
    matchedCustomers: Customer[];
    normName: string;
  } => {
    const normName = normalizeSearchText(pur.supplierName);
    const normPhone = normalizePhoneDigits(pur.supplierPhone);

    if (!normName && normPhone.length < 10) {
      return {
        key: `__unnamed__:${pur.id}`,
        matchedCustomers: [],
        normName: '',
      };
    }

    let matchedCustomers: Customer[] = [];
    if (normName && customersByNormName.has(normName)) {
      matchedCustomers = customersByNormName.get(normName) || [];
    } else if (normPhone.length >= 10 && customersByPhone.has(normPhone)) {
      const byPhone = customersByPhone.get(normPhone) || [];
      if (byPhone.length === 1) {
        matchedCustomers = byPhone;
      }
    }

    const key =
      matchedCustomers.length > 0
        ? `cust:${normalizeSearchText(matchedCustomers[0].name) || matchedCustomers[0].id}`
        : normName
        ? `name:${normName}`
        : `phone:${normPhone}`;

    return { key, matchedCustomers, normName };
  };

  // Group all purchase invoices by counterparty
  purchaseInvoices.forEach((pur) => {
    const { key, matchedCustomers, normName } = resolvePartyKeyForPurchase(pur);
    let group = partyGroups.get(key);
    if (!group) {
      group = {
        key,
        normNames: new Set<string>(),
        customerIds: new Set<string>(),
        purchases: [],
        salesInvoices: [],
        transactions: [],
      };
      partyGroups.set(key, group);
    }

    if (normName) group.normNames.add(normName);
    matchedCustomers.forEach((c) => {
      group!.customerIds.add(c.id);
      const cName = normalizeSearchText(c.name);
      if (cName) group!.normNames.add(cName);
    });
    group.purchases.push(pur);
  });

  // Partition non-proforma sales invoices into party groups (avoiding double assignment)
  const groupList = Array.from(partyGroups.values()).filter((g) => !g.key.startsWith('__unnamed__:'));

  invoices.forEach((inv) => {
    if (inv.isProforma) return;
    const invNormName = normalizeSearchText(inv.customerName);
    let matchedGroup: PartyGroup | undefined;
    if (inv.customerId) {
      matchedGroup = groupList.find((g) => g.customerIds.has(inv.customerId));
    }
    if (!matchedGroup && invNormName) {
      matchedGroup = groupList.find((g) => g.normNames.has(invNormName));
    }
    if (matchedGroup) {
      matchedGroup.salesInvoices.push(inv);
    }
  });

  // Partition standalone transactions into party groups
  transactions.forEach((txn) => {
    const txnNormName = normalizeSearchText(txn.customerName);
    let matchedGroup: PartyGroup | undefined;
    if (txn.customerId) {
      matchedGroup = groupList.find((g) => g.customerIds.has(txn.customerId));
    }
    if (!matchedGroup && txnNormName) {
      matchedGroup = groupList.find((g) => g.normNames.has(txnNormName));
    }
    if (matchedGroup) {
      matchedGroup.transactions.push(txn);
    }
  });

  // Reconcile each party group
  partyGroups.forEach((group) => {
    const directInfoMap = new Map<
      string,
      { finalTotal: number; directPaid: number; directRemaining: number; isCancelled: boolean }
    >();

    let totalPurchaseFinal = 0;
    let totalPurchaseDirectPaid = 0;
    let totalDirectRemaining = 0;

    group.purchases.forEach((pur) => {
      const isCancelled = pur.status === 'cancelled';
      const finalTotal = Math.max(0, Number(pur.finalTotal) || 0);
      if (isCancelled) {
        directInfoMap.set(pur.id, {
          finalTotal,
          directPaid: 0,
          directRemaining: 0,
          isCancelled: true,
        });
        return;
      }

      const rawPaid = Math.max(0, Number(pur.paidAmount) || 0);
      const directPaid =
        pur.paymentStatus === 'paid'
          ? Math.max(finalTotal, rawPaid)
          : Math.min(finalTotal, rawPaid);
      const directRemaining =
        pur.paymentStatus === 'paid' ? 0 : Math.max(0, finalTotal - directPaid);

      directInfoMap.set(pur.id, {
        finalTotal,
        directPaid,
        directRemaining,
        isCancelled: false,
      });

      totalPurchaseFinal += finalTotal;
      totalPurchaseDirectPaid += directPaid;
      totalDirectRemaining += directRemaining;
    });

    // Sales invoices flows (debit = total sales billed to counterparty, credit = payments received on them)
    let totalSalesBilled = 0;
    let totalSalesReceived = 0;
    const salesInvoiceNumbers = new Set<string>();

    group.salesInvoices.forEach((inv) => {
      const invTotal = Math.max(0, Number(inv.finalTotal) || 0);
      const rawPaid = Math.max(0, Number(inv.paidAmount) || 0);
      const invReceived =
        inv.paymentStatus === 'paid'
          ? Math.max(invTotal, rawPaid)
          : Math.min(invTotal, rawPaid);

      totalSalesBilled += invTotal;
      totalSalesReceived += invReceived;
      const normNum = toEnglishDigits(inv.invoiceNumber || '').trim().toLowerCase();
      if (normNum) salesInvoiceNumbers.add(normNum);
    });

    // Standalone customer/supplier transactions
    let totalTxnPaidOrDebt = 0; // txn.type === 'debt' -> reduces our debt to supplier / increases party debt to us
    let totalTxnReceivedDeposit = 0; // txn.type === 'deposit' -> received from party / increases our creditor liability
    const targetedPaymentByPurchaseId = new Map<string, number>();

    const activePurchases = group.purchases.filter((p) => p.status !== 'cancelled');

    group.transactions.forEach((txn) => {
      const amt = Math.max(0, Number(txn.amount) || 0);
      if (amt <= 0) return;

      if (txn.type === 'deposit') {
        totalTxnReceivedDeposit += amt;
      } else {
        totalTxnPaidOrDebt += amt;

        // Check if this payment transaction explicitly references a specific purchase invoice
        let matchedPur: PurchaseInvoice | undefined;
        if (txn.invoiceId) {
          matchedPur = activePurchases.find((p) => p.id === txn.invoiceId);
        }
        if (!matchedPur && txn.invoiceNumber) {
          const txnInvNum = toEnglishDigits(txn.invoiceNumber).trim().toLowerCase();
          if (txnInvNum) {
            const combinedText = normalizeSearchText(`${txn.title || ''} ${txn.notes || ''}`);
            const explicitlyPurchaseText =
              combinedText.includes('خرید') ||
              combinedText.includes('خدمات') ||
              combinedText.includes('تامین');
            if (!salesInvoiceNumbers.has(txnInvNum) || explicitlyPurchaseText) {
              matchedPur = activePurchases.find(
                (p) => toEnglishDigits(p.invoiceNumber || '').trim().toLowerCase() === txnInvNum
              );
            }
          }
        }
        if (matchedPur) {
          targetedPaymentByPurchaseId.set(
            matchedPur.id,
            (targetedPaymentByPurchaseId.get(matchedPur.id) || 0) + amt
          );
        }
      }
    });

    // Net ledger balance following StorageService.buildCustomerLedger convention:
    // Positive = party owes us (debtor), Negative = we owe party (creditor).
    const totalDebit = totalSalesBilled + totalTxnPaidOrDebt + totalPurchaseDirectPaid;
    const totalCredit = totalSalesReceived + totalTxnReceivedDeposit + totalPurchaseFinal;
    const partyNetBalance = totalDebit - totalCredit;

    const netCreditorDebt = Math.max(0, -partyNetBalance);
    const effectiveTotalPurchaseDebt = Math.min(totalDirectRemaining, netCreditorDebt);
    let remainingOffsetPool = Math.max(0, totalDirectRemaining - effectiveTotalPurchaseDebt);

    const ledgerAllocatedMap = new Map<string, number>();

    // Pass A: Allocate payments explicitly targeting specific purchase invoices first
    if (remainingOffsetPool > 0 && targetedPaymentByPurchaseId.size > 0) {
      activePurchases.forEach((pur) => {
        if (remainingOffsetPool <= 0) return;
        const info = directInfoMap.get(pur.id);
        if (!info || info.directRemaining <= 0) return;
        const targetedAmt = targetedPaymentByPurchaseId.get(pur.id) || 0;
        if (targetedAmt <= 0) return;

        const alloc = Math.min(info.directRemaining, targetedAmt, remainingOffsetPool);
        if (alloc > 0) {
          ledgerAllocatedMap.set(pur.id, alloc);
          remainingOffsetPool -= alloc;
        }
      });
    }

    // Pass B: Allocate remaining net paid/received offset FIFO (oldest purchase invoices first)
    if (remainingOffsetPool > 0) {
      const chronologicalPurchases = [...activePurchases].sort((a, b) => {
        const dA = normalizeJalaliSortKey(a.date);
        const dB = normalizeJalaliSortKey(b.date);
        if (dA !== dB) return dA.localeCompare(dB);

        const tA = getPurchaseTimestamp(a);
        const tB = getPurchaseTimestamp(b);
        if (tA !== tB) return tA - tB;

        return toEnglishDigits(a.invoiceNumber || '').localeCompare(
          toEnglishDigits(b.invoiceNumber || ''),
          undefined,
          { numeric: true }
        );
      });

      chronologicalPurchases.forEach((pur) => {
        if (remainingOffsetPool <= 0) return;
        const info = directInfoMap.get(pur.id);
        if (!info || info.directRemaining <= 0) return;
        const alreadyAllocated = ledgerAllocatedMap.get(pur.id) || 0;
        const stillNeeded = Math.max(0, info.directRemaining - alreadyAllocated);
        if (stillNeeded <= 0) return;

        const add = Math.min(stillNeeded, remainingOffsetPool);
        if (add > 0) {
          ledgerAllocatedMap.set(pur.id, alreadyAllocated + add);
          remainingOffsetPool -= add;
        }
      });
    }

    const partyTotalPaidOut = totalPurchaseDirectPaid + totalTxnPaidOrDebt;
    const partyTotalReceivedIn = totalSalesReceived + totalTxnReceivedDeposit;

    group.purchases.forEach((pur) => {
      const info = directInfoMap.get(pur.id)!;
      if (info.isCancelled) {
        result.set(pur.id, {
          invoiceId: pur.id,
          finalTotal: info.finalTotal,
          directPaid: 0,
          ledgerAllocated: 0,
          effectivePaid: 0,
          remainingDebt: 0,
          effectivePaymentStatus: 'paid',
          partyTotalPurchased: totalPurchaseFinal,
          partyTotalPaidOut,
          partyTotalReceivedIn,
          partyNetBalance,
          settledViaLedger: false,
        });
        return;
      }

      const ledgerAllocated = ledgerAllocatedMap.get(pur.id) || 0;
      const effectivePaid = Math.min(info.finalTotal, info.directPaid + ledgerAllocated);
      const remainingDebt = Math.max(0, info.finalTotal - effectivePaid);
      const effectivePaymentStatus: PaymentStatus =
        remainingDebt <= 0 ? 'paid' : effectivePaid > 0 ? 'partial' : 'unpaid';

      result.set(pur.id, {
        invoiceId: pur.id,
        finalTotal: info.finalTotal,
        directPaid: info.directPaid,
        ledgerAllocated,
        effectivePaid,
        remainingDebt,
        effectivePaymentStatus,
        partyTotalPurchased: totalPurchaseFinal,
        partyTotalPaidOut,
        partyTotalReceivedIn,
        partyNetBalance,
        settledViaLedger: ledgerAllocated > 0,
      });
    });
  });

  return result;
}
