import React from 'react';
import { Invoice, ExitSlipData, StoreSettings, AppUser } from '../types';
import { toPersianDigits } from '../utils/jalali';
import { isReadOnlyUser } from '../utils/permissions';
import { getExitSlipItemProgress } from '../utils/exitSlipHelper';
import {
  X,
  Printer,
  Truck,
  Clock,
  CheckCircle2,
  User,
  Package,
  History,
  FileSpreadsheet,
  Edit3,
  Phone,
  MapPin,
  Layers,
  Trash2,
} from 'lucide-react';

interface ExitSlipDetailsModalProps {
  isOpen: boolean;
  invoice: Invoice | null;
  slipLog: ExitSlipData;
  settings: StoreSettings;
  currentUser?: AppUser;
  onClose: () => void;
  onPrint: (invoice: Invoice, batchId?: string) => void;
  onOpenDeliveryModal: (invoice: Invoice) => void;
  onOpenHistoryModal?: (invoice: Invoice) => void;
  onExportCustomer?: (invoice: Invoice) => void;
  onToggleDelivery?: (invoiceId: string) => void;
  onDeleteDeliveryBatch?: (invoiceId: string, batchId: string) => void;
}

export const ExitSlipDetailsModal: React.FC<ExitSlipDetailsModalProps> = ({
  isOpen,
  invoice,
  slipLog,
  currentUser,
  onClose,
  onPrint,
  onOpenDeliveryModal,
  onOpenHistoryModal,
  onExportCustomer,
  onToggleDelivery,
  onDeleteDeliveryBatch,
}) => {
  if (!isOpen || !invoice) return null;

  const isReadOnly = isReadOnlyUser(currentUser);
  const progress = getExitSlipItemProgress(invoice, slipLog);
  const isDelivered = progress.status === 'delivered';
  const isPartial = progress.status === 'partial';
  const isPrinted = slipLog.printCount > 0;
  const slipNumber = slipLog.slipNumber || invoice.invoiceNumber;
  const driverName = slipLog.receiverName || invoice.customerName || '';
  const driverPhone = slipLog.receiverPhone || invoice.customerPhone || '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden text-right">
        {/* Clean Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-base">برگه خروج انبار</h3>
              <span className="font-mono font-bold bg-white/15 text-white text-xs px-2 py-0.5 rounded-md">
                {toPersianDigits(slipNumber)}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              تاریخ: {toPersianDigits(invoice.date)}
              {slipNumber !== invoice.invoiceNumber && (
                <span> • فاکتور: {toPersianDigits(invoice.invoiceNumber)}</span>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs text-slate-700 dark:text-slate-200">
          {/* Status & Customer Summary */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-200 dark:border-slate-700/80">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                <User className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="font-bold text-sm truncate">{invoice.customerName}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 pr-5">
                {invoice.customerPhone && (
                  <span className="inline-flex items-center gap-1 font-mono" dir="ltr">
                    <Phone className="w-3 h-3" />
                    {toPersianDigits(invoice.customerPhone)}
                  </span>
                )}
                {invoice.customerAddress && (
                  <span className="inline-flex items-center gap-1 truncate max-w-xs">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span className="truncate">{invoice.customerAddress}</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span
                className={`px-2.5 py-1 rounded-lg font-bold text-xs inline-flex items-center gap-1.5 ${
                  isDelivered
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70'
                    : isPartial
                      ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70'
                      : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70'
                }`}
              >
                {isDelivered ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>تحویل کامل</span>
                  </>
                ) : isPartial ? (
                  <>
                    <Layers className="w-3.5 h-3.5" />
                    <span>
                      تحویل جزئی ({toPersianDigits(progress.totalDelivered)} از {toPersianDigits(progress.totalOrdered)})
                    </span>
                  </>
                ) : (
                  <>
                    <Clock className="w-3.5 h-3.5" />
                    <span>در انتظار تحویل</span>
                  </>
                )}
              </span>

              {onToggleDelivery && !isReadOnly && (
                isDelivered ? (
                  <button
                    type="button"
                    onClick={() => onToggleDelivery(invoice.id)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/50 hover:text-amber-700 dark:hover:text-amber-300 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                  >
                    لغو تحویل
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onToggleDelivery(invoice.id)}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-sm shadow-emerald-600/20 transition-all cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{isPartial ? 'تحویل کل مابقی' : 'تایید تحویل کامل'}</span>
                  </button>
                )
              )}
            </div>
          </div>

          {/* Driver & Vehicle (minimal flat block) */}
          <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 text-sm">
                <Truck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>{isPartial ? 'آخرین راننده و ثبت تحویل بعدی' : 'راننده و خودرو'}</span>
              </span>

              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => onOpenDeliveryModal(invoice)}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-sm shadow-blue-600/20 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="w-4 h-4 shrink-0" />
                  <span>
                    {isPartial
                      ? 'ثبت تحویل مرحله‌ای'
                      : isDelivered || slipLog.vehicleInfo
                        ? 'ویرایش راننده'
                        : 'ثبت تحویل و راننده'}
                  </span>
                </button>
              )}
            </div>

            <div className="space-y-1 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-800 dark:text-slate-100 font-bold">
                  {driverName || 'ثبت نشده'}
                </span>
                {driverPhone && (
                  <span className="font-mono text-slate-600 dark:text-slate-300" dir="ltr">
                    {toPersianDigits(driverPhone)}
                  </span>
                )}
              </div>

              <div className="text-slate-600 dark:text-slate-300">
                {slipLog.vehicleInfo || 'خودرو و پلاک ثبت نشده است.'}
              </div>

              {slipLog.deliveredAt && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                  آخرین زمان تحویل: <span className="font-mono">{toPersianDigits(slipLog.deliveredAt)}</span>
                  {slipLog.deliveredBy && <span> • {slipLog.deliveredBy}</span>}
                </div>
              )}

              {slipLog.deliveryNotes && (
                <div className="text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200/80 dark:border-slate-700/80">
                  {slipLog.deliveryNotes}
                </div>
              )}
            </div>
          </div>

          {/* Clean Items List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                <Package className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>اقلام ({toPersianDigits(progress.items.length)})</span>
              </span>
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                {progress.hasPartialHistory ? (
                  <span>
                    تحویل: <strong className="font-mono text-emerald-700 dark:text-emerald-300">{toPersianDigits(progress.totalDelivered)}</strong>
                    {' • '}
                    مانده: <strong className="font-mono text-amber-700 dark:text-amber-300">{toPersianDigits(progress.totalRemaining)}</strong>
                    {' '}از {toPersianDigits(progress.totalOrdered)}
                  </span>
                ) : (
                  <span>
                    جمع کل: <strong className="font-mono text-emerald-700 dark:text-emerald-300">{toPersianDigits(progress.totalOrdered)}</strong>
                  </span>
                )}
              </span>
            </div>

            <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80">
                    <th className="p-2.5 font-bold text-center w-10">#</th>
                    <th className="p-2.5 font-bold">شرح کالا</th>
                    {progress.hasPartialHistory ? (
                      <>
                        <th className="p-2.5 font-bold text-center w-16">کل</th>
                        <th className="p-2.5 font-bold text-center w-16 text-emerald-700 dark:text-emerald-300">تحویل</th>
                        <th className="p-2.5 font-bold text-center w-16 text-amber-700 dark:text-amber-300">مانده</th>
                      </>
                    ) : (
                      <th className="p-2.5 font-bold text-center w-20">تعداد</th>
                    )}
                    <th className="p-2.5 font-bold text-center w-16">واحد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {progress.items.map((row, idx) => (
                    <tr
                      key={row.itemKey || idx}
                      className={idx % 2 === 1 ? 'bg-slate-50/40 dark:bg-slate-800/30' : 'bg-white dark:bg-slate-900'}
                    >
                      <td className="p-2.5 text-center text-slate-400 font-mono">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="p-2.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {row.item.productName || row.item.name || 'کالا'}
                        </div>
                        {row.item.variantName && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {row.item.variantName}
                          </div>
                        )}
                      </td>
                      {progress.hasPartialHistory ? (
                        <>
                          <td className="p-2.5 text-center font-mono font-bold text-slate-700 dark:text-slate-200">
                            {toPersianDigits(row.orderedQty)}
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-emerald-700 dark:text-emerald-300">
                            {toPersianDigits(row.deliveredQty)}
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold">
                            {row.remainingQty > 0 ? (
                              <span className="text-amber-700 dark:text-amber-300">{toPersianDigits(row.remainingQty)}</span>
                            ) : (
                              <span className="text-emerald-600 dark:text-emerald-400">۰</span>
                            )}
                          </td>
                        </>
                      ) : (
                        <td className="p-2.5 text-center font-mono font-bold text-emerald-700 dark:text-emerald-300 text-sm">
                          {toPersianDigits(row.orderedQty)}
                        </td>
                      )}
                      <td className="p-2.5 text-center text-slate-600 dark:text-slate-300">
                        {row.item.unit || 'عدد'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recorded Delivery Batches (نوبت‌های تحویل مرحله‌ای) */}
          {progress.batches.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>نوبت‌های خروج ثبت‌شده ({toPersianDigits(progress.batches.length)})</span>
                </span>
              </div>

              <div className="space-y-2">
                {progress.batches.map((batch) => {
                  const batchUnits = batch.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
                  return (
                    <div
                      key={batch.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-2 py-0.5 rounded-md bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 font-bold text-[11px] shrink-0">
                            مرحله {toPersianDigits(batch.batchNumber)} ({toPersianDigits(batchUnits)} عدد)
                          </span>
                          <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                            {batch.receiverName || 'تحویل‌گیرنده'}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onPrint(invoice, batch.id);
                            }}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-slate-200 dark:border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            title="چاپ برگه خروج این مرحله"
                          >
                            <Printer className="w-3 h-3" />
                            <span>چاپ</span>
                          </button>

                          {!isReadOnly && onDeleteDeliveryBatch && (
                            <button
                              type="button"
                              onClick={() => onDeleteDeliveryBatch(invoice.id, batch.id)}
                              className="p-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-400 hover:text-rose-600 border border-slate-200 dark:border-slate-700 cursor-pointer"
                              title="حذف این نوبت تحویل"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        {batch.deliveredAt && <span className="font-mono">{toPersianDigits(batch.deliveredAt)}</span>}
                        {batch.vehicleInfo && <span>• {batch.vehicleInfo}</span>}
                        {batch.deliveryNotes && <span>• {batch.deliveryNotes}</span>}
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {batch.items.map((bi, bIdx) => (
                          <span
                            key={`${batch.id}-${bi.itemKey}-${bIdx}`}
                            className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200"
                          >
                            {bi.productName}
                            {bi.variantName ? ` (${bi.variantName})` : ''}:{' '}
                            <strong className="font-mono text-emerald-700 dark:text-emerald-300">
                              {toPersianDigits(bi.quantity)} {bi.unit || 'عدد'}
                            </strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Subtle Print History Line */}
          {isPrinted && slipLog.lastPrintedAt && (
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1">
              <span>
                چاپ شده ({toPersianDigits(slipLog.printCount)} بار) • آخرین چاپ: {toPersianDigits(slipLog.lastPrintedAt)}
              </span>
              {onOpenHistoryModal && slipLog.history && slipLog.history.length > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenHistoryModal(invoice)}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>تاریخچه</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Clean Footer */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            {onExportCustomer && (
              <button
                type="button"
                onClick={() => onExportCustomer(invoice)}
                className="px-3 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                title="خروجی اکسل اسناد مشتری"
              >
                <FileSpreadsheet className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span className="hidden sm:inline">اکسل</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs transition-colors cursor-pointer"
            >
              بستن
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onPrint(invoice);
              }}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs inline-flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ برگه خروج</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
