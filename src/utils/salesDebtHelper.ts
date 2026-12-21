import {
  Customer,
  CustomerTransaction,
  Invoice,
  PaymentStatus,
  PurchaseInvoice,
} from '../types';
import { toEnglishDigits } from './jalali';
import { normalizeSearchText } from './searchHelper';

export interface SalesInvoiceDebtSummary {
  invoiceId: string;
  finalTotal: number;
  directPaid: number;
  ledgerAllocated: number;
  effectivePaid: number;
  remainingDebt: number;
  effectivePaymentStatus: PaymentStatus;
  customerNetBalance: number;
  settledViaLedger: boolean;
  isProforma: boolean;
}

function normalizePhoneDigits(phone?: string): string {
  const digits = toEnglishDigits(phone || '').replace(/[^\d]/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

function normalizeIdDigits(val?: string): string {
  return toEnglishDigits(val || '').replace(/[^\d]/g, '').trim();
}

function normalizeJalaliSortKey(dateStr?: string): string {
  const clean = toEnglishDigits(dateStr || '').trim().replace(/-/g, '/');
  const parts = clean.split('/');
  if (parts.length === 3) {
    return `${parts[0].padStart(4, '0')}/${parts[1].padStart(2, '0')}/${parts[2].padStart(2, '0')}`;
  }
  return clean;
}

function getInvoiceTimestamp(inv: Invoice): number {
  if (inv.createdAt) {
    const parsed = Date.parse(toEnglishDigits(inv.createdAt));
    if (!Number.isNaN(parsed)) return parsed;
  }
  const match = (inv.id || '').match(/(\d{10,})/);
  if (match) return Number(match[1]) || 0;
  return 0;
}

function isRealCustomerId(id?: string): boolean {
  const clean = (id || '').trim();
  return Boolean(
    clean &&
      !clean.startsWith('adhoc-') &&
      clean !== 'cust-public' &&
      clean !== 'guest'
  );
}

function computeDirectPaidForInvoice(inv: Invoice): {
  finalTotal: number;
  directPaid: number;
  directRemaining: number;
} {
  const finalTotal = Math.max(0, Number(inv.finalTotal) || 0);
  const rawPaid = Math.max(0, Number(inv.paidAmount) || 0);
  const historySum = Array.isArray(inv.paymentHistory)
    ? inv.paymentHistory.reduce((sum, p) => sum + Math.max(0, Number(p?.amount) || 0), 0)
    : 0;
  const paidBasis = Math.max(rawPaid, historySum);
  const directPaid =
    inv.paymentStatus === 'paid'
      ? Math.max(finalTotal, paidBasis)
      : Math.min(finalTotal, paidBasis);
  const directRemaining =
    inv.paymentStatus === 'paid' ? 0 : Math.max(0, finalTotal - directPaid);
  return { finalTotal, directPaid, directRemaining };
}

/**
 * محاسبه «مانده» و «وضعیت پرداخت موثر» برای هر فاکتور فروش بر اساس صورتحساب مشتری
 * (هم‌راستا با StorageService.buildCustomerLedger و purchaseDebtHelper):
 * ۱. پرداخت‌های مستقیم ثبت‌شده روی خود فاکتور فروش (paidAmount و جمع paymentHistory)
 * ۲. واریزی‌ها و بدهی‌های دستی ثبت‌شده در صورتحساب مشتری (CustomerTransaction)
 * ۳. فاکتورهای خرید کالا/خدمات همان طرف‌حساب (PurchaseInvoice) جهت لحاظ شدن تهاتر در صورتحساب
 *
 * پیش‌فاکتورها در صورتحساب مشتری منظور نمی‌شوند و مانده مستقیم خودشان را حفظ می‌کنند.
 */
export function computeSalesInvoicesDebtMap(
  invoices: Invoice[],
  customers: Customer[] = [],
  transactions: CustomerTransaction[] = [],
  purchaseInvoices: PurchaseInvoice[] = []
): Map<string, SalesInvoiceDebtSummary> {
  const result = new Map<string, SalesInvoiceDebtSummary>();
  if (!Array.isArray(invoices) || invoices.length === 0) {
    return result;
  }

  // Index registered customers
  const customerById = new Map<string, Customer>();
  const customersByNormName = new Map<string, Customer[]>();
  customers.forEach((cust) => {
    if (cust.id) customerById.set(cust.id, cust);
    const normName = normalizeSearchText(cust.name);
    if (normName) {
      const list = customersByNormName.get(normName) || [];
      list.push(cust);
      customersByNormName.set(normName, list);
    }
  });

  interface PartyGroup {
    key: string;
    customerIds: Set<string>;
    normNames: Set<string>;
    sameNameHomonyms: Customer[];
    matchedCustomer?: Customer;
    salesInvoices: Invoice[];
    transactions: CustomerTransaction[];
    purchases: PurchaseInvoice[];
  }

  const partyGroups = new Map<string, PartyGroup>();

  const resolveCustomerForInvoice = (inv: Invoice): Customer | undefined => {
    const invCustId = (inv.customerId || '').trim();
    if (isRealCustomerId(invCustId) && customerById.has(invCustId)) {
      return customerById.get(invCustId);
    }

    const invNormName = normalizeSearchText(inv.customerName);
    if (!invNormName) return undefined;

    const candidates = customersByNormName.get(invNormName) || [];
    if (candidates.length === 0) return undefined;
    if (candidates.length === 1) return candidates[0];

    const invPhone = normalizePhoneDigits(inv.customerPhone);
    if (invPhone) {
      const phoneMatches = candidates.filter(
        (c) => normalizePhoneDigits(c.phone) === invPhone
      );
      if (phoneMatches.length > 0) return phoneMatches[0];
    }

    const invNatId = normalizeIdDigits(inv.customerNationalId);
    if (invNatId) {
      const natMatches = candidates.filter(
        (c) => normalizeIdDigits(c.nationalId) === invNatId
      );
      if (natMatches.length > 0) return natMatches[0];
    }

    return candidates[0];
  };

  // Group non-proforma sales invoices by customer/party; keep proformas direct-only
  invoices.forEach((inv) => {
    const { finalTotal, directPaid, directRemaining } = computeDirectPaidForInvoice(inv);

    if (inv.isProforma) {
      result.set(inv.id, {
        invoiceId: inv.id,
        finalTotal,
        directPaid,
        ledgerAllocated: 0,
        effectivePaid: Math.min(finalTotal, directPaid),
        remainingDebt: directRemaining,
        effectivePaymentStatus:
          directRemaining <= 0 ? 'paid' : directPaid > 0 ? 'partial' : 'unpaid',
        customerNetBalance: directRemaining,
        settledViaLedger: false,
        isProforma: true,
      });
      return;
    }

    const matchedCust = resolveCustomerForInvoice(inv);
    const invNormName = normalizeSearchText(inv.customerName);
    const invCustId = (inv.customerId || '').trim();

    let key: string;
    if (matchedCust) {
      key = `cust:${matchedCust.id}`;
    } else if (isRealCustomerId(invCustId)) {
      key = `id:${invCustId}`;
    } else if (invNormName) {
      key = `name:${invNormName}`;
    } else {
      key = `__unnamed__:${inv.id}`;
    }

    let group = partyGroups.get(key);
    if (!group) {
      const custNormName = matchedCust ? normalizeSearchText(matchedCust.name) : invNormName;
      group = {
        key,
        customerIds: new Set<string>(),
        normNames: new Set<string>(),
        sameNameHomonyms: custNormName ? customersByNormName.get(custNormName) || [] : [],
        matchedCustomer: matchedCust,
        salesInvoices: [],
        transactions: [],
        purchases: [],
      };
      partyGroups.set(key, group);
    }

    if (matchedCust) {
      group.customerIds.add(matchedCust.id);
      const cn = normalizeSearchText(matchedCust.name);
      if (cn) group.normNames.add(cn);
    } else if (isRealCustomerId(invCustId)) {
      group.customerIds.add(invCustId);
    }
    if (invNormName) {
      group.normNames.add(invNormName);
    }
    group.salesInvoices.push(inv);
  });

  const namedGroups = Array.from(partyGroups.values()).filter(
    (g) => !g.key.startsWith('__unnamed__:')
  );

  // Partition standalone customer transactions matching StorageService.buildCustomerLedger rules
  transactions.forEach((txn) => {
    const txnCustId = (txn.customerId || '').trim();
    const txnNormName = normalizeSearchText(txn.customerName);

    let matchedGroup: PartyGroup | undefined;
    if (isRealCustomerId(txnCustId)) {
      matchedGroup = namedGroups.find((g) => g.customerIds.has(txnCustId));
    }
    if (!matchedGroup && txnNormName) {
      const nameCandidates = namedGroups.filter((g) => {
        if (!g.normNames.has(txnNormName)) return false;
        if (isRealCustomerId(txnCustId) && g.matchedCustomer) {
          return false;
        }
        return true;
      });
      if (nameCandidates.length === 1) {
        matchedGroup = nameCandidates[0];
      } else if (nameCandidates.length > 1) {
        // Homonym rule matching buildCustomerLedger: pick first registered customer with same name
        const homonyms = customersByNormName.get(txnNormName) || [];
        const firstId = homonyms[0]?.id;
        matchedGroup =
          nameCandidates.find((g) => g.matchedCustomer?.id === firstId) ||
          nameCandidates[0];
      }
    }

    if (matchedGroup) {
      matchedGroup.transactions.push(txn);
    }
  });

  // Partition non-cancelled purchase invoices matching StorageService.buildCustomerLedger rules
  purchaseInvoices.forEach((pur) => {
    if (pur.status === 'cancelled') return;
    const purNormName = normalizeSearchText(pur.supplierName);
    if (!purNormName) return;

    const purPhone = normalizePhoneDigits(pur.supplierPhone);
    const purEco = normalizeIdDigits(pur.supplierEconomicCode);

    const candidates = namedGroups.filter((g) => {
      if (!g.normNames.has(purNormName)) return false;
      if (g.matchedCustomer) {
        const custPhone = normalizePhoneDigits(g.matchedCustomer.phone);
        if (purPhone && custPhone && purPhone !== custPhone) return false;
        const custNatId = normalizeIdDigits(g.matchedCustomer.nationalId);
        if (purEco && custNatId && purEco !== custNatId) return false;
      }
      return true;
    });

    if (candidates.length === 0) return;

    let matchedGroup: PartyGroup | undefined;
    if (candidates.length === 1) {
      matchedGroup = candidates[0];
    } else {
      const homonyms = customersByNormName.get(purNormName) || [];
      if (purPhone) {
        const phoneMatch = candidates.find(
          (g) => g.matchedCustomer && normalizePhoneDigits(g.matchedCustomer.phone) === purPhone
        );
        if (phoneMatch) matchedGroup = phoneMatch;
      }
      if (!matchedGroup && purEco) {
        const ecoMatch = candidates.find(
          (g) => g.matchedCustomer && normalizeIdDigits(g.matchedCustomer.nationalId) === purEco
        );
        if (ecoMatch) matchedGroup = ecoMatch;
      }
      if (!matchedGroup) {
        const firstId = homonyms[0]?.id;
        matchedGroup =
          candidates.find((g) => g.matchedCustomer?.id === firstId) || candidates[0];
      }
    }

    if (matchedGroup) {
      matchedGroup.purchases.push(pur);
    }
  });

  // Reconcile each party group using exact buildCustomerLedger debit/credit rules
  partyGroups.forEach((group) => {
    const directInfoMap = new Map<
      string,
      { finalTotal: number; directPaid: number; directRemaining: number }
    >();

    let totalSalesBilled = 0;
    let totalSalesDirectPaid = 0;
    let totalDirectRemaining = 0;
    const salesInvoiceNumbers = new Set<string>();

    group.salesInvoices.forEach((inv) => {
      const { finalTotal, directPaid, directRemaining } = computeDirectPaidForInvoice(inv);

      directInfoMap.set(inv.id, { finalTotal, directPaid, directRemaining });
      totalSalesBilled += finalTotal;
      totalSalesDirectPaid += directPaid;
      totalDirectRemaining += directRemaining;

      const normNum = toEnglishDigits(inv.invoiceNumber || '').trim().toLowerCase();
      if (normNum) salesInvoiceNumbers.add(normNum);
    });

    // Purchase invoices from same party (credit = pur.finalTotal, debit = pur.paidAmount)
    let totalPurchaseFinal = 0;
    let totalPurchaseDirectPaid = 0;
    group.purchases.forEach((pur) => {
      const purFinal = Math.max(0, Number(pur.finalTotal) || 0);
      const purPaid = Math.max(0, Number(pur.paidAmount) || 0);
      totalPurchaseFinal += purFinal;
      totalPurchaseDirectPaid += purPaid;
    });

    // Standalone customer transactions
    let totalTxnDeposit = 0; // credit (reduces customer debt)
    let totalTxnDebt = 0; // debit (increases customer debt)
    const targetedDepositByInvoiceId = new Map<string, number>();

    group.transactions.forEach((txn) => {
      const amt = Math.max(0, Number(txn.amount) || 0);
      if (amt <= 0) return;

      if (txn.type === 'deposit') {
        totalTxnDeposit += amt;

        // Check if this deposit explicitly references a sales invoice
        let matchedInv: Invoice | undefined;
        if (txn.invoiceId) {
          matchedInv = group.salesInvoices.find((i) => i.id === txn.invoiceId);
        }
        if (!matchedInv && txn.invoiceNumber) {
          const txnInvNum = toEnglishDigits(txn.invoiceNumber).trim().toLowerCase();
          if (txnInvNum && salesInvoiceNumbers.has(txnInvNum)) {
            const combinedText = normalizeSearchText(`${txn.title || ''} ${txn.notes || ''}`);
            const explicitlyPurchaseText =
              combinedText.includes('خرید') || combinedText.includes('تامین');
            if (!explicitlyPurchaseText) {
              matchedInv = group.salesInvoices.find(
                (i) => toEnglishDigits(i.invoiceNumber || '').trim().toLowerCase() === txnInvNum
              );
            }
          }
        }
        if (matchedInv) {
          targetedDepositByInvoiceId.set(
            matchedInv.id,
            (targetedDepositByInvoiceId.get(matchedInv.id) || 0) + amt
          );
        }
      } else {
        totalTxnDebt += amt;
      }
    });

    // Exact StorageService.buildCustomerLedger net balance:
    // Positive = customer owes us (debtor), Negative = we owe customer (creditor)
    const totalDebit = totalSalesBilled + totalTxnDebt + totalPurchaseDirectPaid;
    const totalCredit = totalSalesDirectPaid + totalTxnDeposit + totalPurchaseFinal;
    const customerNetBalance = totalDebit - totalCredit;

    const netDebtorDebt = Math.max(0, customerNetBalance);
    const effectiveTotalSalesDebt = Math.min(totalDirectRemaining, netDebtorDebt);
    let remainingOffsetPool = Math.max(0, totalDirectRemaining - effectiveTotalSalesDebt);

    const ledgerAllocatedMap = new Map<string, number>();

    // Pass A: Allocate deposits explicitly targeting specific sales invoices first
    if (remainingOffsetPool > 0 && targetedDepositByInvoiceId.size > 0) {
      group.salesInvoices.forEach((inv) => {
        if (remainingOffsetPool <= 0) return;
        const info = directInfoMap.get(inv.id);
        if (!info || info.directRemaining <= 0) return;
        const targetedAmt = targetedDepositByInvoiceId.get(inv.id) || 0;
        if (targetedAmt <= 0) return;

        const alloc = Math.min(info.directRemaining, targetedAmt, remainingOffsetPool);
        if (alloc > 0) {
          ledgerAllocatedMap.set(inv.id, alloc);
          remainingOffsetPool -= alloc;
        }
      });
    }

    // Pass B: Allocate remaining net credit/offset pool FIFO (oldest sales invoices first)
    if (remainingOffsetPool > 0) {
      const chronologicalInvoices = [...group.salesInvoices].sort((a, b) => {
        const dA = normalizeJalaliSortKey(a.date);
        const dB = normalizeJalaliSortKey(b.date);
        if (dA !== dB) return dA.localeCompare(dB);

        const tA = getInvoiceTimestamp(a);
        const tB = getInvoiceTimestamp(b);
        if (tA !== tB) return tA - tB;

        return toEnglishDigits(a.invoiceNumber || '').localeCompare(
          toEnglishDigits(b.invoiceNumber || ''),
          undefined,
          { numeric: true }
        );
      });

      chronologicalInvoices.forEach((inv) => {
        if (remainingOffsetPool <= 0) return;
        const info = directInfoMap.get(inv.id);
        if (!info || info.directRemaining <= 0) return;
        const alreadyAllocated = ledgerAllocatedMap.get(inv.id) || 0;
        const stillNeeded = Math.max(0, info.directRemaining - alreadyAllocated);
        if (stillNeeded <= 0) return;

        const add = Math.min(stillNeeded, remainingOffsetPool);
        if (add > 0) {
          ledgerAllocatedMap.set(inv.id, alreadyAllocated + add);
          remainingOffsetPool -= add;
        }
      });
    }

    group.salesInvoices.forEach((inv) => {
      const info = directInfoMap.get(inv.id)!;
      const ledgerAllocated = ledgerAllocatedMap.get(inv.id) || 0;
      const effectivePaid = Math.min(info.finalTotal, info.directPaid + ledgerAllocated);
      const remainingDebt = Math.max(0, info.finalTotal - effectivePaid);
      const effectivePaymentStatus: PaymentStatus =
        remainingDebt <= 0 ? 'paid' : effectivePaid > 0 ? 'partial' : 'unpaid';

      result.set(inv.id, {
        invoiceId: inv.id,
        finalTotal: info.finalTotal,
        directPaid: info.directPaid,
        ledgerAllocated,
        effectivePaid,
        remainingDebt,
        effectivePaymentStatus,
        customerNetBalance,
        settledViaLedger: ledgerAllocated > 0,
        isProforma: false,
      });
    });
  });

  return result;
}
