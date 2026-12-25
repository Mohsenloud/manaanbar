import {
  Customer,
  CustomerLedgerEntry,
  CustomerTransaction,
  Invoice,
  InvoiceItem,
  PaymentMethod,
  PurchaseInvoice,
} from '../../types';
import { getCurrentJalaliDate, jalaliToGregorian, toEnglishDigits } from '../jalali';
import { normalizeSearchText } from '../searchHelper';
import { StorageService } from '../storage';
import { PAYMENT_METHOD_LABELS } from './constants';

export function buildCustomerLedgerHelper(
  customer: Customer,
  invoices: Invoice[],
  transactions: CustomerTransaction[],
  purchaseInvoices?: PurchaseInvoice[],
  deletedInvoiceIds?: Set<string>
): {
  entries: CustomerLedgerEntry[];
  totalDebit: number;
  totalCredit: number;
  netBalance: number;
  balanceStatus: 'debtor' | 'settled' | 'creditor';
  unpaidInvoicesCount: number;
} {
  const rawEntries: Omit<CustomerLedgerEntry, 'balance' | 'balanceStatus'>[] = [];

  const normalizePhoneKey = (phone?: string): string => {
    const digits = toEnglishDigits(phone || '').replace(/[^\d]/g, '');
    if (digits.length >= 10) return digits.slice(-10);
    return digits;
  };

  const normalizeIdDigits = (val?: string): string =>
    toEnglishDigits(val || '').replace(/[^\d]/g, '').trim();

  const normalizeJalaliSortKey = (dateStr?: string): string => {
    const clean = toEnglishDigits(dateStr || '').trim().replace(/-/g, '/');
    const parts = clean.split('/');
    if (parts.length === 3) {
      return `${parts[0].padStart(4, '0')}/${parts[1].padStart(2, '0')}/${parts[2].padStart(2, '0')}`;
    }
    return clean;
  };

  const custNormName = normalizeSearchText(customer.name);
  const custPhone = normalizePhoneKey(customer.phone);
  const custNatId = normalizeIdDigits(customer.nationalId);
  const isRealCustomerId =
    Boolean(customer.id) &&
    !customer.id.startsWith('adhoc-') &&
    customer.id !== 'cust-public' &&
    customer.id !== 'guest';

  let allRegisteredCustomers: Customer[] = [];
  try {
    allRegisteredCustomers = StorageService.getCustomers();
  } catch {
    allRegisteredCustomers = [];
  }
  const sameNameCustomers = custNormName
    ? allRegisteredCustomers.filter((c) => normalizeSearchText(c.name) === custNormName)
    : [];
  const hasMultipleHomonyms = sameNameCustomers.length > 1;
  const isRegisteredHomonym =
    hasMultipleHomonyms && sameNameCustomers.some((c) => c.id === customer.id);

  // 0. Map product IDs to their recorded inbound/purchase suppliers
  const productSuppliersMap = new Map<string, Set<string>>();
  try {
    const inbounds = StorageService.getInboundReceipts();
    inbounds.forEach((rec) => {
      if (rec.supplierName && rec.supplierName.trim()) {
        rec.items.forEach((it) => {
          if (it.productId) {
            if (!productSuppliersMap.has(it.productId)) {
              productSuppliersMap.set(it.productId, new Set());
            }
            productSuppliersMap.get(it.productId)!.add(rec.supplierName.trim());
          }
        });
      }
    });
    const purchases = StorageService.getPurchaseInvoices();
    purchases.forEach((pur) => {
      if (pur.status === 'cancelled') return;
      if (pur.supplierName && pur.supplierName.trim()) {
        pur.items.forEach((it) => {
          if (it.productId) {
            if (!productSuppliersMap.has(it.productId)) {
              productSuppliersMap.set(it.productId, new Set());
            }
            productSuppliersMap.get(it.productId)!.add(pur.supplierName.trim());
          }
        });
      }
    });
  } catch {
    // Ignore if storage retrieval fails in isolated tests
  }

  // 1. Process all sales invoices (excluding proformas)
  const customerInvoices = invoices.filter((inv) => {
    if (inv.isProforma) return false;
    const invCustId = (inv.customerId || '').trim();
    if (invCustId && invCustId !== 'guest' && !invCustId.startsWith('adhoc-')) {
      if (invCustId === customer.id) return true;
      if (isRealCustomerId) return false;
    }

    const invNormName = normalizeSearchText(inv.customerName);
    if (!custNormName || invNormName !== custNormName) return false;

    const invPhone = normalizePhoneKey(inv.customerPhone);
    if (invPhone && custPhone && invPhone !== custPhone) return false;

    const invNatId = normalizeIdDigits(inv.customerNationalId);
    if (invNatId && custNatId && invNatId !== custNatId) return false;

    if (isRegisteredHomonym) {
      if (invPhone) {
        const phoneMatches = sameNameCustomers.filter(
          (c) => normalizePhoneKey(c.phone) === invPhone
        );
        if (phoneMatches.length > 0) {
          return custPhone === invPhone;
        }
      }
      if (invNatId) {
        const natMatches = sameNameCustomers.filter(
          (c) => normalizeIdDigits(c.nationalId) === invNatId
        );
        if (natMatches.length > 0) {
          return custNatId === invNatId;
        }
      }
      return sameNameCustomers[0]?.id === customer.id;
    }

    return true;
  });

  let unpaidInvoicesCount = 0;

  customerInvoices.forEach((inv) => {
    const remainingOnInv = Math.max(0, inv.finalTotal - (inv.paidAmount || 0));
    if (remainingOnInv > 0) {
      unpaidInvoicesCount++;
    }

    // Collect suppliers for items in this invoice
    const suppliersSet = new Set<string>();
    inv.items.forEach((it) => {
      if ((it as any).supplierName && (it as any).supplierName.trim()) {
        suppliersSet.add((it as any).supplierName.trim());
      }
      if (it.productId && productSuppliersMap.has(it.productId)) {
        productSuppliersMap.get(it.productId)!.forEach((s) => suppliersSet.add(s));
      }
    });
    const supplierNames = Array.from(suppliersSet);

    // Detect service items vs product items
    const isItemService = (it: InvoiceItem) =>
      Boolean(
        it.isService ||
        it.itemType === 'service' ||
        it.id?.startsWith('service-') ||
        (it.productCode || it.code || '').toUpperCase().startsWith('SRV-') ||
        !it.productId
      );

    const serviceItems = inv.items.filter(isItemService);
    const productItems = inv.items.filter((it) => !isItemService(it));
    const hasServices = serviceItems.length > 0;
    const isOnlyServices = hasServices && productItems.length === 0;
    const serviceTitles = serviceItems
      .map((s) => (s.productName || s.name || '').trim())
      .filter(Boolean)
      .join('، ');

    let docLabel = inv.type === 'official' ? 'فاکتور رسمی فروش' : 'فاکتور فروش';
    let invDescription = `خرید کالا طبق فاکتور شماره ${inv.invoiceNumber} (${inv.items.length} قلم)${inv.notes ? ` - ${inv.notes}` : ''}`;

    if (isOnlyServices) {
      docLabel = inv.type === 'official' ? 'فاکتور رسمی خدماتی' : 'فاکتور خدماتی';
      invDescription = `فاکتور خدماتی شماره ${inv.invoiceNumber} (${serviceItems.length} مورد خدمات${serviceTitles ? `: ${serviceTitles}` : ''})${inv.notes ? ` - ${inv.notes}` : ''}`;
    } else if (hasServices) {
      docLabel = inv.type === 'official' ? 'فاکتور رسمی فروش و خدمات' : 'فاکتور فروش و خدمات';
      invDescription = `فاکتور فروش و خدمات شماره ${inv.invoiceNumber} (${productItems.length} قلم کالا و ${serviceItems.length} مورد خدمات${serviceTitles ? `: ${serviceTitles}` : ''})${inv.notes ? ` - ${inv.notes}` : ''}`;
    }

    // 1.1 Debit entry for the full invoice amount
    rawEntries.push({
      id: `inv-deb-${inv.id}`,
      date: inv.date,
      documentNumber: inv.invoiceNumber,
      documentType: 'invoice',
      documentTypeLabel: docLabel,
      description: invDescription,
      debit: inv.finalTotal,
      credit: 0,
      paymentMethod: inv.paymentMethod ? PAYMENT_METHOD_LABELS[inv.paymentMethod] || inv.paymentMethod : undefined,
      notes: inv.notes,
      rawInvoice: inv,
      supplierNames: supplierNames.length > 0 ? supplierNames : undefined,
    });

    // 1.2 Credit entries for each separate payment recorded on this invoice
    const payDocTarget = isOnlyServices
      ? `فاکتور خدماتی شماره ${inv.invoiceNumber}`
      : hasServices
      ? `فاکتور فروش و خدمات شماره ${inv.invoiceNumber}`
      : `فاکتور شماره ${inv.invoiceNumber}`;
    const historyList = Array.isArray(inv.paymentHistory)
      ? inv.paymentHistory.filter((p) => p && Number(p.amount) > 0)
      : [];
    if (historyList.length > 0) {
      let historySum = 0;
      historyList.forEach((rec, idx) => {
        const recAmount = Math.max(0, Number(rec.amount) || 0);
        historySum += recAmount;
        const recDate = rec.date || inv.paidDate || inv.date;
        const recMethod = rec.paymentMethod || inv.paymentMethod;
        const recMethodLabel = recMethod ? PAYMENT_METHOD_LABELS[recMethod] || recMethod : undefined;
        const isSameDay = recDate === inv.date;
        const recNote = rec.notes || (idx === 0 ? inv.transferDescription : undefined);
        rawEntries.push({
          id: `inv-pay-${inv.id}-${rec.id || idx}`,
          date: recDate,
          documentNumber: rec.trackingNumber || rec.chequeNumber || inv.invoiceNumber,
          documentType: 'invoice_payment',
          documentTypeLabel: isSameDay ? 'واریز همزمان با فاکتور' : 'دریافت / تسویه فاکتور',
          description: `${isSameDay ? 'پرداخت وجه' : 'دریافت قسط / تسویه'} ${payDocTarget}${recMethodLabel ? ` [${recMethodLabel}]` : ''}${rec.chequeNumber ? ` (چک: ${rec.chequeNumber}${rec.chequeDueDate ? ` سررسید ${rec.chequeDueDate}` : ''})` : ''}${recNote ? ` (${recNote})` : ''}`,
          debit: 0,
          credit: recAmount,
          paymentMethod: recMethodLabel,
          trackingNumber: rec.trackingNumber || rec.chequeNumber || undefined,
          notes: recNote || inv.notes,
          rawInvoice: inv,
          rawPaymentRecordId: rec.id,
        });
      });
      const baselineGap = Math.max(0, (Number(inv.paidAmount) || 0) - historySum);
      if (baselineGap > 0.01) {
        const paymentEffectiveDate = inv.paidDate || inv.date;
        const isDeferredSettlement = Boolean(inv.paidDate && inv.paidDate !== inv.date);
        rawEntries.push({
          id: `inv-pay-${inv.id}-legacy`,
          date: paymentEffectiveDate,
          documentNumber: inv.invoiceNumber,
          documentType: 'invoice_payment',
          documentTypeLabel: isDeferredSettlement ? 'واریز تسویه فاکتور' : 'واریز همزمان با فاکتور',
          description: `${isDeferredSettlement ? 'پرداخت و تسویه' : 'پرداخت وجه همزمان با صدور'} ${payDocTarget}${inv.paymentMethod ? ` [${PAYMENT_METHOD_LABELS[inv.paymentMethod] || inv.paymentMethod}]` : ''}${inv.transferDescription ? ` (${inv.transferDescription})` : ''}`,
          debit: 0,
          credit: baselineGap,
          paymentMethod: inv.paymentMethod ? PAYMENT_METHOD_LABELS[inv.paymentMethod] || inv.paymentMethod : undefined,
          trackingNumber: inv.chequeNumber || undefined,
          notes: inv.transferDescription || inv.notes,
          rawInvoice: inv,
        });
      }
    } else if (inv.paidAmount && inv.paidAmount > 0) {
      const paymentEffectiveDate = inv.paidDate || inv.date;
      const isDeferredSettlement = Boolean(inv.paidDate && inv.paidDate !== inv.date);
      rawEntries.push({
        id: `inv-pay-${inv.id}`,
        date: paymentEffectiveDate,
        documentNumber: inv.invoiceNumber,
        documentType: 'invoice_payment',
        documentTypeLabel: isDeferredSettlement ? 'واریز تسویه فاکتور' : 'واریز همزمان با فاکتور',
        description: `${isDeferredSettlement ? 'پرداخت و تسویه' : 'پرداخت وجه همزمان با صدور'} ${payDocTarget}${inv.paymentMethod ? ` [${PAYMENT_METHOD_LABELS[inv.paymentMethod] || inv.paymentMethod}]` : ''}${inv.transferDescription ? ` (${inv.transferDescription})` : ''}`,
        debit: 0,
        credit: inv.paidAmount,
        paymentMethod: inv.paymentMethod ? PAYMENT_METHOD_LABELS[inv.paymentMethod] || inv.paymentMethod : undefined,
        trackingNumber: inv.chequeNumber || undefined,
        notes: inv.transferDescription || inv.notes,
        rawInvoice: inv,
      });
    }
  });

  // 2. Process all standalone transactions for this customer
  const customerTxns = transactions.filter((t) => {
    const txnCustId = (t.customerId || '').trim();
    if (txnCustId && txnCustId !== 'guest' && !txnCustId.startsWith('adhoc-')) {
      if (txnCustId === customer.id) return true;
      if (isRealCustomerId) return false;
    }
    const txnNormName = normalizeSearchText(t.customerName);
    if (!custNormName || txnNormName !== custNormName) return false;
    if (isRegisteredHomonym) {
      return sameNameCustomers[0]?.id === customer.id;
    }
    return true;
  });

  customerTxns.forEach((txn) => {
    if (txn.type === 'deposit') {
      const payMethodLabel = txn.paymentMethod ? (PAYMENT_METHOD_LABELS[txn.paymentMethod as PaymentMethod] || txn.paymentMethod) : 'واریز به حساب';
      rawEntries.push({
        id: `txn-${txn.id}`,
        date: txn.date,
        documentNumber: txn.trackingNumber || txn.id.substring(0, 8),
        documentType: 'deposit',
        documentTypeLabel: 'واریز',
        description: `${txn.title || 'واریز وجه مشتری'}${txn.bankName ? ` - بانک ${txn.bankName}` : ''}${txn.invoiceNumber ? ` (بابت فاکتور ${txn.invoiceNumber})` : ''}${txn.notes ? ` - ${txn.notes}` : ''}`,
        debit: 0,
        credit: txn.amount,
        paymentMethod: payMethodLabel,
        trackingNumber: txn.trackingNumber,
        notes: txn.notes,
        rawTransaction: txn,
      });
    } else {
      rawEntries.push({
        id: `txn-${txn.id}`,
        date: txn.date,
        documentNumber: txn.trackingNumber || txn.id.substring(0, 8),
        documentType: 'debt',
        documentTypeLabel: 'ثبت بدهی دستی / مانده',
        description: `${txn.title || 'سند افزایش بدهی'}${txn.notes ? ` - ${txn.notes}` : ''}`,
        debit: txn.amount,
        credit: 0,
        trackingNumber: txn.trackingNumber,
        notes: txn.notes,
        rawTransaction: txn,
      });
    }
  });

  // 2.5. Process all purchase invoices where this customer/party is the supplier/vendor
  const allPurchases = purchaseInvoices || StorageService.getPurchaseInvoices();
  const customerPurchases = allPurchases.filter((pur) => {
    if (pur.status === 'cancelled') return false;

    const purNormName = normalizeSearchText(pur.supplierName);
    if (!custNormName || purNormName !== custNormName) return false;

    const purPhone = normalizePhoneKey(pur.supplierPhone);
    if (purPhone && custPhone && purPhone !== custPhone) return false;

    const purEco = normalizeIdDigits(pur.supplierEconomicCode);
    if (purEco && custNatId && purEco !== custNatId) return false;

    if (isRegisteredHomonym) {
      if (purPhone) {
        const phoneMatches = sameNameCustomers.filter(
          (c) => normalizePhoneKey(c.phone) === purPhone
        );
        if (phoneMatches.length > 0) {
          return custPhone === purPhone;
        }
      }
      if (purEco) {
        const ecoMatches = sameNameCustomers.filter(
          (c) => normalizeIdDigits(c.nationalId) === purEco
        );
        if (ecoMatches.length > 0) {
          return custNatId === purEco;
        }
      }
      return sameNameCustomers[0]?.id === customer.id;
    }

    return true;
  });

  customerPurchases.forEach((pur) => {
    const remainingOnPur = Math.max(0, pur.finalTotal - (pur.paidAmount || 0));
    if (remainingOnPur > 0) {
      unpaidInvoicesCount++;
    }

    const isPurItemService = (it: any) =>
      Boolean(
        it.isService ||
        it.itemType === 'service' ||
        it.id?.startsWith('service-') ||
        it.id?.startsWith('pur-srv-') ||
        (it.productCode || '').toUpperCase().startsWith('SRV-') ||
        !it.productId ||
        it.productId.startsWith('service-')
      );

    const purServiceItems = (pur.items || []).filter(isPurItemService);
    const purProductItems = (pur.items || []).filter((it) => !isPurItemService(it));
    const hasPurServices = purServiceItems.length > 0 || Boolean(pur.isServiceOnly);
    const isOnlyPurServices = Boolean(pur.isServiceOnly) || (hasPurServices && purProductItems.length === 0);
    const purServiceTitles = purServiceItems
      .map((s) => (s.productName || '').trim())
      .filter(Boolean)
      .join('، ');

    let purDocLabel = 'فاکتور خرید کالا';
    let purDescription = `خرید کالا از طرف‌حساب طبق فاکتور خرید شماره ${pur.invoiceNumber} (${pur.items.length} قلم کالا)${pur.notes ? ` - ${pur.notes}` : ''}`;

    if (isOnlyPurServices) {
      purDocLabel = 'فاکتور خرید خدمات';
      purDescription = `خرید خدمات / هزینه خدمات طبق فاکتور شماره ${pur.invoiceNumber} (${purServiceItems.length} مورد خدمات${purServiceTitles ? `: ${purServiceTitles}` : ''})${pur.notes ? ` - ${pur.notes}` : ''}`;
    } else if (hasPurServices) {
      purDocLabel = 'فاکتور خرید کالا و خدمات';
      purDescription = `خرید کالا و خدمات طبق فاکتور شماره ${pur.invoiceNumber} (${purProductItems.length} قلم کالا و ${purServiceItems.length} مورد خدمات${purServiceTitles ? `: ${purServiceTitles}` : ''})${pur.notes ? ` - ${pur.notes}` : ''}`;
    }

    // 2.5.1 Credit entry for the full purchase invoice amount (طرف‌حساب/تامین‌کننده بستانکار و طلبکار از ما می‌شود)
    rawEntries.push({
      id: `pur-cred-${pur.id}`,
      date: pur.date,
      documentNumber: pur.invoiceNumber,
      documentType: 'purchase_invoice',
      documentTypeLabel: purDocLabel,
      description: purDescription,
      debit: 0,
      credit: pur.finalTotal, // تامین‌کننده بستانکار (طلبکار از ما) می‌شود
      paymentMethod: pur.paymentMethod ? PAYMENT_METHOD_LABELS[pur.paymentMethod] || pur.paymentMethod : undefined,
      notes: pur.notes,
      rawPurchaseInvoice: pur,
    });

    // 2.5.2 Debit entry if payment occurred at invoice issuance (پرداخت وجه به تامین‌کننده که طلب ایشان را کاهش می‌دهد)
    if (pur.paidAmount && pur.paidAmount > 0) {
      const payDocLabel = isOnlyPurServices
        ? 'پرداخت هزینه خدمات'
        : hasPurServices
        ? 'پرداخت وجه خرید و خدمات'
        : 'پرداخت وجه فاکتور خرید';
      const payDescPrefix = isOnlyPurServices
        ? `پرداخت هزینه خدمات بابت فاکتور شماره ${pur.invoiceNumber}${purServiceTitles ? ` (${purServiceTitles})` : ''}`
        : `پرداخت وجه بابت فاکتور خرید شماره ${pur.invoiceNumber}`;

      rawEntries.push({
        id: `pur-pay-${pur.id}`,
        date: pur.date,
        documentNumber: pur.invoiceNumber,
        documentType: 'purchase_payment',
        documentTypeLabel: payDocLabel,
        description: `${payDescPrefix}${pur.paymentMethod ? ` [${PAYMENT_METHOD_LABELS[pur.paymentMethod] || pur.paymentMethod}]` : ''}${pur.transferDescription ? ` (${pur.transferDescription})` : ''}`,
        debit: pur.paidAmount, // بدهکار کردن حساب طرف‌حساب (کاهش طلب ایشان)
        credit: 0,
        paymentMethod: pur.paymentMethod ? PAYMENT_METHOD_LABELS[pur.paymentMethod] || pur.paymentMethod : undefined,
        trackingNumber: pur.chequeNumber || undefined,
        notes: pur.transferDescription || pur.notes,
        rawPurchaseInvoice: pur,
      });
    }
  });

  // 3. Chronological sorting
  rawEntries.sort((a, b) => {
    const cmp = normalizeJalaliSortKey(a.date).localeCompare(normalizeJalaliSortKey(b.date));
    if (cmp !== 0) return cmp;
    
    // On the same date, invoice/purchase_invoice should appear before payment
    const isBaseDocA = a.documentType === 'invoice' || a.documentType === 'purchase_invoice';
    const isBaseDocB = b.documentType === 'invoice' || b.documentType === 'purchase_invoice';
    if (isBaseDocA && !isBaseDocB) return -1;
    if (!isBaseDocA && isBaseDocB) return 1;

    // Otherwise if one is debit and one credit
    if (a.debit > 0 && b.credit > 0) return -1;
    if (a.credit > 0 && b.debit > 0) return 1;
    return 0;
  });

  // 4. Compute running balance
  let runningBalance = 0;
  let totalDebit = 0;
  let totalCredit = 0;

  const entries: CustomerLedgerEntry[] = rawEntries.map((e) => {
    totalDebit += e.debit;
    totalCredit += e.credit;
    runningBalance += (e.debit - e.credit);

    const balanceStatus: 'debtor' | 'settled' | 'creditor' = 
      runningBalance > 0 ? 'debtor' : runningBalance < 0 ? 'creditor' : 'settled';

    return {
      ...e,
      balance: runningBalance,
      balanceStatus,
    };
  });

  const netBalance = totalDebit - totalCredit;
  const balanceStatus: 'debtor' | 'settled' | 'creditor' = 
    netBalance > 0 ? 'debtor' : netBalance < 0 ? 'creditor' : 'settled';

  return {
    entries,
    totalDebit,
    totalCredit,
    netBalance,
    balanceStatus,
    unpaidInvoicesCount,
  };
}
