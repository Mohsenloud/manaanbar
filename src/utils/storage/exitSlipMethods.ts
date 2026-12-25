import {
  ExitSlipData,
  ExitSlipDeliveryBatch,
  ExitSlipDeliveryItemQty,
  ExitSlipPrintRecord,
  Invoice,
} from '../../types';
import {
  generateNextExitSlipNumber,
  generateNextInboundReceiptNumber,
  generateNextInvoiceNumber,
  generateNextPurchaseInvoiceNumber,
  generateNextTransferNumber,
} from '../codeGenerator';
import { getExitSlipItemProgress, roundExitQty } from '../exitSlipHelper';
import { getCurrentJalaliDate, getCurrentJalaliTime, toEnglishDigits } from '../jalali';
import { isPureServiceInvoice } from '../serviceHelper';
import { STORAGE_KEYS } from './constants';
import { filterNonDuplicateExitSlipLogs, safeLocalStorageGet, safeLocalStorageSet } from './localCache';

export const exitSlipMethods = {
  // EXIT SLIP (حواله خروج از انبار) METHODS
  // توجه بسیار مهم: پیش‌فاکتورها به هیچ عنوان حواله خروج انبار ندارند!
  getExitSlipLogs(this: any): Record<string, ExitSlipData> {
    const invoices = this.getInvoices();
    const proformaIds = new Set(invoices.filter((i: any) => i.isProforma).map((i: any) => i.id));
    const merged: Record<string, ExitSlipData> = {};

    // Reconstruct authoritative exit slips embedded in invoices (avoids storing duplicate copies)
    for (const inv of invoices) {
      if (inv && inv.id && !inv.isProforma && inv.exitSlip && typeof inv.exitSlip === 'object') {
        merged[inv.id] = inv.exitSlip;
      }
    }

    const data = safeLocalStorageGet(STORAGE_KEYS.EXIT_SLIP_LOGS);
    if (!data) return merged;
    try {
      const parsed = JSON.parse(data);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return merged;
      }
      // پاکسازی خودکار: پیش‌فاکتورها نباید در لیست یا لاگ حواله خروج باشند
      let hasProforma = false;
      const cleanedExtra: Record<string, ExitSlipData> = {};
      for (const [key, val] of Object.entries(parsed)) {
        if (proformaIds.has(key)) {
          hasProforma = true;
        } else if (val && typeof val === 'object') {
          cleanedExtra[key] = val as ExitSlipData;
          merged[key] = val as ExitSlipData;
        }
      }
      if (hasProforma) {
        safeLocalStorageSet(
          STORAGE_KEYS.EXIT_SLIP_LOGS,
          JSON.stringify(filterNonDuplicateExitSlipLogs(cleanedExtra, invoices))
        );
      }
      return merged;
    } catch {
      return merged;
    }
  },

  saveExitSlipLogs(this: any, logs: Record<string, ExitSlipData>, skipServerPush = false) {
    const safeLogs = (logs && typeof logs === 'object' && !Array.isArray(logs)) ? logs : {};
    const extraOnly = filterNonDuplicateExitSlipLogs(safeLogs, this.getInvoices());
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(extraOnly));
    this._lastLocalExitSlipSaveTime = Date.now();
    if (!skipServerPush) {
      this.pushToServer({ exitSlipLogs: safeLogs });
    }
    this.notifyChange();
  },

  // ----------------------------------------------------
  // شماره‌گذاری ترتیبی و منظم اسناد و حواله‌ها (بدون رندوم)
  // ----------------------------------------------------

  getNextInvoiceNumber(this: any, isProforma = false): string {
    const invoices = this.getInvoices();
    return generateNextInvoiceNumber(invoices, isProforma);
  },

  getNextExitSlipNumber(this: any): string {
    const logs = this.getExitSlipLogs();
    const products = this.getProducts();
    const invoices = this.getInvoices().filter((i: any) => !i.isProforma && !isPureServiceInvoice(i, products));
    return generateNextExitSlipNumber(logs, invoices);
  },

  getOrAssignExitSlipNumber(this: any, invoiceId: string, _invoiceNumber?: string): string {
    const invoices = this.getInvoices();
    const targetInv = invoices.find((i: any) => i.id === invoiceId);
    const products = this.getProducts();

    // برای پیش‌فاکتورها و همچنین ثبت خدمات (فاکتورهای صرفاً خدماتی فاقد کالای فیزیکی)، به هیچ عنوان حواله خروج تولید نمی‌شود
    if (!targetInv || targetInv.isProforma || isPureServiceInvoice(targetInv, products)) {
      const logs = this.getExitSlipLogs();
      if (logs[invoiceId]) {
        this.deleteExitSlipLog(invoiceId);
      }
      return '';
    }

    const logs = this.getExitSlipLogs();
    const current = logs[invoiceId];
    const resolvedNum = current?.slipNumber || targetInv.exitSlip?.slipNumber || this.getNextExitSlipNumber();
    if (current?.slipNumber && targetInv.exitSlip?.slipNumber === current.slipNumber) {
      return current.slipNumber;
    }
    const updated: ExitSlipData = {
      ...(targetInv.exitSlip || {}),
      ...(current || {
        invoiceId,
        printCount: 0,
        history: [],
      }),
      invoiceId,
      slipNumber: resolvedNum,
    };
    const updatedInvoices = invoices.map((inv: any) =>
      inv.id === invoiceId ? { ...inv, exitSlip: updated } : inv
    );
    safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(updatedInvoices));
    safeLocalStorageSet(
      STORAGE_KEYS.EXIT_SLIP_LOGS,
      JSON.stringify(filterNonDuplicateExitSlipLogs(logs, updatedInvoices))
    );
    this._lastLocalExitSlipSaveTime = Date.now();

    this.pushToServer({ exitSlipLogs: logs, invoices: updatedInvoices });
    this.notifyChange();
    return resolvedNum;
  },

  deleteExitSlipLog(this: any, invoiceId: string) {
    const logs = this.getExitSlipLogs();
    const invoices = this.getInvoices();
    let changed = false;
    if (logs[invoiceId]) {
      delete logs[invoiceId];
      changed = true;
    }
    let updatedInvoices = invoices;
    if (invoices.some((i: any) => i.id === invoiceId && i.exitSlip)) {
      updatedInvoices = invoices.map((i: any) => {
        if (i.id !== invoiceId) return i;
        const { exitSlip: _removed, ...rest } = i;
        return rest;
      });
      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(updatedInvoices));
      changed = true;
    }
    if (changed) {
      const extraOnly = filterNonDuplicateExitSlipLogs(logs, updatedInvoices);
      safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(extraOnly));
      this._lastLocalExitSlipSaveTime = Date.now();
      this.pushToServer({ exitSlipLogs: logs, invoices: updatedInvoices });
      this.notifyChange();
    }
  },

  getNextInboundReceiptNumber(this: any): string {
    const receipts = this.getInboundReceipts();
    return generateNextInboundReceiptNumber(receipts);
  },

  getNextPurchaseInvoiceNumber(this: any): string {
    const purchases = this.getPurchaseInvoices();
    return generateNextPurchaseInvoiceNumber(purchases);
  },

  getNextTransferNumber(this: any): string {
    const transfers = this.getDirectTransfers();
    return generateNextTransferNumber(transfers);
  },

  getExitSlipLog(this: any, invoiceId: string): ExitSlipData {
    const invoices = this.getInvoices();
    const targetInv = invoices.find((i: any) => i.id === invoiceId);
    if (targetInv?.isProforma) {
      return {
        invoiceId,
        printCount: 0,
        history: [],
      };
    }
    const logs = this.getExitSlipLogs();
    return logs[invoiceId] || {
      invoiceId,
      printCount: 0,
      history: [],
    };
  },

  recordExitSlipPrint(
    this: any,
    invoiceId: string, 
    printedBy: string, 
    printedAt?: string,
    fallbackData?: Partial<ExitSlipData>
  ): ExitSlipData {
    const invoices = this.getInvoices();
    const targetInv = invoices.find((i: any) => i.id === invoiceId);
    if (targetInv?.isProforma) {
      return (fallbackData as ExitSlipData) || { invoiceId, printCount: 0, history: [] };
    }

    const logs = this.getExitSlipLogs();
    const current = logs[invoiceId] || targetInv?.exitSlip || fallbackData || {
      invoiceId,
      printCount: 0,
      history: [],
    };
    const timestamp = printedAt || `${getCurrentJalaliDate()} - ساعت ${getCurrentJalaliTime()}`;
    const newRecord: ExitSlipPrintRecord = {
      printedAt: timestamp,
      printedBy: printedBy || 'انباردار',
    };
    const updated: ExitSlipData = {
      ...fallbackData,
      ...current,
      invoiceId,
      slipNumber: current.slipNumber || fallbackData?.slipNumber || this.getNextExitSlipNumber(),
      printCount: (current.printCount || fallbackData?.printCount || 0) + 1,
      lastPrintedAt: timestamp,
      lastPrintedBy: printedBy || 'انباردار',
      history: [newRecord, ...(current.history || fallbackData?.history || [])],
    };

    // Explicitly guarantee delivery details are never wiped
    if (fallbackData?.receiverName && !updated.receiverName) updated.receiverName = fallbackData.receiverName;
    if (fallbackData?.receiverPhone && !updated.receiverPhone) updated.receiverPhone = fallbackData.receiverPhone;
    if (fallbackData?.vehicleInfo && !updated.vehicleInfo) updated.vehicleInfo = fallbackData.vehicleInfo;
    if (fallbackData?.deliveryNotes && !updated.deliveryNotes) updated.deliveryNotes = fallbackData.deliveryNotes;
    if (fallbackData?.isDelivered !== undefined && updated.isDelivered === undefined) updated.isDelivered = fallbackData.isDelivered;
    if (fallbackData?.deliveryStatus && !updated.deliveryStatus) updated.deliveryStatus = fallbackData.deliveryStatus;
    if (Array.isArray(fallbackData?.deliveryBatches) && fallbackData.deliveryBatches.length > 0 && (!Array.isArray(updated.deliveryBatches) || updated.deliveryBatches.length === 0)) {
      updated.deliveryBatches = fallbackData.deliveryBatches;
    }
    if (fallbackData?.deliveredAt && !updated.deliveredAt) updated.deliveredAt = fallbackData.deliveredAt;
    if (fallbackData?.deliveredBy && !updated.deliveredBy) updated.deliveredBy = fallbackData.deliveredBy;

    logs[invoiceId] = updated;
    this._lastLocalExitSlipSaveTime = Date.now();
    if (targetInv) {
      targetInv.exitSlip = updated;
      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));
      safeLocalStorageSet(
        STORAGE_KEYS.EXIT_SLIP_LOGS,
        JSON.stringify(filterNonDuplicateExitSlipLogs(logs, invoices))
      );
      this.pushToServer({ exitSlipLogs: logs, invoices });
    } else {
      safeLocalStorageSet(
        STORAGE_KEYS.EXIT_SLIP_LOGS,
        JSON.stringify(filterNonDuplicateExitSlipLogs(logs, invoices))
      );
      this.pushToServer({ exitSlipLogs: logs });
    }
    this.notifyChange();
    return updated;
  },

  updateExitSlipDelivery(
    this: any,
    invoiceId: string,
    deliveryData: {
      isDelivered: boolean;
      deliveredAt?: string;
      deliveredBy?: string;
      receiverName?: string;
      receiverPhone?: string;
      vehicleInfo?: string;
      deliveryNotes?: string;
      slipNumber?: string;
      deliveryMode?: 'full_remaining' | 'partial' | 'update_info' | 'reset';
      batchItems?: Array<{ itemKey: string; quantity: number }>;
    }
  ): ExitSlipData {
    const invoices = this.getInvoices();
    const products = this.getProducts();
    const targetInv = invoices.find((i: any) => i.id === invoiceId);
    if (targetInv?.isProforma) {
      return { invoiceId, printCount: 0, history: [] };
    }

    const logs = this.getExitSlipLogs();
    const current: ExitSlipData = logs[invoiceId] || targetInv?.exitSlip || {
      invoiceId,
      printCount: 0,
      history: [],
    };
    const existingBatches: ExitSlipDeliveryBatch[] = Array.isArray(current.deliveryBatches)
      ? current.deliveryBatches.filter((b) => b && Array.isArray(b.items))
      : [];

    const resolvedSlipNumber = deliveryData.slipNumber || current.slipNumber || this.getNextExitSlipNumber();
    const nowStamp = `${getCurrentJalaliDate()} - ساعت ${getCurrentJalaliTime()}`;

    let updated: ExitSlipData;
    let recordedBatch: ExitSlipDeliveryBatch | null = null;

    if (deliveryData.deliveryMode === 'reset' || (!deliveryData.deliveryMode && !deliveryData.isDelivered)) {
      // Cancel / reset all delivery progress to pending
      updated = {
        ...current,
        ...deliveryData,
        slipNumber: resolvedSlipNumber,
        isDelivered: false,
        deliveryStatus: 'pending',
        deliveryBatches: [],
        deliveredAt: '',
        deliveredBy: '',
      };
    } else if (deliveryData.deliveryMode === 'update_info') {
      // Save driver/vehicle info without recording a new delivery batch (or update latest batch info if already delivered)
      const progress = getExitSlipItemProgress(targetInv, current, products);
      let nextBatches = existingBatches;
      if (progress.status === 'delivered' && existingBatches.length > 0) {
        const lastIdx = existingBatches.length - 1;
        nextBatches = existingBatches.map((b, idx) =>
          idx === lastIdx
            ? {
                ...b,
                receiverName: deliveryData.receiverName ?? b.receiverName,
                receiverPhone: deliveryData.receiverPhone ?? b.receiverPhone,
                vehicleInfo: deliveryData.vehicleInfo ?? b.vehicleInfo,
                deliveredAt: deliveryData.deliveredAt || b.deliveredAt,
                deliveredBy: deliveryData.deliveredBy || b.deliveredBy,
                deliveryNotes: deliveryData.deliveryNotes ?? b.deliveryNotes,
              }
            : b
        );
      }
      updated = {
        ...current,
        receiverName: deliveryData.receiverName ?? current.receiverName,
        receiverPhone: deliveryData.receiverPhone ?? current.receiverPhone,
        vehicleInfo: deliveryData.vehicleInfo ?? current.vehicleInfo,
        deliveryNotes: deliveryData.deliveryNotes ?? current.deliveryNotes,
        deliveredAt: progress.status === 'pending' ? '' : (deliveryData.deliveredAt || current.deliveredAt),
        deliveredBy: progress.status === 'pending' ? '' : (deliveryData.deliveredBy || current.deliveredBy),
        slipNumber: resolvedSlipNumber,
        deliveryBatches: nextBatches,
        deliveryStatus: progress.status,
        isDelivered: progress.status === 'delivered',
      };
    } else {
      // Recording a delivery batch (full_remaining, partial, or legacy isDelivered=true)
      const progress = getExitSlipItemProgress(targetInv, current, products);
      const requestedMap = new Map<string, number>();
      if (Array.isArray(deliveryData.batchItems)) {
        deliveryData.batchItems.forEach((bi) => {
          if (bi?.itemKey) {
            requestedMap.set(bi.itemKey, Math.max(0, roundExitQty(Number(bi.quantity) || 0)));
          }
        });
      }

      const itemsToDeliver: ExitSlipDeliveryItemQty[] = [];
      for (const row of progress.items) {
        if (row.remainingQty <= 0) continue;
        const targetQty =
          deliveryData.deliveryMode === 'partial' && Array.isArray(deliveryData.batchItems)
            ? Math.min(row.remainingQty, requestedMap.get(row.itemKey) || 0)
            : row.remainingQty;
        if (targetQty > 0) {
          itemsToDeliver.push({
            itemKey: row.itemKey,
            productId: row.item.productId,
            variantId: row.item.variantId,
            productName: row.item.productName || row.item.name || 'کالا',
            variantName: row.item.variantName,
            unit: row.item.unit || 'عدد',
            quantity: roundExitQty(targetQty),
          });
        }
      }

      if (itemsToDeliver.length > 0 && targetInv) {
        const nextBatchNum =
          existingBatches.length > 0
            ? Math.max(...existingBatches.map((b) => Number(b.batchNumber) || 0)) + 1
            : 1;
        recordedBatch = {
          id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          batchNumber: nextBatchNum,
          deliveredAt: deliveryData.deliveredAt || nowStamp,
          deliveredBy: deliveryData.deliveredBy || 'انباردار',
          receiverName: deliveryData.receiverName || targetInv.customerName || '',
          receiverPhone: deliveryData.receiverPhone || '',
          vehicleInfo: deliveryData.vehicleInfo || '',
          deliveryNotes: deliveryData.deliveryNotes || '',
          items: itemsToDeliver,
        };
        const nextBatches = [...existingBatches, recordedBatch];
        const nextProgress = getExitSlipItemProgress(
          targetInv,
          { ...current, deliveryBatches: nextBatches },
          products
        );
        const isFullyDone = nextProgress.status === 'delivered';
        updated = {
          ...current,
          slipNumber: resolvedSlipNumber,
          deliveryBatches: nextBatches,
          deliveryStatus: nextProgress.status,
          isDelivered: isFullyDone,
          deliveredAt: recordedBatch.deliveredAt,
          deliveredBy: recordedBatch.deliveredBy,
          receiverName: recordedBatch.receiverName,
          receiverPhone: recordedBatch.receiverPhone,
          vehicleInfo: recordedBatch.vehicleInfo,
          deliveryNotes: recordedBatch.deliveryNotes,
        };
      } else if (existingBatches.length > 0 && progress.status === 'delivered') {
        // Already fully delivered: edit latest batch driver/vehicle metadata
        const lastIdx = existingBatches.length - 1;
        const nextBatches = existingBatches.map((b, idx) =>
          idx === lastIdx
            ? {
                ...b,
                deliveredAt: deliveryData.deliveredAt || b.deliveredAt,
                deliveredBy: deliveryData.deliveredBy || b.deliveredBy,
                receiverName: deliveryData.receiverName ?? b.receiverName,
                receiverPhone: deliveryData.receiverPhone ?? b.receiverPhone,
                vehicleInfo: deliveryData.vehicleInfo ?? b.vehicleInfo,
                deliveryNotes: deliveryData.deliveryNotes ?? b.deliveryNotes,
              }
            : b
        );
        const latest = nextBatches[lastIdx];
        updated = {
          ...current,
          slipNumber: resolvedSlipNumber,
          deliveryBatches: nextBatches,
          deliveryStatus: 'delivered',
          isDelivered: true,
          deliveredAt: latest.deliveredAt,
          deliveredBy: latest.deliveredBy,
          receiverName: latest.receiverName,
          receiverPhone: latest.receiverPhone,
          vehicleInfo: latest.vehicleInfo,
          deliveryNotes: latest.deliveryNotes,
        };
      } else {
        updated = {
          ...current,
          ...deliveryData,
          slipNumber: resolvedSlipNumber,
          deliveryStatus: deliveryData.isDelivered ? 'delivered' : 'pending',
        };
      }
    }

    // Strip transient helper properties before persisting
    delete (updated as any).deliveryMode;
    delete (updated as any).batchItems;

    logs[invoiceId] = updated;
    this._lastLocalExitSlipSaveTime = Date.now();

    if (targetInv) {
      targetInv.exitSlip = updated;
      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));
      safeLocalStorageSet(
        STORAGE_KEYS.EXIT_SLIP_LOGS,
        JSON.stringify(filterNonDuplicateExitSlipLogs(logs, invoices))
      );
      this.pushToServer({ exitSlipLogs: logs, invoices });
    } else {
      safeLocalStorageSet(
        STORAGE_KEYS.EXIT_SLIP_LOGS,
        JSON.stringify(filterNonDuplicateExitSlipLogs(logs, invoices))
      );
      this.pushToServer({ exitSlipLogs: logs });
    }
    this.notifyChange();

    const statusLabel =
      updated.deliveryStatus === 'delivered'
        ? 'تایید تحویل کامل'
        : updated.deliveryStatus === 'partial'
          ? `ثبت تحویل مرحله ${toEnglishDigits(String(recordedBatch?.batchNumber || updated.deliveryBatches?.length || 1))}`
          : 'بروزرسانی وضعیت';

    this.logActivity({
      category: 'warehouse',
      actionType: updated.isDelivered
        ? 'exit_slip_delivered'
        : updated.deliveryStatus === 'partial'
          ? 'exit_slip_partial_delivered'
          : 'exit_slip_updated',
      actionTitle:
        updated.isDelivered
          ? 'تایید خروج و تحویل کامل حواله انبار'
          : updated.deliveryStatus === 'partial'
            ? 'ثبت تحویل مرحله‌ای (جزئی) حواله انبار'
            : 'بروزرسانی اطلاعات حواله خروج',
      details: `${statusLabel} حواله خروج ${updated.slipNumber || '-'} مربوط به فاکتور ${targetInv?.invoiceNumber || invoiceId} (${targetInv?.customerName || 'مشتری'}) — تحویل‌گیرنده: ${updated.receiverName || 'نامشخص'}${updated.vehicleInfo ? ` | خودرو: ${updated.vehicleInfo}` : ''}`,
      severity: updated.deliveryStatus === 'pending' ? 'warning' : 'info',
      entityType: 'invoice',
      entityId: invoiceId,
      entityLabel: updated.slipNumber || targetInv?.invoiceNumber || invoiceId,
      metadata: {
        slipNumber: updated.slipNumber || null,
        invoiceNumber: targetInv?.invoiceNumber || null,
        isDelivered: Boolean(updated.isDelivered),
        deliveryStatus: updated.deliveryStatus || 'pending',
        batchNumber: recordedBatch?.batchNumber || null,
        receiverName: updated.receiverName || null,
        receiverPhone: updated.receiverPhone || null,
        vehicleInfo: updated.vehicleInfo || null,
        deliveredBy: updated.deliveredBy || null,
        deliveredAt: updated.deliveredAt || null,
      },
    });

    return updated;
  },

  deleteExitSlipDeliveryBatch(this: any, invoiceId: string, batchId: string): ExitSlipData {
    const invoices = this.getInvoices();
    const products = this.getProducts();
    const targetInv = invoices.find((i: any) => i.id === invoiceId);
    const logs = this.getExitSlipLogs();
    const current: ExitSlipData = logs[invoiceId] || targetInv?.exitSlip || {
      invoiceId,
      printCount: 0,
      history: [],
    };
    const existingBatches: ExitSlipDeliveryBatch[] = Array.isArray(current.deliveryBatches)
      ? current.deliveryBatches
      : [];
    const removedBatch = existingBatches.find((b) => b.id === batchId);
    const remainingBatches = existingBatches
      .filter((b) => b.id !== batchId)
      .map((b, idx) => ({ ...b, batchNumber: idx + 1 }));

    const nextProgress = targetInv
      ? getExitSlipItemProgress(targetInv, { ...current, deliveryBatches: remainingBatches }, products)
      : { status: remainingBatches.length > 0 ? ('partial' as const) : ('pending' as const) };

    const latestBatch = remainingBatches.length > 0 ? remainingBatches[remainingBatches.length - 1] : null;
    const updated: ExitSlipData = {
      ...current,
      deliveryBatches: remainingBatches,
      deliveryStatus: nextProgress.status,
      isDelivered: nextProgress.status === 'delivered',
      deliveredAt: latestBatch ? latestBatch.deliveredAt : '',
      deliveredBy: latestBatch ? latestBatch.deliveredBy : '',
      receiverName: latestBatch ? latestBatch.receiverName : '',
      receiverPhone: latestBatch ? latestBatch.receiverPhone : '',
      vehicleInfo: latestBatch ? latestBatch.vehicleInfo : '',
      deliveryNotes: latestBatch ? latestBatch.deliveryNotes : '',
    };

    logs[invoiceId] = updated;
    this._lastLocalExitSlipSaveTime = Date.now();
    if (targetInv) {
      targetInv.exitSlip = updated;
      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));
      safeLocalStorageSet(
        STORAGE_KEYS.EXIT_SLIP_LOGS,
        JSON.stringify(filterNonDuplicateExitSlipLogs(logs, invoices))
      );
      this.pushToServer({ exitSlipLogs: logs, invoices });
    } else {
      safeLocalStorageSet(
        STORAGE_KEYS.EXIT_SLIP_LOGS,
        JSON.stringify(filterNonDuplicateExitSlipLogs(logs, invoices))
      );
      this.pushToServer({ exitSlipLogs: logs });
    }
    this.notifyChange();

    if (removedBatch) {
      this.logActivity({
        category: 'warehouse',
        actionType: 'exit_slip_batch_deleted',
        actionTitle: 'حذف نوبت تحویل مرحله‌ای حواله خروج',
        details: `حذف نوبت ${removedBatch.batchNumber} از حواله خروج ${updated.slipNumber || targetInv?.invoiceNumber || invoiceId} (تحویل‌گیرنده: ${removedBatch.receiverName || 'نامشخص'})`,
        severity: 'warning',
        entityType: 'invoice',
        entityId: invoiceId,
        entityLabel: updated.slipNumber || targetInv?.invoiceNumber || invoiceId,
      });
    }

    return updated;
  },

};
