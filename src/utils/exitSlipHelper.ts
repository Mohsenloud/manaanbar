import {
  Invoice,
  InvoiceItem,
  Product,
  ExitSlipData,
  ExitSlipDeliveryBatch,
  ExitSlipDeliveryStatus,
} from '../types';
import { getInvoicePhysicalItems } from './serviceHelper';

export interface ExitSlipItemProgressRow {
  item: InvoiceItem;
  itemKey: string;
  orderedQty: number;
  deliveredQty: number;
  remainingQty: number;
}

export interface ExitSlipProgressSummary {
  items: ExitSlipItemProgressRow[];
  batches: ExitSlipDeliveryBatch[];
  status: ExitSlipDeliveryStatus;
  totalOrdered: number;
  totalDelivered: number;
  totalRemaining: number;
  hasBatches: boolean;
  hasPartialHistory: boolean;
}

export function roundExitQty(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 1000) / 1000;
}

export function getExitItemKey(item: InvoiceItem, index = 0): string {
  if (item?.id && String(item.id).trim()) {
    return String(item.id).trim();
  }
  return `${item?.productId || item?.productName || 'item'}::${item?.variantId || ''}::${index}`;
}

export function getExitSlipItemProgress(
  invoice: Invoice | null | undefined,
  slipLog?: Partial<ExitSlipData> | null,
  products?: Product[]
): ExitSlipProgressSummary {
  if (!invoice) {
    return {
      items: [],
      batches: [],
      status: 'pending',
      totalOrdered: 0,
      totalDelivered: 0,
      totalRemaining: 0,
      hasBatches: false,
      hasPartialHistory: false,
    };
  }

  const physicalItems = getInvoicePhysicalItems(invoice, products);
  const batches: ExitSlipDeliveryBatch[] = Array.isArray(slipLog?.deliveryBatches)
    ? slipLog.deliveryBatches.filter((b) => b && Array.isArray(b.items))
    : [];
  const hasBatches = batches.length > 0;
  const isLegacyDelivered = !hasBatches && Boolean(slipLog?.isDelivered);

  // Count how many physical rows share the same productId+variantId so fallback matching never double-counts
  const comboCount = new Map<string, number>();
  physicalItems.forEach((it) => {
    const combo = `${it.productId || ''}::${it.variantId || ''}`;
    comboCount.set(combo, (comboCount.get(combo) || 0) + 1);
  });

  const rows: ExitSlipItemProgressRow[] = physicalItems.map((item, idx) => {
    const itemKey = getExitItemKey(item, idx);
    const orderedQty = Math.max(0, roundExitQty(Number(item.quantity) || 0));
    const combo = `${item.productId || ''}::${item.variantId || ''}`;
    const isUniqueCombo = (comboCount.get(combo) || 0) === 1;

    let rawDelivered = 0;
    if (isLegacyDelivered) {
      rawDelivered = orderedQty;
    } else if (hasBatches) {
      for (const batch of batches) {
        for (const bItem of batch.items) {
          if (!bItem) continue;
          const exactMatch = Boolean(bItem.itemKey && bItem.itemKey === itemKey);
          const fallbackMatch =
            !exactMatch &&
            isUniqueCombo &&
            Boolean(item.productId) &&
            bItem.productId === item.productId &&
            (bItem.variantId || '') === (item.variantId || '');
          if (exactMatch || fallbackMatch) {
            rawDelivered += Math.max(0, Number(bItem.quantity) || 0);
          }
        }
      }
    }

    const deliveredQty = Math.min(orderedQty, roundExitQty(rawDelivered));
    const remainingQty = Math.max(0, roundExitQty(orderedQty - deliveredQty));

    return {
      item,
      itemKey,
      orderedQty,
      deliveredQty,
      remainingQty,
    };
  });

  const totalOrdered = roundExitQty(rows.reduce((s, r) => s + r.orderedQty, 0));
  const totalDelivered = roundExitQty(rows.reduce((s, r) => s + r.deliveredQty, 0));
  const totalRemaining = Math.max(0, roundExitQty(totalOrdered - totalDelivered));

  let status: ExitSlipDeliveryStatus = 'pending';
  if (totalOrdered > 0 && totalRemaining <= 0.0001) {
    status = 'delivered';
  } else if (totalDelivered > 0.0001) {
    status = 'partial';
  } else if (slipLog?.deliveryStatus === 'partial' && hasBatches) {
    status = 'partial';
  }

  return {
    items: rows,
    batches,
    status,
    totalOrdered,
    totalDelivered,
    totalRemaining,
    hasBatches,
    hasPartialHistory: status === 'partial' || batches.length > 1,
  };
}

export function getExitSlipStatus(
  invoice: Invoice | null | undefined,
  slipLog?: Partial<ExitSlipData> | null,
  products?: Product[]
): ExitSlipDeliveryStatus {
  if (!invoice) return 'pending';
  const progress = getExitSlipItemProgress(invoice, slipLog, products);
  return progress.status;
}
