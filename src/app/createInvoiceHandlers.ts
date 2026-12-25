import React, { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import { Product, Customer, Invoice, ExitSlipData, StockMovement, StoreSettings, AppUser, PurchaseInvoice, InboundReceipt, InboundReceiptItem, InboundReceiptStatus, InboundReceiptVerificationUpdates, CustomerTransaction, PaymentMethod, UserMessage, MessageRecipientOption } from '../types';
import { StorageService, canUserViewBuyPrices, normalizeCategoryName, categoryKey } from '../utils/storage';
import {
  canCurrentUserSendMessages,
  fetchUserMessages,
  getUnreadMessagesForUser,
  markAllUserMessagesRead,
  markUserMessageRead,
} from '../utils/messagesClient';
import { getCreatorFieldsFromUser, resolveInvoiceCreatorInfo } from '../utils/invoiceCreator';
import {
  AUTH_EXPIRED_EVENT,
  fetchAuthBootstrap,
  hasAuthToken,
  logoutFromServer,
  markSessionBootstrapSettled,
  verifySessionWithServer,
  waitForSessionReady,
} from '../utils/authClient';
import { getCurrentJalaliDate } from '../utils/jalali';
import {
  isTabPermitted,
  getDefaultTabForUser,
  getRoleBadgeConfig,
  isReadOnlyUser,
  isWarehouseUser,
  canUserOperateWarehouseVouchers,
  canUserCreateSalesInvoice,
  canUserCreatePurchase,
  canUserDeleteInvoice,
  canUserSettleInvoice,
  canUserModifyCustomers,
} from '../utils/permissions';
import { ConfirmDialogHost } from '../components/ConfirmDialogHost';
import { Header } from '../components/Header';
import { Sidebar } from '../components/Sidebar';
import { QuickDashboard } from '../components/QuickDashboard';
import { MobileBottomNav } from '../components/MobileBottomNav';
import { UserLoginModal } from '../components/UserLoginModal';
import { LoginScreen } from '../components/LoginScreen';
import { OfflineIndicator } from '../components/OfflineIndicator';
import { MobileFloatingPWAInstall } from '../components/MobileFloatingPWAInstall';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { 
  autoSendInvoiceReportToTelegram, 
  autoSendInvoicePdfToTelegram,
  autoSendInboundReceiptReportToTelegram, 
  completeInboundReceiptTelegramNotification,
  autoSendExitSlipReportToTelegram,
  autoSendPurchaseInvoiceReportToTelegram,
  autoSendCustomerPaymentReportToTelegram,
  autoSendSupplierPaymentReportToTelegram
} from '../utils/telegramService';
import { InvoiceShareLinkModal } from '../components/InvoiceShareLinkModal';
import type { ComposeRequestState } from '../components/MessagesCenter';
import { LoginMessagesModal } from '../components/LoginMessagesModal';
import { CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { isPureServiceInvoice, hasPhysicalGoods, isServiceItem } from '../utils/serviceHelper';
import { useTheme } from '../utils/theme';

export function createInvoiceHandlers(ctx: any) {
  const {
    currentUser,
    customerTransactions,
    customers,
    exitSlipLogs,
    invoices,
    movements,
    products,
    resolveProductVariantIndex,
    setActiveTab,
    setEditingInvoice,
    setInvoices,
    setMovements,
    setPreselectedCustomerForInvoice,
    setProducts,
    setViewingInvoice,
    settings,
    showToast,
    updated,
    users,
    viewingInvoice,
  } = ctx;

  // 1. INVOICE SAVE WITH AUTOMATIC STOCK DEDUCTION (پیش‌فاکتورها کسر از انبار ندارند)
  const handleSaveInvoice = (newInvoice: Invoice, shouldPrint: boolean) => {
    if (currentUser && !canUserCreateSalesInvoice(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز صدور فاکتور فروش را ندارد.');
      return;
    }
    const activeUserForInvoice = currentUser || StorageService.getLoggedInUser();
    const activeCreatorFields = getCreatorFieldsFromUser(activeUserForInvoice);
    const enrichedNewInvoice: Invoice = {
      ...newInvoice,
      createdById: newInvoice.createdById || activeCreatorFields.createdById,
      createdByName: newInvoice.createdByName || activeCreatorFields.createdByName,
      createdByRole: newInvoice.createdByRole || activeCreatorFields.createdByRole,
      createdByPhone: newInvoice.createdByPhone || activeCreatorFields.createdByPhone,
      createdByUsername: newInvoice.createdByUsername || activeCreatorFields.createdByUsername,
    };

    // 1. Update Invoices list
    const updatedInvoices = [enrichedNewInvoice, ...invoices];
    setInvoices(updatedInvoices);

    let currentProducts = [...products];
    let updatedMovements = [...movements];
    const newMovements: StockMovement[] = [];
    const skippedVariantProducts: string[] = [];
    const today = getCurrentJalaliDate();

    // 2. If auto-deduct is enabled and NOT a proforma, decrement inventory stock and record movements
    if (settings.autoDeductStock !== false && !newInvoice.isProforma) {
      newInvoice.items.forEach((item) => {
        if (!item.productId || isServiceItem(item, currentProducts)) return;
        const qty = Number(item.quantity) || 0;
        if (qty <= 0) return;
        const prodIndex = currentProducts.findIndex((p) => p.id === item.productId);
        if (prodIndex === -1) return;

        const prod = currentProducts[prodIndex];
        const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
        let updatedVariants = hasVariants ? [...(prod.variants || [])] : undefined;
        let matchedVariantName = '';
        let matchedVariantId: string | undefined;
        let appliedDelta = 0;

        if (hasVariants && updatedVariants) {
          const vIdx = resolveProductVariantIndex(updatedVariants, item.variantId, item.variantName);
          if (vIdx === -1) {
            if (!skippedVariantProducts.includes(prod.name)) {
              skippedVariantProducts.push(prod.name);
            }
            return;
          }
          const targetVar = updatedVariants[vIdx];
          const oldVarStock = Number(targetVar.stock) || 0;
          const rawVarStock = oldVarStock - qty;
          const newVarStock = settings.allowNegativeStock ? rawVarStock : Math.max(0, rawVarStock);
          appliedDelta = newVarStock - oldVarStock;
          matchedVariantId = targetVar.id;
          matchedVariantName = targetVar.name;
          updatedVariants[vIdx] = { ...targetVar, stock: newVarStock };
        }

        const oldProdStock = Number(prod.stock) || 0;
        const rawProdStock = oldProdStock - qty;
        const newStock =
          hasVariants && updatedVariants
            ? updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0)
            : settings.allowNegativeStock
            ? rawProdStock
            : Math.max(0, rawProdStock);

        if (!hasVariants) {
          appliedDelta = newStock - oldProdStock;
        }

        currentProducts[prodIndex] = {
          ...prod,
          variants: hasVariants ? updatedVariants : undefined,
          stock: newStock,
          updatedAt: today,
        };

        if (appliedDelta !== 0) {
          const variantLabel = matchedVariantName ? ` (${matchedVariantName})` : '';
          newMovements.push({
            id: `mov-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            productId: prod.id,
            productName: `${prod.name}${variantLabel}`,
            variantId: matchedVariantId,
            variantName: matchedVariantName || undefined,
            type: 'sale',
            quantity: appliedDelta,
            remainingStock: newStock,
            invoiceId: newInvoice.id,
            invoiceNumber: newInvoice.invoiceNumber,
            date: today,
            note: `کسر بابت فاکتور فروش شماره ${newInvoice.invoiceNumber}${matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''}`,
          });
        }
      });

      setProducts(currentProducts);
      updatedMovements = [...newMovements, ...movements];
      setMovements(updatedMovements);
    }

    // Atomic transaction save (invoices + products + movements + exitSlipLogs in ONE unified payload)
    StorageService.saveInvoiceTransaction({
      invoices: updatedInvoices,
      products: settings.autoDeductStock !== false && !newInvoice.isProforma ? currentProducts : undefined,
      movements: settings.autoDeductStock !== false && !newInvoice.isProforma && newMovements.length > 0 ? updatedMovements : undefined,
    });

    const hasGoods = hasPhysicalGoods(newInvoice, currentProducts);
    const savedInvoice = StorageService.getInvoices().find((inv) => inv.id === newInvoice.id) || enrichedNewInvoice;
    const assignedSlipLog = !newInvoice.isProforma && hasGoods ? (StorageService.getExitSlipLogs()[newInvoice.id] || savedInvoice.exitSlip || null) : null;

    const variantWarnSuffix =
      skippedVariantProducts.length > 0
        ? ` (⚠️ تنوع نامشخص برای: ${skippedVariantProducts.join('، ')} — موجودی تغییر نکرد)`
        : '';

    if (newInvoice.isProforma) {
      showToast(`پیش‌فاکتور شماره ${newInvoice.invoiceNumber} با موفقیت ثبت شد (بدون کسر از موجودی انبار).`);
    } else if (!hasGoods) {
      showToast(`فاکتور خدمات شماره ${newInvoice.invoiceNumber} با موفقیت ثبت شد (بدون نیاز به حواله خروج انبار).`);
    } else {
      showToast(
        (assignedSlipLog?.slipNumber
          ? `فاکتور شماره ${newInvoice.invoiceNumber} ثبت و حواله خروج (${assignedSlipLog.slipNumber}) صادر شد.`
          : `فاکتور شماره ${newInvoice.invoiceNumber} با موفقیت ثبت و از انبار کسر شد.`) + variantWarnSuffix
      );
    }

    // ارسال خودکار گزارش متنی یا فایل فاکتور / حواله خروج به تلگرام
    const liveSettings = StorageService.getSettings() || settings;
    if (liveSettings.telegramBotEnabled) {
      const isBothMode = liveSettings.telegramSendMode === 'both';
      const isFileMode = liveSettings.telegramSendMode === 'pdf_with_caption' || (liveSettings.telegramSendMode as string) === 'file';
      const modeLabel = isBothMode ? 'فایل PDF و متن' : isFileMode ? 'فایل PDF' : 'گزارش متنی';

      if (savedInvoice.isProforma) {
        const shouldSendProforma = liveSettings.telegramAutoSendProforma ?? (liveSettings.telegramAutoSendOnlyConfirmed === false);
        if (shouldSendProforma) {
          autoSendInvoiceReportToTelegram(savedInvoice, liveSettings, {
            onStart: () => showToast(`در حال ارسال ${modeLabel} پیش‌فاکتور به تلگرام...`),
            onSuccess: (msg) => showToast(msg || `✈️ ${modeLabel} پیش‌فاکتور به تلگرام ارسال گردید.`),
            onError: (err) => showToast('⚠️ خطا در ارسال پیش‌فاکتور به تلگرام: ' + err),
          });
        }
      } else {
        if (liveSettings.telegramAutoSendInvoice) {
          autoSendInvoiceReportToTelegram(savedInvoice, liveSettings, {
            onStart: () => showToast(`در حال ارسال ${modeLabel} فاکتور فروش به تلگرام...`),
            onSuccess: (msg) => showToast(msg || `✈️ ${modeLabel} فاکتور فروش به تلگرام ارسال گردید.`),
            onError: (err) => showToast('⚠️ خطا در ارسال فاکتور به تلگرام: ' + err),
          });
        }
        const shouldSendExitIssue =
          liveSettings.telegramAutoSendExitSlipIssue ??
          (Boolean(liveSettings.telegramAutoSendExitSlip) && liveSettings.telegramAutoSendOnlyConfirmed === false);
        if (hasGoods && shouldSendExitIssue) {
          autoSendExitSlipReportToTelegram(savedInvoice, assignedSlipLog, false, liveSettings, currentUser || undefined, {
            onStart: () => showToast('در حال ارسال گزارش صدور حواله خروج به تلگرام...'),
            onSuccess: (msg) => showToast(msg || '✈️ گزارش صدور حواله خروج به تلگرام ارسال شد.'),
            onError: (err) => showToast('⚠️ خطا در ارسال حواله خروج به تلگرام: ' + err),
          });
        }
      }
    }

    // Log user activity
    StorageService.logActivity({
      category: 'sales',
      actionType: savedInvoice.isProforma ? 'create_proforma' : 'create_invoice',
      actionTitle: savedInvoice.isProforma ? 'صدور پیش‌فاکتور' : 'صدور فاکتور فروش',
      details: `${savedInvoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} شماره ${savedInvoice.invoiceNumber} (${savedInvoice.items.length} قلم) به مبلغ ${savedInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency} برای مشتری «${savedInvoice.customerName}»${assignedSlipLog?.slipNumber ? ` — حواله خروج: ${assignedSlipLog.slipNumber}` : ''}`,
      severity: 'info',
      entityType: 'invoice',
      entityId: savedInvoice.id,
      entityLabel: `#${savedInvoice.invoiceNumber} (${savedInvoice.customerName})`,
      metadata: {
        invoiceNumber: savedInvoice.invoiceNumber,
        exitSlipNumber: assignedSlipLog?.slipNumber || null,
        customerName: savedInvoice.customerName,
        itemsCount: savedInvoice.items.length,
        subtotal: savedInvoice.subtotal,
        discount: savedInvoice.totalDiscount,
        taxAmount: savedInvoice.taxAmount,
        finalTotal: savedInvoice.finalTotal,
        paidAmount: savedInvoice.paidAmount,
        paymentStatus: savedInvoice.paymentStatus,
        paymentMethod: savedInvoice.paymentMethod,
        isProforma: Boolean(savedInvoice.isProforma),
      },
    });

    if (shouldPrint) {
      setViewingInvoice(savedInvoice);
    }

    setPreselectedCustomerForInvoice(null);
    setActiveTab('invoices');
  };

  // 1.0 EDIT INVOICE & PROFORMA (ویرایش فاکتور و پیش‌فاکتور)
  const handleStartEditInvoice = (invoice: Invoice) => {
    if (currentUser && currentUser.role !== 'admin' && !currentUser.permissions.canCreateInvoice) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ویرایش فاکتور فروش را ندارد.');
      return;
    }
    setPreselectedCustomerForInvoice(null);
    setEditingInvoice(invoice);
    setActiveTab('new-invoice');
  };

  const handleUpdateInvoice = (originalInvoice: Invoice, updatedInvoice: Invoice, shouldPrint: boolean) => {
    if (currentUser && !canUserCreateSalesInvoice(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ویرایش فاکتور فروش را ندارد.');
      return;
    }
    const today = getCurrentJalaliDate();
    let currentProducts = [...products];

    // If auto-deduct stock is enabled, adjust inventory stock based on quantity changes
    const skippedVariantProducts: string[] = [];
    if (settings.autoDeductStock !== false) {
      const newMovements: StockMovement[] = [];

      const applyItemStockDelta = (
        productId: string,
        variantId: string | undefined,
        variantName: string | undefined,
        qtySoldDelta: number,
        reasonPrefix: string
      ) => {
        if (!productId || qtySoldDelta === 0) return;
        const prodIndex = currentProducts.findIndex((p) => p.id === productId);
        if (prodIndex === -1) return;
        const prod = currentProducts[prodIndex];
        const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
        let updatedVariants = hasVariants ? [...(prod.variants || [])] : undefined;
        let matchedVariantId: string | undefined;
        let matchedVariantName = '';
        let appliedDelta = 0;

        if (hasVariants && updatedVariants) {
          const vIdx = resolveProductVariantIndex(updatedVariants, variantId, variantName);
          if (vIdx === -1) {
            if (!skippedVariantProducts.includes(prod.name)) {
              skippedVariantProducts.push(prod.name);
            }
            return;
          }
          const targetVar = updatedVariants[vIdx];
          const oldVarStock = Number(targetVar.stock) || 0;
          const rawVarStock = oldVarStock - qtySoldDelta;
          const newVarStock = settings.allowNegativeStock ? rawVarStock : Math.max(0, rawVarStock);
          appliedDelta = newVarStock - oldVarStock;
          matchedVariantId = targetVar.id;
          matchedVariantName = targetVar.name;
          updatedVariants[vIdx] = { ...targetVar, stock: newVarStock };
        }

        const oldProdStock = Number(prod.stock) || 0;
        const rawProdStock = oldProdStock - qtySoldDelta;
        const newStock =
          hasVariants && updatedVariants
            ? updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0)
            : settings.allowNegativeStock
            ? rawProdStock
            : Math.max(0, rawProdStock);

        if (!hasVariants) {
          appliedDelta = newStock - oldProdStock;
        }

        currentProducts[prodIndex] = {
          ...prod,
          variants: hasVariants ? updatedVariants : undefined,
          stock: newStock,
          updatedAt: today,
        };

        if (appliedDelta !== 0) {
          const variantLabel = matchedVariantName ? ` (${matchedVariantName})` : '';
          newMovements.push({
            id: `mov-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            productId: prod.id,
            productName: `${prod.name}${variantLabel}`,
            variantId: matchedVariantId,
            variantName: matchedVariantName || variantName || undefined,
            type: appliedDelta < 0 ? 'sale' : 'return',
            quantity: appliedDelta,
            remainingStock: newStock,
            invoiceId: updatedInvoice.id,
            invoiceNumber: updatedInvoice.invoiceNumber,
            date: today,
            note: `${reasonPrefix}${matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''}`,
          });
        }
      };

      if (!originalInvoice.isProforma && !updatedInvoice.isProforma) {
        // Both are regular invoices: compute stock differences per (productId, variantId)
        const keyMap = new Map<
          string,
          { productId: string; variantId?: string; variantName?: string; oldQty: number; newQty: number }
        >();

        originalInvoice.items.forEach((it) => {
          if (!it.productId || isServiceItem(it, currentProducts)) return;
          const key = `${it.productId}::${it.variantId || ''}`;
          const prev = keyMap.get(key) || {
            productId: it.productId,
            variantId: it.variantId,
            variantName: it.variantName,
            oldQty: 0,
            newQty: 0,
          };
          prev.oldQty += Number(it.quantity) || 0;
          keyMap.set(key, prev);
        });

        updatedInvoice.items.forEach((it) => {
          if (!it.productId || isServiceItem(it, currentProducts)) return;
          const key = `${it.productId}::${it.variantId || ''}`;
          const prev = keyMap.get(key) || {
            productId: it.productId,
            variantId: it.variantId,
            variantName: it.variantName,
            oldQty: 0,
            newQty: 0,
          };
          prev.newQty += Number(it.quantity) || 0;
          if (it.variantName) prev.variantName = it.variantName;
          keyMap.set(key, prev);
        });

        keyMap.forEach((entry) => {
          const diff = entry.newQty - entry.oldQty;
          if (diff !== 0) {
            const prod = currentProducts.find((p) => p.id === entry.productId);
            const unit = prod?.unit || 'عدد';
            applyItemStockDelta(
              entry.productId,
              entry.variantId,
              entry.variantName,
              diff,
              diff > 0
                ? `کسر بابت ویرایش فاکتور ${updatedInvoice.invoiceNumber} (افزایش ${diff} ${unit})`
                : `برگشت به انبار بابت ویرایش فاکتور ${updatedInvoice.invoiceNumber} (کاهش ${Math.abs(diff)} ${unit})`
            );
          }
        });
      } else if (originalInvoice.isProforma && !updatedInvoice.isProforma) {
        // Changed to official invoice during edit: deduct all physical items
        updatedInvoice.items.forEach((item) => {
          if (!item.productId || isServiceItem(item, currentProducts)) return;
          applyItemStockDelta(
            item.productId,
            item.variantId,
            item.variantName,
            Number(item.quantity) || 0,
            `کسر بابت تبدیل و ثبت فاکتور رسمی در ویرایش سند (${updatedInvoice.invoiceNumber})`
          );
        });
      } else if (!originalInvoice.isProforma && updatedInvoice.isProforma) {
        // Changed to proforma: restore all old physical items to stock
        originalInvoice.items.forEach((item) => {
          if (!item.productId || isServiceItem(item, currentProducts)) return;
          applyItemStockDelta(
            item.productId,
            item.variantId,
            item.variantName,
            -(Number(item.quantity) || 0),
            `برگشت به انبار بابت تبدیل فاکتور به پیش‌فاکتور در ویرایش`
          );
        });
      }

      let updatedMovements = [...movements];
      if (newMovements.length > 0) {
        setProducts(currentProducts);
        updatedMovements = [...newMovements, ...movements];
        setMovements(updatedMovements);
      }

      const updatedInvoices = invoices.map((inv: any) => (inv.id === updatedInvoice.id ? updatedInvoice : inv));
      setInvoices(updatedInvoices);

      StorageService.saveInvoiceTransaction({
        invoices: updatedInvoices,
        products: newMovements.length > 0 ? currentProducts : undefined,
        movements: newMovements.length > 0 ? updatedMovements : undefined,
      });
    } else {
      const updatedInvoices = invoices.map((inv: any) => (inv.id === updatedInvoice.id ? updatedInvoice : inv));
      setInvoices(updatedInvoices);
      StorageService.saveInvoiceTransaction({
        invoices: updatedInvoices,
      });
    }

    // حواله خروج به صورت اتمیک داخل saveInvoiceTransaction بروزرسانی و همگام‌سازی شده است
    const savedUpdatedInvoice = StorageService.getInvoices().find((inv) => inv.id === updatedInvoice.id) || updatedInvoice;

    setEditingInvoice(null);

    const editVariantWarn =
      skippedVariantProducts.length > 0
        ? ` (⚠️ تنوع نامشخص برای: ${skippedVariantProducts.join('، ')} — موجودی تغییر نکرد)`
        : '';
    showToast(`تغییرات ${updatedInvoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} شماره ${updatedInvoice.invoiceNumber} با موفقیت ثبت شد.${editVariantWarn}`);

    // ارسال خودکار گزارش یا فایل PDF فاکتور/پیش‌فاکتور ویرایش‌شده به تلگرام در صورت فعال بودن
    const liveSettings = StorageService.getSettings() || settings;
    const convertedFromProformaDuringEdit = Boolean(originalInvoice.isProforma && !savedUpdatedInvoice.isProforma);
    const shouldAutoSendEdited = savedUpdatedInvoice.isProforma
      ? Boolean(liveSettings.telegramBotEnabled && (liveSettings.telegramAutoSendProforma ?? (liveSettings.telegramAutoSendOnlyConfirmed === false)))
      : Boolean(
          liveSettings.telegramBotEnabled &&
            (liveSettings.telegramAutoSendInvoice ||
              (convertedFromProformaDuringEdit && liveSettings.telegramAutoSendOnProformaConvert !== false))
        );
    if (shouldAutoSendEdited) {
      autoSendInvoiceReportToTelegram(
        savedUpdatedInvoice,
        liveSettings,
        {
          onStart: () => showToast('در حال ارسال خودکار گزارش فاکتور به تلگرام...'),
          onSuccess: (msg) => showToast(msg || '✈️ گزارش فاکتور ویرایش‌شده با موفقیت به تلگرام ارسال شد.'),
          onError: (err) => showToast('⚠️ خطا در ارسال خودکار فاکتور به تلگرام: ' + err),
        },
        { forceProformaConvert: convertedFromProformaDuringEdit }
      );
    }

    if (convertedFromProformaDuringEdit && liveSettings.telegramBotEnabled) {
      const hasGoods = hasPhysicalGoods(savedUpdatedInvoice, currentProducts);
      const shouldSendExitIssue =
        liveSettings.telegramAutoSendExitSlipIssue ??
        (Boolean(liveSettings.telegramAutoSendExitSlip) && liveSettings.telegramAutoSendOnlyConfirmed === false);
      if (hasGoods && shouldSendExitIssue) {
        const assignedSlipLog = StorageService.getExitSlipLogs()[savedUpdatedInvoice.id] || savedUpdatedInvoice.exitSlip || null;
        autoSendExitSlipReportToTelegram(savedUpdatedInvoice, assignedSlipLog, false, liveSettings, currentUser || undefined, {
          onStart: () => showToast('در حال ارسال گزارش صدور حواله خروج به تلگرام...'),
          onSuccess: (msg) => showToast(msg || '✈️ گزارش صدور حواله خروج به تلگرام ارسال شد.'),
          onError: (err) => showToast('⚠️ خطا در ارسال حواله خروج به تلگرام: ' + err),
        });
      }
    }

    // Log user activity
    StorageService.logActivity({
      category: 'sales',
      actionType: savedUpdatedInvoice.isProforma ? 'edit_proforma' : 'edit_invoice',
      actionTitle: savedUpdatedInvoice.isProforma ? 'ویرایش پیش‌فاکتور' : 'ویرایش فاکتور فروش',
      details: `ویرایش ${savedUpdatedInvoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} شماره ${savedUpdatedInvoice.invoiceNumber} — مشتری: «${savedUpdatedInvoice.customerName}» | مبلغ قبلی: ${originalInvoice.finalTotal.toLocaleString('fa-IR')} ← جدید: ${savedUpdatedInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency}`,
      severity: 'warning',
      entityType: 'invoice',
      entityId: savedUpdatedInvoice.id,
      entityLabel: `#${savedUpdatedInvoice.invoiceNumber} (${savedUpdatedInvoice.customerName})`,
      metadata: {
        invoiceNumber: savedUpdatedInvoice.invoiceNumber,
        customerName: savedUpdatedInvoice.customerName,
        previousTotal: originalInvoice.finalTotal,
        newTotal: savedUpdatedInvoice.finalTotal,
        previousItemsCount: originalInvoice.items.length,
        newItemsCount: savedUpdatedInvoice.items.length,
        paymentStatus: savedUpdatedInvoice.paymentStatus,
      },
    });

    if (shouldPrint) {
      setViewingInvoice(savedUpdatedInvoice);
    }

    setActiveTab('invoices');
  };

  // 1.1 CONVERT PROFORMA TO OFFICIAL INVOICE (تبدیل پیش‌فاکتور به فاکتور قطعی و کسر از انبار)
  const handleConvertProforma = (proformaInvoice: Invoice, customInvoiceNumber?: string) => {
    if (currentUser && currentUser.role !== 'admin' && !currentUser.permissions.canCreateInvoice) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تبدیل پیش‌فاکتور به فاکتور فروش را ندارد.');
      return false;
    }
    const today = getCurrentJalaliDate();
    let convertedInvoice: Invoice;
    const finalNumber = customInvoiceNumber?.trim() || 
      (proformaInvoice.invoiceNumber.startsWith('PF-') 
        ? proformaInvoice.invoiceNumber.replace('PF-', 'INV-') 
        : StorageService.getNextInvoiceNumber(false));

    // Check stock warning if negative stock not allowed
    if (settings.autoDeductStock !== false && settings.allowNegativeStock === false) {
      const shortages: string[] = [];
      proformaInvoice.items.forEach((item) => {
        if (!item.productId || isServiceItem(item, products)) return;
        const prod = products.find((p: any) => p.id === item.productId);
        if (!prod) return;
        const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
        const vIdx = hasVariants && prod.variants
          ? resolveProductVariantIndex(prod.variants, item.variantId, item.variantName)
          : -1;
        const variant = vIdx !== -1 && prod.variants ? prod.variants[vIdx] : undefined;
        const currentStock = variant ? Number(variant.stock) || 0 : Number(prod.stock) || 0;
        if (currentStock < item.quantity) {
          shortages.push(`کالای "${item.productName}": موجودی فعلی ${currentStock} ${item.unit}، تعداد فاکتور ${item.quantity} ${item.unit}`);
        }
      });

      if (shortages.length > 0) {
        showToast(`خطای تبدیل: موجودی انبار کافی نیست و ثبت موجودی منفی در تنظیمات غیرفعال است.`);
        return false;
      }
    }

    // Deduct stock and record movements
    let currentProducts = [...products];
    const newMovements: StockMovement[] = [];
    const skippedVariantProducts: string[] = [];

    if (settings.autoDeductStock !== false) {
      proformaInvoice.items.forEach((item) => {
        if (!item.productId || isServiceItem(item, currentProducts)) return;
        const qty = Number(item.quantity) || 0;
        if (qty <= 0) return;
        const prodIndex = currentProducts.findIndex((p) => p.id === item.productId);
        if (prodIndex === -1) return;

        const prod = currentProducts[prodIndex];
        const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
        let updatedVariants = hasVariants ? [...(prod.variants || [])] : undefined;
        let matchedVariantId: string | undefined;
        let matchedVariantName = '';
        let appliedDelta = 0;

        if (hasVariants && updatedVariants) {
          const vIdx = resolveProductVariantIndex(updatedVariants, item.variantId, item.variantName);
          if (vIdx === -1) {
            if (!skippedVariantProducts.includes(prod.name)) {
              skippedVariantProducts.push(prod.name);
            }
            return;
          }
          const targetVar = updatedVariants[vIdx];
          const oldVarStock = Number(targetVar.stock) || 0;
          const rawVarStock = oldVarStock - qty;
          const newVarStock = settings.allowNegativeStock ? rawVarStock : Math.max(0, rawVarStock);
          appliedDelta = newVarStock - oldVarStock;
          matchedVariantId = targetVar.id;
          matchedVariantName = targetVar.name;
          updatedVariants[vIdx] = { ...targetVar, stock: newVarStock };
        }

        const oldStock = Number(prod.stock) || 0;
        const rawStock = oldStock - qty;
        const newStock =
          hasVariants && updatedVariants
            ? updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0)
            : settings.allowNegativeStock
            ? rawStock
            : Math.max(0, rawStock);

        if (!hasVariants) {
          appliedDelta = newStock - oldStock;
        }

        currentProducts[prodIndex] = {
          ...prod,
          variants: hasVariants ? updatedVariants : undefined,
          stock: newStock,
          updatedAt: today,
        };

        if (appliedDelta !== 0) {
          const variantLabel = matchedVariantName ? ` (${matchedVariantName})` : '';
          newMovements.push({
            id: `mov-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            productId: prod.id,
            productName: `${prod.name}${variantLabel}`,
            variantId: matchedVariantId,
            variantName: matchedVariantName || undefined,
            type: 'sale',
            quantity: appliedDelta,
            remainingStock: newStock,
            invoiceId: proformaInvoice.id,
            invoiceNumber: finalNumber,
            date: today,
            note: `کسر بابت تبدیل پیش‌فاکتور ${proformaInvoice.invoiceNumber} به فاکتور رسمی ${finalNumber}${matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''}`,
          });
        }
      });

      let updatedMovements = [...movements];
      if (newMovements.length > 0) {
        setProducts(currentProducts);
        updatedMovements = [...newMovements, ...movements];
        setMovements(updatedMovements);
      }

      // Update invoice record: change isProforma to false, new number, convertedAt, convertedFromProforma
      const activeConverter = currentUser || StorageService.getLoggedInUser() || StorageService.getCurrentUser();
      const converterFields = getCreatorFieldsFromUser(activeConverter);
      const hasOriginalCreator = Boolean(proformaInvoice.createdById || proformaInvoice.createdByName);
      const originalCreator = hasOriginalCreator
        ? resolveInvoiceCreatorInfo(proformaInvoice, users)
        : null;

      convertedInvoice = {
        ...proformaInvoice,
        isProforma: false,
        invoiceNumber: finalNumber,
        date: today,
        convertedAt: today,
        convertedFromProforma: proformaInvoice.invoiceNumber,
        createdById: hasOriginalCreator ? (originalCreator?.id || proformaInvoice.createdById) : converterFields.createdById,
        createdByName: hasOriginalCreator ? (originalCreator?.name || proformaInvoice.createdByName) : converterFields.createdByName,
        createdByRole: hasOriginalCreator ? (originalCreator?.role || proformaInvoice.createdByRole) : converterFields.createdByRole,
        createdByPhone: hasOriginalCreator ? (originalCreator?.phone || proformaInvoice.createdByPhone) : converterFields.createdByPhone,
        createdByUsername: hasOriginalCreator ? (originalCreator?.username || proformaInvoice.createdByUsername) : converterFields.createdByUsername,
        convertedById: converterFields.createdById,
        convertedByName: converterFields.createdByName,
        updatedAt: new Date().toISOString(),
        notes: proformaInvoice.notes ? proformaInvoice.notes.trim() : undefined,
      };

      const updatedInvoices = invoices.map((inv: any) => inv.id === proformaInvoice.id ? convertedInvoice : inv);
      setInvoices(updatedInvoices);

      StorageService.saveInvoiceTransaction({
        invoices: updatedInvoices,
        products: currentProducts,
        movements: newMovements.length > 0 ? updatedMovements : undefined,
      });

      // If modal was open viewing this invoice, update it
      if (viewingInvoice && viewingInvoice.id === proformaInvoice.id) {
        setViewingInvoice(convertedInvoice);
      }
    } else {
      const activeConverter = currentUser || StorageService.getLoggedInUser() || StorageService.getCurrentUser();
      const converterFields = getCreatorFieldsFromUser(activeConverter);
      const hasOriginalCreator = Boolean(proformaInvoice.createdById || proformaInvoice.createdByName);
      const originalCreator = hasOriginalCreator
        ? resolveInvoiceCreatorInfo(proformaInvoice, users)
        : null;

      convertedInvoice = {
        ...proformaInvoice,
        isProforma: false,
        invoiceNumber: finalNumber,
        date: today,
        convertedAt: today,
        convertedFromProforma: proformaInvoice.invoiceNumber,
        createdById: hasOriginalCreator ? (originalCreator?.id || proformaInvoice.createdById) : converterFields.createdById,
        createdByName: hasOriginalCreator ? (originalCreator?.name || proformaInvoice.createdByName) : converterFields.createdByName,
        createdByRole: hasOriginalCreator ? (originalCreator?.role || proformaInvoice.createdByRole) : converterFields.createdByRole,
        createdByPhone: hasOriginalCreator ? (originalCreator?.phone || proformaInvoice.createdByPhone) : converterFields.createdByPhone,
        createdByUsername: hasOriginalCreator ? (originalCreator?.username || proformaInvoice.createdByUsername) : converterFields.createdByUsername,
        convertedById: converterFields.createdById,
        convertedByName: converterFields.createdByName,
        updatedAt: new Date().toISOString(),
        notes: proformaInvoice.notes ? proformaInvoice.notes.trim() : undefined,
      };

      const updatedInvoices = invoices.map((inv: any) => inv.id === proformaInvoice.id ? convertedInvoice : inv);
      setInvoices(updatedInvoices);

      StorageService.saveInvoiceTransaction({
        invoices: updatedInvoices,
      });

      if (viewingInvoice && viewingInvoice.id === proformaInvoice.id) {
        setViewingInvoice(convertedInvoice);
      }
    }

    // Log user activity
    StorageService.logActivity({
      category: 'sales',
      actionType: 'convert_proforma',
      actionTitle: 'تبدیل پیش‌فاکتور به فاکتور قطعی',
      details: `تبدیل پیش‌فاکتور ${proformaInvoice.invoiceNumber} به فاکتور قطعی ${finalNumber} برای «${proformaInvoice.customerName}» به مبلغ ${proformaInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency}`,
      severity: 'warning',
      entityType: 'invoice',
      entityId: proformaInvoice.id,
      entityLabel: `${proformaInvoice.invoiceNumber} -> ${finalNumber}`,
      metadata: {
        fromProforma: proformaInvoice.invoiceNumber,
        toInvoiceNumber: finalNumber,
        customerName: proformaInvoice.customerName,
        finalTotal: proformaInvoice.finalTotal,
        itemsCount: proformaInvoice.items.length,
      },
    });

    // حواله خروج به صورت اتمیک داخل saveInvoiceTransaction صادر و همگام‌سازی شده است
    const savedConvertedInvoice = StorageService.getInvoices().find((inv) => inv.id === proformaInvoice.id) || convertedInvoice;
    const hasGoods = hasPhysicalGoods(savedConvertedInvoice, currentProducts);
    const assignedSlipLog = hasGoods ? (StorageService.getExitSlipLogs()[proformaInvoice.id] || savedConvertedInvoice.exitSlip || null) : null;

    const convertVariantWarn =
      skippedVariantProducts.length > 0
        ? ` (⚠️ تنوع نامشخص برای: ${skippedVariantProducts.join('، ')} — موجودی تغییر نکرد)`
        : '';

    showToast(
      (assignedSlipLog?.slipNumber
        ? `پیش‌فاکتور ${proformaInvoice.invoiceNumber} به فاکتور رسمی ${finalNumber} تبدیل و حواله خروج (${assignedSlipLog.slipNumber}) صادر شد.`
        : `پیش‌فاکتور ${proformaInvoice.invoiceNumber} با موفقیت به فاکتور رسمی ${finalNumber} تبدیل و اقلام از انبار کسر شد.`) + convertVariantWarn
    );

    // ارسال خودکار گزارش یا فایل PDF فاکتور رسمی تایید شده و حواله خروج به تلگرام پس از تبدیل
    const liveSettings = StorageService.getSettings() || settings;
    if (liveSettings.telegramBotEnabled) {
      if (liveSettings.telegramAutoSendInvoice || liveSettings.telegramAutoSendOnProformaConvert !== false) {
        const isBothMode = liveSettings.telegramSendMode === 'both';
        const isFileMode = liveSettings.telegramSendMode === 'pdf_with_caption' || (liveSettings.telegramSendMode as string) === 'file';
        const modeLabel = isBothMode ? 'فایل PDF و متن' : isFileMode ? 'فایل PDF' : 'گزارش متنی';

        autoSendInvoiceReportToTelegram(
          savedConvertedInvoice,
          liveSettings,
          {
            onStart: () => showToast(`در حال ارسال خودکار ${modeLabel} فاکتور تایید شده به تلگرام...`),
            onSuccess: (msg) => showToast(msg || `✈️ ${modeLabel} فاکتور تایید شده با موفقیت به تلگرام ارسال شد.`),
            onError: (err) => showToast('⚠️ خطا در ارسال خودکار فاکتور به تلگرام: ' + err),
          },
          { forceProformaConvert: true }
        );
      }
      const shouldSendExitIssue =
        liveSettings.telegramAutoSendExitSlipIssue ??
        (Boolean(liveSettings.telegramAutoSendExitSlip) && liveSettings.telegramAutoSendOnlyConfirmed === false);
      if (hasGoods && shouldSendExitIssue) {
        autoSendExitSlipReportToTelegram(savedConvertedInvoice, assignedSlipLog, false, liveSettings, currentUser || undefined, {
          onStart: () => showToast('در حال ارسال گزارش صدور حواله خروج به تلگرام...'),
          onSuccess: (msg) => showToast(msg || '✈️ گزارش صدور حواله خروج به تلگرام ارسال شد.'),
          onError: (err) => showToast('⚠️ خطا در ارسال حواله خروج به تلگرام: ' + err),
        });
      }
    }

    return true;
  };

  // 2. RETURN INVOICE TO INVENTORY (مرجوعی به انبار)
  const handleReturnInvoiceToStock = (invoice: Invoice) => {
    if (currentUser && (isReadOnlyUser(currentUser) || !canUserDeleteInvoice(currentUser))) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز مرجوعی یا ابطال فاکتور را ندارد.');
      return;
    }
    const today = getCurrentJalaliDate();
    let currentProducts = [...products];
    const returnMovements: StockMovement[] = [];
    const skippedVariantProducts: string[] = [];

    invoice.items.forEach((item) => {
      if (!item.productId || isServiceItem(item, currentProducts)) return;
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) return;
      const prodIndex = currentProducts.findIndex((p) => p.id === item.productId);
      if (prodIndex === -1) return;

      const prod = currentProducts[prodIndex];
      const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
      let updatedVariants = hasVariants ? [...(prod.variants || [])] : undefined;
      let matchedVariantId: string | undefined;
      let matchedVariantName = '';

      if (hasVariants && updatedVariants) {
        const vIdx = resolveProductVariantIndex(updatedVariants, item.variantId, item.variantName);
        if (vIdx === -1) {
          if (!skippedVariantProducts.includes(prod.name)) {
            skippedVariantProducts.push(prod.name);
          }
          return;
        }
        const targetVar = updatedVariants[vIdx];
        matchedVariantId = targetVar.id;
        matchedVariantName = targetVar.name;
        updatedVariants[vIdx] = { ...targetVar, stock: (Number(targetVar.stock) || 0) + qty };
      }

      const newStock =
        hasVariants && updatedVariants
          ? updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0)
          : (Number(prod.stock) || 0) + qty;

      currentProducts[prodIndex] = {
        ...prod,
        variants: hasVariants ? updatedVariants : undefined,
        stock: newStock,
        updatedAt: today,
      };

      const variantLabel = matchedVariantName ? ` (${matchedVariantName})` : '';
      returnMovements.push({
        id: `mov-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        productId: prod.id,
        productName: `${prod.name}${variantLabel}`,
        variantId: matchedVariantId,
        variantName: matchedVariantName || undefined,
        type: 'return',
        quantity: qty,
        remainingStock: newStock,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        date: today,
        note: `برگشت به انبار بابت مرجوعی فاکتور ${invoice.invoiceNumber}${matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''}`,
      });
    });

    // Mark invoice as deleted so background sync never resurrects it
    StorageService.markInvoiceDeleted(invoice.id);

    setProducts(currentProducts);
    const updatedMovements = [...returnMovements, ...movements];
    setMovements(updatedMovements);

    // Remove invoice
    const updatedInvoices = invoices.filter((i: any) => i.id !== invoice.id);
    setInvoices(updatedInvoices);

    StorageService.saveInvoiceTransaction({
      invoices: updatedInvoices,
      products: currentProducts,
      movements: updatedMovements,
    });

    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'return_stock',
      actionTitle: 'مرجوع اقلام فاکتور به انبار',
      details: `ابطال فاکتور شماره ${invoice.invoiceNumber} («${invoice.customerName}»، ${invoice.items.length} قلم، مبلغ ${invoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency}) و بازگرداندن اقلام به انبار`,
      severity: 'critical',
      entityType: 'invoice',
      entityId: invoice.id,
      entityLabel: `#${invoice.invoiceNumber} (${invoice.customerName})`,
      metadata: {
        invoiceNumber: invoice.invoiceNumber,
        customerName: invoice.customerName,
        itemsCount: invoice.items.length,
        finalTotal: invoice.finalTotal,
      },
    });

    const returnVariantWarn =
      skippedVariantProducts.length > 0
        ? ` (⚠️ تنوع نامشخص برای: ${skippedVariantProducts.join('، ')} — موجودی تغییر نکرد)`
        : '';
    showToast(`کالاهای فاکتور ${invoice.invoiceNumber} به انبار بازگردانده شدند.${returnVariantWarn}`);
  };

  // 3. DELETE INVOICE (بدون بازگردانی کالا)
  const handleDeleteInvoice = (invoiceId: string) => {
    if (currentUser && (isReadOnlyUser(currentUser) || !canUserDeleteInvoice(currentUser))) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف فاکتور را ندارد.');
      return;
    }
    const inv = invoices.find((i: any) => i.id === invoiceId);
    StorageService.markInvoiceDeleted(invoiceId);

    const updatedInvoices = invoices.filter((i: any) => i.id !== invoiceId);
    setInvoices(updatedInvoices);

    StorageService.logActivity({
      category: 'sales',
      actionType: 'delete_invoice',
      actionTitle: 'حذف فاکتور فروش',
      details: `حذف فاکتور شماره ${inv?.invoiceNumber || invoiceId} متعلق به «${inv?.customerName || '-'}» به مبلغ ${(inv?.finalTotal || 0).toLocaleString('fa-IR')} ${settings.currency}`,
      severity: 'critical',
      entityType: 'invoice',
      entityId: invoiceId,
      entityLabel: inv ? `#${inv.invoiceNumber} (${inv.customerName})` : invoiceId,
      metadata: {
        invoiceNumber: inv?.invoiceNumber || null,
        customerName: inv?.customerName || null,
        finalTotal: inv?.finalTotal ?? null,
      },
    });

    showToast('فاکتور مورد نظر حذف شد.');
  };

  // 4. UPDATE PAYMENT STATUS
  const handleUpdatePaymentStatus = (
    invoiceId: string,
    status: 'paid' | 'unpaid' | 'partial',
    paidAmount?: number,
    paymentDetails?: {
      paymentMethod?: PaymentMethod;
      chequeNumber?: string;
      chequeDueDate?: string;
      chequeName?: string;
      entryAmount?: number;
      isNewInstallment?: boolean;
      clearHistory?: boolean;
      notes?: string;
      trackingNumber?: string;
      replaceHistory?: Invoice['paymentHistory'];
    }
  ) => {
    if (currentUser && (isReadOnlyUser(currentUser) || !canUserSettleInvoice(currentUser))) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت دریافت و تسویه فاکتور را ندارد.');
      return;
    }
    const prevInv = invoices.find((i: any) => i.id === invoiceId);
    const nowIso = new Date().toISOString();
    const todayJalali = getCurrentJalaliDate();
    const actorName = currentUser?.fullName || currentUser?.username || 'مدیر سیستم';
    let lastRecordedDelta = 0;

    const updated = invoices.map((inv: any) => {
      if (inv.id === invoiceId) {
        const nextMethod: PaymentMethod =
          paymentDetails?.paymentMethod ??
          (status === 'unpaid' ? 'credit' : inv.paymentMethod);

        const isChequeMethod = nextMethod === 'cheque';
        const nextChequeNumber = isChequeMethod
          ? (paymentDetails?.chequeNumber !== undefined ? paymentDetails.chequeNumber.trim() || undefined : inv.chequeNumber)
          : (paymentDetails?.paymentMethod ? undefined : inv.chequeNumber);
        const nextChequeDueDate = isChequeMethod
          ? (paymentDetails?.chequeDueDate !== undefined ? paymentDetails.chequeDueDate.trim() || undefined : inv.chequeDueDate)
          : (paymentDetails?.paymentMethod ? undefined : inv.chequeDueDate);
        const nextChequeName = isChequeMethod
          ? (paymentDetails?.chequeName !== undefined ? paymentDetails.chequeName.trim() || undefined : inv.chequeName)
          : (paymentDetails?.paymentMethod ? undefined : inv.chequeName);

        const dueDateChanged = isChequeMethod && nextChequeDueDate !== inv.chequeDueDate;

        const prevPaidAmount = Math.max(0, Number(inv.paidAmount) || 0);
        const existingHistory = Array.isArray(inv.paymentHistory) ? [...inv.paymentHistory] : [];
        const existingHistorySum = existingHistory.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0);

        const buildSeededHistory = () => {
          const seeded = [...existingHistory];
          const baselineGap = Math.max(0, prevPaidAmount - existingHistorySum);
          if (baselineGap > 0.01) {
            seeded.unshift({
              id: `legacy-${inv.id}`,
              amount: baselineGap,
              date: inv.paidDate || inv.date,
              paymentMethod: inv.paymentMethod,
              chequeNumber: inv.chequeNumber,
              chequeDueDate: inv.chequeDueDate,
              chequeName: inv.chequeName,
              trackingNumber: inv.chequeNumber,
              notes: inv.transferDescription,
              recordedBy: inv.createdByName,
              createdAt: inv.createdAt || nowIso,
            });
          }
          return seeded;
        };

        let nextPaidAmount =
          status === 'paid' ? inv.finalTotal : paidAmount !== undefined ? paidAmount : inv.paidAmount;
        let nextHistory = inv.paymentHistory;

        if (paymentDetails?.clearHistory || status === 'unpaid' || nextPaidAmount <= 0) {
          nextPaidAmount = 0;
          nextHistory = [];
          lastRecordedDelta = 0;
        } else if (Array.isArray(paymentDetails?.replaceHistory)) {
          nextHistory = paymentDetails.replaceHistory;
          const sumFromHistory = nextHistory.reduce((s: any, r: any) => s + Math.max(0, Number(r.amount) || 0), 0);
          nextPaidAmount = Math.min(inv.finalTotal, sumFromHistory);
          lastRecordedDelta = Math.max(0, nextPaidAmount - prevPaidAmount);
        } else if (paymentDetails?.isNewInstallment) {
          const delta = Math.max(
            0,
            Math.min(
              inv.finalTotal - prevPaidAmount,
              Number(paymentDetails.entryAmount ?? (nextPaidAmount - prevPaidAmount)) || 0
            )
          );
          const seeded = buildSeededHistory();
          if (delta > 0) {
            seeded.push({
              id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              amount: delta,
              date: todayJalali,
              paymentMethod: nextMethod,
              chequeNumber: isChequeMethod ? nextChequeNumber : undefined,
              chequeDueDate: isChequeMethod ? nextChequeDueDate : undefined,
              chequeName: isChequeMethod ? nextChequeName : undefined,
              trackingNumber: paymentDetails.trackingNumber || (isChequeMethod ? nextChequeNumber : undefined),
              notes: paymentDetails.notes,
              recordedBy: actorName,
              createdAt: nowIso,
            });
          }
          nextHistory = seeded;
          nextPaidAmount = Math.min(inv.finalTotal, prevPaidAmount + delta);
          lastRecordedDelta = delta;
        } else if (nextPaidAmount > prevPaidAmount + 0.01) {
          const delta = nextPaidAmount - prevPaidAmount;
          const seeded = buildSeededHistory();
          seeded.push({
            id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            amount: delta,
            date: todayJalali,
            paymentMethod: nextMethod,
            chequeNumber: isChequeMethod ? nextChequeNumber : undefined,
            chequeDueDate: isChequeMethod ? nextChequeDueDate : undefined,
            chequeName: isChequeMethod ? nextChequeName : undefined,
            trackingNumber: paymentDetails?.trackingNumber || (isChequeMethod ? nextChequeNumber : undefined),
            notes: paymentDetails?.notes,
            recordedBy: actorName,
            createdAt: nowIso,
          });
          nextHistory = seeded;
          lastRecordedDelta = delta;
        }

        const resolvedStatus: 'paid' | 'unpaid' | 'partial' =
          nextPaidAmount >= inv.finalTotal
            ? 'paid'
            : nextPaidAmount > 0
            ? 'partial'
            : 'unpaid';

        const nextPaidDate =
          nextPaidAmount > prevPaidAmount
            ? todayJalali
            : nextPaidAmount === 0
            ? undefined
            : inv.paidDate;

        return {
          ...inv,
          paymentStatus: resolvedStatus,
          paymentMethod: nextMethod,
          paidAmount: nextPaidAmount,
          paidDate: nextPaidDate,
          paymentHistory: nextHistory,
          chequeNumber: nextChequeNumber,
          chequeDueDate: nextChequeDueDate,
          chequeName: nextChequeName,
          updatedAt: nowIso,
          ...(dueDateChanged
            ? { chequeReminderSentAt: undefined, chequeReminderSentForDate: undefined }
            : {}),
        };
      }
      return inv;
    });
    setInvoices(updated);
    StorageService.saveInvoices(updated);

    const updatedInv = updated.find((i: any) => i.id === invoiceId);
    const inv = updatedInv || prevInv;
    const nextPaid = updatedInv?.paidAmount ?? (status === 'paid' ? (inv?.finalTotal || 0) : (paidAmount !== undefined ? paidAmount : (inv?.paidAmount || 0)));
    const resolvedStatusForLog = updatedInv?.paymentStatus ?? status;
    const statusLabels: Record<string, string> = { paid: 'تسویه کامل', partial: 'پرداخت قسطی/بیعانه', unpaid: 'نسیه/پرداخت‌نشده' };
    const isChequeUpdate = inv?.paymentMethod === 'cheque';
    const chequeInfoText = isChequeUpdate
      ? ` [دریافت چک${inv?.chequeNumber ? ` ش: ${inv.chequeNumber}` : ''}${inv?.chequeDueDate ? ` - سررسید: ${inv.chequeDueDate}` : ''}${inv?.chequeName ? ` - ${inv.chequeName}` : ''}]`
      : '';

    StorageService.logActivity({
      category: 'sales',
      actionType: isChequeUpdate ? 'update_payment_cheque' : 'update_payment',
      actionTitle: isChequeUpdate ? 'ثبت دریافت چک و تسویه فاکتور' : 'تغییر وضعیت تسویه فاکتور',
      details: `تغییر وضعیت پرداخت فاکتور ${inv?.invoiceNumber || invoiceId} («${inv?.customerName || '-'}») به «${statusLabels[resolvedStatusForLog] || resolvedStatusForLog}»${chequeInfoText}${lastRecordedDelta > 0 ? ` — دریافت جدید: ${lastRecordedDelta.toLocaleString('fa-IR')} ${settings.currency}` : ''} — مجموع پرداختی: ${nextPaid.toLocaleString('fa-IR')} ${settings.currency}`,
      severity: 'warning',
      entityType: 'invoice',
      entityId: invoiceId,
      entityLabel: inv ? `#${inv.invoiceNumber} (${inv.customerName})` : invoiceId,
      metadata: {
        invoiceNumber: inv?.invoiceNumber || null,
        previousStatus: prevInv?.paymentStatus || null,
        newStatus: resolvedStatusForLog,
        paymentMethod: inv?.paymentMethod || null,
        chequeNumber: inv?.chequeNumber || null,
        chequeDueDate: inv?.chequeDueDate || null,
        chequeName: inv?.chequeName || null,
        previousPaidAmount: prevInv?.paidAmount ?? null,
        entryAmount: lastRecordedDelta || null,
        newPaidAmount: nextPaid,
        finalTotal: inv?.finalTotal ?? null,
      },
    });

    showToast(
      isChequeUpdate
        ? 'دریافت چک جدید با موفقیت ثبت و در صورتحساب مشتری درج شد.'
        : resolvedStatusForLog === 'unpaid'
        ? 'وضعیت فاکتور به نسیه بازگردانده شد.'
        : 'دریافت جدید با موفقیت ثبت و در صورتحساب مشتری درج شد.'
    );

    // ارسال خودکار رسید دریافت مبلغ از مشتری به تلگرام
    const liveSettings = StorageService.getSettings() || settings;
    if (liveSettings.telegramBotEnabled && liveSettings.telegramAutoSendCustomerPayment !== false && inv && (resolvedStatusForLog === 'paid' || resolvedStatusForLog === 'partial')) {
      const paymentVal = lastRecordedDelta > 0 ? lastRecordedDelta : (resolvedStatusForLog === 'paid' ? inv.finalTotal : nextPaid);
      if (paymentVal > 0) {
        const cust = customers.find((c: any) => c.id === inv.customerId);
        let balanceAfter: number | undefined = undefined;
        if (cust) {
          const ledger = StorageService.buildCustomerLedger(cust, updated, customerTransactions);
          balanceAfter = ledger.netBalance;
        }
        const extraChequeNotes = isChequeUpdate
          ? [
              inv.chequeNumber ? `شماره چک: ${inv.chequeNumber}` : '',
              inv.chequeDueDate ? `سررسید چک: ${inv.chequeDueDate}` : '',
              inv.chequeName ? `صاحب حساب/بانک: ${inv.chequeName}` : '',
            ]
              .filter(Boolean)
              .join(' | ')
          : '';
        autoSendCustomerPaymentReportToTelegram(
          {
            id: `ctxn-${Date.now()}`,
            customerId: inv.customerId,
            customerName: inv.customerName,
            type: 'deposit',
            amount: paymentVal,
            date: todayJalali,
            title: isChequeUpdate
              ? `دریافت چک بابت فاکتور فروش شماره ${inv.invoiceNumber}`
              : `تسویه/دریافت وجه فاکتور فروش شماره ${inv.invoiceNumber}`,
            paymentMethod: (inv.paymentMethod as any) || 'transfer',
            trackingNumber: inv.chequeNumber || undefined,
            chequeDueDate: inv.chequeDueDate || undefined,
            invoiceNumber: inv.invoiceNumber,
            notes: [extraChequeNotes, paymentDetails?.notes, inv.notes].filter(Boolean).join('\n') || undefined,
            recordedBy: actorName,
            createdAt: todayJalali,
          },
          cust,
          liveSettings,
          balanceAfter,
          {
            onSuccess: (msg) => showToast(msg || '✈️ رسید دریافت وجه فاکتور به تلگرام ارسال گردید.'),
            onError: (err) => showToast('⚠️ خطا در ارسال رسید دریافت وجه به تلگرام: ' + err),
          }
        ).catch((err) => console.warn('[Telegram Auto-Send] Invoice payment receipt error:', err));
      }
    }
  };

  // 4.1 BATCH UPDATE PAYMENT STATUS (Lump-sum payment across multiple customer invoices)
  const handleBatchUpdatePaymentStatus = (
    updates: { invoiceId: string; status: 'paid' | 'unpaid' | 'partial'; paidAmount: number }[],
    details?: string
  ) => {
    if (currentUser && (isReadOnlyUser(currentUser) || !canUserSettleInvoice(currentUser))) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تسویه تجمیعی فاکتورها را ندارد.');
      return;
    }
    const updateMap = new Map(updates.map((u) => [u.invoiceId, u]));
    const prevInvMap = new Map<string, Invoice>(invoices.map((inv: Invoice) => [inv.id, inv]));
    const totalPaidInBatch = updates.reduce((sum, u) => {
      const prevPaid = Math.max(0, Number(prevInvMap.get(u.invoiceId)?.paidAmount) || 0);
      return sum + Math.max(0, (Number(u.paidAmount) || 0) - prevPaid);
    }, 0);
    const batchPayDate = getCurrentJalaliDate();
    const batchNowIso = new Date().toISOString();
    const batchActor = currentUser?.fullName || currentUser?.username || 'مدیر سیستم';
    const updated = invoices.map((inv: any) => {
      const up = updateMap.get(inv.id);
      if (up) {
        const prevPaid = Math.max(0, Number(inv.paidAmount) || 0);
        const delta = Math.max(0, (Number(up.paidAmount) || 0) - prevPaid);
        let nextHistory = inv.paymentHistory;
        if (up.paidAmount <= 0) {
          nextHistory = [];
        } else if (delta > 0.01) {
          const existing = Array.isArray(inv.paymentHistory) ? [...inv.paymentHistory] : [];
          const existingSum = existing.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0);
          const gap = Math.max(0, prevPaid - existingSum);
          if (gap > 0.01) {
            existing.unshift({
              id: `legacy-${inv.id}`,
              amount: gap,
              date: inv.paidDate || inv.date,
              paymentMethod: inv.paymentMethod,
              notes: inv.transferDescription,
              recordedBy: inv.createdByName,
              createdAt: inv.createdAt || batchNowIso,
            });
          }
          existing.push({
            id: `pay-batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            amount: delta,
            date: batchPayDate,
            paymentMethod: inv.paymentMethod && inv.paymentMethod !== 'credit' ? inv.paymentMethod : 'transfer',
            notes: details || 'تسویه تجمیعی فاکتورها',
            recordedBy: batchActor,
            createdAt: batchNowIso,
          });
          nextHistory = existing;
        }
        return {
          ...inv,
          paymentStatus: up.status,
          paidAmount: up.paidAmount,
          paidDate: up.paidAmount > prevPaid ? batchPayDate : up.paidAmount === 0 ? undefined : inv.paidDate,
          paymentHistory: nextHistory,
          updatedAt: batchNowIso,
        };
      }
      return inv;
    });

    setInvoices(updated);
    StorageService.saveInvoices(updated);

    StorageService.logActivity({
      category: 'sales',
      actionType: 'batch_update_payment',
      actionTitle: 'ثبت واریزی و تسویه تجمیعی فاکتورها',
      details: details || `تسویه تجمیعی ${updates.length} فاکتور`,
      severity: 'warning',
      entityType: 'invoice',
      metadata: {
        updatedInvoicesCount: updates.length,
        totalPaidAmount: totalPaidInBatch,
        totalCumulativePaidAmount: updates.reduce((s, u) => s + (u.paidAmount || 0), 0),
      },
    });

    showToast(`${updates.length} فاکتور با موفقیت تسویه و در حساب مشتری ثبت گردید.`);

    // ارسال خودکار رسید تسویه تجمیعی فاکتورهای مشتری به تلگرام
    const liveSettings = StorageService.getSettings() || settings;
    if (liveSettings.telegramBotEnabled && liveSettings.telegramAutoSendCustomerPayment !== false && updates.length > 0) {
      const sampleInv = invoices.find((i: any) => i.id === updates[0].invoiceId);
      if (sampleInv) {
        const cust = customers.find((c: any) => c.id === sampleInv.customerId);
        let balanceAfter: number | undefined = undefined;
        if (cust) {
          const ledger = StorageService.buildCustomerLedger(cust, updated, customerTransactions);
          balanceAfter = ledger.netBalance;
        }
        autoSendCustomerPaymentReportToTelegram(
          {
            id: `ctxn-${Date.now()}`,
            customerId: sampleInv.customerId,
            customerName: sampleInv.customerName,
            type: 'deposit',
            amount: totalPaidInBatch,
            date: getCurrentJalaliDate(),
            title: `تسویه تجمیعی ${updates.length} فاکتور فروش`,
            notes: details,
            recordedBy: currentUser?.fullName || currentUser?.username || 'مدیر سیستم',
            createdAt: getCurrentJalaliDate(),
          },
          cust,
          liveSettings,
          balanceAfter,
          {
            onSuccess: (msg) => showToast(msg || '✈️ رسید تسویه تجمیعی به تلگرام ارسال شد.'),
            onError: (err) => showToast('⚠️ خطا در ارسال رسید تسویه تجمیعی به تلگرام: ' + err),
          }
        ).catch((err) => console.warn('[Telegram Auto-Send] Batch payment receipt error:', err));
      }
    }
  };


  return {
    handleSaveInvoice,
    handleStartEditInvoice,
    handleUpdateInvoice,
    handleConvertProforma,
    handleReturnInvoiceToStock,
    handleDeleteInvoice,
    handleUpdatePaymentStatus,
    handleBatchUpdatePaymentStatus,
  };
}
