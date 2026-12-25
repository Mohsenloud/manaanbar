import { DirectTransfer, DirectTransferReturnRecord, StockMovement } from '../../types';
import { getCurrentJalaliDate } from '../jalali';
import { STORAGE_KEYS } from './constants';
import { safeLocalStorageGet, safeLocalStorageSet } from './localCache';
import { initialDirectTransfers } from './seedData';

export const directTransferMethods = {
  // -------------------------------------------------------------
  // خروج و ورود مستقیم انبار بدون فاکتور (امانی، تعمیرات، مصرف کارگاه)
  // -------------------------------------------------------------
  getDirectTransfers(this: any): DirectTransfer[] {
    const data = safeLocalStorageGet(STORAGE_KEYS.DIRECT_TRANSFERS);
    const tombstones = this.getDeletedTombstones();
    const transDelSet = new Set(tombstones.directTransfers || []);

    if (!data) {
      const clean = initialDirectTransfers.filter((t) => !transDelSet.has(t.id));
      safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify(clean));
      return clean;
    }
    try {
      const parsed = JSON.parse(data);
      const list = Array.isArray(parsed) ? parsed : initialDirectTransfers;
      return list.filter((t: DirectTransfer) => !transDelSet.has(t.id));
    } catch {
      return initialDirectTransfers.filter((t) => !transDelSet.has(t.id));
    }
  },

  saveDirectTransfers(this: any, transfers: DirectTransfer[]) {
    safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify(transfers));
    this.pushToServer({ directTransfers: transfers });
    this.notifyChange();
  },

  /**
   * ثبت خروج مستقیم از انبار بدون فاکتور (امانی/تعمیرات/مصرف)
   * موجودی کالاهای انباری کسر شده و رکوردهای کاردکس ثبت می‌شوند
   */
  createDirectTransferDispatch(this: any, transferData: Omit<DirectTransfer, 'id' | 'createdAt'>): DirectTransfer {
    const id = `trf-${Date.now()}`;
    const newTransfer: DirectTransfer = {
      ...transferData,
      id,
      createdAt: getCurrentJalaliDate(),
    };

    // 1. کسر موجودی کالاها و تنوع‌ها (فقط برای کالاهای انباری، نه اموال/تجهیزات کارگاهی خارج از لیست فروش)
    const currentProducts = this.getProducts();
    const currentMovements = this.getMovements();
    const updatedProducts = [...currentProducts];
    const newMovements: StockMovement[] = [];

    const typeLabel =
      newTransfer.type === 'repair' ? 'تعمیرات و سرویس' :
      newTransfer.type === 'temporary_loan' ? 'امانی و تست' :
      newTransfer.type === 'internal_use' ? 'مصرف داخلی' :
      newTransfer.type === 'sample' ? 'نمونه کالا' : 'خروج مستقیم';

    for (const item of newTransfer.items) {
      if (item.isCustomAsset) continue;
      const pIdx = updatedProducts.findIndex((p) => p.id === item.productId);
      if (pIdx !== -1) {
        const prod = { ...updatedProducts[pIdx] };

        if (item.variantId && prod.hasVariants && Array.isArray(prod.variants)) {
          prod.variants = prod.variants.map((v: any) => {
            if (v.id === item.variantId) {
              return { ...v, stock: Math.max(0, v.stock - item.quantity) };
            }
            return v;
          });
          prod.stock = prod.variants.reduce((sum: any, v: any) => sum + (v.stock || 0), 0);
        } else {
          prod.stock = Math.max(0, prod.stock - item.quantity);
        }

        prod.updatedAt = getCurrentJalaliDate();
        updatedProducts[pIdx] = prod;

        const vehicleTxt = newTransfer.dispatchVehicleInfo ? ` (خودرو: ${newTransfer.dispatchVehicleInfo})` : '';
        const receiverTxt = newTransfer.receiverName ? ` به ${newTransfer.receiverName}` : '';
        const serialTxt = item.serialNumber ? ` [سریال: ${item.serialNumber}]` : '';

        newMovements.push({
          id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          productId: prod.id,
          productName: prod.name,
          variantId: item.variantId,
          variantName: item.variantName,
          type: 'direct_out',
          quantity: -item.quantity,
          remainingStock: prod.stock,
          invoiceNumber: newTransfer.transferNumber,
          date: getCurrentJalaliDate(),
          note: `خروج بدون فاکتور (${typeLabel} - برگه ${newTransfer.transferNumber})${receiverTxt}${vehicleTxt}${serialTxt}`,
        });
      }
    }

    // 2. ذخیره محصولات، کاردکس و لیست حواله‌ها
    this.saveProducts(updatedProducts);
    if (newMovements.length > 0) {
      this.saveMovements([...newMovements, ...currentMovements]);
    }

    const currentTransfers = this.getDirectTransfers();
    const updatedTransfers = [newTransfer, ...currentTransfers];
    this.saveDirectTransfers(updatedTransfers);

    // 3. ثبت در لاگ فعالیت سیستم
    this.logActivity({
      category: 'warehouse',
      actionType: 'direct_transfer_dispatch',
      actionTitle: `ثبت خروج مستقیم انبار: ${newTransfer.transferNumber}`,
      details: `${typeLabel} - تحویل به: ${newTransfer.receiverName} | خودرو: ${newTransfer.dispatchVehicleInfo || 'نامشخص'} | اقلام: ${newTransfer.items.map((i) => `${i.productName} (${i.quantity} ${i.unit})`).join('، ')}`,
      severity: 'info',
      entityType: 'direct_transfer',
      entityId: newTransfer.id,
      entityLabel: newTransfer.transferNumber,
      metadata: {
        transferType: typeLabel,
        receiverName: newTransfer.receiverName || null,
        vehicleInfo: newTransfer.dispatchVehicleInfo || null,
        itemsCount: newTransfer.items.length,
        isReturnable: Boolean(newTransfer.isReturnable),
      },
    });

    this.notifyChange();
    return newTransfer;
  },

  /**
   * ویرایش مشخصات برگه خروج مستقیم (عنوان، موعد بازگشت، گیرنده، خودرو، مقصد، هزینه و یادداشت‌ها)
   */
  updateDirectTransfer(
    this: any,
    transferId: string,
    updates: Partial<DirectTransfer>
  ): { success: boolean; message?: string; transfer?: DirectTransfer } {
    const transfers = this.getDirectTransfers();
    const tIdx = transfers.findIndex((t: any) => t.id === transferId);
    if (tIdx === -1) {
      return { success: false, message: 'حواله مورد نظر یافت نشد.' };
    }

    const current = transfers[tIdx];
    const updated: DirectTransfer = {
      ...current,
      ...updates,
      id: current.id,
      createdAt: current.createdAt,
      updatedAt: getCurrentJalaliDate(),
    };

    transfers[tIdx] = updated;
    this.saveDirectTransfers(transfers);

    this.logActivity({
      category: 'warehouse',
      actionType: 'direct_transfer_update',
      actionTitle: `ویرایش حواله امانی/تعمیرات: ${updated.transferNumber}`,
      details: `عنوان: ${updated.title} | تحویل‌گیرنده: ${updated.receiverName} | موعد بازگشت: ${updated.expectedReturnDate || 'تعیین‌نشده'}`,
      severity: 'warning',
      entityType: 'direct_transfer',
      entityId: updated.id,
      entityLabel: updated.transferNumber,
      metadata: {
        receiverName: updated.receiverName || null,
        expectedReturnDate: updated.expectedReturnDate || null,
        status: updated.status || null,
      },
    });

    this.notifyChange();
    return { success: true, transfer: updated };
  },

  /**
   * مختومه کردن برگه در جریان بدون نیاز به بازگشت کالا (مصرف‌شده، تبدیل به فروش، یا اسقاط دستگاه)
   */
  completeDirectTransferWithoutReturn(
    this: any,
    transferId: string,
    reasonNote?: string
  ): { success: boolean; message?: string; transfer?: DirectTransfer } {
    const transfers = this.getDirectTransfers();
    const tIdx = transfers.findIndex((t: any) => t.id === transferId);
    if (tIdx === -1) {
      return { success: false, message: 'حواله مورد نظر یافت نشد.' };
    }

    const target = { ...transfers[tIdx] };
    target.status = 'completed_no_return';
    target.isReturnable = false;
    target.updatedAt = getCurrentJalaliDate();
    if (reasonNote && reasonNote.trim()) {
      target.dispatchNotes = target.dispatchNotes
        ? `${target.dispatchNotes} | مختومه: ${reasonNote.trim()}`
        : `مختومه: ${reasonNote.trim()}`;
    }

    transfers[tIdx] = target;
    this.saveDirectTransfers(transfers);

    this.logActivity({
      category: 'warehouse',
      actionType: 'direct_transfer_complete',
      actionTitle: `مختومه‌سازی حواله ${target.transferNumber}`,
      details: `حواله «${target.title}» به وضعیت مختومه (بدون بازگشت) تغییر یافت.${reasonNote ? ` علت: ${reasonNote}` : ''}`,
      severity: 'warning',
      entityType: 'direct_transfer',
      entityId: target.id,
      entityLabel: target.transferNumber,
      metadata: {
        reason: reasonNote || null,
        receiverName: target.receiverName || null,
      },
    });

    this.notifyChange();
    return { success: true, transfer: target };
  },

  /**
   * ثبت ورود و بازگشت دستگاه به انبار (پایان تعمیرات یا امانی)
   * اقلام بازگشتی به موجودی انبار برگردانده شده و در کاردکس ثبت می‌شوند
   */
  recordDirectTransferReturn(
    this: any,
    transferId: string,
    returnData: Omit<DirectTransferReturnRecord, 'id'>
  ): { success: boolean; message?: string; transfer?: DirectTransfer } {
    const transfers = this.getDirectTransfers();
    const tIdx = transfers.findIndex((t: any) => t.id === transferId);
    if (tIdx === -1) {
      return { success: false, message: 'حواله خروج مورد نظر یافت نشد.' };
    }

    const targetTransfer = { ...transfers[tIdx] };
    const returnRecordId = `ret-${Date.now()}`;
    const returnRecord: DirectTransferReturnRecord = {
      ...returnData,
      id: returnRecordId,
    };

    // 1. برگرداندن موجودی کالاها به انبار (مگر اینکه قلم، تجهیز کارگاهی سفارشی یا اسقاط‌شده باشد)
    const currentProducts = this.getProducts();
    const currentMovements = this.getMovements();
    const updatedProducts = [...currentProducts];
    const newMovements: StockMovement[] = [];
    const skippedVariantNames: string[] = [];
    const isScrapped = returnData.healthStatus === 'scrapped';

    const updatedItems = targetTransfer.items.map((item: any) => {
      const returnedItem = returnData.itemsReturned.find((r) =>
        r.itemId ? r.itemId === item.id : r.productId === item.productId
      );
      if (returnedItem && returnedItem.quantity > 0) {
        const newReturnedQty = (item.returnedQuantity || 0) + returnedItem.quantity;

        if (!item.isCustomAsset && !isScrapped) {
          const pIdx = updatedProducts.findIndex((p) => p.id === item.productId);
          if (pIdx !== -1) {
            const prod = { ...updatedProducts[pIdx] };
            const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
            let matchedVariant = item.variantId && prod.variants
              ? prod.variants.find((v: any) => v.id === item.variantId)
              : undefined;
            if (!matchedVariant && hasVariants && !item.variantId && prod.variants!.length === 1) {
              matchedVariant = prod.variants![0];
            }
            if (!matchedVariant && hasVariants && item.variantName && item.variantName.trim() && prod.variants) {
              const norm = item.variantName.trim().toLowerCase();
              matchedVariant = prod.variants.find((v: any) => String(v.name || '').trim().toLowerCase() === norm);
            }

            if (hasVariants && !matchedVariant) {
              if (!skippedVariantNames.includes(prod.name)) {
                skippedVariantNames.push(prod.name);
              }
              return {
                ...item,
                returnedQuantity: newReturnedQty,
              };
            }

            if (hasVariants && prod.variants && matchedVariant) {
              prod.variants = prod.variants.map((v: any) =>
                v.id === matchedVariant!.id
                  ? { ...v, stock: (Number(v.stock) || 0) + returnedItem.quantity }
                  : v
              );
              prod.stock = prod.variants.reduce((sum: any, v: any) => sum + (Number(v.stock) || 0), 0);
            } else {
              prod.stock = (Number(prod.stock) || 0) + returnedItem.quantity;
            }
            prod.updatedAt = getCurrentJalaliDate();
            updatedProducts[pIdx] = prod;

            const resolvedVariantName = matchedVariant?.name || item.variantName;
            const vehicleTxt = returnData.returnVehicleInfo ? ` (با خودرو: ${returnData.returnVehicleInfo})` : '';
            const returnerTxt = returnData.returnerName ? ` توسط ${returnData.returnerName}` : '';
            const healthTxt =
              returnData.healthStatus === 'repaired' ? ' [تعمیر شده و سالم]' :
              returnData.healthStatus === 'healthy' ? ' [سالم و بدون عیب]' :
              returnData.healthStatus === 'unrepaired' ? ' [تعمیر نشده]' :
              returnData.healthStatus === 'damaged' ? ' [دارای عیب یا نقص]' : '';

            newMovements.push({
              id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              productId: prod.id,
              productName: resolvedVariantName ? `${prod.name} (${resolvedVariantName})` : prod.name,
              variantId: matchedVariant?.id || item.variantId,
              variantName: resolvedVariantName,
              type: 'direct_in',
              quantity: returnedItem.quantity,
              remainingStock: prod.stock,
              invoiceNumber: targetTransfer.transferNumber,
              date: getCurrentJalaliDate(),
              note: `ورود/بازگشت به انبار (برگه ${targetTransfer.transferNumber})${returnerTxt}${vehicleTxt}${healthTxt}`,
            });
          }
        }

        return { ...item, returnedQuantity: newReturnedQty };
      }
      return item;
    });

    targetTransfer.items = updatedItems;

    // 2. تعیین وضعیت جدید حواله (کاملاً بازگشته یا بخشی بازگشته)
    const allReturned = updatedItems.every((i: any) => (i.returnedQuantity || 0) >= i.quantity);
    const anyReturned = updatedItems.some((i: any) => (i.returnedQuantity || 0) > 0);

    if (allReturned) {
      targetTransfer.status = isScrapped ? 'completed_no_return' : 'returned';
    } else if (anyReturned) {
      targetTransfer.status = 'partially_returned';
    }

    targetTransfer.returnRecords = [...(targetTransfer.returnRecords || []), returnRecord];
    targetTransfer.updatedAt = getCurrentJalaliDate();

    // 3. ذخیره‌سازی
    this.saveProducts(updatedProducts);
    if (newMovements.length > 0) {
      this.saveMovements([...newMovements, ...currentMovements]);
    }
    transfers[tIdx] = targetTransfer;
    this.saveDirectTransfers(transfers);

    // 4. ثبت در لاگ فعالیت
    this.logActivity({
      category: 'warehouse',
      actionType: 'direct_transfer_return',
      actionTitle: `ثبت ورود/بازگشت به انبار: ${targetTransfer.transferNumber}`,
      details: `آورنده: ${returnData.returnerName} | خودرو: ${returnData.returnVehicleInfo || 'نامشخص'} | تحویل‌گیرنده در انبار: ${returnData.receivedByWarehouseUser} | وضعیت: ${targetTransfer.status === 'returned' ? 'تکمیل کامل برگشت' : 'بخشی از اقلام برگشت داده شد'}`,
      severity: 'info',
      entityType: 'direct_transfer',
      entityId: targetTransfer.id,
      entityLabel: targetTransfer.transferNumber,
      metadata: {
        returnerName: returnData.returnerName || null,
        vehicleInfo: returnData.returnVehicleInfo || null,
        receivedBy: returnData.receivedByWarehouseUser || null,
        healthStatus: returnData.healthStatus || null,
        returnedItemsCount: returnData.itemsReturned.length,
        finalStatus: targetTransfer.status,
      },
    });

    this.notifyChange();
    if (skippedVariantNames.length > 0) {
      const warningMsg = `⚠️ تنوع کالاهای زیر یافت نشد و به موجودی انبار برنگشت: ${skippedVariantNames.join('، ')}`;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sepehr-toast', { detail: { message: warningMsg } }));
      }
      return { success: true, transfer: targetTransfer, message: warningMsg };
    }
    return { success: true, transfer: targetTransfer };
  },

  deleteDirectTransfer(this: any, transferId: string, returnStockToWarehouse = false): { success: boolean; message?: string } {
    const transfers = this.getDirectTransfers();
    const target = transfers.find((t: any) => t.id === transferId);
    if (!target) {
      return { success: false, message: 'حواله مورد نظر یافت نشد.' };
    }

    // اگر حواله در وضعیت خارج شده یا بخشی بازگشته بود و کاربر خواسته موجودی باقیمانده برگردد:
    if (
      returnStockToWarehouse &&
      (target.status === 'dispatched' || target.status === 'partially_returned')
    ) {
      const currentProducts = this.getProducts();
      const currentMovements = this.getMovements();
      const updatedProducts = [...currentProducts];
      const newMovements: StockMovement[] = [];

      for (const item of target.items) {
        if (item.isCustomAsset) continue;
        const remainingToRevert = Math.max(0, item.quantity - (item.returnedQuantity || 0));
        if (remainingToRevert > 0) {
          const pIdx = updatedProducts.findIndex((p) => p.id === item.productId);
          if (pIdx !== -1) {
            const p = { ...updatedProducts[pIdx] };
            if (item.variantId && p.hasVariants && Array.isArray(p.variants)) {
              p.variants = p.variants.map((v: any) =>
                v.id === item.variantId ? { ...v, stock: v.stock + remainingToRevert } : v
              );
              p.stock = p.variants.reduce((sum: any, v: any) => sum + (v.stock || 0), 0);
            } else {
              p.stock += remainingToRevert;
            }
            p.updatedAt = getCurrentJalaliDate();
            updatedProducts[pIdx] = p;

            newMovements.push({
              id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              productId: p.id,
              productName: p.name,
              variantId: item.variantId,
              variantName: item.variantName,
              type: 'direct_in',
              quantity: remainingToRevert,
              remainingStock: p.stock,
              invoiceNumber: target.transferNumber,
              date: getCurrentJalaliDate(),
              note: `برگشت موجودی به انبار بابت حذف برگه خروج مستقیم (${target.transferNumber})`,
            });
          }
        }
      }
      this.saveProducts(updatedProducts);
      if (newMovements.length > 0) {
        this.saveMovements([...newMovements, ...currentMovements]);
      }
    }

    const cleanId = String(transferId).trim();
    this.recordTombstone('directTransfers', cleanId);

    const filtered = transfers.filter((t: any) => t.id !== cleanId);
    this.saveDirectTransfers(filtered);

    this.logActivity({
      category: 'warehouse',
      actionType: 'delete_direct_transfer',
      actionTitle: `حذف حواله خروج مستقیم ${target.transferNumber}`,
      details: `حواله ${target.title} از سیستم حذف شد. ${returnStockToWarehouse ? 'موجودی کالاهای باقیمانده به انبار برگشت داده شد.' : ''}`,
      severity: 'critical',
      entityType: 'direct_transfer',
      entityId: cleanId,
      entityLabel: target.transferNumber,
      metadata: {
        title: target.title || null,
        receiverName: target.receiverName || null,
        stockReturned: returnStockToWarehouse,
      },
    });

    this.notifyChange();
    return { success: true };
  },

};
