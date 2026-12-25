import express from 'express';
import { getPostgresStatus, saveStateToPostgres } from '../../db';
import {
  enqueueDbWrite,
  getLatestConvergedDatabase,
  writeDatabaseAsync,
} from '../../persistence';
import {
  AuthenticatedRequest,
  dbWriteLimiter,
  isAdminUser,
  isReadOnlyRoleUser,
} from '../../security';
import { setNoCacheHeaders } from '../../utils/netAndDates';

export function registerDeleteItemRoute(app: express.Express): void {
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
