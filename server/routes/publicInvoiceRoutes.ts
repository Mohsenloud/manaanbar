import crypto from 'crypto';
import express from 'express';
import {
  sanitizeHostHeaderServer,
  sanitizeHttpProtocolServer,
} from '../config';
import { getPostgresStatus, saveStateToPostgres } from '../db';
import {
  enqueueDbWrite,
  getLatestConvergedDatabase,
  writeDatabaseAsync,
} from '../persistence';
import { appendLogToDbObject } from '../audit';
import {
  AuthenticatedRequest,
  decryptSharePinServer,
  isAdminUser,
  isReadOnlyRoleUser,
  publicInvoiceFetchLimiter,
  publicInvoicePinLimiter,
  sanitizeShareLinkForClient,
  sealShareLinkServer,
  verifySecret,
} from '../security';
import { setNoCacheHeaders } from '../utils/netAndDates';

// -------------------------------------------------------------
// SECURE PUBLIC WEB INVOICE API ENDPOINTS (FOR CUSTOMERS)
// -------------------------------------------------------------

function generateShareToken(): string {
  // 128-bit cryptographic URL-safe token
  return `inv_${crypto.randomBytes(16).toString('base64url')}`;
}

function timingSafeComparePin(providedPin: string, requiredPin: string): boolean {
  const aHash = crypto.createHash('sha256').update(providedPin.trim()).digest();
  const bHash = crypto.createHash('sha256').update(requiredPin.trim()).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

// Short-window deduplication to prevent React StrictMode / accidental rapid refresh from skewing viewCount
const recentPublicViewCache = new Map<string, number>();

function shouldIncrementPublicView(clientKey: string, isOneTime: boolean, isSilentRefresh: boolean): boolean {
  if (isSilentRefresh) return false;
  const now = Date.now();
  const windowMs = isOneTime ? 3000 : 10000;
  const prev = recentPublicViewCache.get(clientKey);
  if (prev && now - prev < windowMs) {
    return false;
  }
  recentPublicViewCache.set(clientKey, now);
  if (recentPublicViewCache.size > 2000) {
    for (const [k, ts] of recentPublicViewCache.entries()) {
      if (now - ts > 60000) recentPublicViewCache.delete(k);
    }
  }
  return true;
}

const handlePublicInvoiceRequest: express.RequestHandler = async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const token = String(req.params.token || '').trim();
    if (!token || token.length > 120 || !/^[a-zA-Z0-9_-]+$/.test(token)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'شناسه لینک فاکتور نامعتبر است.',
      });
    }

    const { data: dbData } = await getLatestConvergedDatabase();
    const storeSettings = dbData?.settings || {};

    // Respect global store kill-switch for public web invoices
    if (storeSettings.webInvoiceEnabled === false) {
      return res.status(403).json({
        success: false,
        code: 'WEB_INVOICE_DISABLED',
        message: 'سرویس مشاهده آنلاین فاکتورها در حال حاضر توسط مدیریت فروشگاه غیرفعال شده است.',
      });
    }

    const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
    const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
    const invoiceIndex = invoices.findIndex((inv: any) => inv?.shareLink?.token === token);
    const customerIndex = invoiceIndex === -1 ? customers.findIndex((c: any) => c?.shareLink?.token === token) : -1;

    if (invoiceIndex === -1 && customerIndex === -1) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'فاکتور یا صورتحساب مورد نظر یافت نشد یا دسترسی به این پیوند توسط فروشگاه باطل گردیده است.',
      });
    }

    const matchedCustomer = customerIndex !== -1 ? customers[customerIndex] : null;
    const isCustomerPortalOnly = invoiceIndex === -1 && !!matchedCustomer;
    const invoice = invoiceIndex !== -1
      ? invoices[invoiceIndex]
      : {
          id: `cust-portal-${matchedCustomer.id}`,
          invoiceNumber: 'صورتحساب',
          type: 'standard',
          customerId: matchedCustomer.id,
          customerName: matchedCustomer.name,
          customerPhone: matchedCustomer.phone || '',
          customerAddress: matchedCustomer.address || '',
          customerNationalId: matchedCustomer.nationalId || '',
          date: matchedCustomer.createdAt || '',
          items: [],
          subtotal: 0,
          totalDiscount: 0,
          taxRate: 0,
          taxAmount: 0,
          finalTotal: 0,
          paidAmount: 0,
          paymentStatus: 'paid',
          paymentMethod: 'cash',
          notes: matchedCustomer.notes || '',
          createdAt: matchedCustomer.createdAt || new Date().toISOString(),
          shareLink: matchedCustomer.shareLink,
        };
    const shareLink = invoice.shareLink;

    // Check if link is enabled
    if (!shareLink || shareLink.enabled === false) {
      return res.status(403).json({
        success: false,
        code: 'LINK_DISABLED',
        message: 'مشاهده آنلاین این فاکتور در حال حاضر توسط مدیریت فروشگاه غیرفعال شده است.',
      });
    }

    // Check expiration
    if (shareLink.expiresAt) {
      const expTime = new Date(shareLink.expiresAt).getTime();
      if (!isNaN(expTime) && expTime < Date.now()) {
        return res.status(410).json({
          success: false,
          code: 'LINK_EXPIRED',
          message: 'مهلت زمانی مشاهده این فاکتور به پایان رسیده است. جهت دریافت مجدد با فروشگاه تماس بگیرید.',
        });
      }
    }

    // Check one-time link usage (if one-time and already viewed at least once)
    const currentViewCount = Number(shareLink.viewCount) || 0;
    const isSilentRefresh =
      String(req.headers['x-invoice-refresh'] || '') === '1' ||
      String(req.query.refresh || '') === '1';

    if (shareLink.isOneTime && currentViewCount >= 1) {
      return res.status(410).json({
        success: false,
        code: 'ONE_TIME_EXHAUSTED',
        message: 'این فاکتور دارای پیوند یکبارمصرف امن بوده و پیش‌تر مشاهده شده است.',
      });
    }

    // Check max views
    if (shareLink.maxViews && shareLink.maxViews > 0 && currentViewCount >= shareLink.maxViews && !isSilentRefresh) {
      return res.status(410).json({
        success: false,
        code: 'MAX_VIEWS_EXCEEDED',
        message: 'سقف تعداد دفعات مجاز برای مشاهده این لینک تکمیل شده است.',
      });
    }

    // Check PIN protection (accept POST body or X-Invoice-Pin header only; never query strings)
    const hasConfiguredPin = Boolean(
      shareLink.pinHash ||
      shareLink.pinCodeEncrypted ||
      (shareLink.pinCode && String(shareLink.pinCode).trim().length > 0)
    );
    if (shareLink.pinRequired) {
      if (!hasConfiguredPin) {
        return res.status(403).json({
          success: false,
          code: 'PIN_NOT_CONFIGURED',
          pinRequired: true,
          message: 'پین‌کد امنیتی برای این لینک تنظیم نشده است. لطفاً از فروشنده لینک جدید دریافت کنید.',
        });
      }

      const bodyPin = typeof req.body?.pin === 'string' ? req.body.pin : '';
      const headerPin = typeof req.headers['x-invoice-pin'] === 'string' ? req.headers['x-invoice-pin'] : '';
      const clientPin = (bodyPin || headerPin).trim();
      const plainPin =
        decryptSharePinServer(shareLink.pinCodeEncrypted) ||
        (typeof shareLink.pinCode === 'string' ? shareLink.pinCode.trim() : '');
      const isPinValid = Boolean(
        clientPin &&
        (
          (shareLink.pinHash && verifySecret(clientPin, shareLink.pinHash)) ||
          (plainPin && timingSafeComparePin(clientPin, plainPin))
        )
      );

      if (!isPinValid) {
        // Do NOT leak customerName or financial PII prior to PIN verification
        return res.status(clientPin ? 401 : 200).json({
          success: false,
          code: clientPin ? 'INVALID_PIN' : 'PIN_REQUIRED',
          pinRequired: true,
          message: clientPin
            ? 'پین‌کد وارد شده صحیح نمی‌باشد. لطفاً مجدداً بررسی نمایید.'
            : 'مشاهده این فاکتور مستلزم ورود رمز عبور (پین‌کد) می‌باشد.',
          storeName: storeSettings.storeName || 'سامانه حسابداری سپهر',
          storeLogo: storeSettings.logo || storeSettings.storeLogo || '',
          invoiceNumber: isCustomerPortalOnly ? 'صورتحساب' : invoice.invoiceNumber,
          isCustomerPortal: isCustomerPortalOnly,
        });
      }
    }

    // Update view statistics (strict atomic consume for one-time or maxViews-limited links; short-window deduplication for standard links)
    const clientIp = req.ip || 'unknown';
    const shouldCount = shareLink.isOneTime
      ? true
      : shouldIncrementPublicView(`${clientIp}:${token}`, false, isSilentRefresh);
    const nowIso = new Date().toISOString();
    let newViewCount = currentViewCount;

    if (shareLink.isOneTime) {
      let oneTimeRejected = false;
      await enqueueDbWrite(async () => {
        const { data: current } = await getLatestConvergedDatabase(true);
        const targetObj =
          invoiceIndex !== -1 && Array.isArray(current.invoices)
            ? current.invoices.find((i: any) => i.id === invoice.id)
            : customerIndex !== -1 && Array.isArray(current.customers)
              ? current.customers.find((c: any) => c.id === matchedCustomer.id)
              : null;
        const latestShareLink = targetObj?.shareLink;
        const latestViews = Number(latestShareLink?.viewCount) || 0;
        if (!latestShareLink || latestShareLink.enabled === false || (latestShareLink.isOneTime && latestViews >= 1)) {
          oneTimeRejected = true;
          return;
        }
        const consumedShareLink = {
          ...latestShareLink,
          viewCount: latestViews + 1,
          lastViewedAt: nowIso,
          enabled: false,
        };
        newViewCount = consumedShareLink.viewCount;
        targetObj.shareLink = consumedShareLink;
        invoice.shareLink = consumedShareLink;
        await writeDatabaseAsync(current, false, true);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres Public View Sync]:', e?.message));
        }
      });

      if (oneTimeRejected) {
        return res.status(410).json({
          success: false,
          code: 'ONE_TIME_EXHAUSTED',
          message: 'این فاکتور دارای پیوند یکبارمصرف امن بوده و پیش‌تر مشاهده شده است.',
        });
      }
    } else if (shouldCount) {
      const hasMaxViewsLimit = Boolean(shareLink.maxViews && Number(shareLink.maxViews) > 0);
      if (hasMaxViewsLimit) {
        let maxViewsRejected = false;
        let disabledRejected = false;
        await enqueueDbWrite(async () => {
          const { data: current } = await getLatestConvergedDatabase(true);
          const targetObj =
            invoiceIndex !== -1 && Array.isArray(current.invoices)
              ? current.invoices.find((i: any) => i.id === invoice.id)
              : customerIndex !== -1 && Array.isArray(current.customers)
                ? current.customers.find((c: any) => c.id === matchedCustomer.id)
                : null;
          const latestShareLink = targetObj?.shareLink;
          if (!latestShareLink || latestShareLink.enabled === false) {
            disabledRejected = true;
            return;
          }
          const latestViews = Number(latestShareLink.viewCount) || 0;
          const limit = Number(latestShareLink.maxViews) || 0;
          if (limit > 0 && latestViews >= limit) {
            maxViewsRejected = true;
            return;
          }
          newViewCount = latestViews + 1;
          const updatedShareLink = {
            ...latestShareLink,
            viewCount: newViewCount,
            lastViewedAt: nowIso,
            enabled: latestShareLink.enabled,
          };
          targetObj.shareLink = updatedShareLink;
          invoice.shareLink = updatedShareLink;
          await writeDatabaseAsync(current, false, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres Public View Sync]:', e?.message));
          }
        });

        if (disabledRejected) {
          return res.status(403).json({
            success: false,
            code: 'LINK_DISABLED',
            message: 'دسترسی به این لینک غیرفعال شده است.',
          });
        }
        if (maxViewsRejected) {
          return res.status(410).json({
            success: false,
            code: 'MAX_VIEWS_EXCEEDED',
            message: 'سقف تعداد دفعات مجاز برای مشاهده این لینک تکمیل شده است.',
          });
        }
      } else {
        newViewCount = currentViewCount + 1;
        invoice.shareLink = {
          ...shareLink,
          viewCount: newViewCount,
          lastViewedAt: nowIso,
          enabled: shareLink.enabled,
        };

        if (invoiceIndex !== -1) {
          invoices[invoiceIndex] = invoice;
        } else if (customerIndex !== -1) {
          customers[customerIndex].shareLink = invoice.shareLink;
        }

        // Asynchronous non-blocking write inside serialized queue with revision bump + Postgres await
        enqueueDbWrite(async () => {
          const { data: current } = await getLatestConvergedDatabase(true);
          if (invoiceIndex !== -1 && Array.isArray(current.invoices)) {
            const idx = current.invoices.findIndex((i: any) => i.id === invoice.id);
            if (idx !== -1) {
              current.invoices[idx].shareLink = invoice.shareLink;
              await writeDatabaseAsync(current, false, true);
              if (getPostgresStatus().connected) {
                await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres Public View Sync]:', e?.message));
              }
            }
          } else if (customerIndex !== -1 && Array.isArray(current.customers)) {
            const cIdx = current.customers.findIndex((c: any) => c.id === matchedCustomer.id);
            if (cIdx !== -1) {
              current.customers[cIdx].shareLink = invoice.shareLink;
              await writeDatabaseAsync(current, false, true);
              if (getPostgresStatus().connected) {
                await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres Public View Sync]:', e?.message));
              }
            }
          }
        }).catch(() => {});
      }
    }

    const sanitizeItem = (item: any) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName || item.name || '',
      productCode: item.productCode || item.code || '',
      barcode: item.barcode || '',
      unit: item.unit || 'عدد',
      quantity: Number(item.quantity) || 0,
      unitPrice: Number(item.unitPrice || item.price) || 0,
      discount: Number(item.discount) || 0,
      total: Number(item.total) || 0,
      variantName: item.variantName || '',
      description: item.description || item.notes || '',
      isService: !!item.isService,
      itemType: item.itemType || undefined,
    });

    const dbUsersList = Array.isArray(dbData?.users) ? dbData.users : [];
    const SERVER_ROLE_LABELS: Record<string, string> = {
      admin: 'مدیر کل سیستم',
      accountant: 'حسابدار و امور مالی',
      cashier: 'صندوق‌دار و فروشنده',
      warehouse: 'انباردار و لجستیک',
      viewer: 'ناظر و گزارش‌گیر',
    };
    const resolvePublicCreator = (inv: any) => {
      const matchedUser = inv.createdById
        ? dbUsersList.find((u: any) => u.id === inv.createdById)
        : inv.createdByName && inv.createdByName !== 'مدیر سیستم'
        ? dbUsersList.find(
            (u: any) =>
              String(u.fullName || u.name || '').trim().toLowerCase() ===
              String(inv.createdByName || '').trim().toLowerCase()
          )
        : undefined;
      return {
        createdByName: String(inv.createdByName || matchedUser?.fullName || matchedUser?.name || '').trim(),
        createdByRole: String(
          inv.createdByRole ||
          matchedUser?.roleTitle ||
          (matchedUser?.role ? SERVER_ROLE_LABELS[matchedUser.role] : '') ||
          ''
        ).trim(),
        convertedByName: String(inv.convertedByName || '').trim(),
      };
    };

    const sanitizeInvoiceForPublic = (inv: any) => {
      const creatorMeta = resolvePublicCreator(inv);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        type: inv.type || 'standard',
        customerId: inv.customerId,
        customerName: inv.customerName,
        customerPhone: inv.customerPhone || '',
        customerAddress: inv.customerAddress || '',
        customerNationalId: inv.customerNationalId || '',
        sellerName: inv.sellerName || '',
        sellerEconomicCode: inv.sellerEconomicCode || '',
        sellerRegistrationNumber: inv.sellerRegistrationNumber || '',
        sellerNationalCode: inv.sellerNationalCode || '',
        sellerPhone: inv.sellerPhone || '',
        sellerAddress: inv.sellerAddress || '',
        createdByName: creatorMeta.createdByName || undefined,
        createdByRole: creatorMeta.createdByRole || undefined,
        convertedByName: creatorMeta.convertedByName || undefined,
        date: inv.date,
        dueDate: inv.dueDate || '',
        items: (inv.items || []).map(sanitizeItem),
        subtotal: Number(inv.subtotal) || 0,
        totalDiscount: Number(inv.totalDiscount) || 0,
        taxRate: Number(inv.taxRate) || 0,
        taxAmount: Number(inv.taxAmount) || 0,
        finalTotal: Number(inv.finalTotal) || 0,
        paymentStatus: inv.paymentStatus || 'unpaid',
        paymentMethod: inv.paymentMethod || 'cash',
        paidAmount: Number(inv.paidAmount) || 0,
        chequeNumber: inv.chequeNumber || '',
        chequeDueDate: inv.chequeDueDate || '',
        chequeName: inv.chequeName || '',
        transferDescription: inv.transferDescription || '',
        notes: inv.notes || '',
        isProforma: !!inv.isProforma,
        convertedAt: inv.convertedAt || '',
        convertedFromProforma: inv.convertedFromProforma || '',
        createdAt: inv.createdAt,
        exitSlip: inv.exitSlip && typeof inv.exitSlip === 'object'
          ? {
              slipNumber: inv.exitSlip.slipNumber,
              isDelivered: Boolean(inv.exitSlip.isDelivered),
              deliveryStatus: inv.exitSlip.deliveryStatus,
              deliveredAt: inv.exitSlip.deliveredAt || undefined,
              receiverName: inv.exitSlip.receiverName || undefined,
              vehicleInfo: inv.exitSlip.vehicleInfo || undefined,
              deliveryNotes: inv.exitSlip.deliveryNotes || undefined,
            }
          : undefined,
      };
    };

    const sanitizedInvoice = sanitizeInvoiceForPublic(invoice);

    // Gather complete customer portfolio: require matching customerId or phone to prevent cross-customer name-collision leakage
    const customerId = String(invoice.customerId || '').trim();
    const customerNameNorm = (invoice.customerName || '').trim().toLowerCase();
    const customerPhoneNorm = (invoice.customerPhone || '').replace(/[^0-9]/g, '');

    const isMatchCustomer = (
      cId?: string,
      cName?: string,
      cPhone?: string,
      requirePhoneIfNoId = false
    ) => {
      const targetId = String(cId || '').trim();
      if (customerId && targetId) {
        return targetId === customerId;
      }
      const pClean = String(cPhone || '').replace(/[^0-9]/g, '');
      if (customerPhoneNorm.length >= 7 && pClean.length >= 7) {
        return pClean === customerPhoneNorm;
      }
      if (requirePhoneIfNoId || customerId || customerPhoneNorm.length >= 7) {
        return false;
      }
      // Only allow name-only fallback when neither the anchor invoice nor the candidate carries an ID or phone
      if (!targetId && pClean.length < 7 && customerNameNorm && cName && cName.trim().toLowerCase() === customerNameNorm) {
        return true;
      }
      return false;
    };

    // 1. All Invoices for this customer (sanitized, without leaking other share tokens)
    const customerInvoices = invoices
      .filter((inv: any) => isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone))
      .map(sanitizeInvoiceForPublic)
      .sort((a: any, b: any) => (b.date || '').localeCompare(a.date || ''));

    // 2. All Customer Deposits & Payments
    const allCustomerTxns = Array.isArray(dbData?.customerTransactions) ? dbData.customerTransactions : [];
    const directDeposits = allCustomerTxns
      .filter((tx: any) => isMatchCustomer(tx.customerId, tx.customerName))
      .map((tx: any) => ({
        id: tx.id,
        type: tx.type || 'deposit',
        amount: Number(tx.amount) || 0,
        date: tx.date,
        title: tx.title || (tx.type === 'deposit' ? 'واریز وجه به حساب' : 'ثبت بدهی دستی'),
        paymentMethod: tx.paymentMethod || 'transfer',
        trackingNumber: tx.trackingNumber || '',
        bankName: tx.bankName || '',
        chequeDueDate: tx.chequeDueDate || '',
        invoiceNumber: tx.invoiceNumber || '',
        notes: tx.notes || '',
      }));

    // Invoices with direct/installment payments (excluding proformas)
    const invoicePayments: any[] = [];
    invoices
      .filter(
        (inv: any) =>
          !inv.isProforma &&
          isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone) &&
          Number(inv.paidAmount) > 0
      )
      .forEach((inv: any) => {
        const historyList = Array.isArray(inv.paymentHistory)
          ? inv.paymentHistory.filter((p: any) => p && Number(p.amount) > 0)
          : [];
        if (historyList.length > 0) {
          let historySum = 0;
          historyList.forEach((rec: any, idx: number) => {
            const recAmount = Math.max(0, Number(rec.amount) || 0);
            historySum += recAmount;
            invoicePayments.push({
              id: `inv-pay-${inv.id}-${rec.id || idx}`,
              type: 'deposit' as const,
              amount: recAmount,
              date: rec.date || inv.paidDate || inv.date,
              title: `دریافت وجه فاکتور ${inv.invoiceNumber}`,
              paymentMethod: rec.paymentMethod || inv.paymentMethod || 'cash',
              trackingNumber: rec.trackingNumber || rec.chequeNumber || '',
              bankName: rec.chequeName || (rec.notes ? 'حساب بانکی' : ''),
              chequeDueDate: rec.chequeDueDate || '',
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
              paymentMethod: inv.paymentMethod || 'cash',
              trackingNumber: inv.chequeNumber || '',
              bankName: inv.chequeName || (inv.transferDescription ? 'حساب بانکی' : ''),
              chequeDueDate: inv.chequeDueDate || '',
              invoiceNumber: inv.invoiceNumber,
              notes: inv.transferDescription || inv.notes || '',
            });
          }
        } else {
          invoicePayments.push({
            id: `inv-pay-${inv.id}`,
            type: 'deposit' as const,
            amount: Number(inv.paidAmount) || 0,
            date: inv.paidDate || inv.date,
            title: `پرداخت وجه فاکتور ${inv.invoiceNumber}`,
            paymentMethod: inv.paymentMethod || 'cash',
            trackingNumber: inv.chequeNumber || '',
            bankName: inv.chequeName || (inv.transferDescription ? 'حساب بانکی' : ''),
            chequeDueDate: inv.chequeDueDate || '',
            invoiceNumber: inv.invoiceNumber,
            notes: inv.transferDescription || inv.notes || '',
          });
        }
      });

    const allDeposits = [...directDeposits, ...invoicePayments].sort((a: any, b: any) => (b.date || '').localeCompare(a.date || ''));

    // 3. Remittances & Delivery Slips (حواله‌های خروج و بارگیری)
    const serverExitLogsMap =
      dbData?.exitSlipLogs && typeof dbData.exitSlipLogs === 'object' ? dbData.exitSlipLogs : {};
    const exitSlipRemittances = invoices
      .filter((inv: any) => {
        if (inv.isProforma || !isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone)) {
          return false;
        }
        const es = inv.exitSlip || serverExitLogsMap[inv.id];
        return Boolean(
          es && (es.slipNumber || es.isDelivered || es.deliveryStatus === 'partial' || (Array.isArray(es.deliveryBatches) && es.deliveryBatches.length > 0) || es.deliveredAt || es.receiverName)
        );
      })
      .map((inv: any) => {
        const es = inv.exitSlip || serverExitLogsMap[inv.id];
        const isPartial = !es.isDelivered && (es.deliveryStatus === 'partial' || (Array.isArray(es.deliveryBatches) && es.deliveryBatches.length > 0));
        return {
          id: `es-${inv.id}`,
          remittanceNumber: es.slipNumber || `حواله-${inv.invoiceNumber}`,
          sourceType: 'invoice_exit_slip' as const,
          invoiceNumber: inv.invoiceNumber,
          invoiceId: inv.id,
          date: es.deliveredAt || inv.date,
          receiverName: es.receiverName || inv.customerName,
          receiverPhone: es.receiverPhone || inv.customerPhone || '',
          vehicleInfo: es.vehicleInfo || '',
          deliveredBy: es.deliveredBy || '',
          deliveryNotes: es.deliveryNotes || '',
          status: es.isDelivered ? ('delivered' as const) : ('dispatched' as const),
          statusTitle: es.isDelivered
            ? 'تحویل داده شده به مشتری'
            : isPartial
              ? 'تحویل جزئی (مرحله‌ای)'
              : 'صادر شده / در حال ارسال',
          items: (inv.items || []).map((it: any) => ({
            productName: it.productName || it.name || '',
            quantity: Number(it.quantity) || 0,
            unit: it.unit || 'عدد',
          })),
        };
      });

    const allDirectTransfers = Array.isArray(dbData?.directTransfers) ? dbData.directTransfers : [];
    const directTransferRemittances = allDirectTransfers
      .filter((trf: any) => isMatchCustomer(undefined, trf.receiverName, trf.receiverPhone, true))
      .map((trf: any) => ({
        id: `trf-${trf.id}`,
        remittanceNumber: trf.transferNumber || trf.id,
        sourceType: 'direct_transfer' as const,
        invoiceNumber: '',
        invoiceId: '',
        date: trf.dispatchedAt || trf.createdAt,
        receiverName: trf.receiverName,
        receiverPhone: trf.receiverPhone || '',
        vehicleInfo: trf.dispatchVehicleInfo || '',
        deliveredBy: trf.dispatchedBy || '',
        deliveryNotes: trf.dispatchNotes || trf.title || '',
        status: trf.status === 'returned' ? ('returned' as const) : ('dispatched' as const),
        statusTitle: trf.status === 'returned' ? 'عودت داده شده' : 'ارسال شده به مشتری/پروژه',
        items: (trf.items || []).map((it: any) => ({
          productName: it.productName || '',
          quantity: Number(it.quantity) || 0,
          unit: it.unit || 'عدد',
        })),
      }));

    const allRemittances = [...exitSlipRemittances, ...directTransferRemittances].sort((a: any, b: any) =>
      (b.date || '').localeCompare(a.date || '')
    );

    // 4. Customer Financial Ledger Summary & Complete Chronological Statement Entries
    const paymentMethodLabels: Record<string, string> = {
      cash: 'نقدی',
      transfer: 'واریز به حساب / کارت به کارت',
      pos: 'کارتخوان (POS)',
      cheque: 'چک بانکی',
      card: 'کارت به کارت',
      credit: 'نسیه / اعتباری',
      other: 'سایر',
    };

    const nonProformas = customerInvoices.filter((inv: any) => !inv.isProforma);
    let unpaidInvoicesCount = 0;
    const rawLedgerEntries: any[] = [];

    nonProformas.forEach((inv: any) => {
      const rem = Math.max(0, (Number(inv.finalTotal) || 0) - (Number(inv.paidAmount) || 0));
      if (rem > 0) unpaidInvoicesCount++;

      const itemsList = Array.isArray(inv.items) ? inv.items : [];
      const isItemSrv = (it: any) =>
        Boolean(
          it.isService ||
          it.itemType === 'service' ||
          String(it.id || '').startsWith('service-') ||
          String(it.productCode || it.code || '').toUpperCase().startsWith('SRV-') ||
          !it.productId
        );
      const srvItems = itemsList.filter(isItemSrv);
      const prodItems = itemsList.filter((it: any) => !isItemSrv(it));
      const hasServices = srvItems.length > 0;
      const isOnlyServices = hasServices && prodItems.length === 0;
      const itemsSummary = itemsList
        .map((it: any) => `${it.productName || it.name || ''} (${it.quantity || 1} ${it.unit || 'عدد'})`)
        .filter(Boolean)
        .join(' ، ');

      let docLabel = inv.type === 'official' ? 'فاکتور رسمی فروش' : 'فاکتور فروش';
      let invDesc = `خرید کالا طبق فاکتور شماره ${inv.invoiceNumber} (${itemsList.length} ردیف)${itemsSummary ? `: ${itemsSummary}` : ''}${inv.notes ? ` - ${inv.notes}` : ''}`;

      if (isOnlyServices) {
        docLabel = inv.type === 'official' ? 'فاکتور رسمی خدماتی' : 'فاکتور خدماتی';
        invDesc = `فاکتور خدماتی شماره ${inv.invoiceNumber} (${srvItems.length} مورد خدمات)${itemsSummary ? `: ${itemsSummary}` : ''}${inv.notes ? ` - ${inv.notes}` : ''}`;
      } else if (hasServices) {
        docLabel = inv.type === 'official' ? 'فاکتور رسمی فروش و خدمات' : 'فاکتور فروش و خدمات';
        invDesc = `فاکتور فروش و خدمات شماره ${inv.invoiceNumber} (${prodItems.length} قلم کالا و ${srvItems.length} خدمت)${itemsSummary ? `: ${itemsSummary}` : ''}${inv.notes ? ` - ${inv.notes}` : ''}`;
      }

      rawLedgerEntries.push({
        id: `inv-deb-${inv.id}`,
        date: inv.date || '',
        documentNumber: String(inv.invoiceNumber || ''),
        documentType: 'invoice',
        documentTypeLabel: docLabel,
        description: invDesc,
        debit: Number(inv.finalTotal) || 0,
        credit: 0,
        paymentMethod: inv.paymentMethod ? paymentMethodLabels[inv.paymentMethod] || inv.paymentMethod : undefined,
        paymentMethodKey: inv.paymentMethod || undefined,
        notes: inv.notes || '',
        invoiceId: inv.id,
        itemsSummary,
        hasService: hasServices,
        isOnlyService: isOnlyServices,
      });

      const historyList = Array.isArray(inv.paymentHistory)
        ? inv.paymentHistory.filter((p: any) => p && Number(p.amount) > 0)
        : [];
      if (historyList.length > 0) {
        let historySum = 0;
        historyList.forEach((rec: any, idx: number) => {
          const recAmount = Math.max(0, Number(rec.amount) || 0);
          historySum += recAmount;
          const recMethodKey = rec.paymentMethod || inv.paymentMethod || 'cash';
          const payMethodTxt = paymentMethodLabels[recMethodKey] || recMethodKey;
          const effectivePayDate = rec.date || inv.paidDate || inv.date || '';
          const isDeferredPay = Boolean(effectivePayDate && effectivePayDate !== inv.date);
          rawLedgerEntries.push({
            id: `inv-pay-${inv.id}-${rec.id || idx}`,
            date: effectivePayDate,
            documentNumber: String(rec.trackingNumber || rec.chequeNumber || inv.invoiceNumber || ''),
            documentType: 'invoice_payment',
            documentTypeLabel: isDeferredPay ? 'دریافت / تسویه فاکتور' : 'واریز همزمان با فاکتور',
            description: `${isDeferredPay ? 'دریافت قسط / تسویه' : 'پرداخت وجه'} فاکتور شماره ${inv.invoiceNumber} [${payMethodTxt}]${rec.notes ? ` (${rec.notes})` : ''}`,
            debit: 0,
            credit: recAmount,
            paymentMethod: payMethodTxt,
            paymentMethodKey: recMethodKey,
            trackingNumber: rec.trackingNumber || rec.chequeNumber || '',
            chequeDueDate: rec.chequeDueDate || '',
            bankName: rec.chequeName || '',
            notes: rec.notes || inv.notes || '',
            invoiceId: inv.id,
          });
        });
        const gap = Math.max(0, (Number(inv.paidAmount) || 0) - historySum);
        if (gap > 0.01) {
          const payMethodTxt = inv.paymentMethod ? paymentMethodLabels[inv.paymentMethod] || inv.paymentMethod : 'نقدی';
          const effectivePayDate = inv.paidDate || inv.date || '';
          const isDeferredPay = Boolean(inv.paidDate && inv.paidDate !== inv.date);
          rawLedgerEntries.push({
            id: `inv-pay-${inv.id}-legacy`,
            date: effectivePayDate,
            documentNumber: String(inv.invoiceNumber || ''),
            documentType: 'invoice_payment',
            documentTypeLabel: isDeferredPay ? 'واریز تسویه فاکتور' : 'واریز همزمان با فاکتور',
            description: `${isDeferredPay ? 'پرداخت و تسویه' : 'پرداخت وجه همزمان با صدور'} فاکتور شماره ${inv.invoiceNumber} [${payMethodTxt}]${inv.transferDescription ? ` (${inv.transferDescription})` : ''}`,
            debit: 0,
            credit: gap,
            paymentMethod: payMethodTxt,
            paymentMethodKey: inv.paymentMethod || 'cash',
            trackingNumber: inv.chequeNumber || '',
            chequeDueDate: inv.chequeDueDate || '',
            bankName: inv.chequeName || '',
            notes: inv.transferDescription || inv.notes || '',
            invoiceId: inv.id,
          });
        }
      } else if (Number(inv.paidAmount) > 0) {
        const payMethodTxt = inv.paymentMethod ? paymentMethodLabels[inv.paymentMethod] || inv.paymentMethod : 'نقدی';
        const effectivePayDate = inv.paidDate || inv.date || '';
        const isDeferredPay = Boolean(inv.paidDate && inv.paidDate !== inv.date);
        rawLedgerEntries.push({
          id: `inv-pay-${inv.id}`,
          date: effectivePayDate,
          documentNumber: String(inv.invoiceNumber || ''),
          documentType: 'invoice_payment',
          documentTypeLabel: isDeferredPay ? 'واریز تسویه فاکتور' : 'واریز همزمان با فاکتور',
          description: `${isDeferredPay ? 'پرداخت و تسویه' : 'پرداخت وجه همزمان با صدور'} فاکتور شماره ${inv.invoiceNumber} [${payMethodTxt}]${inv.transferDescription ? ` (${inv.transferDescription})` : ''}`,
          debit: 0,
          credit: Number(inv.paidAmount) || 0,
          paymentMethod: payMethodTxt,
          paymentMethodKey: inv.paymentMethod || 'cash',
          trackingNumber: inv.chequeNumber || '',
          chequeDueDate: inv.chequeDueDate || '',
          bankName: inv.chequeName || '',
          notes: inv.transferDescription || inv.notes || '',
          invoiceId: inv.id,
        });
      }
    });

    directDeposits.forEach((tx: any) => {
      const payMethodTxt = tx.paymentMethod ? paymentMethodLabels[tx.paymentMethod] || tx.paymentMethod : 'واریز به حساب';
      if (tx.type === 'deposit') {
        rawLedgerEntries.push({
          id: `txn-${tx.id}`,
          date: tx.date || '',
          documentNumber: String(tx.trackingNumber || String(tx.id || '').substring(0, 8)),
          documentType: 'deposit',
          documentTypeLabel: 'واریز',
          description: `${tx.title || 'واریز وجه مشتری'}${tx.bankName ? ` - بانک ${tx.bankName}` : ''}${tx.invoiceNumber ? ` (بابت فاکتور ${tx.invoiceNumber})` : ''}${tx.notes ? ` - ${tx.notes}` : ''}`,
          debit: 0,
          credit: Number(tx.amount) || 0,
          paymentMethod: payMethodTxt,
          paymentMethodKey: tx.paymentMethod || 'transfer',
          trackingNumber: tx.trackingNumber || '',
          bankName: tx.bankName || '',
          chequeDueDate: tx.chequeDueDate || '',
          notes: tx.notes || '',
        });
      } else {
        rawLedgerEntries.push({
          id: `txn-${tx.id}`,
          date: tx.date || '',
          documentNumber: String(tx.trackingNumber || String(tx.id || '').substring(0, 8)),
          documentType: 'debt',
          documentTypeLabel: 'ثبت بدهی دستی / مانده',
          description: `${tx.title || 'سند افزایش بدهی'}${tx.notes ? ` - ${tx.notes}` : ''}`,
          debit: Number(tx.amount) || 0,
          credit: 0,
          trackingNumber: tx.trackingNumber || '',
          notes: tx.notes || '',
        });
      }
    });

    // Purchase invoices where this customer/party is also a supplier
    const allPurchases = Array.isArray(dbData?.purchaseInvoices) ? dbData.purchaseInvoices : [];
    const customerPurchases = allPurchases.filter((pur: any) =>
      isMatchCustomer(undefined, pur.supplierName, pur.supplierPhone, true)
    );
    customerPurchases.forEach((pur: any) => {
      const remPur = Math.max(0, (Number(pur.finalTotal) || 0) - (Number(pur.paidAmount) || 0));
      if (remPur > 0) unpaidInvoicesCount++;
      const purItems = Array.isArray(pur.items) ? pur.items : [];
      const itemsSummary = purItems
        .map((it: any) => `${it.productName || ''} (${it.quantity || 1} ${it.unit || 'عدد'})`)
        .filter(Boolean)
        .join(' ، ');

      rawLedgerEntries.push({
        id: `pur-cred-${pur.id}`,
        date: pur.date || '',
        documentNumber: String(pur.invoiceNumber || ''),
        documentType: 'purchase_invoice',
        documentTypeLabel: pur.isServiceOnly ? 'فاکتور خرید خدمات' : 'فاکتور خرید کالا',
        description: `خرید از طرف‌حساب طبق فاکتور شماره ${pur.invoiceNumber} (${purItems.length} ردیف)${itemsSummary ? `: ${itemsSummary}` : ''}${pur.notes ? ` - ${pur.notes}` : ''}`,
        debit: 0,
        credit: Number(pur.finalTotal) || 0,
        paymentMethod: pur.paymentMethod ? paymentMethodLabels[pur.paymentMethod] || pur.paymentMethod : undefined,
        paymentMethodKey: pur.paymentMethod || undefined,
        notes: pur.notes || '',
        itemsSummary,
      });

      if (Number(pur.paidAmount) > 0) {
        const payMethodTxt = pur.paymentMethod ? paymentMethodLabels[pur.paymentMethod] || pur.paymentMethod : 'نقدی';
        rawLedgerEntries.push({
          id: `pur-pay-${pur.id}`,
          date: pur.date || '',
          documentNumber: String(pur.invoiceNumber || ''),
          documentType: 'purchase_payment',
          documentTypeLabel: 'پرداخت وجه خرید',
          description: `پرداخت وجه بابت فاکتور خرید شماره ${pur.invoiceNumber} [${payMethodTxt}]${pur.transferDescription ? ` (${pur.transferDescription})` : ''}`,
          debit: Number(pur.paidAmount) || 0,
          credit: 0,
          paymentMethod: payMethodTxt,
          paymentMethodKey: pur.paymentMethod || undefined,
          trackingNumber: pur.chequeNumber || '',
          notes: pur.transferDescription || pur.notes || '',
        });
      }
    });

    rawLedgerEntries.sort((a, b) => {
      const cmp = String(a.date || '').localeCompare(String(b.date || ''));
      if (cmp !== 0) return cmp;
      const isBaseA = a.documentType === 'invoice' || a.documentType === 'purchase_invoice';
      const isBaseB = b.documentType === 'invoice' || b.documentType === 'purchase_invoice';
      if (isBaseA && !isBaseB) return -1;
      if (!isBaseA && isBaseB) return 1;
      if (a.debit > 0 && b.credit > 0) return -1;
      if (a.credit > 0 && b.debit > 0) return 1;
      return 0;
    });

    let runningBalance = 0;
    let totalDebit = 0;
    let totalCredit = 0;

    const ledgerEntries = rawLedgerEntries.map((entry) => {
      totalDebit += entry.debit;
      totalCredit += entry.credit;
      runningBalance += entry.debit - entry.credit;
      const balanceStatus = runningBalance > 0 ? 'debtor' : runningBalance < 0 ? 'creditor' : 'settled';
      return {
        ...entry,
        balance: runningBalance,
        balanceStatus,
      };
    });

    const totalPurchases = nonProformas.reduce((sum: number, inv: any) => sum + (inv.finalTotal || 0), 0);
    const netBalance = totalDebit - totalCredit;

    const customerLedger = {
      customerName: invoice.customerName,
      customerPhone: invoice.customerPhone || '',
      customerAddress: invoice.customerAddress || '',
      customerNationalId: invoice.customerNationalId || '',
      totalInvoicesCount: customerInvoices.length,
      unpaidInvoicesCount,
      totalPurchases,
      totalDebit,
      totalPaid: totalCredit,
      totalCredit,
      balance: netBalance,
      balanceStatus: netBalance > 0 ? 'debtor' : netBalance < 0 ? 'creditor' : 'settled',
      entries: shareLink.includeCustomerStatement !== false ? ledgerEntries : [],
    };

    const publicSettings = {
      storeName: storeSettings.storeName || 'بازرگانی سپهر',
      tagline: storeSettings.tagline || storeSettings.storeTagline || '',
      logo: storeSettings.logo || storeSettings.storeLogo || '',
      sellerName: storeSettings.sellerName || '',
      phone: storeSettings.phone || storeSettings.storePhone || '',
      mobile: storeSettings.mobile || '',
      whatsappNumber: storeSettings.whatsappNumber || '',
      address: storeSettings.address || storeSettings.storeAddress || '',
      postalCode: storeSettings.postalCode || storeSettings.storePostalCode || '',
      economicCode: storeSettings.economicCode || '',
      registrationNumber: storeSettings.registrationNumber || '',
      nationalCode: storeSettings.nationalCode || storeSettings.storeNationalId || '',
      currency: storeSettings.currency || 'تومان',
      invoiceFooterText: storeSettings.invoiceFooterText || storeSettings.invoiceFooterNote || '',
      taxEnabled: !!storeSettings.taxEnabled || !!storeSettings.enableTax,
      taxPercent: Number(storeSettings.taxPercent) || 0,
      officialTaxPercent: Number(storeSettings.officialTaxPercent ?? storeSettings.taxPercent ?? 10),
      autoApplyOfficialTax: storeSettings.autoApplyOfficialTax !== false,
      printLayout: storeSettings.printLayout || undefined,
    };

    const publicShareMeta = {
      token: shareLink.token,
      allowPdfDownload: shareLink.allowPdfDownload !== false,
      includeCustomerStatement: shareLink.includeCustomerStatement !== false,
      isOneTime: !!shareLink.isOneTime,
      maxViews: shareLink.maxViews || undefined,
      expiresAt: shareLink.expiresAt || null,
      viewCount: newViewCount,
      lastViewedAt: shouldCount ? nowIso : shareLink.lastViewedAt,
    };

    return res.json({
      success: true,
      invoice: sanitizedInvoice,
      settings: publicSettings,
      shareLink: publicShareMeta,
      customerInvoices,
      deposits: allDeposits,
      remittances: allRemittances,
      customerLedger,
    });
  } catch (err: any) {
    console.error('[Public Invoice API] error:', err);
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'خطای سیستمی در بارگذاری فاکتور آنلاین.',
    });
  }
};

export function registerPublicInvoiceRoutes(app: express.Express): void {
  // 13.1 Public endpoints to fetch customer invoice via secure token (GET for standard load, POST for secure PIN verification)
  app.get('/api/public/invoice/:token', publicInvoiceFetchLimiter, handlePublicInvoiceRequest);
  app.post('/api/public/invoice/:token', publicInvoicePinLimiter, handlePublicInvoiceRequest);

  // 13.2 Generate or Update Share Link for an Invoice or Customer Portal
  app.post('/api/invoices/:id/share-link', async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser;
      if (
        isReadOnlyRoleUser(authUser) ||
        authUser?.role === 'warehouse' ||
        (!isAdminUser(authUser) &&
          !authUser?.permissions?.canCreateInvoice &&
          !authUser?.permissions?.canManageCustomers)
      ) {
        return res.status(403).json({
          success: false,
          message: 'شما مجوز صدور یا مدیریت پیوند تحت وب را ندارید.',
        });
      }

      const invoiceId = req.params.id;
      const body = req.body || {};

      const { data: dbData } = await getLatestConvergedDatabase();
      const storeSettings = dbData?.settings || {};
      if (storeSettings.webInvoiceEnabled === false) {
        return res.status(403).json({
          success: false,
          message: 'قابلیت صدور لینک نسخه آنلاین در تنظیمات فروشگاه غیرفعال شده است.',
        });
      }

      const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
      const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
      const isCustomerPortalId = invoiceId.startsWith('cust-portal-');
      const rawCustomerId = isCustomerPortalId ? invoiceId.replace('cust-portal-', '') : invoiceId;

      const invoiceIndex = invoices.findIndex((inv: any) => inv?.id === invoiceId);
      const customerIndex = invoiceIndex === -1 ? customers.findIndex((c: any) => c?.id === rawCustomerId) : -1;

      if (invoiceIndex === -1 && customerIndex === -1) {
        return res.status(404).json({ success: false, message: 'فاکتور یا مشتری مورد نظر یافت نشد.' });
      }

      const existingShareLink = invoiceIndex !== -1
        ? invoices[invoiceIndex].shareLink
        : customers[customerIndex].shareLink;

      const regenerateToken = !!body.regenerateToken;
      let token = existingShareLink?.token;
      if (!token || regenerateToken) {
        token = generateShareToken();
      }

      const defaultExpiryHours = Number(storeSettings.webInvoiceDefaultExpiryHours) || 0;
      const defaultExpiresAt =
        !existingShareLink && defaultExpiryHours > 0
          ? new Date(Date.now() + defaultExpiryHours * 3600 * 1000).toISOString()
          : null;

      let resolvedExpiresAt: string | null = existingShareLink ? existingShareLink.expiresAt || null : defaultExpiresAt;
      if (body.expiresAt !== undefined) {
        if (body.expiresAt === null || body.expiresAt === '') {
          resolvedExpiresAt = null;
        } else {
          const expMs = Date.parse(String(body.expiresAt));
          if (!Number.isFinite(expMs)) {
            return res.status(400).json({ success: false, message: 'تاریخ انقضای لینک معتبر نیست.' });
          }
          resolvedExpiresAt = new Date(expMs).toISOString();
        }
      }

      const resolvedIsOneTime = body.isOneTime !== undefined ? !!body.isOneTime : !!existingShareLink?.isOneTime;
      const rawMaxViews = body.maxViews !== undefined ? Number(body.maxViews) : existingShareLink?.maxViews;
      const resolvedMaxViews = resolvedIsOneTime
        ? 1
        : rawMaxViews && Number.isFinite(rawMaxViews) && rawMaxViews > 0
        ? Math.min(100000, Math.floor(rawMaxViews))
        : undefined;

      const resolvedPinRequired =
        body.pinRequired !== undefined
          ? !!body.pinRequired
          : existingShareLink
          ? !!existingShareLink.pinRequired
          : !!storeSettings.webInvoiceRequirePinDefault;

      const rawPin =
        body.pinCode !== undefined
          ? String(body.pinCode || '').trim()
          : decryptSharePinServer(existingShareLink?.pinCodeEncrypted) || existingShareLink?.pinCode;
      const resolvedPinCode = rawPin ? String(rawPin).trim().slice(0, 32) : undefined;

      const resolvedAllowPdf =
        body.allowPdfDownload !== undefined
          ? body.allowPdfDownload !== false
          : existingShareLink
          ? existingShareLink.allowPdfDownload !== false
          : storeSettings.webInvoiceAllowPdfDownload !== false;

      const resolvedIncludeStatement =
        body.includeCustomerStatement !== undefined
          ? body.includeCustomerStatement !== false
          : existingShareLink
          ? existingShareLink.includeCustomerStatement !== false
          : true;

      const updatedShareLink = sealShareLinkServer(
        {
          token,
          enabled: body.enabled !== undefined ? body.enabled !== false : true,
          createdAt: existingShareLink?.createdAt || new Date().toISOString(),
          expiresAt: resolvedExpiresAt,
          isOneTime: resolvedIsOneTime,
          maxViews: resolvedMaxViews,
          viewCount: regenerateToken ? 0 : (Number(existingShareLink?.viewCount) || 0),
          lastViewedAt: regenerateToken ? undefined : existingShareLink?.lastViewedAt,
          pinRequired: resolvedPinRequired,
          pinCode: resolvedPinCode,
          allowPdfDownload: resolvedAllowPdf,
          includeCustomerStatement: resolvedIncludeStatement,
        },
        existingShareLink
      );

      if (invoiceIndex !== -1) {
        const currentInvoice = invoices[invoiceIndex];
        currentInvoice.shareLink = updatedShareLink;
        invoices[invoiceIndex] = currentInvoice;
      } else if (customerIndex !== -1) {
        customers[customerIndex].shareLink = updatedShareLink;
      }

      await enqueueDbWrite(async () => {
        const { data: current } = await getLatestConvergedDatabase(true);
        const actor = (current?.users || []).find((u: any) => u.id === authUser?.userId);
        const targetLabel =
          invoiceIndex !== -1
            ? `فاکتور #${invoices[invoiceIndex]?.invoiceNumber || invoiceId}`
            : `پورتال مشتری «${customers[customerIndex]?.name || rawCustomerId}»`;

        if (invoiceIndex !== -1 && Array.isArray(current.invoices)) {
          const idx = current.invoices.findIndex((i: any) => i.id === invoiceId);
          if (idx !== -1) {
            current.invoices[idx].shareLink = updatedShareLink;
            appendLogToDbObject(current, req, {
              userId: authUser?.userId || 'sys',
              userName: actor?.fullName || authUser?.username || 'کاربر',
              userRole: actor?.role || authUser?.role || 'cashier',
              userRoleTitle: actor?.roleTitle,
              category: 'sales',
              actionType: updatedShareLink.enabled ? 'share_link_update' : 'share_link_revoke',
              actionTitle: updatedShareLink.enabled ? 'صدور یا تنظیم لینک اشتراک تحت وب' : 'غیرفعال‌سازی لینک اشتراک فاکتور',
              details: `${updatedShareLink.enabled ? 'تنظیم لینک تحت وب برای' : 'ابطال لینک تحت وب'} ${targetLabel}`,
              severity: 'warning',
              entityType: 'invoice',
              entityId: invoiceId,
              entityLabel: targetLabel,
            });
            await writeDatabaseAsync(current, false, true);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres ShareLink Sync]:', e?.message));
            }
          }
        } else if (customerIndex !== -1 && Array.isArray(current.customers)) {
          const cIdx = current.customers.findIndex((c: any) => c.id === rawCustomerId);
          if (cIdx !== -1) {
            current.customers[cIdx].shareLink = updatedShareLink;
            appendLogToDbObject(current, req, {
              userId: authUser?.userId || 'sys',
              userName: actor?.fullName || authUser?.username || 'کاربر',
              userRole: actor?.role || authUser?.role || 'cashier',
              userRoleTitle: actor?.roleTitle,
              category: 'customer',
              actionType: updatedShareLink.enabled ? 'share_link_update' : 'share_link_revoke',
              actionTitle: updatedShareLink.enabled ? 'صدور لینک پورتال حساب مشتری' : 'لغو لینک پورتال حساب مشتری',
              details: `${updatedShareLink.enabled ? 'تنظیم لینک اشتراک برای' : 'لغو لینک اشتراک'} ${targetLabel}`,
              severity: 'warning',
              entityType: 'customer',
              entityId: rawCustomerId,
              entityLabel: targetLabel,
            });
            await writeDatabaseAsync(current, false, true);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres ShareLink Sync]:', e?.message));
            }
          }
        }
      });

      const configuredAppUrl = (() => {
        const raw = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
        if (!raw) return '';
        try {
          const u = new URL(raw);
          if (u.protocol === 'http:' || u.protocol === 'https:') {
            return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
          }
        } catch {
          // ignore invalid APP_URL
        }
        return '';
      })();
      const forwardedHost = sanitizeHostHeaderServer(req.get('x-forwarded-host'));
      const directHost = sanitizeHostHeaderServer(req.get('host'));
      const host = forwardedHost || directHost || 'localhost:3000';
      const protocol = sanitizeHttpProtocolServer(req.get('x-forwarded-proto'), req.protocol);
      const baseOrigin = configuredAppUrl || `${protocol}://${host}`;
      const fullUrl = `${baseOrigin}/v/${token}`;

      return res.json({
        success: true,
        message: 'پیوند نسخه تحت وب فاکتور با موفقیت صادر و تنظیم شد.',
        shareLink: sanitizeShareLinkForClient(updatedShareLink, true),
        fullUrl,
      });
    } catch (err: any) {
      console.error('[Share Link API] create/update error:', err);
      return res.status(500).json({ success: false, message: err.message || 'خطا در صدور لینک آنلاین فاکتور' });
    }
  });

  // 13.3 Revoke or Disable Share Link for an Invoice OR Customer Portal
  app.delete('/api/invoices/:id/share-link', async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser;
      if (
        isReadOnlyRoleUser(authUser) ||
        authUser?.role === 'warehouse' ||
        (!isAdminUser(authUser) &&
          !authUser?.permissions?.canCreateInvoice &&
          !authUser?.permissions?.canManageCustomers)
      ) {
        return res.status(403).json({
          success: false,
          message: 'شما مجوز لغو پیوند تحت وب را ندارید.',
        });
      }
      const invoiceId = req.params.id;
      const isCustomerPortalId = invoiceId.startsWith('cust-portal-');
      const rawCustomerId = isCustomerPortalId ? invoiceId.replace('cust-portal-', '') : invoiceId;

      const { data: dbData } = await getLatestConvergedDatabase();
      const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
      const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
      const invoiceIndex = invoices.findIndex((inv: any) => inv?.id === invoiceId);
      const customerIndex = invoiceIndex === -1 ? customers.findIndex((c: any) => c?.id === rawCustomerId) : -1;

      if (invoiceIndex === -1 && customerIndex === -1) {
        return res.status(404).json({ success: false, message: 'فاکتور یا مشتری مورد نظر یافت نشد.' });
      }

      await enqueueDbWrite(async () => {
        const { data: current } = await getLatestConvergedDatabase(true);
        const actor = (current?.users || []).find((u: any) => u.id === authUser?.userId);

        if (invoiceIndex !== -1 && Array.isArray(current.invoices)) {
          const idx = current.invoices.findIndex((i: any) => i.id === invoiceId);
          if (idx !== -1 && current.invoices[idx].shareLink) {
            current.invoices[idx].shareLink.enabled = false;
            appendLogToDbObject(current, req, {
              userId: authUser?.userId || 'sys',
              userName: actor?.fullName || authUser?.username || 'کاربر',
              userRole: actor?.role || authUser?.role || 'cashier',
              userRoleTitle: actor?.roleTitle,
              category: 'sales',
              actionType: 'share_link_revoke',
              actionTitle: 'لغو لینک اشتراک فاکتور',
              details: `لغو دسترسی پیوند آنلاین فاکتور #${current.invoices[idx].invoiceNumber || invoiceId}`,
              severity: 'warning',
              entityType: 'invoice',
              entityId: invoiceId,
              entityLabel: `فاکتور #${current.invoices[idx].invoiceNumber || invoiceId}`,
            });
            await writeDatabaseAsync(current, false, true);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres ShareLink Revoke Sync]:', e?.message));
            }
          }
        } else if (customerIndex !== -1 && Array.isArray(current.customers)) {
          const cIdx = current.customers.findIndex((c: any) => c.id === rawCustomerId);
          if (cIdx !== -1 && current.customers[cIdx].shareLink) {
            current.customers[cIdx].shareLink.enabled = false;
            appendLogToDbObject(current, req, {
              userId: authUser?.userId || 'sys',
              userName: actor?.fullName || authUser?.username || 'کاربر',
              userRole: actor?.role || authUser?.role || 'cashier',
              userRoleTitle: actor?.roleTitle,
              category: 'customer',
              actionType: 'share_link_revoke',
              actionTitle: 'لغو لینک پورتال مشتری',
              details: `لغو دسترسی پیوند آنلاین پورتال مشتری «${current.customers[cIdx].name || rawCustomerId}»`,
              severity: 'warning',
              entityType: 'customer',
              entityId: rawCustomerId,
              entityLabel: `پورتال مشتری «${current.customers[cIdx].name || rawCustomerId}»`,
            });
            await writeDatabaseAsync(current, false, true);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres ShareLink Revoke Sync]:', e?.message));
            }
          }
        }
      });

      return res.json({
        success: true,
        message: 'دسترسی به لینک آنلاین با موفقیت لغو و مسدود شد.',
      });
    } catch (err: any) {
      console.error('[Share Link API] delete error:', err);
      return res.status(500).json({ success: false, message: err.message });
    }
  });
}
