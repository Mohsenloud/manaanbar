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

export function createPurchaseAndInboundHandlers(ctx: any) {
  const {
    canCurrentUserOperateWarehouse,
    currentUser,
    inboundReceipts,
    loadData,
    movements,
    products,
    purchaseDraftFromReceipt,
    purchaseInvoices,
    setPurchaseDraftFromReceipt,
    settings,
    showToast,
  } = ctx;

  // 7.5 PURCHASE INVOICES & WAREHOUSE INBOUND RECEIPTS
  const handleSavePurchaseInvoice = (
    newPurchaseInvoice: PurchaseInvoice,
    newInboundReceipt: InboundReceipt | null,
    newProductsCreated: Product[],
    updatedProducts: Product[] = []
  ) => {
    const existingPurchase = purchaseInvoices.find((p: any) => p.id === newPurchaseInvoice.id);
    const isEdit = Boolean(existingPurchase);

    // بررسی سطح دسترسی: ثبت فاکتور خرید جدید نیازمند canCreatePurchaseInvoice است.
    // اگر صرفاً تغییر وضعیت تسویه فاکتور موجود باشد، دسترسی canSettleInvoices نیز مجاز است.
    if (currentUser && currentUser.role !== 'admin') {
      if (isReadOnlyUser(currentUser) || isWarehouseUser(currentUser)) {
        showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت یا ویرایش فاکتور خرید کالا و خدمات را ندارد.');
        return;
      }
      const canCreatePurchase = Boolean(currentUser.permissions.canCreatePurchaseInvoice);
      const canSettle = Boolean(
        currentUser.permissions.canSettleInvoices ??
          (currentUser.permissions.canCreateInvoice || currentUser.permissions.canViewReports)
      );

      const isOnlySettlementUpdate =
        isEdit &&
        existingPurchase &&
        existingPurchase.finalTotal === newPurchaseInvoice.finalTotal &&
        existingPurchase.items.length === newPurchaseInvoice.items.length &&
        newProductsCreated.length === 0 &&
        updatedProducts.length === 0;

      if (!canCreatePurchase && !(isOnlySettlementUpdate && canSettle)) {
        showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت یا ویرایش فاکتور خرید کالا و خدمات را ندارد.');
        return;
      }
    }

    const draftState = {
      products: StorageService.getProducts(),
      categories: StorageService.getCategories(),
      movements: StorageService.getMovements(),
      revivedCategoryNames: [] as string[],
    };
    let productsModified = false;
    let stockModified = false;

    if (newProductsCreated && newProductsCreated.length > 0) {
      newProductsCreated.forEach((p) => {
        StorageService.prepareProductUpsert(draftState, p, 'ثبت اولیه قیمت خرید کالا');
        productsModified = true;
      });
    }

    if (updatedProducts && updatedProducts.length > 0) {
      updatedProducts.forEach((up) => {
        const existingProd = draftState.products.find((p) => p.id === up.id);
        if (!existingProd) return;
        const nextName = String(up.name || '').trim() || existingProd.name;
        const nextCategory = normalizeCategoryName(up.category) || existingProd.category || 'عمومی';
        if (nextName !== existingProd.name || categoryKey(nextCategory) !== categoryKey(existingProd.category || 'عمومی')) {
          StorageService.prepareProductUpsert(draftState, {
            ...existingProd,
            name: nextName,
            category: nextCategory,
            updatedAt: getCurrentJalaliDate(),
          });
          productsModified = true;
        }
      });
    }

    // Update buyPrice / purchasePrice of existing physical products (and variant buyPrice) if a new positive buyPrice was entered
    try {
      newPurchaseInvoice.items.forEach((item) => {
        if (item.isService || item.itemType === 'service' || !item.productId || (item.buyPrice || 0) <= 0) return;
        const existingProd = draftState.products.find((p) => p.id === item.productId);
        if (!existingProd) return;

        if (item.variantId && existingProd.hasVariants && Array.isArray(existingProd.variants)) {
          const targetVar = existingProd.variants.find((v) => v.id === item.variantId);
          if (targetVar && targetVar.buyPrice !== item.buyPrice) {
            StorageService.prepareProductUpsert(draftState, {
              ...existingProd,
              variants: existingProd.variants.map((v) =>
                v.id === item.variantId ? { ...v, buyPrice: item.buyPrice } : v
              ),
              updatedAt: getCurrentJalaliDate(),
            });
            productsModified = true;
          }
        } else if (existingProd.buyPrice !== item.buyPrice) {
          StorageService.prepareProductUpsert(draftState, {
            ...existingProd,
            buyPrice: item.buyPrice,
            purchasePrice: item.buyPrice,
            updatedAt: getCurrentJalaliDate(),
          });
          productsModified = true;
        }
      });
    } catch (e) {
      console.warn('Could not sync product buyPrice from purchase invoice:', e);
    }

    const activeUser = currentUser || StorageService.getLoggedInUser();
    const activeUserName = activeUser ? (activeUser.fullName || activeUser.name || activeUser.username) : 'مدیر سیستم';
    const activeUserRole = activeUser ? (activeUser.roleTitle || activeUser.role) : 'مدیر کل سیستم';

    const enrichedPurchaseInvoice: PurchaseInvoice = {
      ...newPurchaseInvoice,
      createdById: isEdit
        ? existingPurchase?.createdById || newPurchaseInvoice.createdById || activeUser?.id
        : newPurchaseInvoice.createdById || activeUser?.id,
      createdByName: isEdit
        ? existingPurchase?.createdByName || newPurchaseInvoice.createdByName || activeUserName
        : newPurchaseInvoice.createdByName || activeUserName,
      createdByRole: isEdit
        ? existingPurchase?.createdByRole || newPurchaseInvoice.createdByRole || activeUserRole
        : newPurchaseInvoice.createdByRole || activeUserRole,
      updatedById: isEdit ? activeUser?.id : newPurchaseInvoice.updatedById,
      updatedByName: isEdit ? activeUserName : newPurchaseInvoice.updatedByName,
    };

    const currentReceipts = StorageService.getInboundReceipts();
    const existingInboundReceipt = newInboundReceipt
      ? currentReceipts.find((r) => r.id === newInboundReceipt.id)
      : isEdit && existingPurchase?.inboundReceiptId
      ? currentReceipts.find((r) => r.id === existingPurchase.inboundReceiptId)
      : undefined;

    const enrichedInboundReceipt: InboundReceipt | undefined = newInboundReceipt
      ? {
          ...newInboundReceipt,
          createdById: isEdit
            ? existingInboundReceipt?.createdById || newInboundReceipt.createdById || activeUser?.id
            : newInboundReceipt.createdById || activeUser?.id,
          createdByName: isEdit
            ? existingInboundReceipt?.createdByName || newInboundReceipt.createdByName || activeUserName
            : newInboundReceipt.createdByName || activeUserName,
          createdByRole: isEdit
            ? existingInboundReceipt?.createdByRole || newInboundReceipt.createdByRole || activeUserRole
            : newInboundReceipt.createdByRole || activeUserRole,
        }
      : undefined;

    if (
      isEdit &&
      existingInboundReceipt &&
      existingInboundReceipt.status !== 'pending_verification' &&
      existingInboundReceipt.status !== 'rejected' &&
      Array.isArray(existingInboundReceipt.items)
    ) {
      const keptIds = new Set(
        (enrichedInboundReceipt?.items || []).map((ri) => ri.id).filter(Boolean)
      );
      existingInboundReceipt.items.forEach((oldItem) => {
        if (enrichedInboundReceipt && keptIds.has(oldItem.id)) return;
        const revertQty = Math.max(0, Number(oldItem.receivedQuantity) || 0);
        if (oldItem.productId && revertQty > 0) {
          const adjusted = StorageService.prepareStockAdjustment(
            draftState,
            oldItem.productId,
            'adjustment',
            -revertQty,
            `برگشت موجودی قلم حذف‌شده در ویرایش فاکتور خرید ${enrichedPurchaseInvoice.invoiceNumber}${oldItem.variantName ? ` [تنوع: ${oldItem.variantName}]` : ''} (حواله ورود ${existingInboundReceipt.receiptNumber})`,
            enrichedPurchaseInvoice.invoiceNumber,
            oldItem.variantId,
            oldItem.variantName
          );
          if (adjusted) stockModified = true;
        }
      });
    }

    const nextPurchases = StorageService.getPurchaseInvoices();
    const pIdx = nextPurchases.findIndex((i) => i.id === enrichedPurchaseInvoice.id);
    if (pIdx >= 0) {
      nextPurchases[pIdx] = enrichedPurchaseInvoice;
    } else {
      nextPurchases.unshift(enrichedPurchaseInvoice);
    }

    let nextReceipts: InboundReceipt[] | undefined;
    let deletedReceiptIds: string[] | undefined;
    if (isEdit && existingPurchase?.inboundReceiptId && !newInboundReceipt) {
      deletedReceiptIds = [existingPurchase.inboundReceiptId];
      nextReceipts = currentReceipts.filter((r) => r.id !== existingPurchase.inboundReceiptId);
    } else if (enrichedInboundReceipt) {
      nextReceipts = [...currentReceipts];
      const rIdx = nextReceipts.findIndex((r) => r.id === enrichedInboundReceipt.id);
      if (rIdx >= 0) {
        nextReceipts[rIdx] = enrichedInboundReceipt;
      } else {
        nextReceipts.unshift(enrichedInboundReceipt);
      }
    }

    StorageService.saveInboundTransaction({
      ...(draftState.revivedCategoryNames.length > 0
        ? {
            categories: draftState.categories,
            revivedCategoryNames: draftState.revivedCategoryNames,
          }
        : {}),
      ...(productsModified || stockModified ? { products: draftState.products } : {}),
      ...(stockModified ? { movements: draftState.movements } : {}),
      ...(nextReceipts ? { inboundReceipts: nextReceipts } : {}),
      ...(deletedReceiptIds ? { deletedInboundReceiptIds: deletedReceiptIds } : {}),
      purchaseInvoices: nextPurchases,
    });
    loadData(true);

    const isServiceOnly = Boolean(newPurchaseInvoice.isServiceOnly || !newInboundReceipt);

    StorageService.logActivity({
      category: 'purchase',
      actionType: isEdit ? 'edit_purchase_invoice' : 'create_purchase_invoice',
      actionTitle: isEdit
        ? 'ویرایش فاکتور خرید'
        : isServiceOnly
        ? 'ثبت فاکتور خرید خدمات و هزینه'
        : 'ثبت فاکتور خرید و صدور حواله ورود',
      details: isEdit
        ? `ویرایش فاکتور خرید ${newPurchaseInvoice.invoiceNumber} از «${newPurchaseInvoice.supplierName}» به مبلغ ${newPurchaseInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency}`
        : isServiceOnly
        ? `ثبت فاکتور خرید خدمات ${newPurchaseInvoice.invoiceNumber} از «${newPurchaseInvoice.supplierName}» به مبلغ ${newPurchaseInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency}`
        : `ثبت فاکتور خرید ${newPurchaseInvoice.invoiceNumber} از «${newPurchaseInvoice.supplierName}» به مبلغ ${newPurchaseInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency} و صدور حواله ورود ${newInboundReceipt?.receiptNumber || ''}`,
      severity: isEdit ? 'warning' : 'info',
      entityType: 'purchase',
      entityId: newPurchaseInvoice.id,
      entityLabel: `#${newPurchaseInvoice.invoiceNumber} (${newPurchaseInvoice.supplierName})`,
      metadata: {
        invoiceNumber: newPurchaseInvoice.invoiceNumber,
        supplierName: newPurchaseInvoice.supplierName,
        itemsCount: newPurchaseInvoice.items.length,
        finalTotal: newPurchaseInvoice.finalTotal,
        paidAmount: newPurchaseInvoice.paidAmount,
        isServiceOnly,
        inboundReceiptNumber: newInboundReceipt?.receiptNumber || null,
      },
    });

    showToast(
      isEdit
        ? `تغییرات فاکتور خرید شماره ${newPurchaseInvoice.invoiceNumber} با موفقیت ذخیره شد.`
        : isServiceOnly
        ? `فاکتور خرید خدمات شماره ${newPurchaseInvoice.invoiceNumber} و وضعیت پرداخت هزینه با موفقیت ثبت گردید.`
        : existingInboundReceipt
        ? `فاکتور خرید شماره ${newPurchaseInvoice.invoiceNumber} ثبت و به حواله ورود ${newInboundReceipt?.receiptNumber || ''} متصل شد.`
        : `فاکتور خرید شماره ${newPurchaseInvoice.invoiceNumber} ثبت شد و حواله ورود ${newInboundReceipt?.receiptNumber || ''} به انبار ارسال گردید.`
    );

    // ارسال خودکار گزارش فاکتور خرید و حواله ورود کالا به تلگرام
    const liveSettings = StorageService.getSettings() || settings;
    const actorCanViewBuyPrices = !activeUser || canUserViewBuyPrices(activeUser);
    if (liveSettings.telegramBotEnabled) {
      if (!isEdit) {
        if (liveSettings.telegramAutoSendPurchaseInvoice && actorCanViewBuyPrices) {
          autoSendPurchaseInvoiceReportToTelegram(enrichedPurchaseInvoice, liveSettings, {
            onStart: () => showToast('در حال ارسال گزارش فاکتور خرید به تلگرام...'),
            onSuccess: (msg) => showToast(msg || '✈️ گزارش فاکتور خرید به تلگرام ارسال گردید.'),
            onError: (err) => showToast('⚠️ خطا در ارسال فاکتور خرید به تلگرام: ' + err),
          });
        }
        const shouldSendInboundIssue =
          liveSettings.telegramAutoSendInboundReceiptIssue ??
          Boolean(liveSettings.telegramAutoSendInboundReceipt);
        if (enrichedInboundReceipt && !existingInboundReceipt && shouldSendInboundIssue) {
          autoSendInboundReceiptReportToTelegram(enrichedInboundReceipt, false, liveSettings, {
            onStart: () => showToast('در حال ارسال خودکار گزارش حواله ورود به تلگرام...'),
            onSuccess: (msg) => showToast(msg || '✈️ گزارش حواله ورود به تلگرام ارسال گردید.'),
            onError: (err) => showToast('⚠️ خطا در ارسال گزارش حواله ورود به تلگرام: ' + err),
          });
        }
        if (actorCanViewBuyPrices && enrichedPurchaseInvoice.paidAmount > 0 && liveSettings.telegramAutoSendSupplierPayment !== false) {
          autoSendSupplierPaymentReportToTelegram(
            {
              supplierName: enrichedPurchaseInvoice.supplierName,
              supplierPhone: enrichedPurchaseInvoice.supplierPhone,
              amount: enrichedPurchaseInvoice.paidAmount,
              paymentMethod: enrichedPurchaseInvoice.paymentMethod,
              trackingNumber: enrichedPurchaseInvoice.transferDescription,
              bankName: undefined,
              chequeDueDate: enrichedPurchaseInvoice.chequeDueDate,
              invoiceNumber: enrichedPurchaseInvoice.invoiceNumber,
              date: enrichedPurchaseInvoice.date,
              title: `پرداخت وجه فاکتور خرید ${enrichedPurchaseInvoice.invoiceNumber}`,
              notes: enrichedPurchaseInvoice.notes,
              recordedBy: activeUserName,
            },
            liveSettings,
            {
              onSuccess: (msg) => showToast(msg || '✈️ رسید پرداخت به تامین‌کننده به تلگرام ارسال گردید.'),
              onError: (err) => showToast('⚠️ خطا در ارسال رسید پرداخت به تلگرام: ' + err),
            }
          ).catch((err) => console.warn('[Telegram Auto-Send] Purchase invoice payment report error:', err));
        }
      } else if (actorCanViewBuyPrices && existingPurchase && liveSettings.telegramAutoSendSupplierPayment !== false) {
        const oldPaid =
          existingPurchase.paymentStatus === 'paid'
            ? existingPurchase.finalTotal
            : existingPurchase.paymentStatus === 'unpaid'
            ? 0
            : Math.max(0, existingPurchase.paidAmount || 0);
        const newPaid =
          enrichedPurchaseInvoice.paymentStatus === 'paid'
            ? enrichedPurchaseInvoice.finalTotal
            : enrichedPurchaseInvoice.paymentStatus === 'unpaid'
            ? 0
            : Math.max(0, enrichedPurchaseInvoice.paidAmount || 0);
        const paidDelta = Math.max(0, newPaid - oldPaid);
        if (paidDelta > 0) {
          autoSendSupplierPaymentReportToTelegram(
            {
              supplierName: enrichedPurchaseInvoice.supplierName,
              supplierPhone: enrichedPurchaseInvoice.supplierPhone,
              amount: paidDelta,
              paymentMethod: enrichedPurchaseInvoice.paymentMethod,
              trackingNumber: enrichedPurchaseInvoice.transferDescription,
              chequeDueDate: enrichedPurchaseInvoice.chequeDueDate,
              invoiceNumber: enrichedPurchaseInvoice.invoiceNumber,
              date: getCurrentJalaliDate(),
              title: `پرداخت / تسویه فاکتور خرید ${enrichedPurchaseInvoice.invoiceNumber}`,
              notes: enrichedPurchaseInvoice.notes,
              recordedBy: activeUserName,
            },
            liveSettings,
            {
              onSuccess: (msg) => showToast(msg || '✈️ رسید پرداخت به تامین‌کننده به تلگرام ارسال گردید.'),
              onError: (err) => showToast('⚠️ خطا در ارسال رسید پرداخت به تلگرام: ' + err),
            }
          ).catch((err) => console.warn('[Telegram Auto-Send] Purchase settlement payment report error:', err));
        }
      }
    }
  };

  const handleDeletePurchaseInvoice = (invoiceId: string) => {
    if (
      currentUser &&
      (isReadOnlyUser(currentUser) ||
        isWarehouseUser(currentUser) ||
        (currentUser.role !== 'admin' &&
          !currentUser.permissions?.canAccessAdmin &&
          !currentUser.permissions?.canDeleteInvoice))
    ) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف فاکتور خرید را ندارد.');
      return;
    }
    const inv = StorageService.getPurchaseInvoices().find((p) => p.id === invoiceId) ||
      purchaseInvoices.find((p: any) => p.id === invoiceId);
    const stockState = {
      products: StorageService.getProducts(),
      movements: StorageService.getMovements(),
    };
    let reversedConfirmedStock = false;
    let deletedReceiptId: string | undefined;

    if (inv?.inboundReceiptId) {
      const receipt =
        StorageService.getInboundReceipts().find((r) => r.id === inv.inboundReceiptId) ||
        inboundReceipts.find((r: any) => r.id === inv.inboundReceiptId);
      if (receipt && receipt.status !== 'pending_verification' && Array.isArray(receipt.items)) {
        receipt.items.forEach((it: any) => {
          const qty = Math.max(0, Number(it.receivedQuantity) || 0);
          if (it.productId && qty > 0) {
            const adjusted = StorageService.prepareStockAdjustment(
              stockState,
              it.productId,
              'adjustment',
              -qty,
              `برگشت موجودی بابت حذف فاکتور خرید ${inv.invoiceNumber}${it.variantName ? ` [تنوع: ${it.variantName}]` : ''} (حواله ورود ${receipt.receiptNumber})`,
              inv.invoiceNumber,
              it.variantId
            );
            if (adjusted) reversedConfirmedStock = true;
          }
        });
      }
      deletedReceiptId = inv.inboundReceiptId;
    }

    const remainingPurchases = StorageService.getPurchaseInvoices().filter((p) => p.id !== invoiceId);
    const remainingReceipts = deletedReceiptId
      ? StorageService.getInboundReceipts().filter((r) => r.id !== deletedReceiptId)
      : undefined;

    StorageService.saveInboundTransaction({
      ...(reversedConfirmedStock ? { products: stockState.products, movements: stockState.movements } : {}),
      ...(remainingReceipts ? { inboundReceipts: remainingReceipts } : {}),
      ...(deletedReceiptId ? { deletedInboundReceiptIds: [deletedReceiptId] } : {}),
      purchaseInvoices: remainingPurchases,
      deletedPurchaseInvoiceIds: [invoiceId],
    });
    loadData(true);

    StorageService.logActivity({
      category: 'purchase',
      actionType: 'delete_purchase_invoice',
      actionTitle: 'حذف فاکتور خرید',
      details: `حذف فاکتور خرید شماره ${inv?.invoiceNumber || invoiceId} تامین‌کننده «${inv?.supplierName || '-'}» به مبلغ ${(inv?.finalTotal || 0).toLocaleString('fa-IR')} ${settings.currency}${reversedConfirmedStock ? ' (همراه با برگشت موجودی حواله تاییدشده)' : ''}`,
      severity: 'critical',
      entityType: 'purchase',
      entityId: invoiceId,
      entityLabel: inv ? `#${inv.invoiceNumber} (${inv.supplierName})` : invoiceId,
      metadata: {
        invoiceNumber: inv?.invoiceNumber || null,
        supplierName: inv?.supplierName || null,
        finalTotal: inv?.finalTotal ?? null,
        reversedConfirmedStock,
      },
    });

    showToast(
      reversedConfirmedStock
        ? 'فاکتور خرید حذف و موجودی حواله تاییدشده از انبار کسر (برگشت) شد.'
        : 'فاکتور خرید حذف گردید.'
    );
  };

  const handleConfirmInboundReceipt = (
    receiptId: string,
    verifiedItems: InboundReceiptItem[],
    warehouseNotes: string,
    verifiedBy: string,
    receiptUpdates?: InboundReceiptVerificationUpdates
  ) => {
    if (!canCurrentUserOperateWarehouse()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تایید حواله ورود به انبار را ندارد.');
      return;
    }
    const receipt =
      StorageService.getInboundReceipts().find((r) => r.id === receiptId) ||
      inboundReceipts.find((r: any) => r.id === receiptId);
    if (!receipt) return;

    const alreadyVerified = receipt.status !== 'pending_verification';
    const actorCanViewBuyPrices = !currentUser || canUserViewBuyPrices(currentUser);
    const txState = {
      products: StorageService.getProducts(),
      categories: StorageService.getCategories(),
      movements: StorageService.getMovements(),
      revivedCategoryNames: [] as string[],
    };
    const createdProductMap = new Map<string, Product>();
    let createdProductsCount = 0;

    // 1. Resolve/create categories and create or update catalog products for edited items in memory
    const resolvedItems: InboundReceiptItem[] = verifiedItems.map((rawItem) => {
      const cleanName = String(rawItem.productName || '').replace(/\s+/g, ' ').trim();
      const cleanUnit = String(rawItem.unit || 'عدد').trim() || 'عدد';
      const rawCat = normalizeCategoryName(rawItem.category || '') || 'عمومی';

      let canonicalCat = txState.categories.find((c) => categoryKey(c) === categoryKey(rawCat));
      if (!canonicalCat) {
        txState.categories = [...txState.categories, rawCat];
        canonicalCat = rawCat;
      }
      if (!txState.revivedCategoryNames.some((c) => categoryKey(c) === categoryKey(canonicalCat!))) {
        txState.revivedCategoryNames = [...txState.revivedCategoryNames, canonicalCat];
      }

      const rawCode = String(rawItem.productCode || '').trim();
      const cleanCode = /^NEW-(PHOTO|VOICE|MANUAL)$/i.test(rawCode) ? '' : rawCode;
      const expectedQty = Math.max(0, Number(rawItem.expectedQuantity) || 0);
      const receivedQty = Math.max(0, Number(rawItem.receivedQuantity) || 0);
      const discrepancy = receivedQty - expectedQty;

      const isTempId =
        !rawItem.productId ||
        rawItem.productId.startsWith('voice-prod-') ||
        rawItem.productId.startsWith('photo-prod-') ||
        rawItem.productId.startsWith('manual-prod-');
      const existingProd = !isTempId
        ? txState.products.find((p) => p.id === rawItem.productId)
        : undefined;

      if (existingProd) {
        const nextName = cleanName || existingProd.name;
        const nextCode = cleanCode || existingProd.code;
        const nextBuy =
          actorCanViewBuyPrices && Number(rawItem.buyPrice) > 0
            ? Number(rawItem.buyPrice)
            : Number(existingProd.buyPrice) || 0;
        const nextSell =
          Number(rawItem.sellPrice) > 0
            ? Number(rawItem.sellPrice)
            : Number(existingProd.sellPrice) || 0;

        const changedCatalogFields =
          nextName !== existingProd.name ||
          canonicalCat !== existingProd.category ||
          nextCode !== existingProd.code ||
          cleanUnit !== existingProd.unit ||
          (actorCanViewBuyPrices && nextBuy !== (Number(existingProd.buyPrice) || 0)) ||
          nextSell !== (Number(existingProd.sellPrice) || 0);

        if (changedCatalogFields && !existingProd.hasVariants) {
          StorageService.prepareProductUpsert(
            txState,
            {
              id: existingProd.id,
              name: nextName,
              code: nextCode,
              category: canonicalCat,
              unit: cleanUnit,
              buyPrice: nextBuy,
              sellPrice: nextSell,
              stock: existingProd.stock,
            },
            'ویرایش سریع در تایید حواله ورود'
          );
        } else if (existingProd.hasVariants) {
          const targetVarIdx = Array.isArray(existingProd.variants)
            ? existingProd.variants.findIndex(
                (v) =>
                  (rawItem.variantId && v.id === rawItem.variantId) ||
                  (!rawItem.variantId && existingProd.variants!.length === 1) ||
                  (rawItem.variantName &&
                    v.name.trim().toLowerCase() === rawItem.variantName.trim().toLowerCase())
              )
            : -1;
          const targetVar = targetVarIdx >= 0 ? existingProd.variants![targetVarIdx] : undefined;
          const nextVarBuy =
            actorCanViewBuyPrices && Number(rawItem.buyPrice) > 0
              ? Number(rawItem.buyPrice)
              : Number(targetVar?.buyPrice) || 0;
          const nextVarSell =
            Number(rawItem.sellPrice) > 0
              ? Number(rawItem.sellPrice)
              : Number(targetVar?.sellPrice) || 0;
          const variantPriceChanged =
            Boolean(targetVar) &&
            ((actorCanViewBuyPrices && nextVarBuy > 0 && nextVarBuy !== (Number(targetVar?.buyPrice) || 0)) ||
              (nextVarSell > 0 && nextVarSell !== (Number(targetVar?.sellPrice) || 0)));

          if (
            variantPriceChanged ||
            nextName !== existingProd.name ||
            canonicalCat !== existingProd.category ||
            cleanUnit !== existingProd.unit ||
            nextCode !== existingProd.code
          ) {
            const nextVariants =
              variantPriceChanged && Array.isArray(existingProd.variants)
                ? existingProd.variants.map((v, vIdx) =>
                    vIdx === targetVarIdx
                      ? {
                          ...v,
                          ...(actorCanViewBuyPrices && nextVarBuy > 0 ? { buyPrice: nextVarBuy } : {}),
                          ...(nextVarSell > 0 ? { sellPrice: nextVarSell } : {}),
                        }
                      : v
                  )
                : existingProd.variants;
            StorageService.prepareProductUpsert(
              txState,
              {
                id: existingProd.id,
                name: nextName,
                code: nextCode,
                category: canonicalCat,
                unit: cleanUnit,
                variants: nextVariants,
                stock: existingProd.stock,
              },
              'ویرایش سریع در تایید حواله ورود'
            );
          }
        }

        return {
          ...rawItem,
          productId: existingProd.id,
          productName: nextName,
          productCode: nextCode || existingProd.code || '',
          category: canonicalCat,
          unit: cleanUnit,
          expectedQuantity: expectedQty,
          receivedQuantity: receivedQty,
          discrepancy,
          buyPrice: nextBuy,
          sellPrice: nextSell,
          matchConfidence: 'exact',
        };
      }

      // Unmatched / newly added item: create catalog product cleanly (deduplicated within same receipt)
      if (cleanName) {
        const dedupKey = `${cleanName.toLowerCase()}::${categoryKey(canonicalCat)}`;
        let targetProduct = createdProductMap.get(dedupKey);
        if (!targetProduct) {
          targetProduct = StorageService.prepareProductUpsert(txState, {
            name: cleanName,
            code: cleanCode,
            category: canonicalCat,
            unit: cleanUnit,
            buyPrice: actorCanViewBuyPrices ? Math.max(0, Number(rawItem.buyPrice) || 0) : 0,
            sellPrice: Math.max(0, Number(rawItem.sellPrice) || 0),
            stock: 0,
          });
          createdProductMap.set(dedupKey, targetProduct);
          createdProductsCount += 1;
        }

        return {
          ...rawItem,
          productId: targetProduct.id,
          productName: targetProduct.name,
          productCode: targetProduct.code || cleanCode,
          category: targetProduct.category || canonicalCat,
          unit: targetProduct.unit || cleanUnit,
          expectedQuantity: expectedQty,
          receivedQuantity: receivedQty,
          discrepancy,
          buyPrice: Number(rawItem.buyPrice) || Number(targetProduct.buyPrice) || 0,
          sellPrice: Number(rawItem.sellPrice) || Number(targetProduct.sellPrice) || 0,
          matchConfidence: 'exact',
        };
      }

      return {
        ...rawItem,
        category: canonicalCat,
        unit: cleanUnit,
        expectedQuantity: expectedQty,
        receivedQuantity: receivedQty,
        discrepancy,
      };
    });

    const hasDiscrepancy = resolvedItems.some((i) => i.discrepancy !== 0);
    const newStatus: InboundReceiptStatus = hasDiscrepancy ? 'has_discrepancy' : 'confirmed';

    const nextSupplierName =
      receiptUpdates?.supplierName !== undefined && receiptUpdates.supplierName.trim()
        ? receiptUpdates.supplierName.trim()
        : receipt.supplierName;
    const nextPurchaseInvoiceNumber =
      receiptUpdates?.purchaseInvoiceNumber !== undefined
        ? receiptUpdates.purchaseInvoiceNumber.trim()
        : receipt.purchaseInvoiceNumber;
    const nextDate =
      receiptUpdates?.date !== undefined && receiptUpdates.date.trim()
        ? receiptUpdates.date.trim()
        : receipt.date;

    const updatedReceipt: InboundReceipt = {
      ...receipt,
      supplierName: nextSupplierName,
      purchaseInvoiceNumber: nextPurchaseInvoiceNumber,
      date: nextDate,
      items: resolvedItems,
      totalExpectedQuantity: resolvedItems.reduce((sum, i) => sum + i.expectedQuantity, 0),
      totalReceivedQuantity: resolvedItems.reduce((sum, i) => sum + i.receivedQuantity, 0),
      totalDiscrepancy: resolvedItems.reduce((sum, i) => sum + i.discrepancy, 0),
      status: newStatus,
      warehouseNotes,
      verifiedBy,
      verifiedDate: receipt.verifiedDate || getCurrentJalaliDate(),
    };

    // 2. Adjust inventory stock in memory using delta against previously confirmed quantities
    const stockDeltaMap = new Map<
      string,
      {
        productId: string;
        variantId?: string;
        variantName?: string;
        oldQty: number;
        newQty: number;
        discrepancy: number;
        discrepancyReason?: string;
      }
    >();

    if (alreadyVerified && Array.isArray(receipt.items)) {
      receipt.items.forEach((oldItem: any) => {
        if (!oldItem.productId) return;
        const key = `${oldItem.productId}::${oldItem.variantId || ''}`;
        const prev = stockDeltaMap.get(key) || {
          productId: oldItem.productId,
          variantId: oldItem.variantId,
          variantName: oldItem.variantName,
          oldQty: 0,
          newQty: 0,
          discrepancy: 0,
        };
        prev.oldQty += Math.max(0, Number(oldItem.receivedQuantity) || 0);
        stockDeltaMap.set(key, prev);
      });
    }

    resolvedItems.forEach((newItem) => {
      if (!newItem.productId) return;
      const key = `${newItem.productId}::${newItem.variantId || ''}`;
      const prev = stockDeltaMap.get(key) || {
        productId: newItem.productId,
        variantId: newItem.variantId,
        variantName: newItem.variantName,
        oldQty: 0,
        newQty: 0,
        discrepancy: newItem.discrepancy,
        discrepancyReason: newItem.discrepancyReason,
      };
      prev.newQty += Math.max(0, Number(newItem.receivedQuantity) || 0);
      if (newItem.variantName) prev.variantName = newItem.variantName;
      prev.discrepancy = newItem.discrepancy;
      prev.discrepancyReason = newItem.discrepancyReason;
      stockDeltaMap.set(key, prev);
    });

    const skippedStockProducts: string[] = [];
    stockDeltaMap.forEach((entry) => {
      const delta = entry.newQty - entry.oldQty;
      if (delta === 0) return;

      let adjusted = false;
      if (delta > 0) {
        adjusted = StorageService.prepareStockAdjustment(
          txState,
          entry.productId,
          'purchase',
          delta,
          `${alreadyVerified ? 'اصلاح شمارش و افزایش موجودی حواله' : 'ورود به انبار طی حواله'} ${receipt.receiptNumber}${entry.variantName ? ` [تنوع: ${entry.variantName}]` : ''} (${nextSupplierName}${nextPurchaseInvoiceNumber ? ` • مرجع: ${nextPurchaseInvoiceNumber}` : ''})${
            entry.discrepancy !== 0
              ? ` [مغایرت: ${entry.discrepancy > 0 ? '+' : ''}${entry.discrepancy} ${entry.discrepancyReason || ''}]`
              : ''
          }`,
          nextPurchaseInvoiceNumber,
          entry.variantId,
          entry.variantName
        );
      } else {
        adjusted = StorageService.prepareStockAdjustment(
          txState,
          entry.productId,
          'adjustment',
          delta,
          `اصلاح کاهشی شمارش حواله ورود ${receipt.receiptNumber}${entry.variantName ? ` [تنوع: ${entry.variantName}]` : ''} (${nextSupplierName})`,
          nextPurchaseInvoiceNumber,
          entry.variantId,
          entry.variantName
        );
      }
      if (!adjusted) {
        const skippedProd = txState.products.find((p) => p.id === entry.productId);
        if (skippedProd) {
          skippedStockProducts.push(skippedProd.name);
        }
      }
    });

    // 3. Prepare Inbound Receipt list & corresponding Purchase Invoice status update
    const nextReceipts = StorageService.getInboundReceipts();
    const recIdx = nextReceipts.findIndex((r) => r.id === updatedReceipt.id);
    if (recIdx >= 0) {
      nextReceipts[recIdx] = updatedReceipt;
    } else {
      nextReceipts.unshift(updatedReceipt);
    }

    const currentPurchases = StorageService.getPurchaseInvoices();
    const purIdx = currentPurchases.findIndex((p) => p.id === receipt.purchaseInvoiceId);
    let nextPurchases: PurchaseInvoice[] | undefined;
    if (purIdx >= 0) {
      nextPurchases = currentPurchases.map((p, idx) =>
        idx === purIdx
          ? {
              ...p,
              supplierName: nextSupplierName || p.supplierName,
              status: hasDiscrepancy ? 'has_discrepancy' : 'completed',
            }
          : p
      );
    }

    // 4. Commit all changes atomically in one localStorage + server push batch
    StorageService.saveInboundTransaction({
      categories: txState.categories,
      revivedCategoryNames: txState.revivedCategoryNames,
      products: txState.products,
      movements: txState.movements,
      inboundReceipts: nextReceipts,
      ...(nextPurchases ? { purchaseInvoices: nextPurchases } : {}),
    });

    loadData(true);

    StorageService.logActivity({
      category: 'warehouse',
      actionType: hasDiscrepancy ? 'verify_inbound_discrepancy' : 'verify_inbound_success',
      actionTitle: hasDiscrepancy ? 'تایید حواله ورود با مغایرت' : 'تایید حواله ورود به انبار',
      details: `تایید حواله ورود ${receipt.receiptNumber} (${nextSupplierName} • مرجع: ${nextPurchaseInvoiceNumber}) توسط ${verifiedBy}${createdProductsCount > 0 ? ` • تعریف ${createdProductsCount} کالای جدید` : ''}${hasDiscrepancy ? ' (همراه با ثبت مغایرت)' : ''}`,
      severity: hasDiscrepancy ? 'warning' : 'info',
      entityType: 'inbound_receipt',
      entityId: receipt.id,
      entityLabel: receipt.receiptNumber,
      metadata: {
        receiptNumber: receipt.receiptNumber,
        purchaseInvoiceNumber: nextPurchaseInvoiceNumber,
        supplierName: nextSupplierName,
        verifiedBy,
        createdProductsCount,
        totalReceivedQuantity: updatedReceipt.totalReceivedQuantity,
        totalDiscrepancy: updatedReceipt.totalDiscrepancy,
        hasDiscrepancy,
      },
    });

    const createdNotice = createdProductsCount > 0 ? ` و ${createdProductsCount} کالای جدید در انبار تعریف شد` : '';
    const skippedNotice =
      skippedStockProducts.length > 0
        ? ` (⚠️ به دلیل نامشخص بودن تنوع، موجودی ${Array.from(new Set(skippedStockProducts)).join('، ')} تغییر نکرد)`
        : '';
    showToast(
      (hasDiscrepancy
        ? `حواله ورود ${receipt.receiptNumber} با ثبت مغایرت تایید شد${createdNotice} و موجودی انبار به‌روزرسانی گردید.`
        : `حواله ورود ${receipt.receiptNumber} تایید شد${createdNotice} و موجودی انبار افزایش یافت.`) + skippedNotice
    );

    // حذف پیام «در انتظار بررسی» در تلگرام و ارسال پیام تایید ورود کالا
    const liveSettings = StorageService.getSettings() || settings;
    const shouldSendInboundConfirm =
      liveSettings.telegramAutoSendInboundReceiptConfirm ??
      Boolean(liveSettings.telegramAutoSendInboundReceipt);
    const isTelegramInbound =
      updatedReceipt.source === 'telegram_photo' ||
      updatedReceipt.source === 'telegram_voice' ||
      (Array.isArray(updatedReceipt.telegramPendingMessages) &&
        updatedReceipt.telegramPendingMessages.length > 0);
    const defaultTgChatId = String(liveSettings.telegramChatId || '').trim();
    const sendMode = liveSettings.telegramSendMode || 'text_only';
    const isTextOnlyMode = sendMode === 'text_only' || (sendMode as string) === 'text';

    if (isTelegramInbound) {
      completeInboundReceiptTelegramNotification(updatedReceipt, liveSettings).then((tgRes) => {
        const latestStoredReceipt =
          StorageService.getInboundReceipts().find((r) => r.id === updatedReceipt.id) || updatedReceipt;
        let receiptForReport = latestStoredReceipt;

        if (tgRes.success && !tgRes.skipped) {
          const clearedReceipt: InboundReceipt = {
            ...latestStoredReceipt,
            telegramPendingMessages: [],
            telegramPendingMessagesCleared: true,
          };
          receiptForReport = clearedReceipt;
          StorageService.saveInboundReceipt(clearedReceipt);
          loadData(true);
          if (tgRes.deletedCount > 0) {
            showToast('✈️ پیام «در انتظار بررسی» از تلگرام حذف شد و تاییدیه ورود کالا ارسال گردید.');
          } else if (tgRes.sentChatIds.length > 0) {
            showToast('✈️ پیام تایید ورود کالا با موفقیت به تلگرام ارسال شد.');
          }
        } else if (tgRes.error && !tgRes.skipped) {
          showToast('⚠️ خطا در بروزرسانی پیام تلگرام: ' + tgRes.error);
        }

        // اگر ارسال خودکار گزارش تایید ورود فعال است و هنوز به کانال پیش‌فرض (یا در حالت PDF) ارسال نشده باشد
        const alreadySentDefault = Boolean(defaultTgChatId && tgRes.sentChatIds.includes(defaultTgChatId));
        if (liveSettings.telegramBotEnabled && shouldSendInboundConfirm && (!alreadySentDefault || !isTextOnlyMode)) {
          autoSendInboundReceiptReportToTelegram(receiptForReport, true, liveSettings, {
            onStart: () => showToast('در حال ارسال خودکار گزارش تایید ورود به تلگرام...'),
            onSuccess: (msg) => showToast(msg || '✈️ گزارش تایید ورود کالا با موفقیت به تلگرام ارسال شد.'),
            onError: (err) => showToast('⚠️ خطا در ارسال گزارش تایید ورود به تلگرام: ' + err),
          });
        }
      });
    } else if (liveSettings.telegramBotEnabled && shouldSendInboundConfirm) {
      autoSendInboundReceiptReportToTelegram(updatedReceipt, true, liveSettings, {
        onStart: () => showToast('در حال ارسال خودکار گزارش تایید ورود به تلگرام...'),
        onSuccess: (msg) => showToast(msg || '✈️ گزارش تایید ورود کالا با موفقیت به تلگرام ارسال شد.'),
        onError: (err) => showToast('⚠️ خطا در ارسال گزارش تایید ورود به تلگرام: ' + err),
      });
    }

    if (
      receiptUpdates?.openPurchaseInvoiceAfterConfirm &&
      canUserCreatePurchase(currentUser) &&
      !updatedReceipt.purchaseInvoiceId
    ) {
      setPurchaseDraftFromReceipt(updatedReceipt);
    }
  };

  const handleCreatePurchaseFromReceipt = (receipt: InboundReceipt) => {
    if (!canUserCreatePurchase(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت فاکتور خرید را ندارد.');
      return;
    }
    const latestReceipt =
      StorageService.getInboundReceipts().find((r) => r.id === receipt.id) || receipt;
    const latestPurchases = StorageService.getPurchaseInvoices();
    const alreadyLinked = Boolean(
      (latestReceipt.purchaseInvoiceId && latestReceipt.purchaseInvoiceId.trim()) ||
        latestPurchases.some((p) => p.inboundReceiptId === latestReceipt.id)
    );
    if (alreadyLinked) {
      showToast('برای این حواله ورود قبلاً فاکتور خرید ثبت شده است.');
      return;
    }
    setPurchaseDraftFromReceipt(latestReceipt);
  };

  const handleDeleteInboundReceipt = (receiptId: string) => {
    const canDeleteReceipt =
      currentUser &&
      !isReadOnlyUser(currentUser) &&
      currentUser.role !== 'warehouse' &&
      (currentUser.role === 'admin' ||
        currentUser.permissions?.canAccessAdmin ||
        currentUser.permissions?.canManageInventory ||
        currentUser.permissions?.canDeleteInvoice);
    if (!canDeleteReceipt) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف حواله ورود را ندارد.');
      return;
    }

    const receipt =
      StorageService.getInboundReceipts().find((r) => r.id === receiptId) ||
      inboundReceipts.find((r: any) => r.id === receiptId);
    if (!receipt) return;

    const stockState = {
      products: StorageService.getProducts(),
      movements: StorageService.getMovements(),
    };
    let reversedConfirmedStock = false;
    if (
      receipt.status !== 'pending_verification' &&
      receipt.status !== 'rejected' &&
      Array.isArray(receipt.items)
    ) {
      receipt.items.forEach((it: any) => {
        const qty = Math.max(0, Number(it.receivedQuantity) || 0);
        if (it.productId && qty > 0) {
          const adjusted = StorageService.prepareStockAdjustment(
            stockState,
            it.productId,
            'adjustment',
            -qty,
            `برگشت موجودی بابت حذف حواله ورود ${receipt.receiptNumber}${it.variantName ? ` [تنوع: ${it.variantName}]` : ''} (${receipt.supplierName})`,
            receipt.purchaseInvoiceNumber || receipt.receiptNumber,
            it.variantId
          );
          if (adjusted) reversedConfirmedStock = true;
        }
      });
    }

    const currentPurchases = StorageService.getPurchaseInvoices();
    const linkedPurchase =
      currentPurchases.find((p) => p.id === receipt.purchaseInvoiceId || p.inboundReceiptId === receipt.id) ||
      purchaseInvoices.find((p: any) => p.id === receipt.purchaseInvoiceId || p.inboundReceiptId === receipt.id);

    const nextPurchases = linkedPurchase
      ? currentPurchases.map((p) =>
          p.id === linkedPurchase.id
            ? {
                ...p,
                inboundReceiptId: undefined,
                status: reversedConfirmedStock ? ('pending_receipt' as const) : p.status,
              }
            : p
        )
      : undefined;

    if (purchaseDraftFromReceipt?.id === receipt.id) {
      setPurchaseDraftFromReceipt(null);
    }

    const remainingReceipts = StorageService.getInboundReceipts().filter((r) => r.id !== receipt.id);
    StorageService.saveInboundTransaction({
      ...(reversedConfirmedStock ? { products: stockState.products, movements: stockState.movements } : {}),
      inboundReceipts: remainingReceipts,
      deletedInboundReceiptIds: [receipt.id],
      ...(nextPurchases ? { purchaseInvoices: nextPurchases } : {}),
    });
    loadData(true);

    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'delete_inbound_receipt',
      actionTitle: 'حذف حواله ورود به انبار',
      details: `حذف حواله ورود ${receipt.receiptNumber} (${receipt.supplierName})${reversedConfirmedStock ? ' همراه با کسر موجودی اعمال‌شده از انبار' : ''}`,
      severity: 'critical',
      entityType: 'inbound_receipt',
      entityId: receipt.id,
      entityLabel: receipt.receiptNumber,
      metadata: {
        receiptNumber: receipt.receiptNumber,
        supplierName: receipt.supplierName,
        status: receipt.status,
        reversedConfirmedStock,
        linkedPurchaseNumber: linkedPurchase?.invoiceNumber || null,
      },
    });

    showToast(
      reversedConfirmedStock
        ? `حواله ورود ${receipt.receiptNumber} حذف و موجودی اعمال‌شده از انبار کسر گردید.`
        : `حواله ورود ${receipt.receiptNumber} حذف گردید.`
    );
  };

  return {
    handleSavePurchaseInvoice,
    handleDeletePurchaseInvoice,
    handleConfirmInboundReceipt,
    handleCreatePurchaseFromReceipt,
    handleDeleteInboundReceipt,
  };
}
