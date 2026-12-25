import React, { useState, useMemo, useEffect, useRef } from 'react';
import { InboundReceipt, InboundReceiptItem, InboundReceiptVerificationUpdates, PurchaseInvoice, StoreSettings, AppUser } from '../types';
import { toPersianDigits } from '../utils/jalali';
import { compareInboundReceiptsDesc } from '../utils/voucherSort';
import { isReadOnlyUser, canUserCreatePurchase } from '../utils/permissions';
import { confirmAction } from '../utils/confirmDialog';
import { InboundReceiptVerificationModal } from './InboundReceiptVerificationModal';
import { InboundReceiptPrintModal } from './InboundReceiptPrintModal';
import { 
  Search, 
  Package, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Printer, 
  Check,
  Eye,
  X,
  ShoppingBag,
  Trash2,
  ArrowUpDown
} from 'lucide-react';

interface InboundReceiptsListProps {
  inboundReceipts: InboundReceipt[];
  purchaseInvoices?: PurchaseInvoice[];
  settings: StoreSettings;
  currentUser?: AppUser;
  onConfirmReceipt: (
    receiptId: string,
    verifiedItems: InboundReceiptItem[],
    warehouseNotes: string,
    verifiedBy: string,
    receiptUpdates?: InboundReceiptVerificationUpdates
  ) => void;
  onCreatePurchaseFromReceipt?: (receipt: InboundReceipt) => void;
  onDeleteReceipt?: (receiptId: string) => void;
  initialSelectedReceiptId?: string | null;
}

export const InboundReceiptsList: React.FC<InboundReceiptsListProps> = ({
  inboundReceipts,
  purchaseInvoices = [],
  settings,
  currentUser,
  onConfirmReceipt,
  onCreatePurchaseFromReceipt,
  onDeleteReceipt,
  initialSelectedReceiptId,
}) => {
  const isReadOnly = isReadOnlyUser(currentUser);
  const canCreatePurchase = canUserCreatePurchase(currentUser);
  const canDeleteReceipt =
    !isReadOnly &&
    Boolean(
      onDeleteReceipt &&
        currentUser &&
        currentUser.role !== 'warehouse' &&
        (currentUser.role === 'admin' ||
          currentUser.permissions?.canAccessAdmin ||
          currentUser.permissions?.canManageInventory ||
          currentUser.permissions?.canDeleteInvoice)
    );
  const hasLinkedPurchase = (receipt: InboundReceipt): boolean =>
    Boolean(
      (receipt.purchaseInvoiceId && receipt.purchaseInvoiceId.trim()) ||
        purchaseInvoices.some((p) => p.inboundReceiptId === receipt.id)
    );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'confirmed' | 'has_discrepancy' | 'voice' | 'photo'>('all');
  const [sortBy, setSortBy] = useState<
    'newest' | 'oldest' | 'supplier_asc' | 'receipt_desc' | 'receipt_asc' | 'qty_desc' | 'discrepancy_desc'
  >(() => {
    try {
      const saved = localStorage.getItem('sepehr_inventory_inbound_sort');
      const allowed = ['newest', 'oldest', 'supplier_asc', 'receipt_desc', 'receipt_asc', 'qty_desc', 'discrepancy_desc'];
      return allowed.includes(saved || '') ? (saved as any) : 'newest';
    } catch {
      return 'newest';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('sepehr_inventory_inbound_sort', sortBy);
    } catch {}
  }, [sortBy]);

  const [verifyingReceipt, setVerifyingReceipt] = useState<InboundReceipt | null>(() => {
    if (initialSelectedReceiptId) {
      return inboundReceipts.find((r) => r.id === initialSelectedReceiptId) || null;
    }
    return null;
  });
  const lastAppliedInitialIdRef = useRef<string | null>(initialSelectedReceiptId || null);

  useEffect(() => {
    if (!initialSelectedReceiptId) {
      lastAppliedInitialIdRef.current = null;
      return;
    }
    if (lastAppliedInitialIdRef.current !== initialSelectedReceiptId) {
      const found = inboundReceipts.find((r) => r.id === initialSelectedReceiptId);
      if (found) {
        setVerifyingReceipt(found);
        lastAppliedInitialIdRef.current = initialSelectedReceiptId;
      }
    }
  }, [initialSelectedReceiptId, inboundReceipts]);

  const [printingReceipt, setPrintingReceipt] = useState<InboundReceipt | null>(null);

  const handleRequestDelete = async (receipt: InboundReceipt) => {
    if (!canDeleteReceipt || !onDeleteReceipt) return;
    const isConfirmedStock =
      receipt.status !== 'pending_verification' && receipt.status !== 'rejected';
    const linkedPurchase =
      (receipt.purchaseInvoiceId &&
        purchaseInvoices.find((p) => p.id === receipt.purchaseInvoiceId)) ||
      purchaseInvoices.find((p) => p.inboundReceiptId === receipt.id);

    const messageParts: string[] = [
      `آیا از حذف حواله ورود ${toPersianDigits(receipt.receiptNumber)} اطمینان دارید؟`,
    ];
    if (isConfirmedStock && (receipt.totalReceivedQuantity || 0) > 0) {
      messageParts.push(
        `این حواله قبلاً تایید شده و با حذف آن، موجودی اضافه‌شده (${toPersianDigits(receipt.totalReceivedQuantity)} واحد) از انبار کسر می‌گردد.`
      );
    }
    if (linkedPurchase) {
      messageParts.push(
        `توجه: این حواله به فاکتور خرید شماره ${toPersianDigits(linkedPurchase.invoiceNumber)} متصل است و با حذف حواله، فاکتور خرید بدون حواله باقی می‌ماند.`
      );
    }

    const ok = await confirmAction(messageParts.join(' '), {
      title: 'حذف حواله ورود به انبار',
      confirmLabel: 'بله، حذف شود',
      variant: 'danger',
    });
    if (!ok) return;

    if (verifyingReceipt?.id === receipt.id) {
      setVerifyingReceipt(null);
    }
    onDeleteReceipt(receipt.id);
  };

  const filteredReceipts = useMemo(() => {
    return inboundReceipts
      .filter((receipt) => {
        const matchesSearch =
          receipt.receiptNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
          receipt.purchaseInvoiceNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
          receipt.supplierName.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (receipt.ocrSummary || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
          receipt.items.some((i) => i.productName.toLowerCase().includes(searchQuery.toLowerCase()));

        let matchesStatus = true;
        if (statusFilter === 'pending') {
          matchesStatus = receipt.status === 'pending_verification';
        } else if (statusFilter === 'confirmed') {
          matchesStatus = receipt.status === 'confirmed';
        } else if (statusFilter === 'has_discrepancy') {
          matchesStatus = receipt.status === 'has_discrepancy';
        } else if (statusFilter === 'voice') {
          matchesStatus = receipt.source === 'telegram_voice';
        } else if (statusFilter === 'photo') {
          matchesStatus = receipt.source === 'telegram_photo';
        }

        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => {
        if (sortBy === 'oldest') {
          return compareInboundReceiptsDesc(b, a);
        }
        if (sortBy === 'supplier_asc') {
          return String(a.supplierName || '').localeCompare(String(b.supplierName || ''), 'fa', { numeric: true, sensitivity: 'base' });
        }
        if (sortBy === 'receipt_desc' || sortBy === 'receipt_asc') {
          const cmp = String(a.receiptNumber || '').localeCompare(String(b.receiptNumber || ''), 'en', { numeric: true });
          return sortBy === 'receipt_desc' ? -cmp : cmp;
        }
        if (sortBy === 'qty_desc') {
          const qtyA = Number(a.totalReceivedQuantity || a.totalExpectedQuantity || 0);
          const qtyB = Number(b.totalReceivedQuantity || b.totalExpectedQuantity || 0);
          return qtyB - qtyA;
        }
        if (sortBy === 'discrepancy_desc') {
          return Math.abs(Number(b.totalDiscrepancy) || 0) - Math.abs(Number(a.totalDiscrepancy) || 0);
        }
        return compareInboundReceiptsDesc(a, b);
      });
  }, [inboundReceipts, searchQuery, statusFilter, sortBy]);

  const pendingCount = inboundReceipts.filter((r) => r.status === 'pending_verification').length;
  const discrepancyCount = inboundReceipts.filter((r) => r.status === 'has_discrepancy').length;
  const confirmedCount = inboundReceipts.filter((r) => r.status === 'confirmed').length;
  const voiceCount = inboundReceipts.filter((r) => r.source === 'telegram_voice').length;
  const photoCount = inboundReceipts.filter((r) => r.source === 'telegram_photo').length;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs overflow-hidden">
      {/* Unified Search & Filter Toolbar */}
      <div className="p-3 sm:p-3.5 border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
        {/* Search Input & Sort Select */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی شماره حواله، فاکتور خرید، تامین‌کننده یا کالا..."
              className="w-full pr-9 pl-8 py-1.5 text-xs rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div
            className={`flex items-center gap-1 text-xs rounded-xl px-2 py-1.5 shadow-2xs border transition-colors shrink-0 ${
              sortBy !== 'newest'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700/80 text-emerald-800 dark:text-emerald-200'
                : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'
            }`}
          >
            <ArrowUpDown
              className={`w-3.5 h-3.5 shrink-0 ${
                sortBy !== 'newest' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
              }`}
            />
            <select
              id="inbound-receipts-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="bg-transparent font-medium outline-none cursor-pointer text-xs truncate"
              title="مرتب‌سازی حواله‌های ورود"
            >
              <option value="newest">مرتب‌سازی: جدیدترین</option>
              <option value="oldest">قدیمی‌ترین</option>
              <option value="supplier_asc">تامین‌کننده (الف تا ی)</option>
              <option value="receipt_desc">شماره حواله (نزولی)</option>
              <option value="receipt_asc">شماره حواله (صعودی)</option>
              <option value="qty_desc">بیشترین تعداد کالا</option>
              <option value="discrepancy_desc">بیشترین مغایرت</option>
            </select>
          </div>
        </div>

        {/* Status Segmented Filter Pills */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar bg-slate-200/60 dark:bg-slate-700/60 p-1 rounded-xl text-xs font-bold">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
              statusFilter === 'all'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            همه ({toPersianDigits(inboundReceipts.length)})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('pending')}
            className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer flex items-center gap-1 ${
              statusFilter === 'pending'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>منتظر شمارش</span>
            <span className="font-mono">({toPersianDigits(pendingCount)})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('confirmed')}
            className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
              statusFilter === 'confirmed'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            تایید شده ({toPersianDigits(confirmedCount)})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('has_discrepancy')}
            className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
              statusFilter === 'has_discrepancy'
                ? 'bg-amber-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            دارای مغایرت ({toPersianDigits(discrepancyCount)})
          </button>
          {photoCount > 0 && (
            <button
              type="button"
              onClick={() => setStatusFilter('photo')}
              className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer flex items-center gap-1 ${
                statusFilter === 'photo'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>📸 عکس فاکتور ({toPersianDigits(photoCount)})</span>
            </button>
          )}
          {voiceCount > 0 && (
            <button
              type="button"
              onClick={() => setStatusFilter('voice')}
              className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-all cursor-pointer flex items-center gap-1 ${
                statusFilter === 'voice'
                  ? 'bg-purple-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>🎙️ صوتی / متنی ({toPersianDigits(voiceCount)})</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty State */}
      {filteredReceipts.length === 0 ? (
        <div className="p-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-2.5">
            <Package className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-slate-700 dark:text-slate-200 text-sm">
            حواله ورود کالایی یافت نشد
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            {searchQuery
              ? 'موردی با مشخصات جستجو شده پیدا نشد.'
              : 'با ثبت فاکتورهای خرید، حواله‌های ورود به صورت خودکار در این قسمت ایجاد می‌شوند.'}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile View: Compact 2-Row Cards */}
          <div className="block sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {filteredReceipts.map((receipt, index) => {
              const isPending = receipt.status === 'pending_verification';
              const hasDiscrepancy = receipt.status === 'has_discrepancy';

              return (
                <div
                  key={receipt.id}
                  onClick={() => setVerifyingReceipt(receipt)}
                  className={`p-3 space-y-2 transition-colors cursor-pointer active:bg-slate-100 dark:active:bg-slate-800 ${
                    index % 2 === 1 ? 'bg-slate-50/60 dark:bg-slate-800/50' : 'bg-white dark:bg-slate-900'
                  }`}
                >
                  {/* Row 1: Receipt Number, Invoice Ref, Status Badge */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-black text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70">
                        {toPersianDigits(receipt.receiptNumber)}
                      </span>
                      {receipt.source === 'telegram_voice' ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300">
                          {receipt.purchaseInvoiceNumber === 'متنی-تلگرام' ? '✍️ متنی' : '🎙️ صوتی'}
                        </span>
                      ) : receipt.source === 'telegram_photo' ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300">
                          📸 عکس فاکتور
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          (فاکتور: {toPersianDigits(receipt.purchaseInvoiceNumber)})
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400 font-mono">
                        {toPersianDigits(receipt.date)}
                      </span>
                    </div>

                    {isPending ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70 shrink-0">
                        منتظر شمارش
                      </span>
                    ) : hasDiscrepancy ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 shrink-0">
                        دارای مغایرت
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 shrink-0">
                        تایید شده
                      </span>
                    )}
                  </div>

                  {/* Row 2: Supplier, Item Count & Actions */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div className="min-w-0">
                      <span className="font-bold text-slate-900 dark:text-slate-100 truncate block">
                        {receipt.supplierName}
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        {toPersianDigits(receipt.items.length)} ردیف کالا ({toPersianDigits(receipt.totalExpectedQuantity)} واحد)
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end" onClick={(e) => e.stopPropagation()}>
                      {canCreatePurchase &&
                        onCreatePurchaseFromReceipt &&
                        !isPending &&
                        receipt.status !== 'rejected' &&
                        !hasLinkedPurchase(receipt) && (
                          <button
                            type="button"
                            onClick={() => onCreatePurchaseFromReceipt(receipt)}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 bg-sky-600 hover:bg-sky-700 text-white cursor-pointer"
                            title="ثبت فاکتور خرید از این حواله تاییدشده"
                          >
                            <ShoppingBag className="w-3 h-3" />
                            <span>فاکتور خرید</span>
                          </button>
                        )}

                      <button
                        type="button"
                        onClick={() => setVerifyingReceipt(receipt)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                          isPending && !isReadOnly
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {isReadOnly ? <Eye className="w-3 h-3" /> : <Check className="w-3 h-3" />}
                        <span>{isReadOnly ? 'مشاهده جزئیات' : isPending ? 'شمارش و تایید' : 'بررسی شمارش'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPrintingReceipt(receipt)}
                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                        title="چاپ و PDF حواله"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>

                      {canDeleteReceipt && (
                        <button
                          type="button"
                          onClick={() => handleRequestDelete(receipt)}
                          className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-rose-600 dark:text-rose-400 cursor-pointer"
                          title="حذف حواله ورود"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop View: Clean Single-Row Table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80 select-none">
                  <th className="py-3 px-3 font-bold text-center w-10">#</th>
                  <th className="py-3 px-3 font-bold">شماره حواله و فاکتور خرید</th>
                  <th className="py-3 px-3 font-bold">تامین‌کننده / مبدأ</th>
                  <th className="py-3 px-3 font-bold text-center">تاریخ صدور</th>
                  <th className="py-3 px-3 font-bold text-center">تعداد اقلام</th>
                  <th className="py-3 px-3 font-bold text-center">وضعیت انبار</th>
                  <th className="py-3 px-3 font-bold text-center w-44">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredReceipts.map((receipt, index) => {
                  const isPending = receipt.status === 'pending_verification';
                  const hasDiscrepancy = receipt.status === 'has_discrepancy';

                  return (
                    <tr
                      key={receipt.id}
                      onClick={() => setVerifyingReceipt(receipt)}
                      className={`${
                        index % 2 === 1 ? 'bg-slate-50/60 dark:bg-slate-800/50' : 'bg-white dark:bg-slate-900'
                      } hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer group`}
                    >
                      <td className="py-3 px-3 text-center font-mono text-slate-400 font-bold text-[11px]">
                        {toPersianDigits(index + 1)}
                      </td>

                      {/* Receipt & Purchase Invoice Numbers */}
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-black text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70">
                            {toPersianDigits(receipt.receiptNumber)}
                          </span>
                          {receipt.source === 'telegram_voice' ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70">
                              {receipt.purchaseInvoiceNumber === 'متنی-تلگرام' ? '✍️ پیام متنی' : '🎙️ ویس تلگرام'}
                            </span>
                          ) : receipt.source === 'telegram_photo' ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70">
                              📸 عکس فاکتور
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                              (فاکتور: <strong className="text-slate-700 dark:text-slate-200">{toPersianDigits(receipt.purchaseInvoiceNumber)}</strong>)
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Supplier */}
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[200px]" title={receipt.supplierName}>
                          {receipt.supplierName}
                        </div>
                        {receipt.verifiedBy && !isPending && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            تایید: {receipt.verifiedBy}
                          </div>
                        )}
                      </td>

                      {/* Date */}
                      <td className="py-3 px-3 text-center font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {toPersianDigits(receipt.date)}
                      </td>

                      {/* Items & Quantity Summary */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span className="font-bold text-slate-800 dark:text-slate-100">
                          {toPersianDigits(receipt.items.length)} ردیف
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono mr-1">
                          ({toPersianDigits(receipt.totalExpectedQuantity)} واحد)
                        </span>
                      </td>

                      {/* Status Badge */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        {isPending ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70">
                            <Clock className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                            <span>منتظر شمارش</span>
                          </span>
                        ) : hasDiscrepancy ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80">
                            <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                            <span>دارای مغایرت ({toPersianDigits(receipt.totalDiscrepancy)})</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            <span>تایید کامل</span>
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          {canCreatePurchase &&
                            onCreatePurchaseFromReceipt &&
                            !isPending &&
                            receipt.status !== 'rejected' &&
                            !hasLinkedPurchase(receipt) && (
                              <button
                                type="button"
                                onClick={() => onCreatePurchaseFromReceipt(receipt)}
                                className="px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 bg-sky-600 hover:bg-sky-700 text-white transition-all cursor-pointer shadow-2xs"
                                title="ثبت فاکتور خرید از این حواله تاییدشده"
                              >
                                <ShoppingBag className="w-3.5 h-3.5" />
                                <span>ثبت فاکتور خرید</span>
                              </button>
                            )}

                          <button
                            type="button"
                            onClick={() => setVerifyingReceipt(receipt)}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all cursor-pointer shadow-2xs ${
                              isPending && !isReadOnly
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80'
                            }`}
                          >
                            {isReadOnly ? <Eye className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                            <span>{isReadOnly ? 'مشاهده جزئیات' : isPending ? 'شمارش و تایید' : 'ویرایش شمارش'}</span>
                          </button>

                          <button
                            type="button"
                            id={`btn-preview-inbound-${receipt.id}`}
                            onClick={() => setPrintingReceipt(receipt)}
                            className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                            title="پیش‌نمایش، چاپ و دانلود PDF حواله ورود"
                          >
                            <Printer className="w-4 h-4" />
                          </button>

                          {canDeleteReceipt && (
                            <button
                              type="button"
                              id={`btn-delete-inbound-${receipt.id}`}
                              onClick={() => handleRequestDelete(receipt)}
                              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-xl transition-colors cursor-pointer"
                              title="حذف حواله ورود"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Verification Modal */}
      {verifyingReceipt && (
        <InboundReceiptVerificationModal
          receipt={verifyingReceipt}
          currentUser={currentUser}
          canCreatePurchase={canCreatePurchase}
          hasLinkedPurchaseInvoice={hasLinkedPurchase(verifyingReceipt)}
          canDelete={canDeleteReceipt}
          onClose={() => setVerifyingReceipt(null)}
          onConfirm={(receiptId, verifiedItems, notes, verifiedBy, receiptUpdates) => {
            if (isReadOnly) return;
            onConfirmReceipt(receiptId, verifiedItems, notes, verifiedBy, receiptUpdates);
            setVerifyingReceipt(null);
          }}
          onCreatePurchaseFromReceipt={(receipt) => {
            setVerifyingReceipt(null);
            onCreatePurchaseFromReceipt?.(receipt);
          }}
          onDelete={(receipt) => {
            handleRequestDelete(receipt);
          }}
          onPrint={(receipt) => {
            setPrintingReceipt(receipt);
          }}
        />
      )}

      {/* Print Modal */}
      {printingReceipt && (
        <InboundReceiptPrintModal
          receipt={printingReceipt}
          settings={settings}
          currentUser={currentUser}
          onClose={() => setPrintingReceipt(null)}
        />
      )}
    </div>
  );
};
