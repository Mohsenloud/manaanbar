import { registerActivityLogRoutes } from './dbSync/activityLogRoutes';
import { registerMessageRoutes } from './dbSync/messageRoutes';
import { registerDeleteItemRoute } from './dbSync/deleteItemRoute';
import crypto from 'crypto';
import express from 'express';
import {
  WEAK_PASSWORDS_SET,
  hasDangerousObjectKeysServer,
  normalizePersianDigitsServer,
} from '../config';
import { getPostgresStatus, saveStateToPostgres } from '../db';
import {
  enqueueDbWrite,
  getLatestConvergedDatabase,
  getRequestConvergedDatabase,
  mergeCollectionById,
  validateDatabaseSchema,
  writeDatabaseAsync,
} from '../persistence';
import {
  appendLogToDbObject,
  mergeActivityLogs,
} from '../audit';
import {
  AuthenticatedRequest,
  dbWriteLimiter,
  hashSecret,
  isAdminUser,
  isHashedSecret,
  isReadOnlyRoleUser,
  loginAttemptsMap,
  normalizeUserPermissionsServer,
  sanitizeDbForClient,
  sealShareLinkServer,
} from '../security';
import {
  getRequestClientIp,
  getTehranJalaliDateTime,
  normalizeJalaliDateServer,
  parseUserAgentSummary,
  reconcileServerExitSlips,
  setNoCacheHeaders,
  toPersianDigitsServer,
} from '../utils/netAndDates';

export interface DbSyncRouteDeps {
  requireAdmin: express.RequestHandler;
  scheduleServerChequeReminderCheck: () => void;
}

export function registerDbSyncRoutes(app: express.Express, deps: DbSyncRouteDeps): void {
  // 2. Fetch all shared data (Central synchronization with dual persistence & auto-convergence)
  app.get('/api/db', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const { data, source } = await getRequestConvergedDatabase(req);
      const authUser = (req as AuthenticatedRequest).authUser;
      const knownRev = Number(req.query.knownRev || 0);
      const knownChecksum = String(req.query.knownChecksum || '').trim();
      const currentRev = typeof data?.revision === 'number' ? data.revision : 1;
      const currentChecksum = String(data?.checksum || '').trim();

      if (
        knownRev > 0 &&
        knownRev === currentRev &&
        knownChecksum &&
        knownChecksum === currentChecksum
      ) {
        return res.json({
          success: true,
          unchanged: true,
          revision: currentRev,
          checksum: currentChecksum,
          source,
          database: 'mana_db',
          serverTime: new Date().toISOString(),
        });
      }

      res.json({
        success: true,
        data: sanitizeDbForClient(data, authUser),
        source,
        database: 'mana_db',
        serverTime: new Date().toISOString(),
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // 3. Save or update database (Dual persistence: PostgreSQL mana_db + Local Snapshot with Serialized Queue & Zero Data Loss)
  app.post('/api/db', dbWriteLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const incomingData = req.body;
      const authUser = (req as AuthenticatedRequest).authUser;
      if (isReadOnlyRoleUser(authUser)) {
        return res.status(403).json({
          success: false,
          code: 'READ_ONLY_ACCOUNTANT',
          message: 'کاربر حسابدار فقط مجاز به مشاهده اطلاعات است و امکان تغییر داده‌ها را ندارد.',
        });
      }
      const callerIsAdmin = isAdminUser(authUser);
      const callerCanManageUsers = callerIsAdmin || Boolean(authUser?.permissions?.canManageUsers);

      const validation = validateDatabaseSchema(incomingData);
      if (!validation.valid) {
        return res.status(400).json({ success: false, message: validation.error });
      }

      if (hasDangerousObjectKeysServer(incomingData)) {
        console.warn('[Security Alert] Blocked suspicious prototype-pollution key in /api/db payload');
        return res.status(403).json({ success: false, message: 'درخواست غیرمجاز شناسایی و مسدود شد.' });
      }

      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const currentRev = typeof currentDb.revision === 'number' ? currentDb.revision : 1;
        const nowIso = new Date().toISOString();
        const isStaleRevision =
          typeof incomingData.baseRevision === 'number' &&
          incomingData.baseRevision > 0 &&
          incomingData.baseRevision < currentRev;

        let mergedSettings = currentDb.settings;
        if (incomingData.settings && typeof incomingData.settings === 'object') {
          if (callerIsAdmin) {
            mergedSettings = {
              ...(currentDb.settings || {}),
              ...incomingData.settings,
              updatedAt: incomingData.settings.updatedAt || nowIso,
            };
            if (Array.isArray(incomingData.settings.warehouses)) {
              mergedSettings.warehouses = incomingData.settings.warehouses;
            }
          } else if (authUser?.permissions?.canManageInventory) {
            const whPatch: Record<string, any> = {};
            const safeWarehouseKeys = [
              'warehouses',
              'defaultWarehouseId',
              'originWarehouseName',
              'originWarehouseCode',
              'originWarehouseAddress',
              'originWarehousePhone',
              'originWarehouseManager',
              'exitSlipPrintLayout',
            ];
            for (const k of safeWarehouseKeys) {
              if (Object.prototype.hasOwnProperty.call(incomingData.settings, k)) {
                whPatch[k] = incomingData.settings[k];
              }
            }
            if (Object.keys(whPatch).length > 0) {
              mergedSettings = {
                ...(currentDb.settings || {}),
                ...whPatch,
                updatedAt: nowIso,
              };
            }
          }
        }

        const prevTombstones = currentDb.tombstones || {};
        const incomingTombstones = incomingData.tombstones || {};

        const mergeTombstoneList = (entityKey: string, extraIds: string[] = []): string[] => {
          const set = new Set<string>();
          const existing = Array.isArray(prevTombstones[entityKey]) ? prevTombstones[entityKey] : [];
          const incoming = Array.isArray(incomingTombstones[entityKey]) ? incomingTombstones[entityKey] : [];
          existing.forEach((id: string) => {
            if (typeof id === 'string' && id.trim()) set.add(id.trim());
          });
          incoming.forEach((id: string) => {
            if (typeof id === 'string' && id.trim()) set.add(id.trim());
          });
          extraIds.forEach((id: string) => {
            if (typeof id === 'string' && id.trim()) set.add(id.trim());
          });
          return Array.from(set).slice(-2000);
        };

        const extraDeletedInvoiceIds = Array.isArray(incomingData.deletedInvoiceIds) ? incomingData.deletedInvoiceIds : [];
        const currentLegacyDeleted = Array.isArray(currentDb.deletedInvoiceIds) ? currentDb.deletedInvoiceIds : [];

        const findAddedIds = (entityKey: string, extraIds: string[] = []): string[] => {
          const prevSet = new Set(
            (Array.isArray(prevTombstones[entityKey]) ? prevTombstones[entityKey] : []).map((x: any) =>
              String(x || '').trim()
            )
          );
          const incoming = Array.isArray(incomingTombstones[entityKey]) ? incomingTombstones[entityKey] : [];
          const added: string[] = [];
          for (const rawId of [...incoming, ...extraIds]) {
            const clean = String(rawId || '').trim();
            if (clean && !prevSet.has(clean)) added.push(clean);
          }
          return added;
        };

        const callerIsWarehouse = authUser?.role === 'warehouse';
        const canDeleteInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canDeleteInvoice));
        const canManageInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canManageInventory));
        const canCreatePurch = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canCreatePurchaseInvoice));
        const canManageCust = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canManageCustomers));
        const canSettleInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canSettleInvoices));

        if (callerIsWarehouse) {
          const warehouseBlockedDeletes =
            findAddedIds('invoices', extraDeletedInvoiceIds).length > 0 ||
            findAddedIds('products').length > 0 ||
            findAddedIds('inboundReceipts').length > 0 ||
            findAddedIds('directTransfers').length > 0 ||
            findAddedIds('categories').length > 0 ||
            findAddedIds('purchaseInvoices').length > 0 ||
            findAddedIds('customers').length > 0 ||
            findAddedIds('customerTransactions').length > 0 ||
            findAddedIds('savedVehicles').length > 0 ||
            findAddedIds('users').length > 0;
          if (warehouseBlockedDeletes) {
            const err: any = new Error('کاربر انباردار فقط مجاز به ثبت ورود و خروج حواله‌ها است و امکان حذف اطلاعات را ندارد.');
            err.statusCode = 403;
            throw err;
          }
        }

        if (!canDeleteInv && findAddedIds('invoices', extraDeletedInvoiceIds).length > 0) {
          const err: any = new Error('شما مجوز حذف یا ابطال فاکتورهای فروش را ندارید.');
          err.statusCode = 403;
          throw err;
        }
        if (
          !canManageInv &&
          (findAddedIds('products').length > 0 ||
            findAddedIds('inboundReceipts').length > 0 ||
            findAddedIds('directTransfers').length > 0 ||
            findAddedIds('categories').length > 0)
        ) {
          const err: any = new Error('شما مجوز حذف اقلام انبار، دسته‌بندی‌ها یا حواله‌ها را ندارید.');
          err.statusCode = 403;
          throw err;
        }
        if (!canDeleteInv && !canCreatePurch && findAddedIds('purchaseInvoices').length > 0) {
          const err: any = new Error('شما مجوز حذف فاکتور خرید را ندارید.');
          err.statusCode = 403;
          throw err;
        }
        if (!canManageCust && findAddedIds('customers').length > 0) {
          const err: any = new Error('شما مجوز حذف مشتریان را ندارید.');
          err.statusCode = 403;
          throw err;
        }
        if (!canManageCust && !canSettleInv && findAddedIds('customerTransactions').length > 0) {
          const err: any = new Error('شما مجوز حذف تراکنش‌های مالی مشتری را ندارید.');
          err.statusCode = 403;
          throw err;
        }
        if (!callerCanManageUsers && findAddedIds('users').length > 0) {
          const err: any = new Error('شما مجوز حذف کاربران را ندارید.');
          err.statusCode = 403;
          throw err;
        }

        const normalizeServerCategory = (val: any) =>
          String(val || '')
            .replace(/[\u200B\uFEFF]/g, '')
            .replace(/[يیى]/g, 'ی')
            .replace(/[كک]/g, 'ک')
            .replace(/\s+/g, ' ')
            .trim();
        const normalizeServerCategoryKey = (val: any) => normalizeServerCategory(val).toLowerCase();

        const revivedCatSet = new Set<string>(
          canManageInv && Array.isArray(incomingData.reviveCategories)
            ? incomingData.reviveCategories.map((c: string) => normalizeServerCategoryKey(c)).filter(Boolean)
            : []
        );

        const copyPrevTombstones = (entityKey: string): string[] =>
          Array.isArray(prevTombstones[entityKey]) ? prevTombstones[entityKey].map(String) : [];

        const combinedTombstones = callerIsWarehouse
          ? {
              invoices: mergeTombstoneList('invoices', [...currentLegacyDeleted]).filter(
                (id) => copyPrevTombstones('invoices').includes(id) || currentLegacyDeleted.includes(id)
              ),
              products: copyPrevTombstones('products'),
              customers: copyPrevTombstones('customers'),
              purchaseInvoices: copyPrevTombstones('purchaseInvoices'),
              inboundReceipts: copyPrevTombstones('inboundReceipts'),
              directTransfers: copyPrevTombstones('directTransfers'),
              savedVehicles: copyPrevTombstones('savedVehicles'),
              customerTransactions: copyPrevTombstones('customerTransactions'),
              users: copyPrevTombstones('users'),
              categories: copyPrevTombstones('categories'),
            }
          : {
              invoices: mergeTombstoneList('invoices', [...extraDeletedInvoiceIds, ...currentLegacyDeleted]),
              products: mergeTombstoneList('products'),
              customers: mergeTombstoneList('customers'),
              purchaseInvoices: mergeTombstoneList('purchaseInvoices'),
              inboundReceipts: mergeTombstoneList('inboundReceipts'),
              directTransfers: mergeTombstoneList('directTransfers'),
              savedVehicles: mergeTombstoneList('savedVehicles'),
              customerTransactions: mergeTombstoneList('customerTransactions'),
              users: callerCanManageUsers ? mergeTombstoneList('users') : copyPrevTombstones('users'),
              categories: canManageInv
                ? mergeTombstoneList('categories').filter((c: string) => {
                    const k = normalizeServerCategoryKey(c);
                    return Boolean(k) && k !== 'عمومی' && !revivedCatSet.has(k);
                  })
                : copyPrevTombstones('categories'),
            };

        const invoiceDelSet = new Set<string>(combinedTombstones.invoices);
        const productDelSet = new Set<string>(combinedTombstones.products);
        const customerDelSet = new Set<string>(combinedTombstones.customers);
        const purchaseDelSet = new Set<string>(combinedTombstones.purchaseInvoices);
        const inboundDelSet = new Set<string>(combinedTombstones.inboundReceipts);
        const transferDelSet = new Set<string>(combinedTombstones.directTransfers);
        const vehicleDelSet = new Set<string>(combinedTombstones.savedVehicles);
        const transactionDelSet = new Set<string>(combinedTombstones.customerTransactions || []);
        const userDelSet = new Set<string>(combinedTombstones.users);
        const categoryDelSet = new Set<string>(
          combinedTombstones.categories
            .map((c: string) => normalizeServerCategoryKey(c))
            .filter((k: string) => Boolean(k) && k !== 'عمومی')
        );

        const resolveCollection = (currentArr: any[], incomingArr: any, delSet: Set<string>): any[] => {
          if (!Array.isArray(incomingArr)) {
            return (Array.isArray(currentArr) ? currentArr : []).filter((item: any) => !delSet.has(item?.id));
          }
          if (isStaleRevision) {
            return mergeCollectionById(currentArr, incomingArr, delSet);
          }
          return incomingArr.filter((item: any) => !delSet.has(item?.id));
        };

        const preserveReminderMarkers = (prevArr: any[], resolvedArr: any[]) => {
          const prevMap = new Map<string, any>();
          (Array.isArray(prevArr) ? prevArr : []).forEach((item: any) => {
            if (item?.id) prevMap.set(item.id, item);
          });
          return resolvedArr.map((item: any) => {
            const prev = item?.id ? prevMap.get(item.id) : null;
            if (!prev) return item;
            const next = { ...item };
            if (!next.proformaReminderSentAt && prev.proformaReminderSentAt) {
              next.proformaReminderSentAt = prev.proformaReminderSentAt;
            }
            const prevDueNorm = normalizeJalaliDateServer(prev.chequeDueDate);
            const nextDueNorm = normalizeJalaliDateServer(next.chequeDueDate);
            if (
              prev.chequeReminderSentForDate &&
              prevDueNorm &&
              nextDueNorm === prevDueNorm &&
              !next.chequeReminderSentForDate
            ) {
              next.chequeReminderSentForDate = prev.chequeReminderSentForDate;
              if (prev.chequeReminderSentAt) {
                next.chequeReminderSentAt = prev.chequeReminderSentAt;
              }
            }
            return next;
          });
        };

        const callerCanViewBuyPrices = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canViewBuyPrices));
        const canCreateSalesInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canCreateInvoice));
        const canViewPurch =
          !callerIsWarehouse &&
          (callerIsAdmin || Boolean(authUser?.permissions?.canViewPurchaseInvoices) || canCreatePurch);

        const canFullWriteSalesInvoices = canCreateSalesInv || canDeleteInv;
        const canSettleSalesInvoicesOnly = !canFullWriteSalesInvoices && canSettleInv;

        const canManageProductCatalog = callerIsAdmin || canManageInv || canCreatePurch;
        const canAdjustProductStockOnly = !canManageProductCatalog && (canCreateSalesInv || callerIsWarehouse);

        const canWriteCustomers = callerIsAdmin || canManageCust;

        const canFullWritePurchases = callerIsAdmin || canCreatePurch;
        const canSyncPurchaseStatusOnly = !canFullWritePurchases && (canManageInv || callerIsWarehouse);
        const canSettlePurchasesOnly = !canFullWritePurchases && canSettleInv && canViewPurch && callerCanViewBuyPrices;

        const canWriteInboundReceipts = callerIsAdmin || canManageInv || canCreatePurch || callerIsWarehouse;
        const canWriteVehicles = callerIsAdmin || canManageInv || canCreatePurch || canCreateSalesInv || callerIsWarehouse;
        const canWriteMovements = callerIsAdmin || canManageInv || canCreatePurch || canCreateSalesInv || canDeleteInv || callerIsWarehouse;

        const currentProductsList = Array.isArray(currentDb.products) ? currentDb.products : [];
        const currentProductsById = new Map<string, any>();
        currentProductsList.forEach((p: any) => {
          if (p?.id) currentProductsById.set(p.id, p);
        });
        const currentInvoicesList = Array.isArray(currentDb.invoices) ? currentDb.invoices : [];
        const currentInvoicesById = new Map<string, any>();
        currentInvoicesList.forEach((inv: any) => {
          if (inv?.id) currentInvoicesById.set(inv.id, inv);
        });
        const currentPurchasesList = Array.isArray(currentDb.purchaseInvoices) ? currentDb.purchaseInvoices : [];
        const currentPurchasesById = new Map<string, any>();
        currentPurchasesList.forEach((p: any) => {
          if (p?.id) currentPurchasesById.set(p.id, p);
        });
        const currentInboundList = Array.isArray(currentDb.inboundReceipts) ? currentDb.inboundReceipts : [];
        const currentInboundById = new Map<string, any>();
        currentInboundList.forEach((r: any) => {
          if (r?.id) currentInboundById.set(r.id, r);
        });

        const lookupServerBuyPrice = (productId?: string, variantId?: string): number => {
          if (!productId) return 0;
          const prod = currentProductsById.get(productId);
          if (!prod) return 0;
          if (variantId && Array.isArray(prod.variants)) {
            const v = prod.variants.find((vr: any) => vr?.id === variantId);
            if (v && Number(v.buyPrice) > 0) return Number(v.buyPrice);
          }
          return Math.max(0, Number(prod.buyPrice ?? prod.purchasePrice) || 0);
        };

        // 1. Products
        let finalProducts: any[];
        if (canManageProductCatalog) {
          const resolvedProducts = resolveCollection(currentProductsList, incomingData.products, productDelSet);
          finalProducts = callerCanViewBuyPrices
            ? resolvedProducts
            : resolvedProducts.map((prod: any) => {
                if (!prod || typeof prod !== 'object') return prod;
                const prevProd = prod.id ? currentProductsById.get(prod.id) : null;
                const prevVarMap = new Map<string, any>();
                if (prevProd && Array.isArray(prevProd.variants)) {
                  prevProd.variants.forEach((v: any) => {
                    if (v?.id) prevVarMap.set(v.id, v);
                  });
                }
                const nextVariants = Array.isArray(prod.variants)
                  ? prod.variants.map((v: any) => {
                      if (!v || typeof v !== 'object') return v;
                      const pv = v.id ? prevVarMap.get(v.id) : null;
                      return {
                        ...v,
                        buyPrice: pv ? Math.max(0, Number(pv.buyPrice) || 0) : 0,
                      };
                    })
                  : prod.variants;
                return {
                  ...prod,
                  buyPrice: prevProd ? Math.max(0, Number(prevProd.buyPrice ?? prevProd.purchasePrice) || 0) : 0,
                  purchasePrice: prevProd ? Math.max(0, Number(prevProd.purchasePrice ?? prevProd.buyPrice) || 0) : 0,
                  priceHistory: prevProd && Array.isArray(prevProd.priceHistory) ? prevProd.priceHistory : [],
                  ...(nextVariants !== undefined ? { variants: nextVariants } : {}),
                };
              });
        } else if (canAdjustProductStockOnly && Array.isArray(incomingData.products)) {
          const allowNegativeStock = Boolean(currentDb.settings?.allowNegativeStock);
          const incomingProdById = new Map<string, any>();
          incomingData.products.forEach((p: any) => {
            if (p?.id) incomingProdById.set(p.id, p);
          });
          finalProducts = currentProductsList.map((prevProd: any) => {
            const incProd = prevProd?.id ? incomingProdById.get(prevProd.id) : null;
            if (!incProd) return prevProd;
            const hasVars = Boolean(prevProd.hasVariants && Array.isArray(prevProd.variants) && prevProd.variants.length > 0);
            if (hasVars && Array.isArray(incProd.variants)) {
              const incVarById = new Map<string, any>();
              incProd.variants.forEach((v: any) => {
                if (v?.id) incVarById.set(v.id, v);
              });
              const nextVariants = prevProd.variants.map((pv: any) => {
                const iv = pv?.id ? incVarById.get(pv.id) : null;
                if (!iv || iv.stock === undefined) return pv;
                const parsedStock = Number(iv.stock);
                if (!Number.isFinite(parsedStock) || (!allowNegativeStock && parsedStock < 0)) {
                  const err: any = new Error('مقدار موجودی کالا نامعتبر است یا با تنظیمات عدم فروش منفی مغایرت دارد.');
                  err.statusCode = 400;
                  throw err;
                }
                return { ...pv, stock: parsedStock };
              });
              const totalStock = nextVariants.reduce((sum: number, v: any) => sum + (Number(v.stock) || 0), 0);
              return {
                ...prevProd,
                variants: nextVariants,
                stock: totalStock,
                updatedAt: typeof incProd.updatedAt === 'string' ? incProd.updatedAt.slice(0, 60) : prevProd.updatedAt,
              };
            }
            if (incProd.stock === undefined) return prevProd;
            const parsedStock = Number(incProd.stock);
            if (!Number.isFinite(parsedStock) || (!allowNegativeStock && parsedStock < 0)) {
              const err: any = new Error('مقدار موجودی کالا نامعتبر است یا با تنظیمات عدم فروش منفی مغایرت دارد.');
              err.statusCode = 400;
              throw err;
            }
            if (parsedStock === Number(prevProd.stock)) {
              return prevProd;
            }
            return {
              ...prevProd,
              stock: parsedStock,
              updatedAt: typeof incProd.updatedAt === 'string' ? incProd.updatedAt.slice(0, 60) : prevProd.updatedAt,
            };
          });
        } else {
          finalProducts = currentProductsList;
        }

        const callerCanManageShareLinks = callerIsAdmin || canCreateSalesInv || canManageCust;

        // 2. Sales Invoices
        let finalInvoices: any[];
        if (canFullWriteSalesInvoices) {
          const resolvedInvoices = preserveReminderMarkers(
            currentInvoicesList,
            resolveCollection(currentInvoicesList, incomingData.invoices, invoiceDelSet)
          );
          finalInvoices = resolvedInvoices.map((inv: any) => {
            if (!inv || typeof inv !== 'object') return inv;
            const prevInv = inv.id ? currentInvoicesById.get(inv.id) : null;
            let nextInv = inv;
            if (!callerCanViewBuyPrices && Array.isArray(inv.items)) {
              const prevItemsById = new Map<string, any>();
              if (prevInv && Array.isArray(prevInv.items)) {
                prevInv.items.forEach((it: any) => {
                  if (it?.id) prevItemsById.set(it.id, it);
                });
              }
              nextInv = {
                ...inv,
                items: inv.items.map((it: any) => {
                  if (!it || typeof it !== 'object') return it;
                  const prevIt = it.id ? prevItemsById.get(it.id) : null;
                  const serverBuy =
                    prevIt && Number(prevIt.buyPrice) > 0
                      ? Number(prevIt.buyPrice)
                      : lookupServerBuyPrice(it.productId, it.variantId);
                  return { ...it, buyPrice: serverBuy };
                }),
              };
            }
            if (callerCanManageShareLinks && nextInv.shareLink) {
              nextInv = { ...nextInv, shareLink: sealShareLinkServer(nextInv.shareLink, prevInv?.shareLink) };
            } else if (prevInv?.shareLink) {
              nextInv = { ...nextInv, shareLink: prevInv.shareLink };
            }
            return nextInv;
          });
        } else if (canSettleSalesInvoicesOnly && Array.isArray(incomingData.invoices)) {
          const incomingInvById = new Map<string, any>();
          incomingData.invoices.forEach((inv: any) => {
            if (inv?.id) incomingInvById.set(inv.id, inv);
          });
          finalInvoices = currentInvoicesList.map((prevInv: any) => {
            const incInv = prevInv?.id ? incomingInvById.get(prevInv.id) : null;
            if (!incInv) return prevInv;
            const maxTotal = Math.max(0, Number(prevInv.finalTotal) || 0);
            let nextPaidAmount = prevInv.paidAmount;
            if (incInv.paidAmount !== undefined) {
              const parsedPaid = Number(incInv.paidAmount);
              if (!Number.isFinite(parsedPaid) || parsedPaid < 0 || parsedPaid > maxTotal + 0.01) {
                const err: any = new Error('مبلغ پرداختی باید عددی معتبر بین صفر تا جمع کل فاکتور باشد.');
                err.statusCode = 400;
                throw err;
              }
              nextPaidAmount = Math.min(parsedPaid, maxTotal);
            }
            let nextPaymentHistory = prevInv.paymentHistory;
            if (Array.isArray(incInv.paymentHistory)) {
              let sumHistory = 0;
              const sanitizedHistory = incInv.paymentHistory
                .filter((r: any) => r && typeof r === 'object')
                .slice(0, 200)
                .map((r: any, idx: number) => {
                  const amt = Number(r.amount);
                  if (!Number.isFinite(amt) || amt < 0 || amt > maxTotal + 0.01) {
                    const err: any = new Error('مبلغ یکی از دریافتی‌های ثبت‌شده نامعتبر است.');
                    err.statusCode = 400;
                    throw err;
                  }
                  sumHistory += amt;
                  return {
                    id: String(r.id || `pay-${prevInv.id}-${idx}`).slice(0, 120),
                    amount: amt,
                    date: String(r.date || prevInv.date || '').slice(0, 30),
                    paymentMethod: r.paymentMethod,
                    chequeNumber: r.chequeNumber ? String(r.chequeNumber).slice(0, 80) : undefined,
                    chequeDueDate: r.chequeDueDate ? String(r.chequeDueDate).slice(0, 30) : undefined,
                    chequeName: r.chequeName ? String(r.chequeName).slice(0, 120) : undefined,
                    trackingNumber: r.trackingNumber ? String(r.trackingNumber).slice(0, 100) : undefined,
                    notes: r.notes ? String(r.notes).slice(0, 500) : undefined,
                    recordedBy: r.recordedBy ? String(r.recordedBy).slice(0, 120) : undefined,
                    createdAt: String(r.createdAt || new Date().toISOString()).slice(0, 60),
                  };
                });
              if (sumHistory > maxTotal + 0.01) {
                const err: any = new Error('جمع دریافتی‌های ثبت‌شده نمی‌تواند از مبلغ کل فاکتور بیشتر باشد.');
                err.statusCode = 400;
                throw err;
              }
              nextPaymentHistory = sanitizedHistory;
            }
            const dueChanged =
              incInv.paymentMethod === 'cheque' &&
              normalizeJalaliDateServer(incInv.chequeDueDate) !== normalizeJalaliDateServer(prevInv.chequeDueDate);
            return {
              ...prevInv,
              paymentStatus: incInv.paymentStatus ?? prevInv.paymentStatus,
              paidAmount: nextPaidAmount,
              paidDate: incInv.paidDate !== undefined ? incInv.paidDate : prevInv.paidDate,
              paymentHistory: nextPaymentHistory,
              paymentMethod: incInv.paymentMethod ?? prevInv.paymentMethod,
              chequeNumber: incInv.chequeNumber !== undefined ? incInv.chequeNumber : prevInv.chequeNumber,
              chequeDueDate: incInv.chequeDueDate !== undefined ? incInv.chequeDueDate : prevInv.chequeDueDate,
              chequeName: incInv.chequeName !== undefined ? incInv.chequeName : prevInv.chequeName,
              transferDescription:
                incInv.transferDescription !== undefined ? incInv.transferDescription : prevInv.transferDescription,
              chequeReminderSentAt: dueChanged ? undefined : prevInv.chequeReminderSentAt,
              chequeReminderSentForDate: dueChanged ? undefined : prevInv.chequeReminderSentForDate,
              updatedAt: incInv.updatedAt || prevInv.updatedAt,
            };
          });
        } else if (callerIsWarehouse && Array.isArray(incomingData.invoices)) {
          const incomingInvById = new Map<string, any>();
          incomingData.invoices.forEach((inv: any) => {
            if (inv?.id) incomingInvById.set(inv.id, inv);
          });
          const allowedExitFields = [
            'printCount',
            'lastPrintedAt',
            'lastPrintedBy',
            'history',
            'isDelivered',
            'deliveryStatus',
            'deliveryBatches',
            'deliveredAt',
            'deliveredBy',
            'receiverName',
            'receiverPhone',
            'vehicleInfo',
            'deliveryNotes',
          ];
          finalInvoices = currentInvoicesList.map((prevInv: any) => {
            if (!prevInv || typeof prevInv !== 'object' || prevInv.isProforma) return prevInv;
            const incInv = prevInv.id ? incomingInvById.get(prevInv.id) : null;
            if (!incInv || !incInv.exitSlip || typeof incInv.exitSlip !== 'object') return prevInv;
            const prevExit = prevInv.exitSlip && typeof prevInv.exitSlip === 'object' ? prevInv.exitSlip : {};
            const nextExit: Record<string, any> = { ...prevExit };
            for (const field of allowedExitFields) {
              if (Object.prototype.hasOwnProperty.call(incInv.exitSlip, field) && incInv.exitSlip[field] !== undefined) {
                nextExit[field] = incInv.exitSlip[field];
              }
            }
            nextExit.invoiceId = prevInv.id;
            if (prevExit.slipNumber) {
              nextExit.slipNumber = prevExit.slipNumber;
            }
            return {
              ...prevInv,
              exitSlip: nextExit,
            };
          });
        } else {
          finalInvoices = currentInvoicesList;
        }

        // 3. Customers
        const currentCustomersList = Array.isArray(currentDb.customers) ? currentDb.customers : [];
        const currentCustomersById = new Map<string, any>();
        currentCustomersList.forEach((c: any) => {
          if (c?.id) currentCustomersById.set(c.id, c);
        });
        const finalCustomers = canWriteCustomers
          ? resolveCollection(currentCustomersList, incomingData.customers, customerDelSet).map((c: any) => {
              if (!c || typeof c !== 'object') return c;
              const prevC = c.id ? currentCustomersById.get(c.id) : null;
              if (callerCanManageShareLinks && c.shareLink) {
                return { ...c, shareLink: sealShareLinkServer(c.shareLink, prevC?.shareLink) };
              }
              if (prevC?.shareLink) {
                return { ...c, shareLink: prevC.shareLink };
              }
              return c;
            })
          : currentCustomersList;

        // 4. Purchase Invoices
        let finalPurchases: any[];
        if (canFullWritePurchases) {
          const resolvedPurchases = preserveReminderMarkers(
            currentPurchasesList,
            resolveCollection(currentPurchasesList, incomingData.purchaseInvoices, purchaseDelSet)
          );
          finalPurchases = callerCanViewBuyPrices
            ? resolvedPurchases
            : resolvedPurchases.map((pi: any) => {
                if (!pi || typeof pi !== 'object') return pi;
                const prevPi = pi.id ? currentPurchasesById.get(pi.id) : null;
                if (!prevPi) return pi;
                const prevPiItems = Array.isArray(prevPi.items) ? prevPi.items : [];
                const prevPiItemsById = new Map<string, any>();
                prevPiItems.forEach((it: any) => {
                  if (it?.id) prevPiItemsById.set(it.id, it);
                });
                let itemsChanged = !Array.isArray(pi.items) || pi.items.length !== prevPiItems.length;
                const nextItems = Array.isArray(pi.items)
                  ? pi.items.map((it: any) => {
                      if (!it || typeof it !== 'object') return it;
                      const prevIt = it?.id ? prevPiItemsById.get(it.id) : null;
                      if (prevIt) {
                        const nextQty = Number(it.quantity) || 0;
                        const prevQty = Number(prevIt.quantity) || 0;
                        const unitBuy = Number(prevIt.buyPrice) || 0;
                        const disc = Number(prevIt.discount) || 0;
                        if (nextQty !== prevQty) itemsChanged = true;
                        const lineTotal =
                          nextQty === prevQty
                            ? (prevIt.total ?? Math.max(0, nextQty * unitBuy - disc))
                            : Math.max(0, nextQty * unitBuy - disc);
                        return { ...it, buyPrice: prevIt.buyPrice, discount: prevIt.discount, total: lineTotal };
                      }
                      itemsChanged = true;
                      const serverBuy = it.isService ? 0 : lookupServerBuyPrice(it.productId, it.variantId);
                      const nextQty = Number(it.quantity) || 0;
                      const lineTotal = Math.max(0, nextQty * serverBuy);
                      return { ...it, buyPrice: serverBuy, discount: 0, total: lineTotal };
                    })
                  : pi.items;
                const recomputedSubtotal =
                  itemsChanged && Array.isArray(nextItems)
                    ? nextItems.reduce((sum: number, it: any) => sum + (Number(it?.total) || 0), 0)
                    : (prevPi.subtotal ?? pi.subtotal);
                const totalDiscount = prevPi.totalDiscount ?? pi.totalDiscount ?? 0;
                const taxAmount = prevPi.taxAmount ?? pi.taxAmount ?? 0;
                const shippingCost = prevPi.shippingCost ?? pi.shippingCost ?? 0;
                const recomputedFinalTotal = itemsChanged
                  ? Math.max(0, recomputedSubtotal - Number(totalDiscount || 0) + Number(taxAmount || 0) + Number(shippingCost || 0))
                  : (prevPi.finalTotal ?? pi.finalTotal);
                return {
                  ...pi,
                  subtotal: recomputedSubtotal,
                  totalDiscount,
                  taxAmount,
                  shippingCost,
                  finalTotal: recomputedFinalTotal,
                  paidAmount: prevPi.paidAmount ?? pi.paidAmount,
                  paymentStatus: prevPi.paymentStatus ?? pi.paymentStatus,
                  items: nextItems,
                };
              });
        } else if ((canSyncPurchaseStatusOnly || canSettlePurchasesOnly) && Array.isArray(incomingData.purchaseInvoices)) {
          const incomingPiById = new Map<string, any>();
          incomingData.purchaseInvoices.forEach((pi: any) => {
            if (pi?.id) incomingPiById.set(pi.id, pi);
          });
          const allowedPurchaseStatuses = new Set(['pending_receipt', 'has_discrepancy', 'completed', 'cancelled']);
          const allowedPayStatuses = new Set(['paid', 'partial', 'unpaid']);
          const allowedPayMethods = new Set(['cash', 'pos', 'transfer', 'cheque', 'credit']);
          finalPurchases = currentPurchasesList.map((prevPi: any) => {
            const incPi = prevPi?.id ? incomingPiById.get(prevPi.id) : null;
            if (!incPi) return prevPi;
            const nextPi = { ...prevPi };
            if (canSyncPurchaseStatusOnly && incPi.status !== undefined) {
              if (!allowedPurchaseStatuses.has(String(incPi.status))) {
                const err: any = new Error('وضعیت فاکتور خرید نامعتبر است.');
                err.statusCode = 400;
                throw err;
              }
              nextPi.status = incPi.status;
            }
            if (canSettlePurchasesOnly) {
              const maxTotal = Math.max(0, Number(prevPi.finalTotal) || 0);
              if (incPi.paidAmount !== undefined) {
                const parsedPaid = Number(incPi.paidAmount);
                if (!Number.isFinite(parsedPaid) || parsedPaid < 0 || parsedPaid > maxTotal + 0.01) {
                  const err: any = new Error('مبلغ پرداختی فاکتور خرید باید عددی معتبر بین صفر تا جمع کل فاکتور باشد.');
                  err.statusCode = 400;
                  throw err;
                }
                nextPi.paidAmount = Math.min(parsedPaid, maxTotal);
              }
              if (incPi.paymentStatus !== undefined) {
                if (!allowedPayStatuses.has(String(incPi.paymentStatus))) {
                  const err: any = new Error('وضعیت تسویه فاکتور خرید نامعتبر است.');
                  err.statusCode = 400;
                  throw err;
                }
                nextPi.paymentStatus = incPi.paymentStatus;
              }
              if (incPi.paymentMethod !== undefined) {
                if (!allowedPayMethods.has(String(incPi.paymentMethod))) {
                  const err: any = new Error('روش پرداخت فاکتور خرید نامعتبر است.');
                  err.statusCode = 400;
                  throw err;
                }
                nextPi.paymentMethod = incPi.paymentMethod;
              }
              const dueChanged =
                nextPi.paymentMethod === 'cheque' &&
                normalizeJalaliDateServer(incPi.chequeDueDate) !== normalizeJalaliDateServer(prevPi.chequeDueDate);
              nextPi.chequeNumber =
                incPi.chequeNumber !== undefined
                  ? (incPi.chequeNumber ? String(incPi.chequeNumber).slice(0, 80) : undefined)
                  : prevPi.chequeNumber;
              nextPi.chequeDueDate =
                incPi.chequeDueDate !== undefined
                  ? (incPi.chequeDueDate ? String(incPi.chequeDueDate).slice(0, 30) : undefined)
                  : prevPi.chequeDueDate;
              nextPi.chequeName =
                incPi.chequeName !== undefined
                  ? (incPi.chequeName ? String(incPi.chequeName).slice(0, 120) : undefined)
                  : prevPi.chequeName;
              nextPi.transferDescription =
                incPi.transferDescription !== undefined
                  ? (incPi.transferDescription ? String(incPi.transferDescription).slice(0, 300) : undefined)
                  : prevPi.transferDescription;
              if (dueChanged) {
                nextPi.chequeReminderSentAt = undefined;
                nextPi.chequeReminderSentForDate = undefined;
              }
            }
            nextPi.updatedAt = typeof incPi.updatedAt === 'string' ? incPi.updatedAt.slice(0, 60) : prevPi.updatedAt;
            return nextPi;
          });
        } else {
          finalPurchases = currentPurchasesList;
        }

        // 5. Inbound Receipts
        let finalInbound: any[];
        if (callerIsWarehouse) {
          const ALLOWED_INBOUND_STATUSES = new Set([
            'pending_verification',
            'confirmed',
            'has_discrepancy',
            'rejected',
          ]);
          const incomingInboundById = new Map<string, any>();
          if (Array.isArray(incomingData.inboundReceipts)) {
            incomingData.inboundReceipts.forEach((r: any) => {
              if (r?.id) incomingInboundById.set(r.id, r);
            });
          }
          finalInbound = currentInboundList.map((prevR: any) => {
            if (!prevR || typeof prevR !== 'object') return prevR;
            const incR = prevR.id ? incomingInboundById.get(prevR.id) : null;
            if (!incR) return prevR;
            const prevItemsById = new Map<string, any>();
            if (Array.isArray(prevR.items)) {
              prevR.items.forEach((it: any) => {
                if (it?.id) prevItemsById.set(it.id, it);
              });
            }
            const nextItems = Array.isArray(incR.items)
              ? incR.items.map((it: any) => {
                  if (!it || typeof it !== 'object') return it;
                  const prevIt = it.id ? prevItemsById.get(it.id) : null;
                  const serverBuy =
                    prevIt && Number(prevIt.buyPrice) > 0
                      ? Number(prevIt.buyPrice)
                      : lookupServerBuyPrice(it.productId, it.variantId);
                  const prevExpected = Number(prevIt?.expectedQuantity ?? it.expectedQuantity);
                  const safeExpected = Number.isFinite(prevExpected) ? Math.max(0, prevExpected) : 0;
                  const rawReceived =
                    it.receivedQuantity !== undefined ? Number(it.receivedQuantity) : Number(prevIt?.receivedQuantity);
                  const safeReceived = Number.isFinite(rawReceived)
                    ? Math.max(0, rawReceived)
                    : Math.max(0, Number(prevIt?.receivedQuantity) || 0);
                  const rawDiscrepancy =
                    it.discrepancy !== undefined ? Number(it.discrepancy) : safeReceived - safeExpected;
                  const safeDiscrepancy = Number.isFinite(rawDiscrepancy) ? rawDiscrepancy : safeReceived - safeExpected;
                  return {
                    ...(prevIt || {}),
                    receivedQuantity: safeReceived,
                    discrepancy: safeDiscrepancy,
                    discrepancyReason:
                      typeof it.discrepancyReason === 'string'
                        ? it.discrepancyReason.slice(0, 500)
                        : prevIt?.discrepancyReason,
                    buyPrice: serverBuy,
                  };
                })
              : prevR.items;
            const computedTotalReceived = Array.isArray(nextItems)
              ? nextItems.reduce((sum: number, item: any) => sum + Math.max(0, Number(item?.receivedQuantity) || 0), 0)
              : Number(prevR.totalReceivedQuantity) || 0;
            const computedTotalDiscrepancy = Array.isArray(nextItems)
              ? nextItems.reduce((sum: number, item: any) => sum + (Number(item?.discrepancy) || 0), 0)
              : Number(prevR.totalDiscrepancy) || 0;
            const nextStatus =
              typeof incR.status === 'string' && ALLOWED_INBOUND_STATUSES.has(incR.status) ? incR.status : prevR.status;
            return {
              ...prevR,
              items: nextItems,
              totalReceivedQuantity: computedTotalReceived,
              totalDiscrepancy: computedTotalDiscrepancy,
              status: nextStatus,
              warehouseNotes:
                typeof incR.warehouseNotes === 'string' ? incR.warehouseNotes.slice(0, 1500) : prevR.warehouseNotes,
              verifiedBy: typeof incR.verifiedBy === 'string' ? incR.verifiedBy.slice(0, 120) : prevR.verifiedBy,
              verifiedDate: typeof incR.verifiedDate === 'string' ? incR.verifiedDate.slice(0, 60) : prevR.verifiedDate,
              updatedAt: typeof incR.updatedAt === 'string' ? incR.updatedAt.slice(0, 60) : nowIso,
            };
          });
          const updatedStatusByPurchaseId = new Map<string, string>();
          finalInbound.forEach((r: any) => {
            if (r?.purchaseInvoiceId && (r.status === 'confirmed' || r.status === 'has_discrepancy')) {
              updatedStatusByPurchaseId.set(
                r.purchaseInvoiceId,
                r.status === 'has_discrepancy' ? 'has_discrepancy' : 'completed'
              );
            }
          });
          if (updatedStatusByPurchaseId.size > 0) {
            finalPurchases = finalPurchases.map((pi: any) => {
              if (!pi?.id) return pi;
              const syncedStatus = updatedStatusByPurchaseId.get(pi.id);
              if (!syncedStatus || pi.status === syncedStatus) return pi;
              return { ...pi, status: syncedStatus, updatedAt: nowIso };
            });
          }
        } else if (canWriteInboundReceipts) {
          const resolvedInbound = resolveCollection(currentInboundList, incomingData.inboundReceipts, inboundDelSet);
          const resolvedIds = new Set(resolvedInbound.map((r: any) => r?.id).filter(Boolean));
          const preservedServerTelegramReceipts = Array.isArray(incomingData.inboundReceipts)
            ? currentInboundList.filter(
                (r: any) =>
                  r &&
                  r.id &&
                  !resolvedIds.has(r.id) &&
                  !inboundDelSet.has(r.id) &&
                  (r.source === 'telegram_photo' || r.source === 'telegram_voice')
              )
            : [];
          const combinedInbound =
            preservedServerTelegramReceipts.length > 0
              ? [...preservedServerTelegramReceipts, ...resolvedInbound]
              : resolvedInbound;
          finalInbound = callerCanViewBuyPrices
            ? combinedInbound
            : combinedInbound.map((r: any) => {
                if (!r || !Array.isArray(r.items)) return r;
                const prevR = r.id ? currentInboundById.get(r.id) : null;
                const prevItemsById = new Map<string, any>();
                if (prevR && Array.isArray(prevR.items)) {
                  prevR.items.forEach((it: any) => {
                    if (it?.id) prevItemsById.set(it.id, it);
                  });
                }
                return {
                  ...r,
                  items: r.items.map((it: any) => {
                    if (!it || typeof it !== 'object') return it;
                    const prevIt = it.id ? prevItemsById.get(it.id) : null;
                    const serverBuy =
                      prevIt && Number(prevIt.buyPrice) > 0
                        ? Number(prevIt.buyPrice)
                        : lookupServerBuyPrice(it.productId, it.variantId);
                    return { ...it, buyPrice: serverBuy };
                  }),
                };
              });
        } else {
          finalInbound = currentInboundList;
        }

        const finalTransfers = canManageInv
          ? resolveCollection(currentDb.directTransfers, incomingData.directTransfers, transferDelSet)
          : callerIsWarehouse && Array.isArray(incomingData.directTransfers)
          ? (() => {
              const prevMap = new Map<string, any>();
              for (const t of Array.isArray(currentDb.directTransfers) ? currentDb.directTransfers : []) {
                if (t && t.id) prevMap.set(t.id, t);
              }
              return mergeCollectionById(currentDb.directTransfers, incomingData.directTransfers, transferDelSet).map((t: any) => {
                const prev = t?.id ? prevMap.get(t.id) : null;
                if (!prev) return t;
                return {
                  ...t,
                  id: prev.id,
                  transferNumber: prev.transferNumber ?? t.transferNumber,
                  createdAt: prev.createdAt ?? t.createdAt,
                  createdBy: prev.createdBy ?? t.createdBy,
                };
              });
            })()
          : Array.isArray(currentDb.directTransfers)
          ? currentDb.directTransfers
          : [];
        const finalVehicles = canWriteVehicles
          ? resolveCollection(currentDb.savedVehicles, incomingData.savedVehicles, vehicleDelSet)
          : Array.isArray(currentDb.savedVehicles)
          ? currentDb.savedVehicles
          : [];
        const finalTransactions =
          callerIsAdmin || canManageCust || canSettleInv
            ? preserveReminderMarkers(
                currentDb.customerTransactions,
                resolveCollection(currentDb.customerTransactions, incomingData.customerTransactions, transactionDelSet)
              )
            : Array.isArray(currentDb.customerTransactions)
            ? currentDb.customerTransactions
            : [];

        // 6. Stock Movements
        const currentMovementsList = Array.isArray(currentDb.movements) ? currentDb.movements : [];
        let finalMovements: any[];
        if (canWriteMovements && Array.isArray(incomingData.movements)) {
          if (isStaleRevision) {
            const movMap = new Map<string, any>();
            for (const m of incomingData.movements) {
              if (m && m.id && !movMap.has(m.id)) movMap.set(m.id, m);
            }
            for (const m of currentMovementsList) {
              if (m && m.id && !movMap.has(m.id)) movMap.set(m.id, m);
            }
            finalMovements = Array.from(movMap.values());
          } else {
            finalMovements = incomingData.movements;
          }
        } else {
          finalMovements = currentMovementsList;
        }

        // Users RBAC & password hashing
        const existingUsersById = new Map<string, any>();
        (Array.isArray(currentDb.users) ? currentDb.users : []).forEach((u: any) => {
          if (u?.id) existingUsersById.set(u.id, u);
        });

        let finalUsers: any[];
        if (!callerCanManageUsers || !Array.isArray(incomingData.users)) {
          finalUsers = Array.isArray(currentDb.users) ? currentDb.users : [];
        } else {
          for (const delUid of userDelSet) {
            const prevTarget = existingUsersById.get(delUid);
            if (delUid === authUser?.userId) {
              const err: any = new Error('امکان حذف حساب کاربری جاری خودتان وجود ندارد.');
              err.statusCode = 403;
              throw err;
            }
            if (!callerIsAdmin && prevTarget && isAdminUser(prevTarget)) {
              const err: any = new Error('شما مجوز حذف حساب‌های مدیر سیستم را ندارید.');
              err.statusCode = 403;
              throw err;
            }
          }

          const candidateUsers = isStaleRevision
            ? mergeCollectionById(currentDb.users, incomingData.users, userDelSet)
            : incomingData.users.filter((u: any) => !userDelSet.has(u?.id));

          const seenUsernames = new Set<string>();
          const WEAK_PASSWORDS = WEAK_PASSWORDS_SET;

          for (const u of candidateUsers) {
            const prev = u?.id ? existingUsersById.get(u.id) : null;
            const nextUsername = String(u?.username || '').trim().toLowerCase();
            if (!nextUsername || nextUsername.length < 3 || !/^[a-z0-9._-]+$/i.test(nextUsername)) {
              const err: any = new Error('نام کاربری باید حداقل ۳ کاراکتر لاتین (حروف، اعداد، نقطه، خط تیره یا زیرخط) باشد.');
              err.statusCode = 400;
              throw err;
            }
            if (seenUsernames.has(nextUsername)) {
              const err: any = new Error(`نام کاربری «${nextUsername}» تکراری است. هر کاربر باید نام کاربری یکتا داشته باشد.`);
              err.statusCode = 400;
              throw err;
            }
            seenUsernames.add(nextUsername);

            const nextNormPerms = normalizeUserPermissionsServer(String(u?.role || 'cashier'), u?.permissions);
            const nextIsPrivileged = u?.role === 'admin' || nextNormPerms.canAccessAdmin === true;

            if (!callerIsAdmin) {
              if (!prev && nextIsPrivileged) {
                const err: any = new Error('فقط مدیر کل سیستم مجاز به تعریف کاربر مدیر یا اعطای دسترسی پنل مدیریت است.');
                err.statusCode = 403;
                throw err;
              }
              if (prev && isAdminUser(prev)) {
                const incomingPass = typeof u.password === 'string' && u.password.trim() ? u.password.trim() : '';
                const incomingPin = typeof u.pin === 'string' && u.pin.trim() ? u.pin.trim() : '';
                const prevPermsJson = JSON.stringify(normalizeUserPermissionsServer(prev.role, prev.permissions));
                const nextPermsJson = JSON.stringify(nextNormPerms);
                if (
                  incomingPass ||
                  incomingPin ||
                  u.role !== prev.role ||
                  Boolean(u.isActive !== false) !== Boolean(prev.isActive !== false) ||
                  nextUsername !== String(prev.username || '').trim().toLowerCase() ||
                  String(u.fullName || '').trim() !== String(prev.fullName || '').trim() ||
                  String(u.roleTitle || '').trim() !== String(prev.roleTitle || '').trim() ||
                  String(u.phone || '').trim() !== String(prev.phone || '').trim() ||
                  String(u.avatarColor || '').trim() !== String(prev.avatarColor || '').trim() ||
                  prevPermsJson !== nextPermsJson
                ) {
                  const err: any = new Error('شما مجوز تغییر اطلاعات یا رمز حساب‌های مدیر سیستم را ندارید.');
                  err.statusCode = 403;
                  throw err;
                }
              }
              if (prev && !isAdminUser(prev) && nextIsPrivileged) {
                const err: any = new Error('شما مجوز ارتقای کاربر به مدیر کل یا اعطای دسترسی پنل مدیریت را ندارید.');
                err.statusCode = 403;
                throw err;
              }
            }

            if (prev && prev.id === authUser?.userId) {
              if (u.isActive === false) {
                const err: any = new Error('امکان غیرفعال‌سازی حساب کاربری فعال خودتان وجود ندارد.');
                err.statusCode = 400;
                throw err;
              }
              if (callerIsAdmin && (!nextNormPerms.canAccessAdmin || (prev.role === 'admin' && u.role !== 'admin'))) {
                const err: any = new Error('امکان سلب دسترسی مدیر کل از حساب کاربری فعلی خودتان وجود ندارد.');
                err.statusCode = 400;
                throw err;
              }
              if (!callerIsAdmin && !nextNormPerms.canManageUsers) {
                const err: any = new Error('امکان سلب دسترسی مدیریت کاربران از حساب کاربری فعلی خودتان وجود ندارد.');
                err.statusCode = 400;
                throw err;
              }
            }
          }

          if (!callerIsAdmin) {
            for (const [id, prev] of existingUsersById.entries()) {
              if (isAdminUser(prev) && !candidateUsers.some((cu: any) => cu?.id === id)) {
                candidateUsers.push(prev);
              }
            }
          }

          finalUsers = candidateUsers.map((u: any) => {
            const prev = existingUsersById.get(u.id);
            const incomingPass = typeof u.password === 'string' && u.password.trim() ? u.password.trim() : '';
            const incomingPin = typeof u.pin === 'string' && u.pin.trim() ? u.pin.trim() : '';
            const chosenNewPass = incomingPass || incomingPin;
            if (chosenNewPass) {
              const normalizedNewPass = normalizePersianDigitsServer(chosenNewPass).toLowerCase();
              if (chosenNewPass.length < 6) {
                const err: any = new Error('رمز عبور کاربر باید حداقل ۶ کاراکتر باشد.');
                err.statusCode = 400;
                throw err;
              }
              if (WEAK_PASSWORDS.has(normalizedNewPass)) {
                const err: any = new Error('استفاده از رمزهای ساده و پیش‌فرض مجاز نیست. لطفاً رمز قویتری انتخاب کنید.');
                err.statusCode = 400;
                throw err;
              }
            }
            const cleanUsername = String(u.username || prev?.username || '').trim().toLowerCase();
            const cleanFullName = String(u.fullName || u.name || prev?.fullName || cleanUsername).trim();
            if (chosenNewPass && cleanUsername) {
              for (const key of Array.from(loginAttemptsMap.keys())) {
                if (key.endsWith(`:${cleanUsername}`)) {
                  loginAttemptsMap.delete(key);
                }
              }
            }
            if (!chosenNewPass && !prev?.password && !prev?.pin) {
              const err: any = new Error('برای ایجاد کاربر جدید، تعیین رمز عبور الزامی است.');
              err.statusCode = 400;
              throw err;
            }
            const nextPassword = incomingPass
              ? hashSecret(incomingPass)
              : incomingPin
              ? hashSecret(incomingPin)
              : prev?.password
              ? isHashedSecret(prev.password)
                ? prev.password
                : hashSecret(prev.password)
              : isHashedSecret(prev.pin)
              ? prev.pin
              : hashSecret(prev.pin);
            const nextPin = incomingPin
              ? hashSecret(incomingPin)
              : incomingPass
              ? nextPassword
              : prev?.pin
              ? isHashedSecret(prev.pin)
                ? prev.pin
                : hashSecret(prev.pin)
              : nextPassword;
            const { hasPassword: _hp, ...cleanUser } = u;
            const normalizedPerms = normalizeUserPermissionsServer(String(cleanUser.role || 'cashier'), cleanUser.permissions);
            return {
              ...cleanUser,
              username: cleanUsername,
              fullName: cleanFullName,
              name: cleanFullName,
              permissions: normalizedPerms,
              password: nextPassword,
              pin: nextPin,
            };
          });

          const activeAdminCount = finalUsers.filter((u: any) => u?.role === 'admin' && u?.isActive !== false).length;
          if (activeAdminCount < 1) {
            const err: any = new Error('حداقل یک حساب مدیر کل فعال باید در سامانه باقی بماند.');
            err.statusCode = 400;
            throw err;
          }
        }

        const rawCategories =
          canManageInv && Array.isArray(incomingData.categories) ? incomingData.categories : currentDb.categories || [];
        const seenCatKeys = new Set<string>();
        const finalCategories: string[] = [];
        for (const rawCat of rawCategories) {
          const clean = normalizeServerCategory(rawCat);
          if (!clean) continue;
          const key = clean.toLowerCase();
          if (key !== 'عمومی' && categoryDelSet.has(key)) continue;
          if (seenCatKeys.has(key)) continue;
          seenCatKeys.add(key);
          finalCategories.push(key === 'عمومی' ? 'عمومی' : clean);
        }
        if (!seenCatKeys.has('عمومی')) {
          finalCategories.unshift('عمومی');
        }

        const rawExitLogs =
          callerIsAdmin || canFullWriteSalesInvoices
            ? { ...(currentDb.exitSlipLogs || {}), ...(incomingData.exitSlipLogs || {}) }
            : { ...(currentDb.exitSlipLogs || {}) };
        const reconciledExit = reconcileServerExitSlips(finalInvoices, finalProducts, rawExitLogs, invoiceDelSet);

        const finalActivityLogs = Array.isArray(incomingData.activityLogs)
          ? mergeActivityLogs(currentDb.activityLogs, incomingData.activityLogs)
          : mergeActivityLogs(currentDb.activityLogs, []);

        const updatedDb: any = {
          ...currentDb,
          invoices: reconciledExit.invoices,
          products: finalProducts,
          customers: finalCustomers,
          purchaseInvoices: finalPurchases,
          inboundReceipts: finalInbound,
          movements: finalMovements,
          directTransfers: finalTransfers,
          savedVehicles: finalVehicles,
          customerTransactions: finalTransactions,
          users: finalUsers,
          categories: finalCategories,
          activityLogs: finalActivityLogs,
          exitSlipLogs: reconciledExit.exitSlipLogs,
          deletedInvoiceIds: combinedTombstones.invoices,
          tombstones: combinedTombstones,
          ...(mergedSettings ? { settings: mergedSettings } : {}),
          revision: currentRev + 1,
          updatedAt: nowIso,
        };
        delete updatedDb.reviveCategories;
        delete updatedDb.baseRevision;

        const successLocal = await writeDatabaseAsync(updatedDb, true, false);

        let pgSaved = false;
        if (getPostgresStatus().connected) {
          try {
            pgSaved = await saveStateToPostgres(updatedDb);
          } catch (err: any) {
            console.warn('[Postgres Save In Queue Warning]:', err.message);
          }
        }

        if (!successLocal && !pgSaved) {
          throw new Error('خطا در ذخیره‌سازی داده‌ها در سرور (هارد دیسک و دیتابیس در دسترس نیستند)');
        }

        const hadPreservedTelegramInbound =
          Array.isArray(incomingData?.inboundReceipts) &&
          finalInbound.some((r: any) => r?.id && !incomingData.inboundReceipts.some((ir: any) => ir?.id === r.id));

        return {
          success: true,
          revision: updatedDb.revision,
          checksum: updatedDb.checksum,
          updatedAt: updatedDb.updatedAt,
          mergedConcurrentWrite: isStaleRevision || hadPreservedTelegramInbound,
          storage: {
            local: successLocal,
            postgresql: pgSaved,
            database: 'mana_db',
          },
          message: 'داده‌ها با موفقیت در پایگاه‌داده ذخیره شدند.',
        };
      });

      res.json(result);
      deps.scheduleServerChequeReminderCheck();
    } catch (error: any) {
      const status = typeof error?.statusCode === 'number' ? error.statusCode : 500;
      res.status(status).json({ success: false, message: error.message });
    }
  });


  registerActivityLogRoutes(app, deps.requireAdmin);
  registerMessageRoutes(app);
  registerDeleteItemRoute(app);
}
