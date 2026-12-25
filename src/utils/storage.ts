import { categoryMethods } from './storage/categoryMethods';
import { preferenceMethods } from './storage/preferenceMethods';
import { exitSlipMethods } from './storage/exitSlipMethods';
import { vehicleMethods } from './storage/vehicleMethods';
import { activityMethods } from './storage/activityMethods';
import { directTransferMethods } from './storage/directTransferMethods';
import { 
  Product, 
  Customer, 
  Invoice, 
  InvoiceItem,
  StockMovement, 
  StockMovementType,
  StoreSettings, 
  AppUser, 
  UserRole, 
  UserPermissions, 
  ExitSlipData, 
  ExitSlipPrintRecord, 
  ExitSlipDeliveryBatch,
  ExitSlipDeliveryItemQty,
  PaymentMethod,
  PurchaseInvoice,
  InboundReceipt,
  InvoiceShareLink,
  ActivityLog,
  ActivityLogSeverity,
  ActivityActionCategory,
  ServerBackupInfo,
  DirectTransfer,
  DirectTransferItem,
  DirectTransferReturnRecord,
  SavedVehicle,
  CustomerTransaction,
  CustomerLedgerEntry,
  PublicCustomerRemittance,
  PublicCustomerDeposit,
  PublicCustomerLedger,
  DEFAULT_PRINT_LAYOUT,
  PrintLayoutSettings,
  UserMessage,
  MessageRecipientOption
} from '../types';
import { getCurrentJalaliDate, getCurrentJalaliTime, jalaliToGregorian, toEnglishDigits } from './jalali';
import {
  ensureProductCodesAndBarcodes,
  generateNextProductCode,
  generateProductBarcode,
  generateVariantCode,
  generateVariantBarcode,
  generateNextInvoiceNumber,
  generateNextExitSlipNumber,
  generateNextInboundReceiptNumber,
  generateNextPurchaseInvoiceNumber,
  generateNextTransferNumber,
  renameCategoryCode,
} from './codeGenerator';
import { apiFetch, hasAuthToken, waitForSessionReady } from './authClient';
import { normalizeSearchText } from './searchHelper';
import { hasPhysicalGoods, isPureServiceInvoice } from './serviceHelper';
import { getExitSlipItemProgress, roundExitQty } from './exitSlipHelper';
import { optimizeLogoDataUrl } from './imageOptimize';

import {
  isReadOnlyRole,
  LOCAL_ACTIVITY_LOGS_LIMIT,
  LOCAL_TOMBSTONE_LIMIT,
  LEGACY_DUPLICATE_KEYS,
  safeLocalStorageGet,
  safeLocalStorageSet,
  safeLocalStorageRemove,
  compactProductsForLocalStorage,
  compactSettingsForLocalStorage,
  filterNonDuplicateExitSlipLogs,
} from './storage/localCache';
import {
  PAYMENT_METHOD_LABELS,
  STORAGE_KEYS,
  InvoicePrintPreferences,
  ExitSlipPrintPreferences,
  ExportModalPreferences,
  AppTombstones,
  DEFAULT_ROLE_PERMISSIONS,
  normalizeUserPermissions,
  canUserViewBuyPrices,
  normalizeCategoryName,
  categoryKey,
  COMMON_PRODUCT_UNITS,
  ROLE_LABELS,
} from './storage/constants';
import {
  initialUsers,
  initialProducts,
  initialCustomers,
  initialInvoices,
  initialPurchaseInvoices,
  initialInboundReceipts,
  initialMovements,
  initialSettings,
  initialActivityLogs,
  initialDirectTransfers,
  initialSavedVehicles,
} from './storage/seedData';
import {
  detectClientDeviceInfo,
  inferClientLogSeverity,
  mergeActivityLogsClient,
} from './storage/activityHelpers';
import { buildCustomerLedgerHelper } from './storage/customerLedger';
import {
  buildInvoicePublicUrlHelper,
  generateOrUpdateShareLinkHelper,
  revokeShareLinkHelper,
  fetchPublicInvoiceHelper,
} from './storage/publicShare';

export {
  PAYMENT_METHOD_LABELS,
  DEFAULT_ROLE_PERMISSIONS,
  normalizeUserPermissions,
  canUserViewBuyPrices,
  normalizeCategoryName,
  categoryKey,
  COMMON_PRODUCT_UNITS,
  ROLE_LABELS,
  inferClientLogSeverity,
  initialSavedVehicles,
};
export type {
  InvoicePrintPreferences,
  ExitSlipPrintPreferences,
  ExportModalPreferences,
  AppTombstones,
};

export const StorageService = {
  _listeners: [] as Array<() => void>,
  _lastServerRevision: 0,
  _lastServerChecksum: '',
  _sessionEpoch: 0,
  _lastLocalSettingsSaveTime: 0,
  _lastLocalExitSlipSaveTime: 0,
  _inFlightPushCount: 0,
  _pushChain: Promise.resolve(true) as Promise<boolean>,
  _pendingPushPayload: {} as Record<string, any>,
  _pushTimer: null as any,
  _fullActivityLogsCache: null as ActivityLog[] | null,

  getSessionEpoch(): number {
    return this._sessionEpoch;
  },

  subscribe(fn: () => void) {
    this._listeners.push(fn);
    return () => {
      this._listeners = this._listeners.filter((l) => l !== fn);
    };
  },

  notifyChange() {
    this._listeners.forEach((fn) => {
      try {
        fn();
      } catch (err) {
        console.error('Listener notify error:', err);
      }
    });
  },

  // Track deleted items across all entities to prevent zombie rebirth during sync
  getDeletedTombstones(): AppTombstones {
    const emptyTombstones: AppTombstones = {
      invoices: [],
      products: [],
      customers: [],
      purchaseInvoices: [],
      inboundReceipts: [],
      directTransfers: [],
      savedVehicles: [],
      customerTransactions: [],
      users: [],
      categories: [],
    };

    try {
      const raw = safeLocalStorageGet(STORAGE_KEYS.TOMBSTONES);
      let tombstones: AppTombstones = emptyTombstones;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          tombstones = { ...emptyTombstones, ...parsed };
        }
      }

      // One-time migration from legacy redundant DELETED_INVOICES key
      const legacyInvoices = safeLocalStorageGet(STORAGE_KEYS.DELETED_INVOICES);
      if (legacyInvoices) {
        try {
          const arr = JSON.parse(legacyInvoices);
          if (Array.isArray(arr) && arr.length > 0) {
            const set = new Set([...(tombstones.invoices || []), ...arr]);
            tombstones.invoices = Array.from(set).slice(-LOCAL_TOMBSTONE_LIMIT);
            safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(tombstones));
          }
        } catch {}
        safeLocalStorageRemove(STORAGE_KEYS.DELETED_INVOICES);
      }

      return tombstones;
    } catch {
      return emptyTombstones;
    }
  },

  getDeletedInvoiceIds(): Set<string> {
    const tombstones = this.getDeletedTombstones();
    return new Set<string>(tombstones.invoices || []);
  },

  recordTombstone(entityType: keyof AppTombstones, id: string | string[]) {
    try {
      const ids = (Array.isArray(id) ? id : [id]).filter(Boolean).map((i) => String(i).trim());
      if (ids.length === 0) return;

      const current = this.getDeletedTombstones();
      const list = new Set(current[entityType] || []);
      ids.forEach((item) => list.add(item));
      current[entityType] = Array.from(list).slice(-LOCAL_TOMBSTONE_LIMIT);

      safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(current));

      // Fire dedicated instant delete API to central server
      const apiTypeMap: Record<keyof AppTombstones, string> = {
        invoices: 'invoice',
        products: 'product',
        customers: 'customer',
        purchaseInvoices: 'purchaseInvoice',
        inboundReceipts: 'inboundReceipt',
        directTransfers: 'directTransfer',
        savedVehicles: 'savedVehicle',
        customerTransactions: 'customerTransaction',
        users: 'user',
        categories: 'category',
      };

      const activeRole = this.getCurrentUser()?.role;
      if (isReadOnlyRole(activeRole) || activeRole === 'warehouse') {
        return;
      }

      ids.forEach((itemId) => {
        apiFetch('/api/db/delete-item', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
          body: JSON.stringify({ type: apiTypeMap[entityType] || entityType, id: itemId }),
        })
          .then((res) => res.json())
          .then((json) => {
            if (json?.revision && typeof json.revision === 'number') {
              const prevRev = this._lastServerRevision;
              if (prevRev > 0 && json.revision === prevRev + 1) {
                this._lastServerRevision = json.revision;
                if (json?.checksum) {
                  this._lastServerChecksum = json.checksum;
                }
              } else {
                this._lastServerChecksum = '';
                setTimeout(() => {
                  this.syncFromServer(true);
                }, 0);
              }
            }
          })
          .catch(() => {});
      });
    } catch (e) {
      console.error('Failed to record tombstone:', e);
    }
  },

  markInvoiceDeleted(invoiceIds: string | string[]) {
    try {
      const ids = (Array.isArray(invoiceIds) ? invoiceIds : [invoiceIds]).filter(Boolean).map((i) => String(i).trim());
      this.recordTombstone('invoices', ids);

      const delSet = this.getDeletedInvoiceIds();
      const remaining = this.getInvoices().filter((inv) => !delSet.has(inv.id));
      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(remaining));

      // Also clean up local exit slips
      const logs = this.getExitSlipLogs();
      let logsChanged = false;
      ids.forEach((id) => {
        if (logs[id]) {
          delete logs[id];
          logsChanged = true;
        }
      });
      if (logsChanged) {
        const extraSlips = filterNonDuplicateExitSlipLogs(logs, remaining);
        safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(extraSlips));
      }

      this.pushToServer({
        deletedInvoiceIds: Array.from(delSet),
        tombstones: this.getDeletedTombstones(),
        invoices: remaining,
        ...(logsChanged ? { exitSlipLogs: logs } : {}),
      });
      this.notifyChange();
    } catch {}
  },

  // Coalesced / debounced push to server for rapid sequential updates
  queuePushToServer(partialPayload?: Record<string, any>) {
    if (partialPayload) {
      this._pendingPushPayload = {
        ...this._pendingPushPayload,
        ...partialPayload,
      };
    }
    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
    }
    this._pushTimer = setTimeout(() => {
      this._pushTimer = null;
      const toSend = { ...this._pendingPushPayload };
      this._pendingPushPayload = {};
      this.pushToServer(toSend);
    }, 60);
  },

  // Atomic multi-entity save for invoice workflows (Invoice + Stock deduction + Kardex movements + Exit Slips + Logs)
  saveInvoiceTransaction(params: {
    invoices: Invoice[];
    products?: Product[];
    movements?: StockMovement[];
    customers?: Customer[];
    activityLogs?: ActivityLog[];
    exitSlipLogs?: Record<string, ExitSlipData>;
  }) {
    const effectiveProducts = params.products || this.getProducts();
    let finalInvoices = params.invoices;

    if (params.products) {
      const { products: ensuredProducts } = ensureProductCodesAndBarcodes(params.products);
      safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(compactProductsForLocalStorage(ensuredProducts)));
      params.products = ensuredProducts;
    }

    // Reconcile exitSlipLogs & invoice.exitSlip atomically alongside invoices
    let resolvedExitSlipLogs = params.exitSlipLogs
      ? { ...params.exitSlipLogs }
      : { ...this.getExitSlipLogs() };

    if (finalInvoices) {
      const delSet = this.getDeletedInvoiceIds();
      let exitLogsChanged = Boolean(params.exitSlipLogs);

      // Remove slips for deleted or proforma or pure-service invoices
      const activeIds = new Set(finalInvoices.map((i) => i.id));
      for (const existingId of Object.keys(resolvedExitSlipLogs)) {
        if (delSet.has(existingId) || !activeIds.has(existingId)) {
          delete resolvedExitSlipLogs[existingId];
          exitLogsChanged = true;
        }
      }

      const physicalRegularInvoices = finalInvoices.filter(
        (inv) => !inv.isProforma && !delSet.has(inv.id) && hasPhysicalGoods(inv, effectiveProducts)
      );

      finalInvoices = finalInvoices.map((inv) => {
        if (inv.isProforma || delSet.has(inv.id) || !hasPhysicalGoods(inv, effectiveProducts)) {
          if (resolvedExitSlipLogs[inv.id]) {
            delete resolvedExitSlipLogs[inv.id];
            exitLogsChanged = true;
          }
          if (inv.exitSlip) {
            const { exitSlip: _removed, ...restInv } = inv;
            return restInv;
          }
          return inv;
        }

        const existingLog = resolvedExitSlipLogs[inv.id];
        const slipNum =
          existingLog?.slipNumber ||
          inv.exitSlip?.slipNumber ||
          generateNextExitSlipNumber(resolvedExitSlipLogs, physicalRegularInvoices);
        const mergedLog: ExitSlipData = {
          ...(inv.exitSlip || {}),
          ...(existingLog || {}),
          invoiceId: inv.id,
          slipNumber: slipNum,
          printCount: existingLog?.printCount ?? inv.exitSlip?.printCount ?? 0,
          history: existingLog?.history ?? inv.exitSlip?.history ?? [],
        };
        if (
          !existingLog ||
          existingLog.slipNumber !== mergedLog.slipNumber ||
          inv.exitSlip?.slipNumber !== mergedLog.slipNumber
        ) {
          resolvedExitSlipLogs[inv.id] = mergedLog;
          exitLogsChanged = true;
        }
        return {
          ...inv,
          exitSlip: mergedLog,
        };
      });

      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(finalInvoices));
      if (exitLogsChanged || params.exitSlipLogs) {
        const extraSlips = filterNonDuplicateExitSlipLogs(resolvedExitSlipLogs, finalInvoices);
        safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(extraSlips));
        this._lastLocalExitSlipSaveTime = Date.now();
      }
    } else if (params.exitSlipLogs) {
      const extraSlips = filterNonDuplicateExitSlipLogs(resolvedExitSlipLogs, this.getInvoices());
      safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(extraSlips));
      this._lastLocalExitSlipSaveTime = Date.now();
    }

    if (params.movements) {
      safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(params.movements));
    }
    if (params.customers) {
      safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(params.customers));
    }
    if (params.activityLogs) {
      this._fullActivityLogsCache = params.activityLogs;
      safeLocalStorageSet(
        STORAGE_KEYS.ACTIVITY_LOGS,
        JSON.stringify(params.activityLogs.slice(0, LOCAL_ACTIVITY_LOGS_LIMIT))
      );
    }

    // Cancel any debounced partial pushes and perform one consolidated atomic push
    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
      this._pushTimer = null;
    }
    const deletedArr = Array.from(this.getDeletedInvoiceIds());
    const payload: Record<string, any> = {
      invoices: finalInvoices,
      exitSlipLogs: resolvedExitSlipLogs,
      deletedInvoiceIds: deletedArr,
      ...this._pendingPushPayload,
    };
    if (params.products) payload.products = params.products;
    if (params.movements) payload.movements = params.movements;
    if (params.customers) payload.customers = params.customers;
    if (params.activityLogs) payload.activityLogs = params.activityLogs;
    this._pendingPushPayload = {};

    this.pushToServer(payload);
    this.notifyChange();
  },

  // Atomic multi-entity save for purchase & inbound receipt workflows (Categories + Products + Movements + Receipts + Purchases + Tombstones)
  saveInboundTransaction(params: {
    categories?: string[];
    revivedCategoryNames?: string[];
    products?: Product[];
    movements?: StockMovement[];
    inboundReceipts?: InboundReceipt[];
    purchaseInvoices?: PurchaseInvoice[];
    deletedInboundReceiptIds?: string[];
    deletedPurchaseInvoiceIds?: string[];
  }) {
    const tombstones = this.getDeletedTombstones();
    let tombstonesChanged = false;

    const normalizedRevived = (params.revivedCategoryNames || [])
      .map((n) => normalizeCategoryName(n))
      .filter(Boolean);
    if (normalizedRevived.length > 0 && Array.isArray(tombstones.categories) && tombstones.categories.length > 0) {
      const reviveKeySet = new Set(normalizedRevived.map((n) => categoryKey(n)));
      const filteredCatTombstones = tombstones.categories.filter((c) => !reviveKeySet.has(categoryKey(c)));
      if (filteredCatTombstones.length !== tombstones.categories.length) {
        tombstones.categories = filteredCatTombstones;
        tombstonesChanged = true;
      }
    }

    const delReceiptIds = (params.deletedInboundReceiptIds || []).map((id) => String(id).trim()).filter(Boolean);
    if (delReceiptIds.length > 0) {
      const receiptDelSet = new Set(tombstones.inboundReceipts || []);
      delReceiptIds.forEach((id) => receiptDelSet.add(id));
      tombstones.inboundReceipts = Array.from(receiptDelSet).slice(-2000);
      tombstonesChanged = true;
    }

    const delPurchaseIds = (params.deletedPurchaseInvoiceIds || []).map((id) => String(id).trim()).filter(Boolean);
    if (delPurchaseIds.length > 0) {
      const purchaseDelSet = new Set(tombstones.purchaseInvoices || []);
      delPurchaseIds.forEach((id) => purchaseDelSet.add(id));
      tombstones.purchaseInvoices = Array.from(purchaseDelSet).slice(-2000);
      tombstonesChanged = true;
    }

    let cleanCategories: string[] | undefined;
    if (params.categories) {
      const defaultKey = categoryKey('عمومی');
      const catDelSet = new Set(
        (tombstones.categories || [])
          .map((c) => categoryKey(c))
          .filter((k) => Boolean(k) && k !== defaultKey)
      );
      const seenLower = new Set<string>();
      cleanCategories = [];
      for (const rawCat of params.categories) {
        const trimmed = normalizeCategoryName(rawCat);
        if (!trimmed) continue;
        const lower = trimmed.toLowerCase();
        if (lower !== defaultKey && catDelSet.has(lower)) continue;
        if (seenLower.has(lower)) continue;
        seenLower.add(lower);
        cleanCategories.push(lower === defaultKey ? 'عمومی' : trimmed);
      }
      if (!seenLower.has(defaultKey)) {
        cleanCategories.unshift('عمومی');
      }
    }

    let ensuredProducts: Product[] | undefined;
    if (params.products) {
      const prodDelSet = new Set(tombstones.products || []);
      const cleanProducts = params.products.filter((p) => !prodDelSet.has(p.id));
      ensuredProducts = ensureProductCodesAndBarcodes(cleanProducts).products;
    }

    let cleanReceipts: InboundReceipt[] | undefined;
    if (params.inboundReceipts) {
      const inbDelSet = new Set(tombstones.inboundReceipts || []);
      cleanReceipts = params.inboundReceipts.filter((r) => !inbDelSet.has(r.id));
    }

    let cleanPurchases: PurchaseInvoice[] | undefined;
    if (params.purchaseInvoices) {
      const purchDelSet = new Set(tombstones.purchaseInvoices || []);
      cleanPurchases = params.purchaseInvoices.filter((p) => !purchDelSet.has(p.id));
    }

    if (tombstonesChanged) {
      safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(tombstones));
    }
    if (cleanCategories) {
      safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(cleanCategories));
    }
    if (ensuredProducts) {
      safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(compactProductsForLocalStorage(ensuredProducts)));
    }
    if (params.movements) {
      safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(params.movements));
    }
    if (cleanReceipts) {
      safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(cleanReceipts));
    }
    if (cleanPurchases) {
      safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(cleanPurchases));
    }

    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
      this._pushTimer = null;
    }

    const payload: Record<string, any> = {
      ...this._pendingPushPayload,
      tombstones,
    };
    if (cleanCategories) payload.categories = cleanCategories;
    if (normalizedRevived.length > 0) payload.reviveCategories = normalizedRevived;
    if (ensuredProducts) payload.products = ensuredProducts;
    if (params.movements) payload.movements = params.movements;
    if (cleanReceipts) payload.inboundReceipts = cleanReceipts;
    if (cleanPurchases) payload.purchaseInvoices = cleanPurchases;
    this._pendingPushPayload = {};

    this.pushToServer(payload);
    this.notifyChange();
  },

  // Pure in-memory helpers for atomic inbound/purchase workflows (zero intermediate localStorage or server writes)
  prepareProductUpsert(
    state: { products: Product[]; categories: string[]; revivedCategoryNames: string[] },
    productData: Partial<Product> & { name: string },
    priceNote = 'ویرایش و بروزرسانی قیمت خرید کالا'
  ): Product {
    const cleanName = String(productData.name || '').replace(/\s+/g, ' ').trim();
    const cleanCatRaw = normalizeCategoryName(productData.category) || 'عمومی';
    const existingCat = state.categories.find((c) => categoryKey(c) === categoryKey(cleanCatRaw));
    const cleanCat = existingCat || cleanCatRaw;
    if (!existingCat) {
      state.categories = [...state.categories, cleanCat];
    }
    if (!state.revivedCategoryNames.some((c) => categoryKey(c) === categoryKey(cleanCat))) {
      state.revivedCategoryNames = [...state.revivedCategoryNames, cleanCat];
    }

    const nowShamsi = getCurrentJalaliDate();
    if (productData.id) {
      const idx = state.products.findIndex((p) => p.id === productData.id);
      if (idx >= 0) {
        const existing = state.products[idx];
        const hasVars = Boolean(existing.hasVariants && existing.variants && existing.variants.length > 0);
        const oldBuy = Number(existing.buyPrice ?? existing.purchasePrice) || 0;
        const oldSell = Number(existing.sellPrice) || 0;
        const oldWholesale = Number(existing.wholesalePrice) || 0;

        const newBuy =
          productData.buyPrice !== undefined ? Math.max(0, Number(productData.buyPrice) || 0) : oldBuy;
        const newSell =
          productData.sellPrice !== undefined ? Math.max(0, Number(productData.sellPrice) || 0) : oldSell;
        const newWholesale =
          productData.wholesalePrice !== undefined
            ? Math.max(0, Number(productData.wholesalePrice) || 0) || undefined
            : existing.wholesalePrice;

        const newStock = hasVars
          ? (Array.isArray(productData.variants) ? productData.variants : existing.variants || []).reduce(
              (sum, v) => sum + (Number(v.stock) || 0),
              0
            )
          : Math.max(0, Number(productData.stock ?? existing.stock) || 0);

        const prevHistory = Array.isArray(existing.priceHistory) ? [...existing.priceHistory] : [];
        const priceChanged =
          newBuy !== oldBuy || newSell !== oldSell || (newWholesale || 0) !== oldWholesale;
        if (priceChanged && (newBuy > 0 || newSell > 0)) {
          prevHistory.unshift({
            id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            date: nowShamsi,
            buyPrice: newBuy,
            sellPrice: newSell,
            wholesalePrice: newWholesale,
            note: priceNote,
          });
        }

        const otherProducts = state.products.filter((p) => p.id !== existing.id);
        let nextCode = (productData.code !== undefined ? productData.code : existing.code || '').trim();
        if (!nextCode) {
          nextCode = generateNextProductCode(otherProducts, cleanCat, state.categories);
        }
        let nextBarcode = (productData.barcode !== undefined ? productData.barcode : existing.barcode || '').trim();
        if (!nextBarcode) {
          nextBarcode = generateProductBarcode(nextCode, otherProducts);
        }

        const savedProduct: Product = {
          ...existing,
          ...productData,
          code: nextCode,
          barcode: nextBarcode,
          name: cleanName || existing.name,
          category: cleanCat,
          unit: normalizeCategoryName(productData.unit || existing.unit || 'عدد') || 'عدد',
          buyPrice: newBuy,
          purchasePrice: newBuy,
          sellPrice: newSell,
          wholesalePrice: newWholesale,
          stock: newStock,
          minStockAlert: Math.max(0, Number(productData.minStockAlert ?? existing.minStockAlert) || 0),
          priceHistory: prevHistory.slice(0, 30),
          updatedAt: nowShamsi,
        };

        state.products = state.products.map((p, i) => (i === idx ? savedProduct : p));
        return savedProduct;
      }
    }

    const initBuy = Math.max(0, Number(productData.buyPrice) || 0);
    const initSell = Math.max(0, Number(productData.sellPrice) || 0);
    const initWholesale = productData.wholesalePrice ? Math.max(0, Number(productData.wholesalePrice)) : undefined;
    const initStock = Math.max(0, Number(productData.stock) || 0);
    const finalCode =
      (productData.code || '').trim() || generateNextProductCode(state.products, cleanCat, state.categories);
    const finalBarcode =
      (productData.barcode || '').trim() || generateProductBarcode(finalCode, state.products);

    let finalVariants = productData.variants;
    if (productData.hasVariants && Array.isArray(productData.variants) && productData.variants.length > 0) {
      finalVariants = productData.variants.map((v, vIdx) => ({
        ...v,
        code: v.code && v.code.trim() ? v.code.trim() : generateVariantCode(finalCode, vIdx + 1, v.name),
        barcode: v.barcode && v.barcode.trim() ? v.barcode.trim() : generateVariantBarcode(finalCode, vIdx + 1, state.products),
      }));
    }

    const newProduct: Product = {
      id: productData.id || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: finalCode,
      barcode: finalBarcode,
      name: cleanName,
      category: cleanCat,
      unit: normalizeCategoryName(productData.unit || 'عدد') || 'عدد',
      buyPrice: initBuy,
      purchasePrice: initBuy,
      sellPrice: initSell,
      wholesalePrice: initWholesale,
      hasVariants: productData.hasVariants,
      variants: finalVariants,
      stock: initStock,
      minStockAlert: Math.max(0, Number(productData.minStockAlert ?? 5) || 0),
      description: productData.description || '',
      priceHistory:
        initBuy > 0 || initSell > 0
          ? [
              {
                id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                date: nowShamsi,
                buyPrice: initBuy,
                sellPrice: initSell,
                wholesalePrice: initWholesale,
                note: 'ثبت اولیه در تعریف سریع کالا',
              },
            ]
          : [],
      updatedAt: nowShamsi,
    };

    state.products = [newProduct, ...state.products];
    return newProduct;
  },

  prepareStockAdjustment(
    state: { products: Product[]; movements: StockMovement[] },
    productId: string,
    type: StockMovementType,
    quantity: number,
    note?: string,
    referenceInvoice?: string,
    variantId?: string,
    variantName?: string
  ): boolean {
    const absQuantity = Math.abs(Number(quantity) || 0);
    if (absQuantity === 0) return false;

    const prodIdx = state.products.findIndex((p) => p.id === productId);
    if (prodIdx < 0) return false;

    const prod = { ...state.products[prodIdx] };
    const isAdding = type === 'purchase' || type === 'return' || (type === 'adjustment' && quantity > 0);
    const hasVars = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
    const today = getCurrentJalaliDate();

    let newStock = Number(prod.stock) || 0;
    let actualDelta = 0;
    let matchedVariantId: string | undefined;
    let matchedVariantName: string | undefined;

    if (hasVars && prod.variants) {
      let targetIdx = variantId ? prod.variants.findIndex((v) => v.id === variantId) : -1;
      if (targetIdx === -1 && !variantId && prod.variants.length === 1) {
        targetIdx = 0;
      }
      if (targetIdx === -1 && variantName && variantName.trim()) {
        const normalized = variantName.trim().toLowerCase();
        targetIdx = prod.variants.findIndex((v) => String(v.name || '').trim().toLowerCase() === normalized);
      }
      if (targetIdx === -1) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('sepehr-toast', {
              detail: { message: `⚠️ تنوع کالای «${prod.name}» مشخص یا یافت نشد و موجودی تغییر نکرد.` },
            })
          );
        }
        return false;
      }
      const targetVariant = prod.variants[targetIdx];
      const oldVStock = Number(targetVariant.stock) || 0;
      const newVStock = isAdding ? oldVStock + absQuantity : Math.max(0, oldVStock - absQuantity);
      actualDelta = newVStock - oldVStock;
      matchedVariantId = targetVariant.id;
      matchedVariantName = targetVariant.name;

      prod.variants = prod.variants.map((v, idx) =>
        idx === targetIdx ? { ...v, stock: newVStock } : v
      );
      newStock = prod.variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    } else {
      const oldStock = Number(prod.stock) || 0;
      newStock = isAdding ? oldStock + absQuantity : Math.max(0, oldStock - absQuantity);
      actualDelta = newStock - oldStock;
    }

    prod.stock = newStock;
    prod.updatedAt = today;
    state.products = state.products.map((p, idx) => (idx === prodIdx ? prod : p));

    if (actualDelta !== 0) {
      const newMovement: StockMovement = {
        id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: prod.id,
        productName: matchedVariantName ? `${prod.name} (${matchedVariantName})` : prod.name,
        variantId: matchedVariantId,
        variantName: matchedVariantName,
        type,
        quantity: actualDelta,
        remainingStock: newStock,
        date: today,
        note:
          note ||
          `${actualDelta > 0 ? 'ورود به انبار' : 'خروج از انبار'}${
            matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''
          }`,
        invoiceId: referenceInvoice,
      };
      state.movements = [newMovement, ...state.movements];
    }

    return true;
  },

  // Asynchronously sync local changes to centralized server database (strictly serialized queue to prevent revision races)
  async pushToServer(customPayload?: any): Promise<boolean> {
    if (!hasAuthToken()) {
      const ready = await waitForSessionReady();
      if (!ready) {
        return false;
      }
    }
    // Read-only accountant & warehouse roles must never push mutations to the server
    if (isReadOnlyRole(this.getCurrentUser()?.role)) {
      return false;
    }

    const executePush = async (): Promise<boolean> => {
      this._inFlightPushCount++;
      try {
        const tombstones = this.getDeletedTombstones();
        const baseRevision = this._lastServerRevision > 0 ? this._lastServerRevision : undefined;
        const payload = customPayload
          ? { deletedInvoiceIds: tombstones.invoices, tombstones, ...(baseRevision ? { baseRevision } : {}), ...customPayload }
          : {
              products: this.getProducts(),
              customers: this.getCustomers(),
              invoices: this.getInvoices(),
              purchaseInvoices: this.getPurchaseInvoices(),
              inboundReceipts: this.getInboundReceipts(),
              movements: this.getMovements(),
              settings: this.getSettings(),
              users: this.getUsers(),
              exitSlipLogs: this.getExitSlipLogs(),
              activityLogs: this.getActivityLogs(),
              directTransfers: this.getDirectTransfers(),
              savedVehicles: this.getSavedVehicles(),
              customerTransactions: this.getCustomerTransactions(),
              categories: this.getCategories(),
              deletedInvoiceIds: tombstones.invoices,
              tombstones,
              ...(baseRevision ? { baseRevision } : {}),
            };
        const res = await apiFetch('/api/db', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
          body: JSON.stringify(payload),
        });
        const json = await res.json().catch(() => null);
        if (res.ok && json && json.success) {
          if (json.mergedConcurrentWrite) {
            this._lastServerChecksum = '';
            setTimeout(() => {
              this.syncFromServer(true);
            }, 0);
          } else {
            if (typeof json.revision === 'number') this._lastServerRevision = json.revision;
            if (json.checksum) this._lastServerChecksum = json.checksum;
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sepehr-server-sync-success'));
          }
          return true;
        }
        if (typeof window !== 'undefined' && (res.status === 400 || res.status === 403) && json?.message) {
          window.dispatchEvent(
            new CustomEvent('sepehr-server-sync-error', {
              detail: { status: res.status, message: String(json.message) },
            })
          );
        }
        return false;
      } catch {
        // Local copy is safe in localStorage when offline or server unreachable
        return false;
      } finally {
        this._inFlightPushCount = Math.max(0, this._inFlightPushCount - 1);
      }
    };

    const queued = this._pushChain.then(executePush, executePush);
    this._pushChain = queued.catch(() => false);
    return queued;
  },

  // Fetch updated records from server and sync into local storage with Zero-Loss Protection & Cache Busting
  async syncFromServer(force: boolean = false, isRestore: boolean = false): Promise<boolean> {
    const requestEpoch = this._sessionEpoch;
    if (!hasAuthToken()) {
      const ready = await waitForSessionReady();
      if (!ready || requestEpoch !== this._sessionEpoch) {
        return false;
      }
    }
    // Skip background sync while a local write is actively in flight (unless forced or restoring)
    if (!force && !isRestore && this._inFlightPushCount > 0) {
      return false;
    }
    try {
      const canUseDeltaCheck =
        !force &&
        !isRestore &&
        this._lastServerRevision > 0 &&
        Boolean(this._lastServerChecksum);
      const syncParams = new URLSearchParams({ _t: String(Date.now()) });
      if (canUseDeltaCheck) {
        syncParams.set('knownRev', String(this._lastServerRevision));
        syncParams.set('knownChecksum', this._lastServerChecksum);
      }
      const res = await apiFetch(`/api/db?${syncParams.toString()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache',
        },
      });
      if (!res.ok || requestEpoch !== this._sessionEpoch) return false;
      const json = await res.json();
      if (requestEpoch !== this._sessionEpoch) return false;
      if (json && json.success && json.unchanged) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('sepehr-server-sync-success'));
        }
        return false;
      }
      if (json && json.success && json.data) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('sepehr-server-sync-success'));
        }
        const d = json.data;
        const serverRevision = typeof d.revision === 'number' ? d.revision : 0;
        const serverChecksum = d.checksum || '';

        // If server data hasn't changed since last sync or local push, skip overwrite (unless forced on restore)
        if (
          !force &&
          !isRestore &&
          this._lastServerRevision > 0 &&
          serverRevision > 0 &&
          serverRevision === this._lastServerRevision &&
          serverChecksum === this._lastServerChecksum
        ) {
          return false;
        }

        // Protect local settings if recently saved (e.g. within last 10 seconds), unless forced or restoring
        const isRecentSave = !force && !isRestore && Date.now() - this._lastLocalSettingsSaveTime < 10000;
        const isRecentExitSlipSave = !force && !isRestore && (this._inFlightPushCount > 0 || Date.now() - this._lastLocalExitSlipSaveTime < 10000);

        let hasAnyUpdate = false;

        // 1. Synchronize server-wide tombstones across all entities
        // On restore (isRestore = true), replace local tombstones with server tombstones and strip any active IDs in restored data
        const localTombstones: AppTombstones = isRestore
          ? {
              invoices: [],
              products: [],
              customers: [],
              purchaseInvoices: [],
              inboundReceipts: [],
              directTransfers: [],
              savedVehicles: [],
              customerTransactions: [],
              users: [],
              categories: [],
            }
          : this.getDeletedTombstones();
        let tombstonesUpdated = isRestore;

        const activeIdsInServer = {
          invoices: new Set(Array.isArray(d.invoices) ? d.invoices.map((x: any) => x?.id).filter(Boolean) : []),
          products: new Set(Array.isArray(d.products) ? d.products.map((x: any) => x?.id).filter(Boolean) : []),
          customers: new Set(Array.isArray(d.customers) ? d.customers.map((x: any) => x?.id).filter(Boolean) : []),
          purchaseInvoices: new Set(Array.isArray(d.purchaseInvoices) ? d.purchaseInvoices.map((x: any) => x?.id).filter(Boolean) : []),
          inboundReceipts: new Set(Array.isArray(d.inboundReceipts) ? d.inboundReceipts.map((x: any) => x?.id).filter(Boolean) : []),
          directTransfers: new Set(Array.isArray(d.directTransfers) ? d.directTransfers.map((x: any) => x?.id).filter(Boolean) : []),
          savedVehicles: new Set(Array.isArray(d.savedVehicles) ? d.savedVehicles.map((x: any) => x?.id).filter(Boolean) : []),
          customerTransactions: new Set(Array.isArray(d.customerTransactions) ? d.customerTransactions.map((x: any) => x?.id).filter(Boolean) : []),
          users: new Set(Array.isArray(d.users) ? d.users.map((x: any) => x?.id).filter(Boolean) : []),
          categories: new Set(Array.isArray(d.categories) ? d.categories.map((c: string) => String(c).trim().toLowerCase()) : []),
        };

        const mergeList = (key: keyof AppTombstones, serverList: any) => {
          const activeSet = activeIdsInServer[key];
          const set = new Set(
            (localTombstones[key] || []).filter((id) =>
              key === 'categories' ? !activeSet.has(id.trim().toLowerCase()) : !activeSet.has(id.trim())
            )
          );
          if (Array.isArray(serverList)) {
            serverList.forEach((id: string) => {
              if (typeof id === 'string' && id.trim()) {
                const cleanId = id.trim();
                const isAlive = key === 'categories' ? activeSet.has(cleanId.toLowerCase()) : activeSet.has(cleanId);
                if (!isAlive && !set.has(cleanId)) {
                  set.add(cleanId);
                  tombstonesUpdated = true;
                }
              }
            });
          }
          const finalArr = Array.from(set).slice(-LOCAL_TOMBSTONE_LIMIT);
          if (finalArr.length !== (localTombstones[key] || []).length) {
            tombstonesUpdated = true;
          }
          localTombstones[key] = finalArr;
        };

        if (d.tombstones && typeof d.tombstones === 'object') {
          mergeList('invoices', d.tombstones.invoices);
          mergeList('products', d.tombstones.products);
          mergeList('customers', d.tombstones.customers);
          mergeList('purchaseInvoices', d.tombstones.purchaseInvoices);
          mergeList('inboundReceipts', d.tombstones.inboundReceipts);
          mergeList('directTransfers', d.tombstones.directTransfers);
          mergeList('savedVehicles', d.tombstones.savedVehicles);
          mergeList('customerTransactions', d.tombstones.customerTransactions);
          mergeList('users', d.tombstones.users);
          mergeList('categories', d.tombstones.categories);
        } else {
          // Still purify against active server entities
          (Object.keys(activeIdsInServer) as Array<keyof AppTombstones>).forEach((k) => mergeList(k, []));
        }

        if (Array.isArray(d.deletedInvoiceIds)) {
          mergeList('invoices', d.deletedInvoiceIds);
        }

        if (tombstonesUpdated) {
          safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(localTombstones));
          safeLocalStorageRemove(STORAGE_KEYS.DELETED_INVOICES);
        }

        const invDelSet = new Set(localTombstones.invoices);
        const prodDelSet = new Set(localTombstones.products);
        const custDelSet = new Set(localTombstones.customers);
        const purchDelSet = new Set(localTombstones.purchaseInvoices);
        const inbDelSet = new Set(localTombstones.inboundReceipts);
        const transDelSet = new Set(localTombstones.directTransfers);
        const vehDelSet = new Set(localTombstones.savedVehicles);
        const txnDelSet = new Set(localTombstones.customerTransactions || []);
        const usrDelSet = new Set(localTombstones.users);
        const catDelSet = new Set(localTombstones.categories.map((c) => c.toLowerCase()));

        // 2. Authoritative Data Synchronization with Tombstone Filtering
        if (Array.isArray(d.products)) {
          const cleanProducts = d.products.filter((p: Product) => !prodDelSet.has(p.id));
          safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(compactProductsForLocalStorage(cleanProducts)));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.customers)) {
          const cleanCustomers = d.customers.filter((c: Customer) => !custDelSet.has(c.id));
          safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(cleanCustomers));
          hasAnyUpdate = true;
        }

        let syncedInvoices: Invoice[] | null = null;
        if (Array.isArray(d.invoices)) {
          const finalInvoices = d.invoices.filter((inv: Invoice) => !invDelSet.has(inv.id));
          syncedInvoices = finalInvoices;
          safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(finalInvoices));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.purchaseInvoices)) {
          const cleanPurchases = d.purchaseInvoices.filter((p: PurchaseInvoice) => !purchDelSet.has(p.id));
          safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(cleanPurchases));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.inboundReceipts)) {
          const cleanInbound = d.inboundReceipts.filter((r: InboundReceipt) => !inbDelSet.has(r.id));
          safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(cleanInbound));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.movements)) {
          safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(d.movements));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.users)) {
          const cleanUsers = d.users.filter((u: AppUser) => !usrDelSet.has(u.id));
          safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(cleanUsers));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.userMessages)) {
          safeLocalStorageSet(STORAGE_KEYS.USER_MESSAGES, JSON.stringify(d.userMessages));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.messageRecipients)) {
          safeLocalStorageSet(STORAGE_KEYS.MESSAGE_RECIPIENTS, JSON.stringify(d.messageRecipients));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.directTransfers)) {
          const cleanTransfers = d.directTransfers.filter((t: DirectTransfer) => !transDelSet.has(t.id));
          safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify(cleanTransfers));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.savedVehicles)) {
          const cleanVehicles = d.savedVehicles.filter((v: any) => !vehDelSet.has(v.id));
          safeLocalStorageSet(STORAGE_KEYS.SAVED_VEHICLES, JSON.stringify(cleanVehicles));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.customerTransactions)) {
          const cleanTransactions = d.customerTransactions.filter((t: CustomerTransaction) => !txnDelSet.has(t.id));
          safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify(cleanTransactions));
          hasAnyUpdate = true;
        }

        if (d.settings && typeof d.settings === 'object') {
          const currentLocal = this.getSettings();
          const localUpdated = currentLocal.updatedAt ? new Date(currentLocal.updatedAt).getTime() : 0;
          const remoteUpdated = d.settings.updatedAt ? new Date(d.settings.updatedAt).getTime() : 0;

          const logged = this.getLoggedInUser();
          const canPushGlobalSettings = Boolean(
            logged && (logged.role === 'admin' || logged.permissions?.canAccessAdmin)
          );

          // Never revert genuinely newer local modifications back to older server defaults,
          // AND never let redacted/empty local secrets overwrite non-empty server secrets!
          if (!isRestore && (isRecentSave || (localUpdated > remoteUpdated && localUpdated > 0))) {
            const preservedSettings: StoreSettings = {
              ...initialSettings,
              ...d.settings,
              ...currentLocal,
              telegramBotToken: currentLocal.telegramBotToken?.trim()
                ? currentLocal.telegramBotToken
                : (d.settings.telegramBotToken || ''),
              aiApiKey: currentLocal.aiApiKey?.trim()
                ? currentLocal.aiApiKey
                : (d.settings.aiApiKey || ''),
              aiProfiles:
                canPushGlobalSettings && Array.isArray(currentLocal.aiProfiles)
                  ? currentLocal.aiProfiles
                  : Array.isArray(currentLocal.aiProfiles) && currentLocal.aiProfiles.length > 0
                  ? currentLocal.aiProfiles
                  : (Array.isArray(d.settings.aiProfiles) ? d.settings.aiProfiles : []),
              telegramBotTokenConfigured:
                d.settings.telegramBotTokenConfigured ??
                Boolean(currentLocal.telegramBotToken?.trim() || d.settings.telegramBotToken?.trim()),
              aiApiKeyConfigured:
                d.settings.aiApiKeyConfigured ??
                Boolean(currentLocal.aiApiKey?.trim() || d.settings.aiApiKey?.trim()),
            };
            if (Array.isArray(currentLocal.warehouses) && currentLocal.warehouses.length > 0) {
              preservedSettings.warehouses = currentLocal.warehouses;
            }
            safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(compactSettingsForLocalStorage(preservedSettings)));
            if (!isRecentSave && canPushGlobalSettings) {
              this.pushToServer({ settings: preservedSettings });
            }
          } else {
            const mergedSettings: StoreSettings = {
              ...initialSettings,
              ...currentLocal,
              ...d.settings,
            };
            if (Array.isArray(d.settings.warehouses) && d.settings.warehouses.length > 0) {
              mergedSettings.warehouses = d.settings.warehouses;
            } else if (Array.isArray(currentLocal.warehouses) && currentLocal.warehouses.length > 0) {
              mergedSettings.warehouses = currentLocal.warehouses;
            }
            safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(compactSettingsForLocalStorage(mergedSettings)));
            hasAnyUpdate = true;
          }
        }

        if (d.exitSlipLogs && typeof d.exitSlipLogs === 'object' && !Array.isArray(d.exitSlipLogs)) {
          const remoteLogs = (d.exitSlipLogs || {}) as Record<string, ExitSlipData>;
          const currentLocalLogs: Record<string, ExitSlipData> = isRecentExitSlipSave ? this.getExitSlipLogs() : {};
          const cleaned: Record<string, ExitSlipData> = {};
          // Only keep exit slips that belong to non-deleted invoices
          for (const [invId, slip] of Object.entries(remoteLogs)) {
            if (!invDelSet.has(invId)) {
              cleaned[invId] = slip;
            }
          }
          // Preserve any recently-issued local exit slip logs during concurrent sync
          if (isRecentExitSlipSave) {
            for (const [invId, localSlip] of Object.entries(currentLocalLogs)) {
              if (!invDelSet.has(invId) && !cleaned[invId]) {
                cleaned[invId] = localSlip;
              }
            }
          }
          const extraSlips = filterNonDuplicateExitSlipLogs(cleaned, syncedInvoices || this.getInvoices());
          safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(extraSlips));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.activityLogs)) {
          const active = this.getLoggedInUser();
          const canViewServerLogs = active && (active.role === 'admin' || active.permissions?.canAccessAdmin || active.permissions?.canManageUsers);
          if (canViewServerLogs) {
            const cleaned = mergeActivityLogsClient([], d.activityLogs);
            this._fullActivityLogsCache = cleaned;
            safeLocalStorageSet(
              STORAGE_KEYS.ACTIVITY_LOGS,
              JSON.stringify(cleaned.slice(0, LOCAL_ACTIVITY_LOGS_LIMIT))
            );
            hasAnyUpdate = true;
          }
        }

        if (Array.isArray(d.categories)) {
          const cleanCats = d.categories.filter((c: string) => !catDelSet.has(String(c).trim().toLowerCase()));
          safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(cleanCats));
          hasAnyUpdate = true;
        }

        this._lastServerRevision = serverRevision;
        this._lastServerChecksum = serverChecksum;
        if (hasAnyUpdate) {
          this.notifyChange();
        }
        return hasAnyUpdate;
      }
      return false;
    } catch {
      return false;
    }
  },

  // -------------------------------------------------------------
  // SERVER AUTOMATED & MANUAL BACKUP METHODS
  // -------------------------------------------------------------
  async getServerBackups(): Promise<{
    success: boolean;
    total: number;
    autoBackupIntervalHours: number;
    backups: ServerBackupInfo[];
  }> {
    try {
      const res = await apiFetch('/api/backups', { cache: 'no-store' });
      if (!res.ok) return { success: false, total: 0, autoBackupIntervalHours: 4, backups: [] };
      return await res.json();
    } catch {
      return { success: false, total: 0, autoBackupIntervalHours: 4, backups: [] };
    }
  },

  async inspectServerBackup(filename: string): Promise<{
    success: boolean;
    filename?: string;
    label?: string;
    trigger?: string;
    createdAt?: string;
    sizeBytes?: number;
    checksum?: string;
    checksumValid?: boolean;
    stats?: ServerBackupInfo['stats'];
    storeName?: string;
    message?: string;
  }> {
    try {
      const res = await apiFetch(`/api/backups/inspect/${encodeURIComponent(filename)}`, { cache: 'no-store' });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در بررسی مشخصات نسخه پشتیبان' };
    }
  },

  async pruneServerBackups(keepAutoCount = 5): Promise<{
    success: boolean;
    deletedCount?: number;
    message?: string;
    backups?: ServerBackupInfo[];
  }> {
    try {
      const res = await apiFetch('/api/backups/prune', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keepAutoCount }),
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در پاکسازی نسخه‌های قدیمی' };
    }
  },

  async createServerBackup(label?: string): Promise<{ success: boolean; message?: string; filename?: string; backups?: ServerBackupInfo[] }> {
    try {
      // First push latest client state so the server backup has 100% up-to-date data
      try {
        await this.pushToServer();
      } catch {}

      const res = await apiFetch('/api/backups/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label }),
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در برقراری ارتباط با سرور' };
    }
  },

  async restoreServerBackup(
    filename: string,
    modules?: string[]
  ): Promise<{ success: boolean; message?: string; warnings?: string[]; reauthRequired?: boolean; backups?: ServerBackupInfo[] }> {
    try {
      const res = await apiFetch('/api/backups/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, modules }),
      });
      const data = await res.json().catch(() => ({ success: false, message: 'پاسخ نامعتبر از سرور دریافت شد.' }));
      if (data.success && !data.reauthRequired) {
        await this.syncFromServer(true, true);
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در بازیابی نسخه پشتیبان' };
    }
  },

  async deleteServerBackup(filename: string): Promise<{ success: boolean; message?: string; backups?: ServerBackupInfo[] }> {
    try {
      const res = await apiFetch(`/api/backups/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در حذف نسخه پشتیبان' };
    }
  },

  async uploadServerBackup(
    fileContent: string,
    restoreNow: boolean,
    label?: string,
    modules?: string[]
  ): Promise<{ success: boolean; message?: string; warnings?: string[]; reauthRequired?: boolean; backups?: ServerBackupInfo[] }> {
    try {
      const res = await apiFetch('/api/backups/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupContent: fileContent, restoreNow, label, modules }),
      });
      const data = await res.json().catch(() => ({ success: false, message: 'پاسخ نامعتبر از سرور دریافت شد.' }));
      if (data.success && restoreNow && !data.reauthRequired) {
        await this.syncFromServer(true, true);
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در بارگذاری فایل پشتیبان' };
    }
  },

  async downloadServerJsonBackup(): Promise<{ success: boolean; message?: string; filename?: string }> {
    try {
      const res = await apiFetch('/api/backup', {
        method: 'GET',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => null);
        return {
          success: false,
          message: errorData?.message || 'خطا در دریافت فایل پشتیبان کامل JSON از سرور.',
        };
      }

      let filename = `mana_backup_${new Date().toISOString().slice(0, 10)}.json`;
      const disposition = res.headers.get('content-disposition');
      if (disposition && disposition.includes('filename=')) {
        const match = disposition.match(/filename="?([^"]+)"?/);
        if (match?.[1]) filename = match[1];
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => window.URL.revokeObjectURL(url), 1000);
      return {
        success: true,
        filename,
        message: `فایل پشتیبان کامل JSON (${filename}) با اطلاعات کامل کاربران با موفقیت دانلود شد.`,
      };
    } catch (e: any) {
      return {
        success: false,
        message: e?.message || 'خطا در ارتباط با سرور برای دانلود فایل پشتیبان JSON.',
      };
    }
  },

  async sendDatabaseBackupToTelegram(optionsOrFilename?: string | {
    filename?: string;
    botToken?: string;
    chatId?: string;
  }): Promise<{
    success: boolean;
    message?: string;
    error?: string;
    sqlSent?: boolean;
    jsonSent?: boolean;
    sqlError?: string;
    jsonError?: string;
  }> {
    try {
      const isSpecificArchive =
        typeof optionsOrFilename === 'string'
          ? Boolean(optionsOrFilename.trim())
          : Boolean(optionsOrFilename?.filename?.trim());

      // For live backups, sync client changes to server first so Telegram receives the newest authoritative DB state
      if (!isSpecificArchive) {
        try {
          await this.pushToServer();
        } catch (pushErr) {
          console.warn('[Sync Before Telegram Backup]:', pushErr);
        }
      }

      const payload: Record<string, any> = {};
      if (typeof optionsOrFilename === 'string') {
        if (optionsOrFilename.trim()) payload.filename = optionsOrFilename.trim();
      } else if (optionsOrFilename && typeof optionsOrFilename === 'object') {
        if (optionsOrFilename.filename?.trim()) payload.filename = optionsOrFilename.filename.trim();
        if (optionsOrFilename.botToken?.trim()) payload.botToken = optionsOrFilename.botToken.trim();
        if (optionsOrFilename.chatId?.trim()) payload.chatId = optionsOrFilename.chatId.trim();
      }

      const res = await apiFetch('/api/telegram/send-backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          error: data?.error || data?.message || `خطا در ارسال فایل پشتیبان به تلگرام (کد ${res.status}).`,
        };
      }
      return data || { success: false, error: 'پاسخ خالی از سرور دریافت شد.' };
    } catch (e: any) {
      return {
        success: false,
        error: 'خطا در ارتباط با سرور: ' + (e?.message || ''),
      };
    }
  },

  // -------------------------------------------------------------
  // POSTGRESQL & DATABASE STATUS / TEST APIS
  // -------------------------------------------------------------
  async getDatabaseStatus(): Promise<any> {
    try {
      const res = await apiFetch('/api/database/status');
      if (!res.ok) return { success: false, message: 'عدم پاسخگویی سرور' };
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در برقراری ارتباط با سرور' };
    }
  },

  async testDatabaseConnection(): Promise<any> {
    try {
      const res = await apiFetch('/api/database/test', { method: 'POST' });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در تست اتصال دیتابیس' };
    }
  },

  async forceSyncToPostgres(): Promise<{ success: boolean; message: string }> {
    try {
      const res = await apiFetch('/api/database/force-sync', { method: 'POST' });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در اجرای همگام‌سازی با PostgreSQL' };
    }
  },

  async downloadPostgresSqlDump(): Promise<{ success: boolean; message?: string }> {
    try {
      // Use the dedicated non-blocking dump endpoint with fallback to export-sql
      let res = await apiFetch('/api/database/dump-sql', {
        method: 'GET',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) {
        res = await apiFetch('/api/database/export-sql', {
          method: 'GET',
          headers: { 'Cache-Control': 'no-cache' },
        });
      }
      if (!res.ok) {
        const errorData = await res.json().catch(() => null);
        throw new Error(errorData?.message || 'خطا در دریافت فایل خروجی پشتیبان SQL از سرور');
      }

      // Extract filename from header or fallback
      let filename = `mana_db_${new Date().toISOString().slice(0, 10)}.sql`;
      const disposition = res.headers.get('content-disposition');
      if (disposition && disposition.includes('filename=')) {
        const match = disposition.match(/filename="?([^"]+)"?/);
        if (match?.[1]) filename = match[1];
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => window.URL.revokeObjectURL(url), 1500);
      document.body.removeChild(a);
      return { success: true, message: 'فایل پشتیبان کامل SQL دیتابیس با موفقیت دانلود شد.' };
    } catch (e: any) {
      console.error('[StorageService] downloadPostgresSqlDump error:', e);
      return { success: false, message: e.message || 'خطا در دانلود فایل دیتابیس' };
    }
  },

  async importPostgresSqlFile(sqlContent: string): Promise<{ success: boolean; message: string }> {
    try {
      if (!sqlContent || typeof sqlContent !== 'string' || sqlContent.trim().length === 0) {
        return { success: false, message: 'فایل اسکریپت SQL خالی است.' };
      }

      // Safety guard against accidental drop database commands
      if (/DROP\s+DATABASE/i.test(sqlContent)) {
        return { success: false, message: 'عملیات نامعتبر: فایل حاوی دستور حذف کل دیتابیس (DROP DATABASE) است و به دلایل امنیتی مسدود گردید.' };
      }

      const res = await apiFetch('/api/database/import-sql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sql',
          'x-confirm-sql-import': 'true',
        },
        body: sqlContent,
      });
      const data = await res.json();
      if (data.success) {
        // Sync local client storage with authoritative server state (forced)
        await this.syncFromServer(true);
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در بارگذاری و اجرای اسکریپت SQL' };
    }
  },

  async createPostgresSnapshot(label?: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await apiFetch('/api/database/snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: label || 'نسخه پشتیبان دستی دیتابیس PostgreSQL' }),
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در ثبت اسنپ‌شات در دیتابیس' };
    }
  },

  getProducts(): Product[] {
    const data = safeLocalStorageGet(STORAGE_KEYS.PRODUCTS);
    const tombstones = this.getDeletedTombstones();
    const prodDelSet = new Set(tombstones.products || []);

    let list: Product[] = [];
    if (!data) {
      list = initialProducts.filter((p) => !prodDelSet.has(p.id));
    } else {
      try {
        const parsed: Product[] = JSON.parse(data);
        list = Array.isArray(parsed) ? parsed.filter((p) => !prodDelSet.has(p.id)) : [];
      } catch {
        list = initialProducts.filter((p) => !prodDelSet.has(p.id));
      }
    }

    // تضمین خودکار کد و بارکد کالاها و تنوع‌ها توسط سیستم
    const { products: ensuredProducts, changed } = ensureProductCodesAndBarcodes(list);
    if (changed || !data) {
      safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(compactProductsForLocalStorage(ensuredProducts)));
    }
    return ensuredProducts;
  },

  saveProducts(products: Product[]) {
    const tombstones = this.getDeletedTombstones();
    const prodDelSet = new Set(tombstones.products || []);
    const clean = products.filter((p) => !prodDelSet.has(p.id));

    // پیش از ذخیره‌سازی، اطمینان از تکمیل بودن کد و بارکد تمام اقلام توسط سیستم
    const { products: ensuredProducts } = ensureProductCodesAndBarcodes(clean);
    safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(compactProductsForLocalStorage(ensuredProducts)));
    this.queuePushToServer({ products: ensuredProducts });
  },

  deleteProduct(productId: string) {
    const cleanId = String(productId).trim();
    this.recordTombstone('products', cleanId);

    const remaining = this.getProducts().filter((p) => p.id !== cleanId);
    safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(compactProductsForLocalStorage(remaining)));
    this.queuePushToServer({ products: remaining });
    this.notifyChange();
  },

  // -------------------------------------------------------------
  ...categoryMethods,

  getCustomers(): Customer[] {
    const data = safeLocalStorageGet(STORAGE_KEYS.CUSTOMERS);
    const tombstones = this.getDeletedTombstones();
    const custDelSet = new Set(tombstones.customers || []);

    if (!data) {
      const clean = initialCustomers.filter((c) => !custDelSet.has(c.id));
      safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(clean));
      return clean;
    }
    try {
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed.filter((c: Customer) => !custDelSet.has(c.id)) : [];
    } catch {
      return initialCustomers.filter((c) => !custDelSet.has(c.id));
    }
  },

  saveCustomers(customers: Customer[]) {
    const tombstones = this.getDeletedTombstones();
    const custDelSet = new Set(tombstones.customers || []);
    const clean = customers.filter((c) => !custDelSet.has(c.id));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(clean));
    this.queuePushToServer({ customers: clean });
  },

  deleteCustomer(customerId: string) {
    const cleanId = String(customerId).trim();
    this.recordTombstone('customers', cleanId);

    const remaining = this.getCustomers().filter((c) => c.id !== cleanId);
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(remaining));
    this.queuePushToServer({ customers: remaining });
    this.notifyChange();
  },

  // -------------------------------------------------------------
  // CUSTOMER TRANSACTIONS & FINANCIAL LEDGER (صورتحساب و گردش حساب مشتری)
  // -------------------------------------------------------------
  getCustomerTransactions(): CustomerTransaction[] {
    const data = safeLocalStorageGet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS);
    const tombstones = this.getDeletedTombstones();
    const txnDelSet = new Set(tombstones.customerTransactions || []);

    if (!data) return [];
    try {
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed.filter((t: CustomerTransaction) => !txnDelSet.has(t.id)) : [];
    } catch {
      return [];
    }
  },

  saveCustomerTransactions(transactions: CustomerTransaction[]) {
    const tombstones = this.getDeletedTombstones();
    const txnDelSet = new Set(tombstones.customerTransactions || []);
    const clean = transactions.filter((t) => !txnDelSet.has(t.id));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify(clean));
    this.queuePushToServer({ customerTransactions: clean });
    this.notifyChange();
  },

  addCustomerTransaction(transaction: CustomerTransaction): CustomerTransaction {
    const list = this.getCustomerTransactions();
    const existsIndex = list.findIndex((t) => t.id === transaction.id);
    let updated: CustomerTransaction[];
    if (existsIndex >= 0) {
      updated = list.map((t) => (t.id === transaction.id ? transaction : t));
    } else {
      updated = [transaction, ...list];
    }
    this.saveCustomerTransactions(updated);
    return transaction;
  },

  deleteCustomerTransaction(id: string) {
    const cleanId = String(id).trim();
    this.recordTombstone('customerTransactions', cleanId);
    const remaining = this.getCustomerTransactions().filter((t) => t.id !== cleanId);
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify(remaining));
    this.queuePushToServer({ customerTransactions: remaining });
    this.notifyChange();
  },

  getCustomerTransactionsByCustomerId(customerId: string): CustomerTransaction[] {
    const all = this.getCustomerTransactions();
    return all.filter((t) => t.customerId === customerId);
  },

  buildCustomerLedger(
    customer: Customer,
    invoices: Invoice[],
    transactions: CustomerTransaction[],
    purchaseInvoices?: PurchaseInvoice[]
  ) {
    return buildCustomerLedgerHelper(customer, invoices, transactions, purchaseInvoices, this.getDeletedInvoiceIds());
  },

  getInvoices(): Invoice[] {
    const data = safeLocalStorageGet(STORAGE_KEYS.INVOICES);
    const deletedSet = this.getDeletedInvoiceIds();
    if (!data) {
      return [];
    }
    try {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        return parsed.filter((inv: Invoice) => !deletedSet.has(inv.id));
      }
      return [];
    } catch {
      return [];
    }
  },

  saveInvoices(invoices: Invoice[]) {
    const deletedSet = this.getDeletedInvoiceIds();
    const clean = invoices.filter((inv) => !deletedSet.has(inv.id));
    safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(clean));
    this.queuePushToServer({ invoices: clean, deletedInvoiceIds: Array.from(deletedSet) });
  },

  updateInvoice(updatedInvoice: Invoice) {
    const invoices = this.getInvoices();
    const index = invoices.findIndex((inv) => inv.id === updatedInvoice.id);
    let next: Invoice[];
    if (index >= 0) {
      next = [...invoices];
      next[index] = updatedInvoice;
    } else {
      next = [updatedInvoice, ...invoices];
    }
    this.saveInvoices(next);
    this.notifyChange();
  },

  deleteInvoice(invoiceId: string) {
    this.markInvoiceDeleted(invoiceId);
  },

  // -------------------------------------------------------------
  // SECURE PUBLIC WEB INVOICE SHARING (لینک نسخه تحت وب برای مشتری)
  // -------------------------------------------------------------
  buildInvoicePublicUrl(token: string, customDomain?: string): string {
    return buildInvoicePublicUrlHelper(token, customDomain);
  },

  generateOrUpdateShareLink(
    invoiceId: string,
    options?: Parameters<typeof generateOrUpdateShareLinkHelper>[2]
  ) {
    return generateOrUpdateShareLinkHelper(this, invoiceId, options);
  },

  revokeShareLink(invoiceId: string): Promise<{ success: boolean; message?: string }> {
    return revokeShareLinkHelper(this, invoiceId);
  },

  fetchPublicInvoice(
    token: string,
    pin?: string,
    options?: { silentRefresh?: boolean }
  ) {
    return fetchPublicInvoiceHelper(this, token, pin, options);
  },


  getPurchaseInvoices(): PurchaseInvoice[] {
    const data = safeLocalStorageGet(STORAGE_KEYS.PURCHASE_INVOICES);
    const tombstones = this.getDeletedTombstones();
    const purchDelSet = new Set(tombstones.purchaseInvoices || []);

    if (!data) {
      const clean = initialPurchaseInvoices.filter((p) => !purchDelSet.has(p.id));
      safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(clean));
      return clean;
    }
    try {
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed.filter((p: PurchaseInvoice) => !purchDelSet.has(p.id)) : [];
    } catch {
      return initialPurchaseInvoices.filter((p) => !purchDelSet.has(p.id));
    }
  },

  savePurchaseInvoices(purchaseInvoices: PurchaseInvoice[]) {
    const tombstones = this.getDeletedTombstones();
    const purchDelSet = new Set(tombstones.purchaseInvoices || []);
    const clean = purchaseInvoices.filter((p) => !purchDelSet.has(p.id));
    safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(clean));
    this.queuePushToServer({ purchaseInvoices: clean });
  },

  savePurchaseInvoice(invoice: PurchaseInvoice) {
    const invoices = this.getPurchaseInvoices();
    const idx = invoices.findIndex((i) => i.id === invoice.id);
    if (idx >= 0) {
      invoices[idx] = invoice;
    } else {
      invoices.unshift(invoice);
    }
    this.savePurchaseInvoices(invoices);
  },

  deletePurchaseInvoice(invoiceId: string) {
    const cleanId = String(invoiceId).trim();
    this.recordTombstone('purchaseInvoices', cleanId);

    const invoices = this.getPurchaseInvoices().filter((i) => i.id !== cleanId);
    this.savePurchaseInvoices(invoices);
    this.notifyChange();
  },

  getInboundReceipts(): InboundReceipt[] {
    const data = safeLocalStorageGet(STORAGE_KEYS.INBOUND_RECEIPTS);
    const tombstones = this.getDeletedTombstones();
    const inbDelSet = new Set(tombstones.inboundReceipts || []);

    if (!data) {
      const clean = initialInboundReceipts.filter((r) => !inbDelSet.has(r.id));
      safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(clean));
      return clean;
    }
    try {
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed.filter((r: InboundReceipt) => !inbDelSet.has(r.id)) : [];
    } catch {
      return initialInboundReceipts.filter((r) => !inbDelSet.has(r.id));
    }
  },

  saveInboundReceipts(inboundReceipts: InboundReceipt[]) {
    const tombstones = this.getDeletedTombstones();
    const inbDelSet = new Set(tombstones.inboundReceipts || []);
    const clean = inboundReceipts.filter((r) => !inbDelSet.has(r.id));
    safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(clean));
    this.queuePushToServer({ inboundReceipts: clean });
  },

  saveInboundReceipt(receipt: InboundReceipt) {
    const receipts = this.getInboundReceipts();
    const idx = receipts.findIndex((r) => r.id === receipt.id);
    if (idx >= 0) {
      receipts[idx] = receipt;
    } else {
      receipts.unshift(receipt);
    }
    this.saveInboundReceipts(receipts);
  },

  deleteInboundReceipt(receiptId: string) {
    const cleanId = String(receiptId).trim();
    this.recordTombstone('inboundReceipts', cleanId);

    const receipts = this.getInboundReceipts().filter((r) => r.id !== cleanId);
    this.saveInboundReceipts(receipts);
    this.notifyChange();
  },

  saveProduct(product: Product) {
    const products = this.getProducts();
    const otherProducts = products.filter((p) => p.id !== product.id);
    let toSave: Product = { ...product };

    // تعیین خودکار کد کالا بر اساس دسته‌بندی در صورت خالی بودن
    if (!toSave.code || !toSave.code.trim()) {
      toSave.code = generateNextProductCode(otherProducts, toSave.category, this.getCategories());
    }

    // تعیین خودکار بارکد کالا در صورت خالی بودن
    if (!toSave.barcode || !toSave.barcode.trim()) {
      toSave.barcode = generateProductBarcode(toSave.code, otherProducts);
    }

    // تعیین خودکار کد و بارکد برای تنوع‌ها در صورت وجود
    if (toSave.hasVariants && toSave.variants && toSave.variants.length > 0) {
      toSave.variants = toSave.variants.map((v, vIdx) => {
        const vCode = v.code && v.code.trim() ? v.code.trim() : generateVariantCode(toSave.code, vIdx + 1, v.name);
        const vBarcode = v.barcode && v.barcode.trim() ? v.barcode.trim() : generateVariantBarcode(toSave.code, vIdx + 1, otherProducts);
        return {
          ...v,
          code: vCode,
          barcode: vBarcode,
        };
      });
    }

    const idx = products.findIndex((p) => p.id === toSave.id);
    const existingProduct = idx >= 0 ? products[idx] : undefined;

    // ثبت خودکار تاریخچه تغییر قیمت خرید در طول زمان
    const existingHistory = Array.isArray(toSave.priceHistory)
      ? [...toSave.priceHistory]
      : Array.isArray(existingProduct?.priceHistory)
      ? [...existingProduct.priceHistory]
      : [];

    if (toSave.buyPrice > 0) {
      if (!existingProduct) {
        if (existingHistory.length === 0) {
          existingHistory.push({
            id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            date: toSave.updatedAt || getCurrentJalaliDate(),
            buyPrice: toSave.buyPrice,
            sellPrice: toSave.sellPrice,
            wholesalePrice: toSave.wholesalePrice,
            note: 'ثبت اولیه قیمت خرید کالا',
          });
        }
      } else if (existingProduct.buyPrice !== toSave.buyPrice) {
        // اگر تاریخچه قبلی خالی بود، قیمت قبلی را هم به عنوان نقطه شروع ثبت کن
        if (existingHistory.length === 0 && existingProduct.buyPrice > 0) {
          existingHistory.push({
            id: `ph-prev-${Date.now()}`,
            date: existingProduct.updatedAt || getCurrentJalaliDate(),
            buyPrice: existingProduct.buyPrice,
            sellPrice: existingProduct.sellPrice,
            wholesalePrice: existingProduct.wholesalePrice,
            note: 'قیمت خرید قبلی',
          });
        }
        existingHistory.push({
          id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          date: getCurrentJalaliDate(),
          buyPrice: toSave.buyPrice,
          sellPrice: toSave.sellPrice,
          wholesalePrice: toSave.wholesalePrice,
          note: 'ویرایش و بروزرسانی قیمت خرید کالا',
        });
      }
    }
    toSave.priceHistory = existingHistory;

    if (idx >= 0) {
      products[idx] = toSave;
    } else {
      products.push(toSave);
    }
    this.saveProducts(products);
  },

  adjustStock(
    productId: string,
    type: StockMovementType,
    quantity: number,
    note?: string,
    referenceInvoice?: string,
    variantId?: string,
    variantName?: string
  ): boolean {
    const absQuantity = Math.abs(Number(quantity) || 0);
    if (absQuantity === 0) return false;

    const products = this.getProducts();
    const prod = products.find((p) => p.id === productId);
    if (!prod) return false;

    const isAdding = type === 'purchase' || type === 'return' || (type === 'adjustment' && quantity > 0);
    const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
    const today = getCurrentJalaliDate();

    let newStock = Number(prod.stock) || 0;
    let actualDelta = 0;
    let matchedVariantId: string | undefined;
    let matchedVariantName: string | undefined;

    if (hasVariants && prod.variants) {
      let targetIdx = variantId ? prod.variants.findIndex((v) => v.id === variantId) : -1;
      if (targetIdx === -1 && !variantId && prod.variants.length === 1) {
        targetIdx = 0;
      }
      if (targetIdx === -1 && variantName && variantName.trim()) {
        const normalized = variantName.trim().toLowerCase();
        targetIdx = prod.variants.findIndex((v) => String(v.name || '').trim().toLowerCase() === normalized);
      }
      if (targetIdx === -1) {
        // Variant product without matching variantId/variantName: notify caller/UI instead of silent desync
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('sepehr-toast', {
              detail: { message: `⚠️ تنوع کالای «${prod.name}» مشخص یا یافت نشد و موجودی تغییر نکرد.` },
            })
          );
        }
        return false;
      }
      const targetVariant = prod.variants[targetIdx];
      const oldVStock = Number(targetVariant.stock) || 0;
      const newVStock = isAdding ? oldVStock + absQuantity : Math.max(0, oldVStock - absQuantity);
      actualDelta = newVStock - oldVStock;
      matchedVariantId = targetVariant.id;
      matchedVariantName = targetVariant.name;

      prod.variants = prod.variants.map((v, idx) =>
        idx === targetIdx ? { ...v, stock: newVStock } : v
      );
      newStock = prod.variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    } else {
      const oldStock = Number(prod.stock) || 0;
      newStock = isAdding ? oldStock + absQuantity : Math.max(0, oldStock - absQuantity);
      actualDelta = newStock - oldStock;
    }

    prod.stock = newStock;
    prod.updatedAt = today;
    this.saveProducts(products);

    if (actualDelta !== 0) {
      const movements = this.getMovements();
      const newMovement: StockMovement = {
        id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: prod.id,
        productName: matchedVariantName ? `${prod.name} (${matchedVariantName})` : prod.name,
        variantId: matchedVariantId,
        variantName: matchedVariantName,
        type,
        quantity: actualDelta,
        remainingStock: newStock,
        date: today,
        note:
          note ||
          `${actualDelta > 0 ? 'ورود به انبار' : 'خروج از انبار'}${
            matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''
          }`,
        invoiceId: referenceInvoice,
      };
      this.saveMovements([newMovement, ...movements]);
    }

    this.notifyChange();
    return true;
  },

  getMovements(): StockMovement[] {
    const data = safeLocalStorageGet(STORAGE_KEYS.MOVEMENTS);
    if (!data) {
      safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(initialMovements));
      return initialMovements;
    }
    try {
      return JSON.parse(data);
    } catch {
      return initialMovements;
    }
  },

  saveMovements(movements: StockMovement[]) {
    safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(movements));
    this.queuePushToServer({ movements });
  },

  getSettings(): StoreSettings {
    const data = safeLocalStorageGet(STORAGE_KEYS.SETTINGS);
    if (!data) {
      safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(compactSettingsForLocalStorage(initialSettings)));
      return initialSettings;
    }
    try {
      const parsed = JSON.parse(data);
      const merged = { ...initialSettings, ...parsed };
      if (!Array.isArray(merged.warehouses) || merged.warehouses.length === 0) {
        merged.warehouses = initialSettings.warehouses;
        merged.defaultWarehouseId = initialSettings.defaultWarehouseId || 'wh-1';
      }
      if (!merged.originWarehouseName) {
        merged.originWarehouseName = initialSettings.originWarehouseName || 'انبار مرکزی سپهر';
      }
      if (!merged.originWarehouseCode) {
        merged.originWarehouseCode = initialSettings.originWarehouseCode || 'WH-01';
      }
      if (!merged.originWarehouseAddress) {
        merged.originWarehouseAddress = initialSettings.originWarehouseAddress || 'تهران، جاده مخصوص، کیلومتر ۱۲، خیابان بهار، سوله شماره ۴';
      }
      if (!merged.originWarehousePhone) {
        merged.originWarehousePhone = initialSettings.originWarehousePhone || '۰۲۱-۵۵۴۴۳۳۲۲';
      }
      if (!merged.originWarehouseManager) {
        merged.originWarehouseManager = initialSettings.originWarehouseManager || 'مرتضی اکبری (انباردار مرکزی)';
      }
      if (!merged.pdfInvoiceQuality) {
        merged.pdfInvoiceQuality = 'standard';
      }
      if (!merged.pdfExitSlipQuality) {
        merged.pdfExitSlipQuality = 'high';
      }
      if (merged.enableSimpleExitSlipTemplate === undefined) {
        merged.enableSimpleExitSlipTemplate = true;
      }
      if (!merged.defaultExitSlipTemplate) {
        merged.defaultExitSlipTemplate = 'standard';
      }
      if (merged.officialTaxPercent === undefined) {
        merged.officialTaxPercent = merged.taxPercent !== undefined ? merged.taxPercent : 10;
      }
      if (merged.autoApplyOfficialTax === undefined) {
        merged.autoApplyOfficialTax = true;
      }
      if (!merged.telegramApiUrl) {
        merged.telegramApiUrl = 'https://api.telegram.org';
      }
      merged.printLayout = {
        ...DEFAULT_PRINT_LAYOUT,
        ...(merged.printLayout || {}),
      };
      if (!merged.printLayout.customLogoUrl && merged.logo) {
        merged.printLayout.customLogoUrl = merged.logo;
      }
      return merged;
    } catch {
      return initialSettings;
    }
  },

  saveSettings(settings: StoreSettings) {
    this._lastLocalSettingsSaveTime = Date.now();
    const existing = this.getSettings();
    const merged: StoreSettings = {
      ...existing,
      ...settings,
      updatedAt: new Date().toISOString(),
    };
    if (merged.pdfSyncQuality && merged.pdfInvoiceQuality) {
      merged.pdfExitSlipQuality = merged.pdfInvoiceQuality;
    }
    if (Array.isArray(settings.warehouses)) {
      merged.warehouses = settings.warehouses;
    }
    safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(compactSettingsForLocalStorage(merged)));
    this.notifyChange();
    this.pushToServer({ settings: merged });
  },

  // -------------------------------------------------------------
  ...preferenceMethods,

  getUsers(): AppUser[] {
    const data = safeLocalStorageGet(STORAGE_KEYS.USERS);
    const tombstones = this.getDeletedTombstones();
    const userDelSet = new Set(tombstones.users || []);

    const sanitizeInitial = () =>
      initialUsers
        .filter((u) => !userDelSet.has(u.id))
        .map(({ password: _p, pin: _pin, ...u }) => ({ ...u, hasPassword: true }));

    const hasActiveUserSession = Boolean(safeLocalStorageGet(STORAGE_KEYS.CURRENT_USER_ID));
    if (!data) {
      if (!hasActiveUserSession) return [];
      const clean = sanitizeInitial();
      safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(clean));
      return clean;
    }
    try {
      const users: AppUser[] = JSON.parse(data);
      if (!Array.isArray(users) || users.length === 0) {
        if (!hasActiveUserSession) return [];
        const clean = sanitizeInitial();
        safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(clean));
        return clean;
      }
      // Ensure all users have valid unique IDs and exclude deleted users
      // IMPORTANT: Never fabricate default passwords or push to server from a read getter!
      const seenIds = new Set<string>();
      let needsLocalRepair = false;
      const sanitized: AppUser[] = users
        .filter((u) => !userDelSet.has(u.id))
        .map((u, idx): AppUser => {
        let validId = u.id && u.id.trim() ? u.id.trim() : `user-migrated-${idx}-${Date.now()}`;
        if (seenIds.has(validId)) {
          validId = `${validId}-${idx}`;
          needsLocalRepair = true;
        }
        if (!u.id) {
          needsLocalRepair = true;
        }
        seenIds.add(validId);
        const normalizedPerms = normalizeUserPermissions(u.role, u.permissions);
        if (
          !u.permissions ||
          u.permissions.canCreatePurchaseInvoice === undefined ||
          u.permissions.canViewPurchaseInvoices === undefined ||
          u.permissions.canSettleInvoices === undefined ||
          u.permissions.canViewPayments === undefined ||
          (u.role === 'accountant' && (u.permissions.canCreatePurchaseInvoice || u.permissions.canCreateInvoice))
        ) {
          needsLocalRepair = true;
        }
        const { password: _rawPass, pin: _rawPin, ...restUser } = u;
        if (_rawPass || _rawPin) {
          needsLocalRepair = true;
        }
        return {
          ...restUser,
          id: validId,
          fullName: u.fullName || u.name || u.username,
          name: u.fullName || u.name || u.username,
          hasPassword: Boolean(u.hasPassword || _rawPass || _rawPin),
          permissions: normalizedPerms,
        };
      });

      if (needsLocalRepair) {
        safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(sanitized));
      }
      return sanitized;
    } catch {
      return initialUsers.filter((u) => !userDelSet.has(u.id)).map(({ password: _p, pin: _pin, ...u }) => ({
        ...u,
        hasPassword: true,
      }));
    }
  },

  saveUsers(users: AppUser[]) {
    // Store sanitized users (no plaintext password/pin) locally so secrets never linger or get re-pushed
    const sanitizedLocal: AppUser[] = users.map((u) => {
      const { password, pin, ...safe } = u;
      return {
        ...safe,
        hasPassword: Boolean(u.hasPassword || password || pin),
      };
    });
    safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(sanitizedLocal));
    // Push payload containing ONLY the explicitly edited password/pin (if any) to the server for scrypt hashing
    this.pushToServer({ users });
  },

  getActiveUser(): AppUser {
    const users = this.getUsers();
    const activeUserId = safeLocalStorageGet(STORAGE_KEYS.CURRENT_USER_ID);
    if (activeUserId) {
      const found = users.find((u) => u.id === activeUserId && u.isActive);
      if (found) return found;
    }
    // Default fallback without mutating CURRENT_USER_ID (never force a session on read)
    const admin = users.find((u) => u.role === 'admin' && u.isActive) || users.find((u) => u.isActive) || users[0];
    if (admin) {
      return admin;
    }
    return initialUsers[0];
  },

  // Returns the currently logged in user if an explicit session exists, or null
  getLoggedInUser(): AppUser | null {
    const users = this.getUsers();
    const activeUserId = safeLocalStorageGet(STORAGE_KEYS.CURRENT_USER_ID);
    if (activeUserId) {
      const found = users.find((u) => u.id === activeUserId && u.isActive);
      if (found) return found;
    }
    return null;
  },

  getUserMessages(): UserMessage[] {
    try {
      const raw = safeLocalStorageGet(STORAGE_KEYS.USER_MESSAGES);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveUserMessages(messages: UserMessage[]): void {
    safeLocalStorageSet(STORAGE_KEYS.USER_MESSAGES, JSON.stringify(Array.isArray(messages) ? messages : []));
    this.notifyChange();
  },

  getMessageRecipients(): MessageRecipientOption[] {
    try {
      const raw = safeLocalStorageGet(STORAGE_KEYS.MESSAGE_RECIPIENTS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveMessageRecipients(recipients: MessageRecipientOption[]): void {
    safeLocalStorageSet(STORAGE_KEYS.MESSAGE_RECIPIENTS, JSON.stringify(Array.isArray(recipients) ? recipients : []));
    this.notifyChange();
  },

  logout(): void {
    this._sessionEpoch += 1;
    this._lastServerRevision = 0;
    this._lastServerChecksum = '';
    this._fullActivityLogsCache = null;
    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
      this._pushTimer = null;
    }
    this._pendingPushPayload = {};
    safeLocalStorageRemove(STORAGE_KEYS.CURRENT_USER_ID);
    safeLocalStorageRemove(STORAGE_KEYS.USERS);
    safeLocalStorageRemove(STORAGE_KEYS.ACTIVITY_LOGS);
    safeLocalStorageRemove(STORAGE_KEYS.USER_MESSAGES);
    safeLocalStorageRemove(STORAGE_KEYS.MESSAGE_RECIPIENTS);
    safeLocalStorageRemove(STORAGE_KEYS.PURCHASE_INVOICES);
    safeLocalStorageRemove(STORAGE_KEYS.INVOICES);
    safeLocalStorageRemove(STORAGE_KEYS.CUSTOMERS);
    safeLocalStorageRemove(STORAGE_KEYS.CUSTOMER_TRANSACTIONS);
    safeLocalStorageRemove(STORAGE_KEYS.PRODUCTS);
    safeLocalStorageRemove(STORAGE_KEYS.INBOUND_RECEIPTS);
    safeLocalStorageRemove(STORAGE_KEYS.DIRECT_TRANSFERS);
    safeLocalStorageRemove(STORAGE_KEYS.MOVEMENTS);
    safeLocalStorageRemove(STORAGE_KEYS.EXIT_SLIP_LOGS);
    safeLocalStorageRemove(STORAGE_KEYS.SAVED_VEHICLES);
    safeLocalStorageRemove(STORAGE_KEYS.CATEGORIES);
    safeLocalStorageRemove(STORAGE_KEYS.TOMBSTONES);
    LEGACY_DUPLICATE_KEYS.forEach((lk) => safeLocalStorageRemove(lk));
    safeLocalStorageRemove('sepehr_live_preview_data');
    try {
      const rawSettings = safeLocalStorageGet(STORAGE_KEYS.SETTINGS);
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings);
        if (parsed && typeof parsed === 'object') {
          delete parsed.telegramBotToken;
          delete parsed.aiApiKey;
          delete parsed.aiProfiles;
          delete parsed.updatedAt;
          safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(compactSettingsForLocalStorage(parsed)));
        }
      }
    } catch {}
  },

  setActiveUserId(userId: string): AppUser {
    const users = this.getUsers();
    const found = users.find((u) => u.id === userId && u.isActive);
    if (found) {
      const prevActiveId = safeLocalStorageGet(STORAGE_KEYS.CURRENT_USER_ID);
      if (prevActiveId !== found.id) {
        this._sessionEpoch += 1;
      }
      safeLocalStorageSet(STORAGE_KEYS.CURRENT_USER_ID, found.id);
      return found;
    }
    // Never silently fall back to a stale previous user ID
    return this.getActiveUser();
  },

  getCurrentUser(): AppUser {
    return this.getActiveUser();
  },

  setCurrentUser(userOrId: AppUser | string): AppUser {
    if (typeof userOrId === 'string') {
      return this.setActiveUserId(userOrId);
    }
    const { password: _rawPass, pin: _rawPin, ...safeUser } = userOrId;
    const sanitizedUser: AppUser = {
      ...safeUser,
      fullName: safeUser.fullName || safeUser.name || safeUser.username,
      name: safeUser.fullName || safeUser.name || safeUser.username,
      hasPassword: Boolean(safeUser.hasPassword || _rawPass || _rawPin),
      permissions: normalizeUserPermissions(safeUser.role, safeUser.permissions),
    };
    const prevActiveId = safeLocalStorageGet(STORAGE_KEYS.CURRENT_USER_ID);
    if (prevActiveId !== sanitizedUser.id) {
      this._sessionEpoch += 1;
      // When switching to a different user, replace cached USERS so no stale previous-user entry remains
      safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify([sanitizedUser]));
    } else {
      const existingUsers = this.getUsers();
      const idx = existingUsers.findIndex((u) => u.id === sanitizedUser.id);
      const nextUsers =
        idx >= 0
          ? existingUsers.map((u, i) => (i === idx ? sanitizedUser : u))
          : [...existingUsers, sanitizedUser];
      safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(nextUsers));
    }
    safeLocalStorageSet(STORAGE_KEYS.CURRENT_USER_ID, sanitizedUser.id);
    return sanitizedUser;
  },

  addUser(userData: Omit<AppUser, 'id' | 'createdAt'>): AppUser {
    const users = this.getUsers();
    const cleanFullName = (userData.fullName || userData.name || userData.username).trim();
    const cleanUsername = String(userData.username || '').trim().toLowerCase();
    const newUser: AppUser = {
      ...userData,
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      username: cleanUsername,
      fullName: cleanFullName,
      name: cleanFullName,
      permissions: normalizeUserPermissions(userData.role, userData.permissions),
      createdAt: getCurrentJalaliDate(),
    };
    users.push(newUser);
    this.saveUsers(users);
    return newUser;
  },

  updateUser(updated: AppUser): void {
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === updated.id);
    if (idx !== -1) {
      const prev = users[idx];
      const cleanFullName = (updated.fullName || updated.name || prev.fullName || prev.username).trim();
      const cleanUsername = String(updated.username || prev.username || '').trim().toLowerCase();
      users[idx] = {
        ...prev,
        ...updated,
        username: cleanUsername,
        fullName: cleanFullName,
        name: cleanFullName,
        createdAt: updated.createdAt || prev.createdAt,
        lastLogin: updated.lastLogin ?? prev.lastLogin,
        permissions: normalizeUserPermissions(updated.role, updated.permissions),
      };
      this.saveUsers(users);
    }
  },

  deleteUser(userId: string): { success: boolean; message?: string } {
    const users = this.getUsers();
    const target = users.find((u) => u.id === userId);
    if (!target) {
      return { success: false, message: 'کاربر مورد نظر یافت نشد.' };
    }
    // Prevent deleting the only active full admin
    const adminCount = users.filter((u) => u.role === 'admin' && u.isActive !== false).length;
    if (target.role === 'admin' && target.isActive !== false && adminCount <= 1) {
      return { success: false, message: 'حداقل یک کاربر مدیر کل فعال باید در سیستم باقی بماند.' };
    }

    const cleanId = String(userId).trim();
    this.recordTombstone('users', cleanId);

    const filtered = users.filter((u) => u.id !== cleanId);
    this.saveUsers(filtered);

    // If current active user was deleted, reset to another user
    const currentActiveId = safeLocalStorageGet(STORAGE_KEYS.CURRENT_USER_ID);
    if (currentActiveId === cleanId) {
      const nextUser = filtered.find((u) => u.isActive) || filtered[0];
      if (nextUser) {
        safeLocalStorageSet(STORAGE_KEYS.CURRENT_USER_ID, nextUser.id);
      }
    }
    this.notifyChange();
    return { success: true };
  },

  ...exitSlipMethods,

  ...vehicleMethods,

  clearInvoices() {
    const caller = this.getLoggedInUser();
    if (caller && (isReadOnlyRole(caller.role) || (caller.role !== 'admin' && !caller.permissions?.canAccessAdmin))) {
      return;
    }
    const currentInvoices = this.getInvoices();
    const tombstones = this.getDeletedTombstones();
    const invSet = new Set(tombstones.invoices || []);
    currentInvoices.forEach((inv) => {
      if (inv?.id) invSet.add(inv.id);
    });
    tombstones.invoices = Array.from(invSet).slice(-LOCAL_TOMBSTONE_LIMIT);
    safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(tombstones));
    safeLocalStorageRemove(STORAGE_KEYS.DELETED_INVOICES);
    safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify({}));
    this.pushToServer({
      invoices: [],
      exitSlipLogs: {},
      deletedInvoiceIds: tombstones.invoices,
      tombstones,
    });
    this.logActivity({
      category: 'sales',
      actionType: 'clear_all_invoices',
      actionTitle: 'حذف کلیه فاکتورهای فروش',
      details: `پاکسازی دسته‌جمعی ${currentInvoices.length} فاکتور از سامانه`,
      severity: 'critical',
      entityType: 'invoice',
      metadata: { clearedInvoicesCount: currentInvoices.length },
    });
    this.notifyChange();
  },

  clearAllData() {
    const caller = this.getLoggedInUser();
    if (caller && (isReadOnlyRole(caller.role) || (caller.role !== 'admin' && !caller.permissions?.canAccessAdmin))) {
      return;
    }
    const counts = {
      products: this.getProducts().length,
      customers: this.getCustomers().length,
      invoices: this.getInvoices().length,
      purchases: this.getPurchaseInvoices().length,
    };
    const tombstones: AppTombstones = {
      invoices: this.getInvoices().map((x) => x.id),
      products: this.getProducts().map((x) => x.id),
      customers: this.getCustomers().map((x) => x.id),
      purchaseInvoices: this.getPurchaseInvoices().map((x) => x.id),
      inboundReceipts: this.getInboundReceipts().map((x) => x.id),
      directTransfers: this.getDirectTransfers().map((x) => x.id),
      savedVehicles: this.getSavedVehicles().map((x) => x.id),
      customerTransactions: this.getCustomerTransactions().map((x) => x.id),
      users: [],
      categories: [],
    };
    safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(tombstones));
    safeLocalStorageRemove(STORAGE_KEYS.DELETED_INVOICES);
    safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify({}));
    this.pushToServer({
      products: [],
      customers: [],
      invoices: [],
      purchaseInvoices: [],
      inboundReceipts: [],
      movements: [],
      directTransfers: [],
      customerTransactions: [],
      exitSlipLogs: {},
      deletedInvoiceIds: tombstones.invoices,
      tombstones,
    });
    this.logActivity({
      category: 'system',
      actionType: 'clear_all_data',
      actionTitle: 'پاکسازی کامل داده‌های عملیاتی سامانه',
      details: `حذف کامل داده‌ها (${counts.invoices} فاکتور، ${counts.products} کالا، ${counts.customers} مشتری، ${counts.purchases} فاکتور خرید)`,
      severity: 'critical',
      entityType: 'system',
      metadata: counts,
    });
    this.notifyChange();
  },

  resetSettingsToDefault(): StoreSettings {
    const caller = this.getLoggedInUser();
    if (caller && (caller.role === 'accountant' || (caller.role !== 'admin' && !caller.permissions?.canAccessAdmin))) {
      return this.getSettings();
    }
    safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(compactSettingsForLocalStorage(initialSettings)));
    this.pushToServer({ settings: initialSettings });
    this.logActivity({
      category: 'settings',
      actionType: 'reset_settings',
      actionTitle: 'بازنشانی تنظیمات سامانه به پیش‌فرض',
      details: 'بازگرداندن کلیه تنظیمات فروشگاه، چاپ و قوانین انبار به حالت کارخانه',
      severity: 'critical',
      entityType: 'settings',
    });
    return initialSettings;
  },

  ...activityMethods,

  ...directTransferMethods,

  getStorageStats() {
    let totalBytes = 0;
    const counted = new Set<string>();
    const addKey = (key: string) => {
      if (counted.has(key)) return;
      counted.add(key);
      const val = localStorage.getItem(key);
      if (val) {
        totalBytes += val.length * 2; // approx 2 bytes per utf-16 char
      }
    };
    Object.values(STORAGE_KEYS).forEach(addKey);
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (
          k &&
          (k.startsWith('factor_app_') ||
            k.startsWith('sepehr_') ||
            k.startsWith('invoice_') ||
            k.startsWith('exit_slip_') ||
            k === 'custom_service_units')
        ) {
          addKey(k);
        }
      }
    } catch {}
    const sizeKB = (totalBytes / 1024).toFixed(1);
    return {
      totalBytes,
      sizeKB,
    };
  },

  exportAllDataAsObject(): Record<string, any> {
    return {
      version: '1.3',
      exportDate: getCurrentJalaliDate(),
      timestamp: new Date().toISOString(),
      products: this.getProducts(),
      customers: this.getCustomers(),
      invoices: this.getInvoices(),
      purchaseInvoices: this.getPurchaseInvoices(),
      inboundReceipts: this.getInboundReceipts(),
      movements: this.getMovements(),
      settings: this.getSettings(),
      users: this.getUsers(),
      exitSlipLogs: this.getExitSlipLogs(),
      activityLogs: this.getActivityLogs(),
      directTransfers: this.getDirectTransfers(),
      savedVehicles: this.getSavedVehicles(),
      customerTransactions: this.getCustomerTransactions(),
      categories: this.getCategories(),
      currentUserId: this.getActiveUser().id,
      tombstones: this.getDeletedTombstones(),
      deletedInvoiceIds: Array.from(this.getDeletedInvoiceIds()),
    };
  },

  exportAllData(): string {
    return JSON.stringify(this.exportAllDataAsObject(), null, 2);
  },

  importAllData(jsonString: string, selectedModules?: string[]): boolean {
    const caller = this.getLoggedInUser();
    if (caller && (isReadOnlyRole(caller.role) || (caller.role !== 'admin' && !caller.permissions?.canAccessAdmin))) {
      return false;
    }
    try {
      const parsed = JSON.parse(jsonString);
      const actualData = parsed.data || parsed;
      const isSelective = Array.isArray(selectedModules) && selectedModules.length > 0;
      const modSet = new Set(selectedModules || []);
      const shouldImport = (key: string) => !isSelective || modSet.has(key);

      // Clear local tombstones for any entities being restored so they aren't filtered out
      const currentTombstones = this.getDeletedTombstones();
      const stripRestoredIds = (tombKey: keyof AppTombstones, arr: any[]) => {
        if (!Array.isArray(arr)) return;
        const activeIds = new Set(arr.map((x: any) => x?.id).filter(Boolean));
        currentTombstones[tombKey] = (currentTombstones[tombKey] || []).filter((id) => !activeIds.has(id));
      };

      if (shouldImport('products') && Array.isArray(actualData.products)) {
        stripRestoredIds('products', actualData.products);
      }
      if (shouldImport('customers') && Array.isArray(actualData.customers)) {
        stripRestoredIds('customers', actualData.customers);
        if (Array.isArray(actualData.customerTransactions)) {
          stripRestoredIds('customerTransactions', actualData.customerTransactions);
        }
      }
      if (shouldImport('invoices') && Array.isArray(actualData.invoices)) {
        stripRestoredIds('invoices', actualData.invoices);
      }
      if (shouldImport('purchaseInvoices') && Array.isArray(actualData.purchaseInvoices)) {
        stripRestoredIds('purchaseInvoices', actualData.purchaseInvoices);
        if (Array.isArray(actualData.inboundReceipts)) {
          stripRestoredIds('inboundReceipts', actualData.inboundReceipts);
        }
      }
      if (shouldImport('movements') && Array.isArray(actualData.directTransfers)) {
        stripRestoredIds('directTransfers', actualData.directTransfers);
      }
      if (shouldImport('users') && Array.isArray(actualData.users)) {
        stripRestoredIds('users', actualData.users);
      }

      safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(currentTombstones));
      safeLocalStorageRemove(STORAGE_KEYS.DELETED_INVOICES);

      if (shouldImport('products') && Array.isArray(actualData.products)) {
        const { products: ensured } = ensureProductCodesAndBarcodes(actualData.products);
        safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(compactProductsForLocalStorage(ensured)));
        if (Array.isArray(actualData.categories)) {
          safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(actualData.categories));
        }
      }
      if (shouldImport('customers')) {
        if (Array.isArray(actualData.customers)) {
          safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(actualData.customers));
        }
        if (Array.isArray(actualData.customerTransactions)) {
          safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify(actualData.customerTransactions));
        }
      }
      if (shouldImport('invoices')) {
        const importedInvoices = Array.isArray(actualData.invoices) ? actualData.invoices : this.getInvoices();
        if (Array.isArray(actualData.invoices)) {
          safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(actualData.invoices));
        }
        if (actualData.exitSlipLogs && typeof actualData.exitSlipLogs === 'object') {
          const extraSlips = filterNonDuplicateExitSlipLogs(actualData.exitSlipLogs, importedInvoices);
          safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(extraSlips));
        }
      }
      if (shouldImport('purchaseInvoices')) {
        if (Array.isArray(actualData.purchaseInvoices)) {
          safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(actualData.purchaseInvoices));
        }
        if (Array.isArray(actualData.inboundReceipts)) {
          safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(actualData.inboundReceipts));
        }
      }
      if (shouldImport('movements')) {
        if (Array.isArray(actualData.movements)) {
          safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(actualData.movements));
        }
        if (Array.isArray(actualData.directTransfers)) {
          safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify(actualData.directTransfers));
        }
        if (Array.isArray(actualData.savedVehicles)) {
          safeLocalStorageSet(STORAGE_KEYS.SAVED_VEHICLES, JSON.stringify(actualData.savedVehicles));
        }
      }
      if (shouldImport('settings') && actualData.settings && typeof actualData.settings === 'object') {
        this.saveSettings(actualData.settings);
      }
      if (shouldImport('users') && Array.isArray(actualData.users) && actualData.users.length > 0) {
        safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(actualData.users));
      }
      if (!isSelective && Array.isArray(actualData.activityLogs)) {
        const normalized = mergeActivityLogsClient([], actualData.activityLogs);
        this._fullActivityLogsCache = normalized;
        safeLocalStorageSet(
          STORAGE_KEYS.ACTIVITY_LOGS,
          JSON.stringify(normalized.slice(0, LOCAL_ACTIVITY_LOGS_LIMIT))
        );
      }

      this.notifyChange();
      this.pushToServer();
      return true;
    } catch (e) {
      console.error('Failed to import backup:', e);
      return false;
    }
  },

  async optimizeDatabase(): Promise<{
    success: boolean;
    cleanedOrphanSlips: number;
    cleanedTombstones: number;
    trimmedLogs: number;
    ensuredBarcodes: number;
    logoOptimized?: boolean;
    removedLegacyKeysCount?: number;
    sizeBeforeKB: string;
    sizeAfterKB: string;
    message: string;
  }> {
    const sizeBeforeKB = this.getStorageStats().sizeKB;

    // 0. Migrate print preferences & purge redundant legacy keys + preview cache
    this.getInvoicePrintPreferences();
    this.getExitSlipPrintPreferences();
    let removedLegacyKeysCount = 0;
    for (const lk of [...LEGACY_DUPLICATE_KEYS, 'sepehr_live_preview_data']) {
      if (localStorage.getItem(lk) !== null) {
        safeLocalStorageRemove(lk);
        removedLegacyKeysCount++;
      }
    }

    // 1. Clean orphan exitSlipLogs & strip entries already stored identically inside invoices
    const invoices = this.getInvoices();
    const validInvoiceIds = new Set(invoices.filter((i) => !i.isProforma).map((i) => i.id));
    const rawLogs: Record<string, ExitSlipData> = this.getExitSlipLogs();
    const cleanedLogs: Record<string, ExitSlipData> = {};
    let cleanedOrphanSlips = 0;
    for (const [invId, slip] of Object.entries(rawLogs)) {
      if (validInvoiceIds.has(invId)) {
        cleanedLogs[invId] = slip;
      } else {
        cleanedOrphanSlips++;
      }
    }
    const extraOnlyLogs = filterNonDuplicateExitSlipLogs(cleanedLogs, invoices);
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(extraOnlyLogs));

    // 2. Ensure product codes & barcodes & drop redundant purchasePrice copies
    const products = this.getProducts();
    const { products: ensuredProducts, changed } = ensureProductCodesAndBarcodes(products);
    safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(compactProductsForLocalStorage(ensuredProducts)));

    // 3. Optimize oversized raster logos & deduplicate printLayout settings
    const currentSettings = this.getSettings();
    let logoOptimized = false;
    const nextSettings: StoreSettings = {
      ...currentSettings,
      printLayout: currentSettings.printLayout ? { ...currentSettings.printLayout } : undefined,
    };
    if (nextSettings.logo && nextSettings.logo.startsWith('data:image/')) {
      const optLogo = await optimizeLogoDataUrl(nextSettings.logo);
      if (optLogo && optLogo.length < nextSettings.logo.length) {
        if (nextSettings.printLayout?.customLogoUrl === nextSettings.logo) {
          nextSettings.printLayout.customLogoUrl = optLogo;
        }
        nextSettings.logo = optLogo;
        logoOptimized = true;
      }
    }
    if (
      nextSettings.printLayout?.customLogoUrl &&
      nextSettings.printLayout.customLogoUrl.startsWith('data:image/') &&
      nextSettings.printLayout.customLogoUrl !== nextSettings.logo
    ) {
      const optCustom = await optimizeLogoDataUrl(nextSettings.printLayout.customLogoUrl);
      if (optCustom && optCustom.length < nextSettings.printLayout.customLogoUrl.length) {
        nextSettings.printLayout.customLogoUrl = optCustom;
        logoOptimized = true;
      }
    }
    if (logoOptimized) {
      nextSettings.updatedAt = new Date().toISOString();
      this._lastLocalSettingsSaveTime = Date.now();
    }
    safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(compactSettingsForLocalStorage(nextSettings)));

    // 4. Purify tombstones (remove duplicates & active IDs, cap at LOCAL_TOMBSTONE_LIMIT per entity)
    const tombstones = this.getDeletedTombstones();
    const activeSets: Record<keyof AppTombstones, Set<string>> = {
      invoices: new Set(invoices.map((x) => x.id)),
      products: new Set(ensuredProducts.map((x) => x.id)),
      customers: new Set(this.getCustomers().map((x) => x.id)),
      purchaseInvoices: new Set(this.getPurchaseInvoices().map((x) => x.id)),
      inboundReceipts: new Set(this.getInboundReceipts().map((x) => x.id)),
      directTransfers: new Set(this.getDirectTransfers().map((x) => x.id)),
      savedVehicles: new Set(this.getSavedVehicles().map((x) => x.id)),
      customerTransactions: new Set(this.getCustomerTransactions().map((x) => x.id)),
      users: new Set(this.getUsers().map((x) => x.id)),
      categories: new Set(this.getCategories().map((c) => c.toLowerCase())),
    };

    let cleanedTombstones = 0;
    (Object.keys(activeSets) as Array<keyof AppTombstones>).forEach((k) => {
      const orig: string[] = tombstones[k] || [];
      const uniq: string[] = Array.from(new Set<string>(orig.map((s) => String(s).trim()).filter(Boolean)));
      const filtered = uniq
        .filter((id: string) => (k === 'categories' ? !activeSets[k].has(id.toLowerCase()) : !activeSets[k].has(id)))
        .slice(-LOCAL_TOMBSTONE_LIMIT);
      cleanedTombstones += Math.max(0, orig.length - filtered.length);
      tombstones[k] = filtered;
    });
    safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(tombstones));

    // 5. Cap locally cached activity logs to LOCAL_ACTIVITY_LOGS_LIMIT (server retains full archive)
    const logs = this.getActivityLogs();
    const trimmedLogs = Math.max(0, logs.length - LOCAL_ACTIVITY_LOGS_LIMIT);
    this._fullActivityLogsCache = logs;
    safeLocalStorageSet(
      STORAGE_KEYS.ACTIVITY_LOGS,
      JSON.stringify(logs.slice(0, LOCAL_ACTIVITY_LOGS_LIMIT))
    );

    // 6. Re-encode remaining legacy plain-JSON collections with LZ1 compression
    const keysToCompact: string[] = [
      STORAGE_KEYS.INVOICES,
      STORAGE_KEYS.CUSTOMERS,
      STORAGE_KEYS.CUSTOMER_TRANSACTIONS,
      STORAGE_KEYS.PURCHASE_INVOICES,
      STORAGE_KEYS.INBOUND_RECEIPTS,
      STORAGE_KEYS.MOVEMENTS,
      STORAGE_KEYS.DIRECT_TRANSFERS,
      STORAGE_KEYS.SAVED_VEHICLES,
      STORAGE_KEYS.CATEGORIES,
      STORAGE_KEYS.USERS,
      STORAGE_KEYS.USER_MESSAGES,
      STORAGE_KEYS.MESSAGE_RECIPIENTS,
    ];
    for (const k of keysToCompact) {
      const decoded = safeLocalStorageGet(k);
      if (decoded !== null) {
        safeLocalStorageSet(k, decoded);
      }
    }

    if (logoOptimized || changed || cleanedOrphanSlips > 0 || cleanedTombstones > 0) {
      await this.pushToServer(logoOptimized ? { settings: nextSettings } : undefined);
    }
    this.notifyChange();
    const sizeAfterKB = this.getStorageStats().sizeKB;

    return {
      success: true,
      cleanedOrphanSlips,
      cleanedTombstones,
      trimmedLogs,
      ensuredBarcodes: changed ? ensuredProducts.length : 0,
      logoOptimized,
      removedLegacyKeysCount,
      sizeBeforeKB,
      sizeAfterKB,
      message: `بهینه‌سازی و فشرده‌سازی حافظه با موفقیت انجام شد (${sizeBeforeKB} ← ${sizeAfterKB} کیلوبایت).`,
    };
  },

  resetToDefaults() {
    const caller = this.getLoggedInUser();
    if (caller && (isReadOnlyRole(caller.role) || (caller.role !== 'admin' && !caller.permissions?.canAccessAdmin))) {
      return;
    }
    this._fullActivityLogsCache = null;
    const emptyTombstones: AppTombstones = {
      invoices: [],
      products: [],
      customers: [],
      purchaseInvoices: [],
      inboundReceipts: [],
      directTransfers: [],
      savedVehicles: [],
      customerTransactions: [],
      users: [],
      categories: [],
    };
    safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(emptyTombstones));
    safeLocalStorageRemove(STORAGE_KEYS.DELETED_INVOICES);
    safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(compactProductsForLocalStorage(initialProducts)));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(initialCustomers));
    safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(initialInvoices));
    safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(initialPurchaseInvoices));
    safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(initialInboundReceipts));
    safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(initialMovements));
    safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(compactSettingsForLocalStorage(initialSettings)));
    safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(initialUsers));
    safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify(initialDirectTransfers));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify({}));
    safeLocalStorageSet(STORAGE_KEYS.USER_MESSAGES, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.MESSAGE_RECIPIENTS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.CURRENT_USER_ID, initialUsers[0].id);
    this.pushToServer();
    this.notifyChange();
  }
};
