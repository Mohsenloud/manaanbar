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
  inferActivitySeverityServer,
  mergeActivityLogs,
  normalizeLogMetadata,
} from '../audit';
import {
  AuthenticatedRequest,
  activityLogWriteLimiter,
  buildSafeMessageRecipients,
  canUserSendMessagesServer,
  dbWriteLimiter,
  filterUserMessagesForClient,
  getSafeUserRoleTitleServer,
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

  // -------------------------------------------------------------
  // DEDICATED ACTIVITY LOGS AUDIT ENDPOINTS
  // -------------------------------------------------------------
  app.get('/api/activity-logs', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }
      const { data: dbData } = await getLatestConvergedDatabase();
      const liveUser = (dbData?.users || []).find((u: any) => u.id === authUser.userId);
      const canViewLogs =
        liveUser &&
        liveUser.isActive !== false &&
        (isAdminUser(liveUser) || Boolean(liveUser.permissions?.canManageUsers));
      if (!canViewLogs) {
        return res.status(403).json({
          success: false,
          message: 'فقط مدیر سیستم یا مسئول مدیریت کاربران مجاز به مشاهده لاگ‌های ممیزی است.',
        });
      }

      const logs = mergeActivityLogs(dbData?.activityLogs, []);
      res.json({
        success: true,
        logs,
        total: logs.length,
        serverTime: new Date().toISOString(),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post('/api/activity-logs', activityLogWriteLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }
      const body = req.body || {};
      const category = String(body.category || '').trim();
      const actionType = String(body.actionType || '').trim();
      const actionTitle = String(body.actionTitle || '').trim();
      const details = String(body.details || '').trim();

      if (!category || !actionType || !actionTitle) {
        return res.status(400).json({ success: false, message: 'اطلاعات رویداد ناقص است.' });
      }

      const savedLog = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const liveUser = (currentDb?.users || []).find((u: any) => u.id === authUser.userId);
        if (!liveUser || liveUser.isActive === false) {
          throw new Error('حساب کاربری معتبر نیست.');
        }

        const dt = getTehranJalaliDateTime();
        const serverSeverity = inferActivitySeverityServer(actionType, category);

        const entry: any = {
          id: `log-${dt.createdAtMs}-${crypto.randomBytes(4).toString('hex')}`,
          userId: liveUser.id,
          userName: liveUser.fullName || liveUser.username,
          userRole: liveUser.role,
          userRoleTitle: liveUser.roleTitle,
          category: category.slice(0, 40),
          actionType: actionType.slice(0, 80),
          actionTitle: actionTitle.slice(0, 140),
          details: details.slice(0, 1000),
          timestamp: dt.timestamp,
          dateOnly: dt.dateOnly,
          createdAtMs: dt.createdAtMs,
          severity: serverSeverity,
          source: 'client',
          ipAddress: getRequestClientIp(req),
          deviceInfo:
            typeof body.deviceInfo === 'string' && body.deviceInfo.trim()
              ? body.deviceInfo.trim().slice(0, 120)
              : parseUserAgentSummary(req),
          ...(typeof body.entityType === 'string' && body.entityType.trim()
            ? { entityType: body.entityType.trim().slice(0, 40) }
            : {}),
          ...(typeof body.entityId === 'string' && body.entityId.trim()
            ? { entityId: body.entityId.trim().slice(0, 80) }
            : {}),
          ...(typeof body.entityLabel === 'string' && body.entityLabel.trim()
            ? { entityLabel: body.entityLabel.trim().slice(0, 120) }
            : {}),
          ...(normalizeLogMetadata(body.metadata) ? { metadata: normalizeLogMetadata(body.metadata) } : {}),
        };

        const updatedDb = { ...currentDb };
        updatedDb.activityLogs = mergeActivityLogs([entry], currentDb.activityLogs);
        updatedDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
        updatedDb.updatedAt = new Date().toISOString();

        await writeDatabaseAsync(updatedDb, true, false);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(updatedDb);
          } catch (pgErr: any) {
            console.warn('[Postgres Activity Log Sync Notice]:', pgErr?.message);
          }
        }
        return entry;
      });

      res.json({ success: true, log: savedLog });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  app.delete('/api/activity-logs', deps.requireAdmin, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser!;
      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const prevCount = Array.isArray(currentDb.activityLogs) ? currentDb.activityLogs.length : 0;
        const liveUser = (currentDb?.users || []).find((u: any) => u.id === authUser.userId);
        const updatedDb = { ...currentDb, activityLogs: [] as any[] };
        const clearEntry = appendLogToDbObject(updatedDb, req, {
          userId: authUser.userId,
          userName: liveUser?.fullName || authUser.username,
          userRole: liveUser?.role || authUser.role,
          userRoleTitle: liveUser?.roleTitle,
          category: 'system',
          actionType: 'clear_logs',
          actionTitle: 'پاکسازی آرشیو لاگ‌های فعالیت',
          details: `پاکسازی کامل ${toPersianDigitsServer(prevCount)} رکورد لاگ سیستم توسط مدیر «${liveUser?.fullName || authUser.username}»`,
          severity: 'critical',
          metadata: { clearedCount: prevCount },
        });
        updatedDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
        updatedDb.updatedAt = new Date().toISOString();

        await writeDatabaseAsync(updatedDb, true, false);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(updatedDb);
          } catch (pgErr: any) {
            console.warn('[Postgres Clear Logs Notice]:', pgErr?.message);
          }
        }
        return { logs: updatedDb.activityLogs, auditEntry: clearEntry };
      });

      res.json({
        success: true,
        logs: result.logs,
        message: 'آرشیو لاگ‌های قبلی با ثبت رکورد ممیزی جدید پاکسازی شد.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  // -------------------------------------------------------------
  // 3.4 INTERNAL USER MESSAGING & LOGIN NOTICE ENDPOINTS
  // -------------------------------------------------------------
  app.get('/api/messages', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      if (settings.enableUserMessaging === false) {
        return res.json({
          success: true,
          enabled: false,
          canSend: false,
          messages: [],
          recipients: [],
          unreadCount: 0,
        });
      }
      const messages = filterUserMessagesForClient(dbData?.userMessages, authUser.userId, settings);
      const recipients = buildSafeMessageRecipients(dbData?.users || [], authUser, settings);
      const canSend = canUserSendMessagesServer(authUser, settings);
      const unreadCount = messages.filter(
        (m: any) => m.senderId !== authUser.userId && (!m.readBy || !m.readBy[authUser.userId])
      ).length;

      return res.json({
        success: true,
        enabled: true,
        canSend,
        messages,
        recipients,
        unreadCount,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post('/api/messages', dbWriteLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }

      const { title, body, recipientType, recipientIds, priority, showOnLogin, replyToMessageId } = req.body || {};
      const cleanBody = String(body || '').trim();
      const cleanTitle = String(title || '').trim();

      if (!cleanBody) {
        return res.status(400).json({ success: false, message: 'متن پیام نمی‌تواند خالی باشد.' });
      }
      if (cleanBody.length > 4000) {
        return res.status(400).json({ success: false, message: 'طول متن پیام نباید بیشتر از ۴۰۰۰ کاراکتر باشد.' });
      }
      if (cleanTitle.length > 160) {
        return res.status(400).json({ success: false, message: 'موضوع پیام نباید بیشتر از ۱۶۰ کاراکتر باشد.' });
      }

      const mode: 'all' | 'specific' = recipientType === 'all' ? 'all' : 'specific';
      const safePriority: 'normal' | 'important' | 'urgent' =
        priority === 'urgent' ? 'urgent' : priority === 'important' ? 'important' : 'normal';
      const shouldShowOnLogin = showOnLogin !== false;

      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const settings = currentDb?.settings || {};
        if (settings.enableUserMessaging === false) {
          const err: any = new Error('ماژول پیام‌رسان داخلی توسط مدیر غیرفعال شده است.');
          err.statusCode = 403;
          throw err;
        }

        const usersList = Array.isArray(currentDb?.users) ? currentDb.users : [];
        const senderUser = usersList.find((u: any) => u?.id === authUser.userId);
        if (!canUserSendMessagesServer(senderUser || authUser, settings)) {
          const err: any = new Error('ارسال پیام جدید در حال حاضر فقط برای مدیران و سرپرستان مجاز است.');
          err.statusCode = 403;
          throw err;
        }

        const activeUsers = usersList.filter((u: any) => u && u.id && u.isActive !== false);
        let finalRecipientIds: string[] = [];
        let finalRecipientNames: string[] = [];

        if (mode === 'all') {
          const otherActive = activeUsers.filter((u: any) => u.id !== authUser.userId);
          if (otherActive.length === 0) {
            const err: any = new Error('هیچ کاربر فعال دیگری برای دریافت پیام یافت نشد.');
            err.statusCode = 400;
            throw err;
          }
          finalRecipientIds = otherActive.map((u: any) => String(u.id));
          finalRecipientNames = ['همه کاربران سیستم'];
        } else {
          const requestedIds = Array.isArray(recipientIds)
            ? Array.from(new Set(recipientIds.map((id: any) => String(id || '').trim()).filter(Boolean)))
            : [];
          const validTargets = activeUsers.filter(
            (u: any) => u.id !== authUser.userId && requestedIds.includes(String(u.id))
          );
          if (validTargets.length === 0) {
            const err: any = new Error('لطفاً حداقل یک کاربر فعال را به‌عنوان گیرنده پیام انتخاب کنید.');
            err.statusCode = 400;
            throw err;
          }
          finalRecipientIds = validTargets.map((u: any) => String(u.id));
          finalRecipientNames = validTargets.map((u: any) => String(u.fullName || u.name || 'کاربر'));
        }

        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        let replyToTitle: string | undefined;
        if (replyToMessageId) {
          const parentMsg = existingMessages.find((m: any) => m?.id === replyToMessageId);
          if (parentMsg) {
            replyToTitle = String(parentMsg.title || parentMsg.body || '').slice(0, 80);
          }
        }

        const now = new Date();
        const dt = getTehranJalaliDateTime(now);
        const newMessage = {
          id: `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          senderId: authUser.userId,
          senderName: String(senderUser?.fullName || senderUser?.name || authUser.username || 'کاربر'),
          senderRoleTitle: getSafeUserRoleTitleServer(senderUser || authUser),
          senderAvatarColor: senderUser?.avatarColor || 'emerald',
          recipientType: mode,
          recipientIds: finalRecipientIds,
          recipientNames: finalRecipientNames,
          title: cleanTitle || (mode === 'all' ? 'اطلاعیه عمومی' : 'پیام جدید'),
          body: cleanBody,
          priority: safePriority,
          showOnLogin: shouldShowOnLogin,
          readBy: {},
          readByJalali: {},
          deletedFor: [],
          ...(replyToMessageId ? { replyToMessageId: String(replyToMessageId), replyToTitle } : {}),
          createdAt: now.toISOString(),
          jalaliDate: dt.dateOnly,
          jalaliTime: dt.time.slice(0, 5),
        };

        const nextMessages = [newMessage, ...existingMessages].slice(0, 500);
        currentDb.userMessages = nextMessages;
        appendLogToDbObject(currentDb, req, {
          userId: authUser.userId,
          userName: newMessage.senderName,
          userRole: senderUser?.role || authUser.role,
          userRoleTitle: newMessage.senderRoleTitle,
          category: 'users',
          actionType: 'send_user_message',
          actionTitle: mode === 'all' ? 'ارسال اطلاعیه همگانی به کاربران' : 'ارسال پیام داخلی به کاربر',
          details: `ارسال پیام «${newMessage.title}» به ${finalRecipientNames.join('، ')}`,
          severity: safePriority === 'urgent' ? 'warning' : 'info',
          entityType: 'user_message',
          entityId: newMessage.id,
          entityLabel: newMessage.title,
        });

        currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
        currentDb.updatedAt = now.toISOString();

        const successLocal = await writeDatabaseAsync(currentDb, true, false);
        let pgSaved = false;
        if (getPostgresStatus().connected) {
          try {
            pgSaved = await saveStateToPostgres(currentDb);
          } catch {}
        }
        if (!successLocal && !pgSaved) {
          throw new Error('خطا در ذخیره‌سازی پیام در سرور.');
        }
        return {
          message: newMessage,
          messages: filterUserMessagesForClient(currentDb.userMessages, authUser.userId, settings),
        };
      });

      return res.json({
        success: true,
        messageData: result.message,
        messages: result.messages,
      });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      return res.status(status).json({ success: false, message: err.message });
    }
  });

  app.post('/api/messages/read-all', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }

      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        const now = new Date();
        const dt = getTehranJalaliDateTime(now);
        const jalaliStamp = `${dt.dateOnly} - ${dt.time.slice(0, 5)}`;
        let changed = false;

        currentDb.userMessages = existingMessages.map((m: any) => {
          if (!m || m.senderId === authUser.userId) return m;
          const isRecipient =
            m.recipientType === 'all' ||
            (Array.isArray(m.recipientIds) && m.recipientIds.includes(authUser.userId));
          if (!isRecipient) return m;
          if (m.readBy && m.readBy[authUser.userId]) return m;
          changed = true;
          return {
            ...m,
            readBy: { ...(m.readBy || {}), [authUser.userId]: now.toISOString() },
            readByJalali: { ...(m.readByJalali || {}), [authUser.userId]: jalaliStamp },
          };
        });

        if (changed) {
          currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
          currentDb.updatedAt = now.toISOString();
          await writeDatabaseAsync(currentDb, true, false);
          if (getPostgresStatus().connected) {
            saveStateToPostgres(currentDb).catch(() => {});
          }
        }

        return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
      });

      return res.json({ success: true, messages: result });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post('/api/messages/:id/read', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }
      const targetId = String(req.params.id || '').trim();
      if (!targetId) {
        return res.status(400).json({ success: false, message: 'شناسه پیام نامعتبر است.' });
      }

      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        const now = new Date();
        const dt = getTehranJalaliDateTime(now);
        const jalaliStamp = `${dt.dateOnly} - ${dt.time.slice(0, 5)}`;
        let found = false;
        let changed = false;

        currentDb.userMessages = existingMessages.map((m: any) => {
          if (!m || m.id !== targetId) return m;
          const isRecipient =
            m.recipientType === 'all' ||
            (Array.isArray(m.recipientIds) && m.recipientIds.includes(authUser.userId));
          if (!isRecipient && m.senderId !== authUser.userId) return m;
          found = true;
          if (m.senderId === authUser.userId || (m.readBy && m.readBy[authUser.userId])) return m;
          changed = true;
          return {
            ...m,
            readBy: { ...(m.readBy || {}), [authUser.userId]: now.toISOString() },
            readByJalali: { ...(m.readByJalali || {}), [authUser.userId]: jalaliStamp },
          };
        });

        if (!found) {
          const err: any = new Error('پیام مورد نظر یافت نشد.');
          err.statusCode = 404;
          throw err;
        }

        if (changed) {
          currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
          currentDb.updatedAt = now.toISOString();
          await writeDatabaseAsync(currentDb, true, false);
          if (getPostgresStatus().connected) {
            saveStateToPostgres(currentDb).catch(() => {});
          }
        }

        return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
      });

      return res.json({ success: true, messages: result });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      return res.status(status).json({ success: false, message: err.message });
    }
  });

  app.delete('/api/messages/:id', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }
      const targetId = String(req.params.id || '').trim();
      const deleteAllScope = req.query?.scope === 'all';

      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        const targetMsg = existingMessages.find((m: any) => m?.id === targetId);
        if (!targetMsg) {
          const err: any = new Error('پیام مورد نظر یافت نشد.');
          err.statusCode = 404;
          throw err;
        }

        const isOwnerOrAdmin = isAdminUser(authUser) || targetMsg.senderId === authUser.userId;
        const isRecipient =
          targetMsg.recipientType === 'all' ||
          (Array.isArray(targetMsg.recipientIds) && targetMsg.recipientIds.includes(authUser.userId));

        if (!isOwnerOrAdmin && !isRecipient) {
          const err: any = new Error('شما مجاز به حذف این پیام نیستید.');
          err.statusCode = 403;
          throw err;
        }

        if (deleteAllScope && isOwnerOrAdmin) {
          currentDb.userMessages = existingMessages.filter((m: any) => m?.id !== targetId);
        } else {
          currentDb.userMessages = existingMessages.map((m: any) => {
            if (!m || m.id !== targetId) return m;
            const prevDel = Array.isArray(m.deletedFor) ? m.deletedFor : [];
            if (prevDel.includes(authUser.userId)) return m;
            return { ...m, deletedFor: [...prevDel, authUser.userId] };
          });
        }

        currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
        currentDb.updatedAt = new Date().toISOString();
        await writeDatabaseAsync(currentDb, true, false);
        if (getPostgresStatus().connected) {
          saveStateToPostgres(currentDb).catch(() => {});
        }

        return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
      });

      return res.json({ success: true, messages: result });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      return res.status(status).json({ success: false, message: err.message });
    }
  });

  // 3.5 Dedicated atomic endpoint for item deletion across all devices
  app.post('/api/db/delete-item', dbWriteLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (isReadOnlyRoleUser(authUser) || authUser?.role === 'warehouse') {
        const isWarehouse = authUser?.role === 'warehouse';
        return res.status(403).json({
          success: false,
          code: isWarehouse ? 'FORBIDDEN_DELETE_WAREHOUSE' : 'READ_ONLY_ACCOUNTANT',
          message: isWarehouse
            ? 'کاربر انباردار مجاز به حذف آیتم‌ها نیست.'
            : 'کاربر حسابدار فقط مجاز به مشاهده اطلاعات است و امکان حذف آیتم‌ها را ندارد.',
        });
      }
      const { type, id } = req.body;
      if (!type || !id || typeof id !== 'string') {
        return res.status(400).json({ success: false, message: 'نوع موجودیت و شناسه برای حذف الزامی است.' });
      }
      const callerIsAdmin = isAdminUser(authUser);
      const callerCanManageUsers = callerIsAdmin || Boolean(authUser?.permissions?.canManageUsers);
      const callerCanDeleteInvoice = callerIsAdmin || Boolean(authUser?.permissions?.canDeleteInvoice);
      const callerCanManageInventory = callerIsAdmin || Boolean(authUser?.permissions?.canManageInventory);
      const callerCanManageCustomers = callerIsAdmin || Boolean(authUser?.permissions?.canManageCustomers);
      const callerCanSettle = callerIsAdmin || Boolean(authUser?.permissions?.canSettleInvoices);
      const callerCanCreatePurchase = callerIsAdmin || Boolean(authUser?.permissions?.canCreatePurchaseInvoice);

      if (type === 'user' && !callerCanManageUsers) {
        return res.status(403).json({ success: false, message: 'شما مجوز حذف کاربران را ندارید.' });
      }
      if (type === 'invoice' && !callerCanDeleteInvoice) {
        return res.status(403).json({ success: false, message: 'شما مجوز حذف فاکتور را ندارید.' });
      }
      if ((type === 'product' || type === 'inboundReceipt' || type === 'directTransfer' || type === 'category') && !callerCanManageInventory) {
        return res.status(403).json({ success: false, message: 'شما مجوز حذف اقلام انبار یا دسته‌بندی را ندارید.' });
      }
      if (type === 'purchaseInvoice' && !callerCanDeleteInvoice && !callerCanCreatePurchase) {
        return res.status(403).json({ success: false, message: 'شما مجوز حذف فاکتور خرید را ندارید.' });
      }
      if (type === 'customer' && !callerCanManageCustomers) {
        return res.status(403).json({ success: false, message: 'شما مجوز حذف مشتریان را ندارید.' });
      }
      if (type === 'customerTransaction' && !callerCanManageCustomers && !callerCanSettle) {
        return res.status(403).json({ success: false, message: 'شما مجوز حذف اسناد مالی مشتری را ندارید.' });
      }
      if (type === 'savedVehicle' && !callerCanManageInventory && !authUser?.permissions?.canCreateInvoice) {
        return res.status(403).json({ success: false, message: 'شما مجوز حذف خودروی ثبت‌شده را ندارید.' });
      }

      const allowedTypes = new Set([
        'customerTransaction',
        'invoice',
        'product',
        'customer',
        'purchaseInvoice',
        'inboundReceipt',
        'directTransfer',
        'savedVehicle',
        'user',
        'category',
      ]);
      if (!allowedTypes.has(type)) {
        return res.status(400).json({ success: false, message: 'نوع موجودیت نامعتبر است.' });
      }

      const cleanId = id.trim();
      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        if (type === 'user') {
          if (cleanId === authUser?.userId) {
            const err: any = new Error('امکان حذف حساب کاربری فعال خودتان وجود ندارد.');
            err.statusCode = 400;
            throw err;
          }
          const currentUsers = Array.isArray(currentDb.users) ? currentDb.users : [];
          const targetUser = currentUsers.find((u: any) => u?.id === cleanId);
          if (targetUser && !callerIsAdmin && isAdminUser(targetUser)) {
            const err: any = new Error('فقط مدیر کل مجاز به حذف حساب‌های مدیر است.');
            err.statusCode = 403;
            throw err;
          }
          if (targetUser && targetUser.role === 'admin' && targetUser.isActive !== false) {
            const remainingActiveAdmins = currentUsers.filter(
              (u: any) => u?.id !== cleanId && u?.role === 'admin' && u?.isActive !== false
            );
            if (remainingActiveAdmins.length < 1) {
              const err: any = new Error('حداقل یک کاربر مدیر کل فعال باید در سامانه باقی بماند.');
              err.statusCode = 400;
              throw err;
            }
          }
        }
        const currentRev = typeof currentDb.revision === 'number' ? currentDb.revision : 1;
        const nowIso = new Date().toISOString();

        const tombstones = {
          invoices: [...(currentDb.tombstones?.invoices || currentDb.deletedInvoiceIds || [])],
          products: [...(currentDb.tombstones?.products || [])],
          customers: [...(currentDb.tombstones?.customers || [])],
          purchaseInvoices: [...(currentDb.tombstones?.purchaseInvoices || [])],
          inboundReceipts: [...(currentDb.tombstones?.inboundReceipts || [])],
          directTransfers: [...(currentDb.tombstones?.directTransfers || [])],
          savedVehicles: [...(currentDb.tombstones?.savedVehicles || [])],
          customerTransactions: [...(currentDb.tombstones?.customerTransactions || [])],
          users: [...(currentDb.tombstones?.users || [])],
          categories: [...(currentDb.tombstones?.categories || [])],
        };

        const updatedDb = { ...currentDb };

        switch (type) {
          case 'customerTransaction':
            if (!tombstones.customerTransactions.includes(cleanId)) tombstones.customerTransactions.push(cleanId);
            updatedDb.customerTransactions = (currentDb.customerTransactions || []).filter((t: any) => t.id !== cleanId);
            break;
          case 'invoice':
            if (!tombstones.invoices.includes(cleanId)) tombstones.invoices.push(cleanId);
            updatedDb.invoices = (currentDb.invoices || []).filter((i: any) => i.id !== cleanId);
            if (updatedDb.exitSlipLogs && updatedDb.exitSlipLogs[cleanId]) {
              const logs = { ...updatedDb.exitSlipLogs };
              delete logs[cleanId];
              updatedDb.exitSlipLogs = logs;
            }
            break;
          case 'product':
            if (!tombstones.products.includes(cleanId)) tombstones.products.push(cleanId);
            updatedDb.products = (currentDb.products || []).filter((p: any) => p.id !== cleanId);
            break;
          case 'customer':
            if (!tombstones.customers.includes(cleanId)) tombstones.customers.push(cleanId);
            updatedDb.customers = (currentDb.customers || []).filter((c: any) => c.id !== cleanId);
            break;
          case 'purchaseInvoice':
            if (!tombstones.purchaseInvoices.includes(cleanId)) tombstones.purchaseInvoices.push(cleanId);
            updatedDb.purchaseInvoices = (currentDb.purchaseInvoices || []).filter((p: any) => p.id !== cleanId);
            break;
          case 'inboundReceipt':
            if (!tombstones.inboundReceipts.includes(cleanId)) tombstones.inboundReceipts.push(cleanId);
            updatedDb.inboundReceipts = (currentDb.inboundReceipts || []).filter((r: any) => r.id !== cleanId);
            break;
          case 'directTransfer':
            if (!tombstones.directTransfers.includes(cleanId)) tombstones.directTransfers.push(cleanId);
            updatedDb.directTransfers = (currentDb.directTransfers || []).filter((t: any) => t.id !== cleanId);
            break;
          case 'savedVehicle':
            if (!tombstones.savedVehicles.includes(cleanId)) tombstones.savedVehicles.push(cleanId);
            updatedDb.savedVehicles = (currentDb.savedVehicles || []).filter((v: any) => v.id !== cleanId);
            break;
          case 'user':
            if (!tombstones.users.includes(cleanId)) tombstones.users.push(cleanId);
            updatedDb.users = (currentDb.users || []).filter((u: any) => u.id !== cleanId);
            break;
          case 'category': {
            const cleanCat = cleanId
              .replace(/[\u200B\uFEFF]/g, '')
              .replace(/[يیى]/g, 'ی')
              .replace(/[كک]/g, 'ک')
              .replace(/\s+/g, ' ')
              .trim();
            const cleanCatKey = cleanCat.toLowerCase();
            if (cleanCatKey && cleanCatKey !== 'عمومی') {
              if (!tombstones.categories.some((c: string) => c.trim().toLowerCase() === cleanCatKey)) {
                tombstones.categories.push(cleanCat);
              }
              updatedDb.categories = (currentDb.categories || []).filter(
                (c: string) =>
                  String(c || '')
                    .replace(/[\u200B\uFEFF]/g, '')
                    .replace(/[يیى]/g, 'ی')
                    .replace(/[كک]/g, 'ک')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .toLowerCase() !== cleanCatKey
              );
            }
            break;
          }
        }

        updatedDb.tombstones = tombstones;
        updatedDb.deletedInvoiceIds = tombstones.invoices;
        updatedDb.revision = currentRev + 1;
        updatedDb.updatedAt = nowIso;

        const successLocal = await writeDatabaseAsync(updatedDb, true, false);
        let pgSaved = false;
        if (getPostgresStatus().connected) {
          try {
            pgSaved = await saveStateToPostgres(updatedDb);
          } catch (err: any) {
            console.warn('[Postgres Delete Item Warning]:', err.message);
          }
        }

        return {
          success: true,
          revision: updatedDb.revision,
          checksum: updatedDb.checksum,
          type,
          deletedId: cleanId,
          storage: { local: successLocal, postgresql: pgSaved },
          message: `مورد مورد نظر با شناسه ${cleanId} با موفقیت در پایگاه‌داده سراسری حذف شد.`,
        };
      });

      res.json(result);
    } catch (error: any) {
      const status = typeof error?.statusCode === 'number' ? error.statusCode : 500;
      res.status(status).json({ success: false, message: error.message });
    }
  });
}
