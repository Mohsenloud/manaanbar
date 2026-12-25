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

export function createInventoryCustomerHandlers(ctx: any) {
  const {
    canCurrentUserManageInventory,
    currentUser,
    customerTransactions,
    customers,
    movements,
    products,
    setActiveTab,
    setCustomerTransactions,
    setCustomers,
    setEditingInvoice,
    setMovements,
    setPreselectedCustomerForInvoice,
    setProducts,
    settings,
    showToast,
  } = ctx;

  const handleBulkUpdateProducts = (updatedProducts: Product[], summaryMessage?: string) => {
    if (!canCurrentUserManageInventory()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ویرایش کد کالاها را ندارد.');
      return;
    }
    setProducts(updatedProducts);
    StorageService.saveProducts(updatedProducts);
    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'edit_product',
      actionTitle: 'کدگذاری کالاها بر اساس دسته‌بندی',
      details: summaryMessage || `بروزرسانی دسته‌ای کد ${updatedProducts.length} کالا بر اساس دسته‌بندی`,
      severity: 'info',
      entityType: 'product',
    });
    if (summaryMessage) {
      showToast(summaryMessage);
    }
  };

  const handleSaveProduct = (rawProduct: Product) => {
    if (!canCurrentUserManageInventory()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تعریف یا ویرایش کالاها را ندارد.');
      return;
    }
    let product = { ...rawProduct };
    let updatedProducts: Product[];
    const exists = products.some((p: any) => p.id === product.id);

    if (exists) {
      const oldProd = products.find((p: any) => p.id === product.id);

      // ثبت خودکار تاریخچه تغییر قیمت خرید در طول زمان
      const history = Array.isArray(product.priceHistory)
        ? [...product.priceHistory]
        : Array.isArray(oldProd?.priceHistory)
        ? [...oldProd.priceHistory]
        : [];
      if (oldProd && Number(oldProd.buyPrice) !== Number(product.buyPrice) && Number(product.buyPrice) > 0) {
        if (history.length === 0 && Number(oldProd.buyPrice) > 0) {
          history.push({
            id: `ph-prev-${Date.now()}`,
            date: oldProd.updatedAt || getCurrentJalaliDate(),
            buyPrice: Number(oldProd.buyPrice),
            sellPrice: oldProd.sellPrice,
            wholesalePrice: oldProd.wholesalePrice,
            note: 'قیمت خرید قبلی',
          });
        }
        history.push({
          id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          date: getCurrentJalaliDate(),
          buyPrice: Number(product.buyPrice),
          sellPrice: product.sellPrice,
          wholesalePrice: product.wholesalePrice,
          note: 'ویرایش و بروزرسانی قیمت خرید کالا',
        });
      }
      product.priceHistory = history;

      updatedProducts = products.map((p: any) => (p.id === product.id ? product : p));

      // If user modified stock directly in the edit product modal, log Kardex movement
      if (oldProd && Number(oldProd.stock) !== Number(product.stock)) {
        const diff = Number(product.stock) - Number(oldProd.stock);
        const adjustMov: StockMovement = {
          id: `mov-${Date.now()}`,
          productId: product.id,
          productName: product.name,
          type: 'adjustment',
          quantity: diff,
          remainingStock: product.stock,
          date: getCurrentJalaliDate(),
          note: `اصلاح و تغییر موجودی از بخش ویرایش مشخصات کالا (قبلی: ${oldProd.stock}، جدید: ${product.stock})`,
        };
        const updatedMovements = [adjustMov, ...movements];
        setMovements(updatedMovements);
        StorageService.saveMovements(updatedMovements);
      }

      showToast(`مشخصات کالای "${product.name}" بروزرسانی شد.`);
    } else {
      if (Number(product.buyPrice) > 0 && (!product.priceHistory || product.priceHistory.length === 0)) {
        product.priceHistory = [
          {
            id: `ph-${Date.now()}`,
            date: product.updatedAt || getCurrentJalaliDate(),
            buyPrice: Number(product.buyPrice),
            sellPrice: product.sellPrice,
            wholesalePrice: product.wholesalePrice,
            note: 'ثبت اولیه قیمت خرید هنگام تعریف کالا',
          },
        ];
      }
      if (!product.createdAt) {
        product.createdAt = new Date().toISOString();
      }
      updatedProducts = [product, ...products];
      // If product has initial stock > 0, log an initial stock intake
      if (product.stock > 0) {
        const initialMov: StockMovement = {
          id: `mov-${Date.now()}`,
          productId: product.id,
          productName: product.name,
          type: 'purchase',
          quantity: product.stock,
          remainingStock: product.stock,
          date: getCurrentJalaliDate(),
          note: 'موجودی اولیه هنگام تعریف کالا',
        };
        const updatedMovements = [initialMov, ...movements];
        setMovements(updatedMovements);
        StorageService.saveMovements(updatedMovements);
      }
      showToast(`کالای "${product.name}" با موفقیت در انبار ثبت شد.`);
    }

    setProducts(updatedProducts);
    StorageService.saveProducts(updatedProducts);

    const oldProdForLog = exists ? products.find((p: any) => p.id === product.id) : undefined;
    StorageService.logActivity({
      category: 'warehouse',
      actionType: exists ? 'edit_product' : 'create_product',
      actionTitle: exists ? 'ویرایش مشخصات کالا' : 'تعریف کالای جدید',
      details: `${exists ? 'ویرایش مشخصات کالا' : 'تعریف کالای جدید'}: «${product.name}» (${product.code || '-'} • دسته: ${product.category || 'عمومی'} • موجودی: ${product.stock} ${product.unit} • فروش: ${Number(product.sellPrice || 0).toLocaleString('fa-IR')} ${settings.currency})`,
      severity: exists ? 'warning' : 'info',
      entityType: 'product',
      entityId: product.id,
      entityLabel: `${product.name} (${product.code || ''})`,
      metadata: {
        code: product.code || null,
        category: product.category || 'عمومی',
        previousStock: oldProdForLog ? oldProdForLog.stock : null,
        newStock: product.stock,
        previousBuyPrice: oldProdForLog ? oldProdForLog.buyPrice : null,
        newBuyPrice: product.buyPrice,
        previousSellPrice: oldProdForLog ? oldProdForLog.sellPrice : null,
        newSellPrice: product.sellPrice,
      },
    });
  };

  const handleDeleteProduct = (productId: string) => {
    if (!canCurrentUserManageInventory()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف کالا از انبار را ندارد.');
      return;
    }
    const prod = products.find((p: any) => p.id === productId);
    StorageService.deleteProduct(productId);
    const updated = StorageService.getProducts();
    setProducts(updated);

    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'delete_product',
      actionTitle: 'حذف کالا از انبار',
      details: `حذف کالای «${prod?.name || productId}» (کد: ${prod?.code || '-'} • آخرین موجودی: ${prod?.stock ?? 0} ${prod?.unit || ''})`,
      severity: 'critical',
      entityType: 'product',
      entityId: productId,
      entityLabel: prod?.name || productId,
      metadata: {
        code: prod?.code || null,
        lastStock: prod?.stock ?? null,
        category: prod?.category || null,
      },
    });

    showToast('کالای مورد نظر از انبار حذف شد.');
  };

  // 6. MANUAL STOCK ADJUSTMENT / INTAKE (با پشتیبانی از تنوع کالا و انبارگردانی شمارش فیزیکی)
  const handleAdjustStock = (
    productId: string,
    type: 'purchase' | 'adjustment' | 'return' | 'set_stock',
    quantity: number,
    note: string,
    variantId?: string,
    exactStock?: number
  ) => {
    if (!canCurrentUserManageInventory()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تعدیل موجودی انبار را ندارد.');
      return;
    }
    const prodIndex = products.findIndex((p: any) => p.id === productId);
    if (prodIndex === -1) return;

    const prod = products[prodIndex];
    const currentStock = Number(prod.stock) || 0;
    const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;

    let updatedVariants = hasVariants ? [...(prod.variants || [])] : undefined;
    let variantLabel = '';
    let delta = 0;
    let newStock = 0;

    if (type === 'set_stock' && exactStock !== undefined) {
      // انبارگردانی شمارش دقیق
      const targetExact = Math.max(0, Number(exactStock) || 0);
      if (hasVariants && updatedVariants && variantId) {
        updatedVariants = updatedVariants.map((v) => {
          if (v.id === variantId) {
            variantLabel = ` (${v.name})`;
            const oldVStock = Number(v.stock) || 0;
            delta = targetExact - oldVStock;
            return { ...v, stock: targetExact };
          }
          return v;
        });
        newStock = updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0);
      } else {
        delta = targetExact - currentStock;
        newStock = targetExact;
      }
    } else {
      // افزایش یا کاهش بر اساس تعداد
      const isAdding = type === 'purchase' || type === 'return';
      const cleanQty = Math.max(0, Number(quantity) || 0);
      delta = isAdding ? cleanQty : -cleanQty;

      if (hasVariants && updatedVariants && variantId) {
        updatedVariants = updatedVariants.map((v) => {
          if (v.id === variantId) {
            variantLabel = ` (${v.name})`;
            const curVStock = Number(v.stock) || 0;
            const updatedVStock = Math.max(0, curVStock + delta);
            return { ...v, stock: updatedVStock };
          }
          return v;
        });
        newStock = updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0);
      } else {
        newStock = Math.max(0, currentStock + delta);
      }
    }

    const updatedProd: Product = {
      ...prod,
      variants: hasVariants ? updatedVariants : undefined,
      stock: newStock,
      updatedAt: getCurrentJalaliDate(),
    };

    const updatedProducts = [...products];
    updatedProducts[prodIndex] = updatedProd;
    setProducts(updatedProducts);
    StorageService.saveProducts(updatedProducts);

    const movementType: 'purchase' | 'adjustment' | 'sale' | 'return' = 
      type === 'purchase' ? 'purchase' : type === 'return' ? 'return' : 'adjustment';

    const newMov: StockMovement = {
      id: `mov-${Date.now()}`,
      productId: prod.id,
      productName: `${prod.name}${variantLabel}`,
      type: movementType,
      quantity: delta,
      remainingStock: newStock,
      date: getCurrentJalaliDate(),
      note: note ? `${note}${variantLabel ? ` [تنوع: ${variantLabel.replace(/[()]/g, '')}]` : ''}` : (delta >= 0 ? 'ورود به انبار' : 'کاهش موجودی انبار'),
    };

    const updatedMovements = [newMov, ...movements];
    setMovements(updatedMovements);
    StorageService.saveMovements(updatedMovements);

    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'adjust_stock',
      actionTitle: type === 'purchase' ? 'ورود دستی به انبار' : type === 'set_stock' ? 'ثبت انبارگردانی واقعی' : type === 'return' ? 'مرجوعی به انبار' : 'تعدیل دستی موجودی',
      details: `تغییر موجودی «${prod.name}${variantLabel}» از ${currentStock} به ${newStock} ${prod.unit} (تغییر: ${delta >= 0 ? `+${delta}` : delta})${note ? ` — شرح: ${note}` : ''}`,
      severity: 'warning',
      entityType: 'product',
      entityId: prod.id,
      entityLabel: `${prod.name}${variantLabel}`,
      metadata: {
        adjustType: type,
        previousStock: currentStock,
        delta,
        newStock,
        unit: prod.unit,
        note: note || null,
      },
    });

    showToast(`موجودی انبار "${prod.name}${variantLabel}" به ${newStock} ${prod.unit} تغییر یافت.`);
  };

  // 6.1 IMPORT PRODUCTS FROM EXCEL
  const handleImportProducts = (importedProducts: Product[], mode: 'merge' | 'replace') => {
    if (!canCurrentUserManageInventory()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ایمپورت دسته‌جمعی کالاها را ندارد.');
      return;
    }
    const actorCanViewBuyPrices = !currentUser || canUserViewBuyPrices(currentUser);
    if (!actorCanViewBuyPrices && mode === 'replace') {
      showToast('دسترسی غیرمجاز: بدون مجوز مشاهده قیمت خرید، امکان جایگزینی کامل فهرست کالاها وجود ندارد.');
      return;
    }

    let updated: Product[];
    if (mode === 'replace') {
      updated = importedProducts;
    } else {
      const map = new Map<string, Product>(products.map((p: any) => [p.code, p]));
      importedProducts.forEach((p) => {
        const existing = map.get(p.code);
        if (existing) {
          const existingVariants = existing.variants || [];
          const mergedVariants = p.variants?.map((nv) => {
            const prevVar = existingVariants.find(
              (ov) => (nv.code && ov.code === nv.code) || ov.name.trim() === nv.name.trim()
            );
            if (!actorCanViewBuyPrices) {
              return prevVar
                ? { ...nv, id: prevVar.id, buyPrice: prevVar.buyPrice }
                : { ...nv, buyPrice: 0 };
            }
            return prevVar ? { ...nv, id: prevVar.id } : nv;
          });
          map.set(p.code, {
            ...p,
            id: existing.id,
            buyPrice: actorCanViewBuyPrices ? p.buyPrice : existing.buyPrice,
            variants: mergedVariants,
          });
        } else if (!actorCanViewBuyPrices) {
          map.set(p.code, {
            ...p,
            buyPrice: 0,
            variants: p.variants?.map((nv) => ({ ...nv, buyPrice: 0 })),
          });
        } else {
          map.set(p.code, p);
        }
      });
      updated = Array.from(map.values()) as Product[];
    }
    setProducts(updated);
    StorageService.saveProducts(updated);

    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'import_products_excel',
      actionTitle: 'ایمپورت اکسل کالاها',
      details: `ورود ${importedProducts.length} کالا از فایل اکسل به شیوه ${mode === 'replace' ? 'جایگزینی کل' : 'ترکیب و بروزرسانی'}`,
      severity: mode === 'replace' ? 'critical' : 'warning',
      entityType: 'product',
      metadata: {
        importedCount: importedProducts.length,
        mode,
        totalAfterImport: updated.length,
      },
    });

    showToast(`تعداد ${importedProducts.length.toLocaleString('fa-IR')} کالا با موفقیت از فایل اکسل وارد انبار شد.`);
  };

  // 6.2 IMPORT CUSTOMERS FROM EXCEL
  const handleImportCustomers = (importedCustomers: Customer[], mode: 'merge' | 'replace') => {
    if (currentUser && !canUserModifyCustomers(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ایمپورت مشتریان را ندارد.');
      return;
    }
    let updated: Customer[];
    if (mode === 'replace') {
      updated = importedCustomers;
    } else {
      const map = new Map<string, Customer>(customers.map((c: any) => [c.name.trim().toLowerCase(), c]));
      importedCustomers.forEach((c) => map.set(c.name.trim().toLowerCase(), c));
      updated = Array.from(map.values()) as Customer[];
    }
    setCustomers(updated);
    StorageService.saveCustomers(updated);

    StorageService.logActivity({
      category: 'customer',
      actionType: 'import_customers_excel',
      actionTitle: 'ایمپورت اکسل مشتریان',
      details: `ورود ${importedCustomers.length} طرف‌حساب از فایل اکسل به شیوه ${mode === 'replace' ? 'جایگزینی کل' : 'ترکیب و بروزرسانی'}`,
      severity: mode === 'replace' ? 'critical' : 'warning',
      entityType: 'customer',
      metadata: {
        importedCount: importedCustomers.length,
        mode,
        totalAfterImport: updated.length,
      },
    });

    showToast(`تعداد ${importedCustomers.length.toLocaleString('fa-IR')} مشتری با موفقیت از فایل اکسل وارد سامانه شد.`);
  };

  // 7. CUSTOMERS MANAGEMENT
  const handleSaveCustomer = (customer: Customer) => {
    if (currentUser && !canUserModifyCustomers(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت یا ویرایش مشتریان را ندارد.');
      return;
    }
    let updated: Customer[];
    const exists = customers.some((c: any) => c.id === customer.id);
    if (exists) {
      updated = customers.map((c: any) => (c.id === customer.id ? customer : c));
    } else {
      updated = [customer, ...customers];
    }
    setCustomers(updated);
    StorageService.saveCustomers(updated);

    StorageService.logActivity({
      category: 'customer',
      actionType: exists ? 'edit_customer' : 'create_customer',
      actionTitle: exists ? 'ویرایش طرف‌حساب' : 'تعریف مشتری جدید',
      details: `ذخیره اطلاعات مشتری «${customer.name}» (${customer.phone || 'بدون تماس'}${customer.address ? ` • ${customer.address}` : ''})`,
      severity: exists ? 'warning' : 'info',
      entityType: 'customer',
      entityId: customer.id,
      entityLabel: customer.name,
      metadata: {
        phone: customer.phone || null,
        nationalId: customer.nationalId || null,
        customerType: customer.customerType || 'regular',
      },
    });

    showToast(`اطلاعات مشتری "${customer.name}" ذخیره شد.`);
  };

  const handleAddNewCustomerQuick = (customerData: Omit<Customer, 'id' | 'createdAt'>): Customer => {
    const newCust: Customer = {
      ...customerData,
      id: `cust-${Date.now()}`,
      createdAt: getCurrentJalaliDate(),
    };
    if (
      currentUser &&
      !canUserModifyCustomers(currentUser) &&
      !canUserCreateSalesInvoice(currentUser)
    ) {
      return newCust;
    }
    const updated = [newCust, ...customers];
    setCustomers(updated);
    StorageService.saveCustomers(updated);
    StorageService.logActivity({
      category: 'customer',
      actionType: 'create_customer',
      actionTitle: 'ثبت سریع مشتری جدید (حین صدور فاکتور)',
      details: `تعریف سریع مشتری «${newCust.name}» (${newCust.phone || 'بدون تماس'})`,
      severity: 'info',
      entityType: 'customer',
      entityId: newCust.id,
      entityLabel: newCust.name,
      metadata: {
        phone: newCust.phone || null,
        quickAdd: true,
      },
    });
    showToast(`مشتری "${newCust.name}" در دفترچه مشتریان ذخیره شد.`);
    return newCust;
  };

  const handleDeleteCustomer = (customerId: string) => {
    if (currentUser && !canUserModifyCustomers(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف مشتریان را ندارد.');
      return;
    }
    const cust = customers.find((c: any) => c.id === customerId);
    StorageService.deleteCustomer(customerId);
    const updated = StorageService.getCustomers();
    setCustomers(updated);

    StorageService.logActivity({
      category: 'customer',
      actionType: 'delete_customer',
      actionTitle: 'حذف طرف‌حساب/مشتری',
      details: `حذف مشتری «${cust?.name || customerId}» (${cust?.phone || 'بدون تماس'}) از دفترچه طرف‌حساب‌ها`,
      severity: 'critical',
      entityType: 'customer',
      entityId: customerId,
      entityLabel: cust?.name || customerId,
      metadata: {
        phone: cust?.phone || null,
      },
    });

    showToast('مشتری حذف شد.');
  };

  const handleSelectCustomerForInvoice = (customer: Customer) => {
    if (currentUser && !canUserCreateSalesInvoice(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز صدور فاکتور فروش را ندارد.');
      return;
    }
    setEditingInvoice(null);
    setPreselectedCustomerForInvoice(customer);
    setActiveTab('new-invoice');
  };

  // 7.1 CUSTOMER TRANSACTIONS (صورتحساب، ثبت واریزی و بدهی مشتری)
  const handleSaveCustomerTransaction = (txn: CustomerTransaction) => {
    if (
      currentUser &&
      (isReadOnlyUser(currentUser) ||
        isWarehouseUser(currentUser) ||
        (!canUserModifyCustomers(currentUser) && !canUserSettleInvoice(currentUser)))
    ) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت تراکنش مالی را ندارد.');
      return;
    }
    StorageService.addCustomerTransaction(txn);
    const updatedTxns = StorageService.getCustomerTransactions();
    setCustomerTransactions(updatedTxns);

    StorageService.logActivity({
      category: 'customer',
      actionType: txn.type === 'deposit' ? 'customer_deposit' : 'customer_debt',
      actionTitle: txn.type === 'deposit' ? 'ثبت واریزی طرف‌حساب' : 'ثبت سند بدهی مشتری',
      details: `${txn.type === 'deposit' ? 'واریز' : 'بدهی'} به مبلغ ${txn.amount.toLocaleString('fa-IR')} ${settings.currency} برای «${txn.customerName}» (${txn.title || 'سند مالی'})`,
      severity: 'info',
      entityType: 'transaction',
      entityId: txn.id,
      entityLabel: `${txn.customerName} (${txn.amount.toLocaleString('fa-IR')})`,
      metadata: {
        type: txn.type,
        amount: txn.amount,
        paymentMethod: txn.paymentMethod || null,
        customerName: txn.customerName,
        title: txn.title || null,
      },
    });

    showToast(
      txn.type === 'deposit'
        ? `واریزی به مبلغ ${txn.amount.toLocaleString('fa-IR')} ${settings.currency} در حساب «${txn.customerName}» ثبت شد.`
        : `سند بدهی به مبلغ ${txn.amount.toLocaleString('fa-IR')} ${settings.currency} برای «${txn.customerName}» ثبت شد.`
    );
  };

  const handleDeleteCustomerTransaction = (txnId: string) => {
    if (
      currentUser &&
      (isReadOnlyUser(currentUser) ||
        isWarehouseUser(currentUser) ||
        (!canUserModifyCustomers(currentUser) && !canUserSettleInvoice(currentUser)))
    ) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف تراکنش مالی را ندارد.');
      return;
    }
    const txn = customerTransactions.find((t: any) => t.id === txnId);
    StorageService.deleteCustomerTransaction(txnId);
    const updated = StorageService.getCustomerTransactions();
    setCustomerTransactions(updated);

    StorageService.logActivity({
      category: 'customer',
      actionType: 'delete_customer_transaction',
      actionTitle: 'حذف تراکنش مالی مشتری',
      details: `حذف سند مالی به مبلغ ${txn?.amount.toLocaleString('fa-IR') || '-'} ${settings.currency} از پرونده «${txn?.customerName || '-'}»`,
      severity: 'critical',
      entityType: 'transaction',
      entityId: txnId,
      entityLabel: txn?.customerName || txnId,
      metadata: {
        type: txn?.type || null,
        amount: txn?.amount ?? null,
        customerName: txn?.customerName || null,
      },
    });

    showToast('سند مالی مورد نظر حذف شد.');
  };

  return {
    handleBulkUpdateProducts,
    handleSaveProduct,
    handleDeleteProduct,
    handleAdjustStock,
    handleImportProducts,
    handleImportCustomers,
    handleSaveCustomer,
    handleAddNewCustomerQuick,
    handleDeleteCustomer,
    handleSelectCustomerForInvoice,
    handleSaveCustomerTransaction,
    handleDeleteCustomerTransaction,
  };
}
