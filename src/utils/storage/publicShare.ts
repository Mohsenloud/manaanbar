import {
  Customer,
  CustomerTransaction,
  DirectTransfer,
  InboundReceipt,
  Invoice,
  Product,
  PurchaseInvoice,
  InvoiceShareLink,
  PublicCustomerDeposit,
  PublicCustomerLedger,
  PublicCustomerRemittance,
  StoreSettings,
} from '../../types';
import { apiFetch, hasAuthToken, waitForSessionReady } from '../authClient';
import { getCurrentJalaliDate, getCurrentJalaliTime, toEnglishDigits } from '../jalali';
import { hasPhysicalGoods } from '../serviceHelper';
import { normalizeSearchText } from '../searchHelper';
import { STORAGE_KEYS } from './constants';
import { safeLocalStorageGet, safeLocalStorageSet } from './localCache';

export interface PublicShareContext {
  getInvoices: () => Invoice[];
  saveInvoices: (invoices: Invoice[]) => void;
  getCustomers: () => Customer[];
  saveCustomers: (customers: Customer[]) => void;
  getCustomerTransactions: () => CustomerTransaction[];
  getPurchaseInvoices: () => PurchaseInvoice[];
  getInboundReceipts: () => InboundReceipt[];
  getDirectTransfers: () => DirectTransfer[];
  getProducts: () => Product[];
  buildCustomerLedger: (
    customer: Customer,
    invoices: Invoice[],
    transactions: CustomerTransaction[],
    purchaseInvoices?: PurchaseInvoice[]
  ) => any;
  getSettings: () => StoreSettings;
  getActiveUser: () => { id: string; fullName?: string; username?: string };
  updateInvoice: (inv: Invoice) => void;
  pushToServer: (payload?: Record<string, any>) => Promise<any>;
  logActivity: (params: any) => any;
  notifyChange: () => void;
}

export function buildInvoicePublicUrlHelper(token: string, customDomain?: string): string {
  const cleanToken = encodeURIComponent(token.trim());
  if (customDomain && customDomain.trim()) {
    let base = customDomain.trim();
    if (!/^https?:\/\//i.test(base)) {
      base = `https://${base}`;
    }
    try {
      const parsed = new URL(base);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const cleanBase = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
        return `${cleanBase}/v/${cleanToken}`;
      }
    } catch {
      // Fallback to current origin if customDomain is malformed
    }
  }

  if (typeof window !== 'undefined') {
    const origin = window.location.origin;
    return `${origin}/v/${cleanToken}`;
  }
  return `/v/${cleanToken}`;
}

export async function generateOrUpdateShareLinkHelper(
  ctx: PublicShareContext,
  invoiceId: string,
  options?: {
    enabled?: boolean;
    expiresAt?: string | null;
    isOneTime?: boolean;
    maxViews?: number | null;
    pinRequired?: boolean;
    pinCode?: string;
    allowPdfDownload?: boolean;
    includeCustomerStatement?: boolean;
    regenerateToken?: boolean;
  }
): Promise<{ success: boolean; invoice?: Invoice; shareLink?: InvoiceShareLink; fullUrl?: string; message?: string }> {
  const settings = ctx.getSettings();
  if (settings.webInvoiceEnabled === false) {
    return {
      success: false,
      message: 'قابلیت صدور لینک نسخه آنلاین در تنظیمات فروشگاه غیرفعال است.',
    };
  }

  const invoices = ctx.getInvoices();
  const customers = ctx.getCustomers();
  const isCustomerPortalId = invoiceId.startsWith('cust-portal-');
  const rawCustomerId = isCustomerPortalId ? invoiceId.replace('cust-portal-', '') : invoiceId;

  const targetIdx = invoices.findIndex((i) => i.id === invoiceId);
  const custIdx = targetIdx === -1 ? customers.findIndex((c) => c.id === rawCustomerId) : -1;

  if (targetIdx === -1 && custIdx === -1) {
    return { success: false, message: 'فاکتور یا مشتری مورد نظر یافت نشد.' };
  }

  const prevLink = targetIdx !== -1 ? invoices[targetIdx].shareLink : customers[custIdx].shareLink;
  let token = prevLink?.token;

  if (!token || options?.regenerateToken) {
    if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
      return {
        success: false,
        message: 'مرورگر شما از تولید توکن امن پشتیبانی نمی‌کند. لطفاً با مرورگر به‌روز و روی اتصال امن (HTTPS) مجدداً تلاش کنید.',
      };
    }
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    token = `inv_${hex}`;
  }

  const defaultExpiryHours = Number(settings.webInvoiceDefaultExpiryHours) || 0;
  const defaultExpiresAt =
    !prevLink && defaultExpiryHours > 0
      ? new Date(Date.now() + defaultExpiryHours * 3600 * 1000).toISOString()
      : null;

  const resolvedIsOneTime =
    options?.isOneTime !== undefined ? options.isOneTime : (prevLink?.isOneTime || false);
  const resolvedMaxViews = resolvedIsOneTime
    ? 1
    : options?.maxViews === null || options?.maxViews === 0
    ? undefined
    : options?.maxViews !== undefined
    ? Math.max(1, Math.floor(Number(options.maxViews)))
    : prevLink?.maxViews;

  const shareLink: InvoiceShareLink = {
    token,
    enabled: options?.enabled !== undefined ? options.enabled : true,
    createdAt: prevLink?.createdAt || new Date().toISOString(),
    expiresAt:
      options?.expiresAt !== undefined
        ? options.expiresAt
        : prevLink
        ? prevLink.expiresAt || null
        : defaultExpiresAt,
    isOneTime: resolvedIsOneTime,
    maxViews: resolvedMaxViews,
    viewCount: options?.regenerateToken ? 0 : (prevLink?.viewCount || 0),
    lastViewedAt: options?.regenerateToken ? undefined : prevLink?.lastViewedAt,
    pinRequired:
      options?.pinRequired !== undefined
        ? options.pinRequired
        : prevLink
        ? !!prevLink.pinRequired
        : !!settings.webInvoiceRequirePinDefault,
    pinCode:
      options?.pinCode !== undefined
        ? (options.pinCode ? options.pinCode.trim() : undefined)
        : prevLink?.pinCode,
    allowPdfDownload:
      options?.allowPdfDownload !== undefined
        ? options.allowPdfDownload
        : prevLink
        ? prevLink.allowPdfDownload !== false
        : settings.webInvoiceAllowPdfDownload !== false,
    includeCustomerStatement:
      options?.includeCustomerStatement !== undefined
        ? options.includeCustomerStatement
        : prevLink
        ? prevLink.includeCustomerStatement !== false
        : true,
  };

  let updatedInvoice: Invoice;
  if (targetIdx !== -1) {
    const currentInvoice = invoices[targetIdx];
    updatedInvoice = {
      ...currentInvoice,
      shareLink,
      updatedAt: getCurrentJalaliDate(),
    };
    invoices[targetIdx] = updatedInvoice;
    ctx.saveInvoices(invoices);
  } else {
    const cust = customers[custIdx];
    const updatedCustomer: Customer = {
      ...cust,
      shareLink,
    };
    customers[custIdx] = updatedCustomer;
    ctx.saveCustomers(customers);
    updatedInvoice = {
      id: `cust-portal-${cust.id}`,
      invoiceNumber: 'صورتحساب',
      type: 'standard',
      customerId: cust.id,
      customerName: cust.name,
      customerPhone: cust.phone || '',
      customerAddress: cust.address || '',
      customerNationalId: cust.nationalId || '',
      date: cust.createdAt || getCurrentJalaliDate(),
      items: [],
      subtotal: 0,
      totalDiscount: 0,
      taxRate: 0,
      taxAmount: 0,
      finalTotal: 0,
      paidAmount: 0,
      paymentStatus: 'paid',
      paymentMethod: 'cash',
      notes: cust.notes || '',
      createdAt: cust.createdAt || getCurrentJalaliDate(),
      shareLink,
    };
  }

  // Call server API for centralized backend sync (authoritative token & audit log)
  try {
    const res = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/share-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...options,
        enabled: shareLink.enabled,
        expiresAt: shareLink.expiresAt,
        isOneTime: shareLink.isOneTime,
        maxViews: shareLink.maxViews ?? null,
        pinRequired: shareLink.pinRequired,
        pinCode: shareLink.pinCode || '',
        allowPdfDownload: shareLink.allowPdfDownload,
        includeCustomerStatement: shareLink.includeCustomerStatement,
      }),
    });
    if (res.ok) {
      const json = await res.json();
      if (json.success && json.shareLink) {
        updatedInvoice.shareLink = json.shareLink;
        if (targetIdx !== -1) {
          invoices[targetIdx] = updatedInvoice;
          ctx.saveInvoices(invoices);
        } else if (custIdx !== -1) {
          customers[custIdx] = { ...customers[custIdx], shareLink: json.shareLink };
          ctx.saveCustomers(customers);
        }
      }
    }
  } catch {
    // Offline fallback: already saved locally and queued for server sync
  }

  ctx.notifyChange();
  const finalShareLink = updatedInvoice.shareLink || shareLink;
  const fullUrl = buildInvoicePublicUrlHelper(finalShareLink.token, settings.webInvoiceCustomDomain);

  return {
    success: true,
    invoice: updatedInvoice,
    shareLink: finalShareLink,
    fullUrl,
    message: 'پیوند مشاهده آنلاین فاکتور با موفقیت ایجاد و تنظیم گردید.',
  };
}

export async function revokeShareLinkHelper(ctx: PublicShareContext, invoiceId: string): Promise<{ success: boolean; message?: string }> {
  const invoices = ctx.getInvoices();
  const customers = ctx.getCustomers();
  const isCustomerPortalId = invoiceId.startsWith('cust-portal-');
  const rawCustomerId = isCustomerPortalId ? invoiceId.replace('cust-portal-', '') : invoiceId;

  const targetIdx = invoices.findIndex((i) => i.id === invoiceId);
  const custIdx = targetIdx === -1 ? customers.findIndex((c) => c.id === rawCustomerId) : -1;

  if (targetIdx === -1 && custIdx === -1) {
    return { success: false, message: 'فاکتور یا مشتری مورد نظر یافت نشد.' };
  }

  if (targetIdx !== -1 && invoices[targetIdx].shareLink) {
    invoices[targetIdx].shareLink!.enabled = false;
    ctx.saveInvoices(invoices);
    ctx.notifyChange();
  } else if (custIdx !== -1 && customers[custIdx].shareLink) {
    customers[custIdx].shareLink!.enabled = false;
    ctx.saveCustomers(customers);
    ctx.notifyChange();
  }

  try {
    await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/share-link`, {
      method: 'DELETE',
    });
  } catch {}

  return { success: true, message: 'دسترسی به لینک آنلاین با موفقیت لغو و مسدود شد.' };
}

export async function fetchPublicInvoiceHelper(
  ctx: PublicShareContext,
  token: string,
  pin?: string,
  options?: { silentRefresh?: boolean }
): Promise<{
  success: boolean;
  invoice?: Invoice;
  settings?: StoreSettings;
  shareLink?: InvoiceShareLink;
  pinRequired?: boolean;
  isCustomerPortal?: boolean;
  code?: string;
  message?: string;
  storeName?: string;
  storeLogo?: string;
  invoiceNumber?: string;
  customerInvoices?: Invoice[];
  deposits?: PublicCustomerDeposit[];
  remittances?: PublicCustomerRemittance[];
  customerLedger?: PublicCustomerLedger;
}> {
  try {
    const cleanToken = encodeURIComponent(token.trim());
    const headers: Record<string, string> = {};
    if (options?.silentRefresh) {
      headers['X-Invoice-Refresh'] = '1';
    }

    // Send PIN via POST JSON body so it never leaks into URL query strings or browser history
    let res: Response;
    if (pin && pin.trim().length > 0) {
      headers['Content-Type'] = 'application/json';
      res = await apiFetch(`/api/public/invoice/${cleanToken}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ pin: pin.trim() }),
      });
    } else {
      res = await apiFetch(`/api/public/invoice/${cleanToken}`, {
        method: 'GET',
        headers,
      });
    }

    const data = await res.json();
    return data;
  } catch {
    // Local fallback if running completely offline/client-only
    const localSettings = ctx.getSettings();
    if (localSettings.webInvoiceEnabled === false) {
      return {
        success: false,
        code: 'WEB_INVOICE_DISABLED',
        message: 'سرویس مشاهده آنلاین فاکتورها در حال حاضر غیرفعال است.',
      };
    }

    const localInvoices = ctx.getInvoices();
    const localCustomers = ctx.getCustomers();
    const foundInv = localInvoices.find((i) => i?.shareLink?.token === token);
    const foundCust = !foundInv ? localCustomers.find((c) => c?.shareLink?.token === token) : undefined;
    const match: Invoice | undefined = foundInv || (foundCust ? {
      id: `cust-portal-${foundCust.id}`,
      invoiceNumber: 'صورتحساب',
      type: 'standard',
      customerId: foundCust.id,
      customerName: foundCust.name,
      customerPhone: foundCust.phone || '',
      customerAddress: foundCust.address || '',
      customerNationalId: foundCust.nationalId || '',
      date: foundCust.createdAt || getCurrentJalaliDate(),
      items: [],
      subtotal: 0,
      totalDiscount: 0,
      taxRate: 0,
      taxAmount: 0,
      finalTotal: 0,
      paidAmount: 0,
      paymentStatus: 'paid',
      paymentMethod: 'cash',
      notes: foundCust.notes || '',
      createdAt: foundCust.createdAt || getCurrentJalaliDate(),
      shareLink: foundCust.shareLink,
    } : undefined);
    if (match && match.shareLink && match.shareLink.enabled) {
      if (match.shareLink.expiresAt) {
        const expTime = new Date(match.shareLink.expiresAt).getTime();
        if (!isNaN(expTime) && expTime < Date.now()) {
          return {
            success: false,
            code: 'LINK_EXPIRED',
            message: 'مهلت زمانی مشاهده این فاکتور به پایان رسیده است.',
          };
        }
      }
      if (match.shareLink.pinRequired && match.shareLink.pinCode) {
        if (!pin || pin.trim() !== match.shareLink.pinCode.trim()) {
          return {
            success: false,
            code: pin ? 'INVALID_PIN' : 'PIN_REQUIRED',
            pinRequired: true,
            message: pin
              ? 'پین‌کد وارد شده صحیح نمی‌باشد.'
              : 'مشاهده این فاکتور مستلزم ورود رمز عبور است.',
            storeName: localSettings.storeName,
            storeLogo: localSettings.logo,
            invoiceNumber: match.invoiceNumber,
          };
        }
      }

      const customerId = String(match.customerId || '').trim();
      const customerNameNorm = (match.customerName || '').trim().toLowerCase();
      const customerPhoneNorm = (match.customerPhone || '').replace(/[^0-9]/g, '');

      const isMatchCustomer = (cId?: string, cName?: string, cPhone?: string) => {
        const targetId = String(cId || '').trim();
        if (customerId && targetId) return targetId === customerId;
        if (customerPhoneNorm && cPhone) {
          const pClean = cPhone.replace(/[^0-9]/g, '');
          if (pClean && pClean.length >= 7 && pClean === customerPhoneNorm) return true;
        }
        if (customerNameNorm && cName && cName.trim().toLowerCase() === customerNameNorm) return true;
        return false;
      };

      const customerInvoices = localInvoices
        .filter((inv) => isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone))
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

      const localTxns = ctx.getCustomerTransactions();
      const directDeposits: PublicCustomerDeposit[] = localTxns
        .filter((tx) => isMatchCustomer(tx.customerId, tx.customerName))
        .map((tx) => ({
          id: tx.id,
          type: tx.type,
          amount: tx.amount,
          date: tx.date,
          title: tx.title || (tx.type === 'deposit' ? 'واریز وجه به حساب' : 'ثبت بدهی دستی'),
          paymentMethod: tx.paymentMethod,
          trackingNumber: tx.trackingNumber,
          bankName: tx.bankName,
          chequeDueDate: tx.chequeDueDate,
          invoiceNumber: tx.invoiceNumber,
          notes: tx.notes,
        }));

      const invoicePayments: PublicCustomerDeposit[] = [];
      localInvoices
        .filter((inv) => !inv.isProforma && isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone) && Number(inv.paidAmount) > 0)
        .forEach((inv) => {
          const historyList = Array.isArray(inv.paymentHistory)
            ? inv.paymentHistory.filter((p) => p && Number(p.amount) > 0)
            : [];
          if (historyList.length > 0) {
            let historySum = 0;
            historyList.forEach((rec, idx) => {
              const recAmount = Math.max(0, Number(rec.amount) || 0);
              historySum += recAmount;
              invoicePayments.push({
                id: `inv-pay-${inv.id}-${rec.id || idx}`,
                type: 'deposit' as const,
                amount: recAmount,
                date: rec.date || inv.paidDate || inv.date,
                title: `دریافت وجه فاکتور ${inv.invoiceNumber}`,
                paymentMethod: rec.paymentMethod || inv.paymentMethod,
                trackingNumber: rec.trackingNumber || rec.chequeNumber,
                bankName: rec.chequeName || (rec.notes ? 'حساب بانکی' : ''),
                chequeDueDate: rec.chequeDueDate,
                invoiceNumber: inv.invoiceNumber,
                notes: rec.notes || '',
              });
            });
            const gap = Math.max(0, (Number(inv.paidAmount) || 0) - historySum);
            if (gap > 0.01) {
              invoicePayments.push({
                id: `inv-pay-${inv.id}-legacy`,
                type: 'deposit' as const,
                amount: gap,
                date: inv.paidDate || inv.date,
                title: `پرداخت وجه فاکتور ${inv.invoiceNumber}`,
                paymentMethod: inv.paymentMethod,
                trackingNumber: inv.chequeNumber,
                bankName: inv.chequeName || (inv.transferDescription ? 'حساب بانکی' : ''),
                chequeDueDate: inv.chequeDueDate,
                invoiceNumber: inv.invoiceNumber,
                notes: inv.transferDescription || inv.notes,
              });
            }
          } else {
            invoicePayments.push({
              id: `inv-pay-${inv.id}`,
              type: 'deposit' as const,
              amount: Number(inv.paidAmount) || 0,
              date: inv.paidDate || inv.date,
              title: `پرداخت وجه فاکتور ${inv.invoiceNumber}`,
              paymentMethod: inv.paymentMethod,
              trackingNumber: inv.chequeNumber,
              bankName: inv.chequeName || (inv.transferDescription ? 'حساب بانکی' : ''),
              chequeDueDate: inv.chequeDueDate,
              invoiceNumber: inv.invoiceNumber,
              notes: inv.transferDescription || inv.notes,
            });
          }
        });

      const allDeposits = [...directDeposits, ...invoicePayments].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

      const exitSlipRemittances: PublicCustomerRemittance[] = localInvoices
        .filter((inv) => isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone) && inv.exitSlip && (inv.exitSlip.slipNumber || inv.exitSlip.isDelivered || inv.exitSlip.deliveredAt))
        .map((inv) => {
          const es = inv.exitSlip!;
          return {
            id: `es-${inv.id}`,
            remittanceNumber: es.slipNumber || `حواله-${inv.invoiceNumber}`,
            sourceType: 'invoice_exit_slip' as const,
            invoiceNumber: inv.invoiceNumber,
            invoiceId: inv.id,
            date: es.deliveredAt || inv.date,
            receiverName: es.receiverName || inv.customerName,
            receiverPhone: es.receiverPhone || inv.customerPhone,
            vehicleInfo: es.vehicleInfo,
            deliveredBy: es.deliveredBy,
            deliveryNotes: es.deliveryNotes,
            status: es.isDelivered ? ('delivered' as const) : ('dispatched' as const),
            statusTitle: es.isDelivered ? 'تحویل داده شده به مشتری' : 'صادر شده / در حال ارسال',
            items: (inv.items || []).map((it) => ({
              productName: it.productName || it.name || '',
              quantity: it.quantity,
              unit: it.unit || 'عدد',
            })),
          };
        });

      const localTransfers = ctx.getDirectTransfers();
      const directTransferRemittances: PublicCustomerRemittance[] = localTransfers
        .filter((trf) => isMatchCustomer(undefined, trf.receiverName, trf.receiverPhone))
        .map((trf) => ({
          id: `trf-${trf.id}`,
          remittanceNumber: trf.transferNumber || trf.id,
          sourceType: 'direct_transfer' as const,
          invoiceNumber: '',
          invoiceId: '',
          date: trf.dispatchedAt || trf.createdAt,
          receiverName: trf.receiverName,
          receiverPhone: trf.receiverPhone,
          vehicleInfo: trf.dispatchVehicleInfo,
          deliveredBy: trf.dispatchedBy,
          deliveryNotes: trf.dispatchNotes || trf.title,
          status: trf.status === 'returned' ? ('returned' as const) : ('dispatched' as const),
          statusTitle: trf.status === 'returned' ? 'عودت داده شده' : 'ارسال شده به مشتری/پروژه',
          items: (trf.items || []).map((it) => ({
            productName: it.productName || '',
            quantity: it.quantity,
            unit: it.unit || 'عدد',
          })),
        }));

      const allRemittances = [...exitSlipRemittances, ...directTransferRemittances].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

      const builtLedger = ctx.buildCustomerLedger(
        {
          id: match.customerId || 'cust-public',
          name: match.customerName,
          phone: match.customerPhone || '',
          address: match.customerAddress || '',
          nationalId: match.customerNationalId || '',
          createdAt: match.date,
        },
        localInvoices,
        localTxns,
        ctx.getPurchaseInvoices()
      );

      const nonProformas = customerInvoices.filter((inv) => !inv.isProforma);
      const totalPurchases = nonProformas.reduce((sum, inv) => sum + (inv.finalTotal || 0), 0);

      const customerLedger: PublicCustomerLedger = {
        customerName: match.customerName,
        customerPhone: match.customerPhone,
        customerAddress: match.customerAddress,
        customerNationalId: match.customerNationalId,
        totalInvoicesCount: customerInvoices.length,
        unpaidInvoicesCount: builtLedger.unpaidInvoicesCount,
        totalPurchases,
        totalDebit: builtLedger.totalDebit,
        totalPaid: builtLedger.totalCredit,
        totalCredit: builtLedger.totalCredit,
        balance: builtLedger.netBalance,
        balanceStatus: builtLedger.balanceStatus,
        entries: match.shareLink.includeCustomerStatement !== false
          ? builtLedger.entries.map((e: any) => ({
              id: e.id,
              date: e.date,
              documentNumber: e.documentNumber,
              documentType: e.documentType,
              documentTypeLabel: e.documentTypeLabel,
              description: e.description,
              debit: e.debit,
              credit: e.credit,
              balance: e.balance,
              balanceStatus: e.balanceStatus,
              paymentMethod: e.paymentMethod,
              trackingNumber: e.trackingNumber,
              notes: e.notes,
              invoiceId: e.rawInvoice?.id,
            }))
          : [],
      };

      return {
        success: true,
        invoice: match,
        settings: localSettings,
        shareLink: match.shareLink,
        customerInvoices,
        deposits: allDeposits,
        remittances: allRemittances,
        customerLedger,
      };
    }
    return {
      success: false,
      code: 'NETWORK_ERROR',
      message: 'عدم امکان اتصال به سرور جهت دریافت فاکتور.',
    };
  }
}
