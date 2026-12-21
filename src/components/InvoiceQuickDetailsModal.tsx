import React, { useState, useEffect, useRef } from 'react';
import { Invoice, StoreSettings, AppUser } from '../types';
import { formatPrice, toPersianDigits, cleanInvoiceNotes } from '../utils/jalali';
import { canUserSettleInvoice, isReadOnlyUser } from '../utils/permissions';
import { 
  X, 
  Printer, 
  Pencil, 
  Trash2, 
  RotateCcw, 
  ArrowRightLeft, 
  CheckCircle, 
  Clock, 
  AlertCircle, 
  User, 
  Phone, 
  Calendar, 
  Coins, 
  ReceiptText, 
  FileSpreadsheet, 
  CreditCard,
  Layers,
  FileClock,
  ShieldAlert,
  Globe,
  Building2,
  ChevronUp,
  SlidersHorizontal,
  UserCheck
} from 'lucide-react';

interface InvoiceQuickDetailsModalProps {
  isOpen: boolean;
  invoice: Invoice | null;
  settings: StoreSettings;
  currentUser?: AppUser;
  onClose: () => void;
  onViewInvoice: (invoice: Invoice) => void;
  onEditInvoice?: (invoice: Invoice) => void;
  onOpenPaymentModal?: (invoice: Invoice) => void;
  onOpenShareLinkModal?: (invoice: Invoice) => void;
  onConvertProforma?: (invoice: Invoice) => void;
  onReturnInvoiceToStock?: (invoice: Invoice) => void;
  onDeleteInvoice?: (invoiceId: string) => void;
  onExportCustomer?: (invoice: Invoice) => void;
}

export const InvoiceQuickDetailsModal: React.FC<InvoiceQuickDetailsModalProps> = ({
  isOpen,
  invoice,
  settings,
  currentUser,
  onClose,
  onViewInvoice,
  onEditInvoice,
  onOpenPaymentModal,
  onOpenShareLinkModal,
  onConvertProforma,
  onReturnInvoiceToStock,
  onDeleteInvoice,
  onExportCustomer,
}) => {
  const [isActionsOpen, setIsActionsOpen] = useState(false);
  const actionsDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsActionsOpen(false);
  }, [isOpen, invoice?.id]);

  useEffect(() => {
    if (!isActionsOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (actionsDropdownRef.current && !actionsDropdownRef.current.contains(e.target as Node)) {
        setIsActionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isActionsOpen]);

  if (!isOpen || !invoice) return null;

  const isReadOnly = isReadOnlyUser(currentUser);
  const isWarehouse = currentUser?.role === 'warehouse';
  const canCreate = !isReadOnly && (!currentUser || currentUser.role === 'admin' || Boolean(currentUser.permissions?.canCreateInvoice));
  const canSettle = !isReadOnly && (!currentUser || canUserSettleInvoice(currentUser));
  const canDelete = !isReadOnly && (!currentUser || currentUser.role === 'admin' || Boolean(currentUser.permissions?.canDeleteInvoice));
  const isPaid = invoice.paymentStatus === 'paid';
  const isPartial = invoice.paymentStatus === 'partial';
  const isUnpaid = invoice.paymentStatus === 'unpaid';
  const isProformaInvoice = Boolean(
    invoice.isProforma ||
    invoice.invoiceNumber?.toUpperCase().startsWith('PF') ||
    invoice.invoiceNumber?.toUpperCase().startsWith('PRE') ||
    (invoice.type as string) === 'proforma'
  );
  const historyPaidSum = Array.isArray(invoice.paymentHistory)
    ? invoice.paymentHistory.reduce((sum, p) => sum + Math.max(0, Number(p?.amount) || 0), 0)
    : 0;
  const effectiveDirectPaid = Math.max(Number(invoice.paidAmount) || 0, historyPaidSum);
  const remainingDebt = Math.max(0, invoice.finalTotal - (isPaid ? invoice.finalTotal : effectiveDirectPaid));
  const totalItemCount = invoice.items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden text-right">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
              isProformaInvoice ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-400/30' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
            }`}>
              {isProformaInvoice ? <FileClock className="w-5 h-5" /> : <ReceiptText className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-base sm:text-lg">
                  {isProformaInvoice ? 'جزئیات پیش‌فاکتور' : 'جزئیات فاکتور فروش'}
                </h3>
                <span className="font-mono font-bold bg-white/20 text-white text-xs px-2.5 py-0.5 rounded-lg border border-white/20">
                  {toPersianDigits(invoice.invoiceNumber)}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-300 mt-0.5">
                <span>تاریخ صدور: {toPersianDigits(invoice.date)}</span>
                {invoice.type && (
                  <>
                    <span>•</span>
                    <span>
                      {invoice.type === 'official' ? 'فاکتور رسمی' : invoice.type === 'thermal' ? 'رسید حرارتی' : invoice.type === 'simple' ? 'ساده' : 'فروشگاهی'}
                    </span>
                  </>
                )}
                {invoice.convertedFromProforma && (
                  <span className="text-emerald-300 font-bold">
                    (تبدیل از پیش‌فاکتور {toPersianDigits(invoice.convertedFromProforma)})
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            title="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 text-xs text-slate-700 dark:text-slate-200">
          {/* مشخصات کاربر ثبت‌کننده و گردش سند */}
          <div className="bg-gradient-to-r from-slate-50 dark:from-slate-900 to-indigo-50/60 dark:to-indigo-950/40 p-3.5 rounded-2xl border border-indigo-100/90 dark:border-indigo-800/70 flex flex-wrap items-center justify-between gap-3 text-xs shadow-2xs">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0 shadow-2xs">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-slate-400 text-[10.5px]">کاربر ثبت‌کننده سند:</span>
                  <strong className="text-slate-900 dark:text-slate-100 font-black text-xs">
                    {invoice.createdByName || 'مدیر سیستم'}
                  </strong>
                  {invoice.createdByRole && (
                    <span className="text-[10px] bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 font-bold px-2 py-0.5 rounded-md">
                      {invoice.createdByRole}
                    </span>
                  )}
                </div>
                <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                  <span>تاریخ و زمان صدور: {toPersianDigits(invoice.date)}</span>
                  {invoice.createdAt && (
                    <span className="font-mono text-slate-400">({new Date(invoice.createdAt).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })})</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 mr-auto">
              {invoice.updatedByName && (
                <div className="bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/80 px-2 py-1 rounded-lg">
                  <span className="text-slate-400 text-[10px]">آخرین ویرایش: </span>
                  <strong className="text-slate-800 dark:text-slate-100 font-bold">{invoice.updatedByName}</strong>
                </div>
              )}
              {invoice.convertedByName && (
                <div className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 px-2 py-1 rounded-lg text-emerald-900 dark:text-emerald-200">
                  <span className="text-emerald-600 dark:text-emerald-400 text-[10px]">تبدیل‌کننده به فاکتور: </span>
                  <strong className="font-bold">{invoice.convertedByName}</strong>
                </div>
              )}
            </div>
          </div>

          {/* مشخصات فروشنده رسمی در فاکتورهای رسمی دارایی */}
          {invoice.type === 'official' && (
            <div className="bg-gradient-to-r from-emerald-50 dark:from-emerald-950/50 to-teal-50/70 dark:to-teal-950/40 p-3.5 rounded-2xl border border-emerald-300/80 dark:border-emerald-800/70 shadow-2xs space-y-2">
              <div className="flex items-center justify-between pb-1.5 border-b border-emerald-200 dark:border-emerald-800/70">
                <div className="flex items-center gap-1.5 font-black text-slate-900 dark:text-slate-100 text-xs">
                  <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                  <span>مشخصات فروشنده:</span>
                </div>
                <span className="text-[10px] bg-emerald-600 text-white font-bold px-2 py-0.5 rounded-md">
                  سربرگ رسمی
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-700 dark:text-slate-200 pt-0.5">
                <div>
                  <span className="text-slate-400 block text-[10px]">نام فروشنده:</span>
                  <strong className="text-slate-900 dark:text-slate-100 font-bold truncate block">
                    {invoice.sellerName || settings.sellerName || settings.storeName || '---'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">شماره اقتصادی:</span>
                  <strong className="font-mono text-slate-900 dark:text-slate-100 font-bold block" dir="ltr">
                    {invoice.sellerEconomicCode || settings.economicCode ? toPersianDigits(invoice.sellerEconomicCode || settings.economicCode) : '---'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">شماره ثبت / مجوز:</span>
                  <strong className="font-mono text-slate-900 dark:text-slate-100 font-bold block" dir="ltr">
                    {toPersianDigits(invoice.sellerRegistrationNumber || settings.registrationNumber || invoice.sellerNationalCode || settings.nationalCode || '---')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">شماره تلفن:</span>
                  <strong className="font-mono text-slate-900 dark:text-slate-100 font-bold block" dir="ltr">
                    {(invoice.sellerPhone || settings.phone || settings.mobile) ? toPersianDigits(invoice.sellerPhone || settings.phone || settings.mobile) : '---'}
                  </strong>
                </div>
                <div className="col-span-2 sm:col-span-4 text-[10px] text-slate-600 dark:text-slate-300 border-t border-emerald-200/50 pt-1">
                  <span className="text-slate-400">نشانی و آدرس: </span>
                  <span className="text-slate-800 dark:text-slate-100 font-medium">{invoice.sellerAddress || settings.address || 'نشانی ثبت نشده'}</span>
                </div>
              </div>
            </div>
          )}

          {/* Customer & Status Top Strip */}
          <div className={`grid grid-cols-1 ${isWarehouse ? '' : 'sm:grid-cols-2'} gap-3`}>
            {/* Customer info */}
            <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-2">
              <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-bold pb-1.5 border-b border-slate-200 dark:border-slate-700/80">
                <User className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                <span>مشخصات خریدار:</span>
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">نام شخص / شرکت:</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">{invoice.customerName}</span>
                </div>
                {invoice.customerPhone && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">شماره تماس:</span>
                    <span className="font-mono text-slate-800 dark:text-slate-100 font-bold">{toPersianDigits(invoice.customerPhone)}</span>
                  </div>
                )}
                {invoice.customerNationalId && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">کد ملی / شناسه اقتصادی:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-200">{toPersianDigits(invoice.customerNationalId)}</span>
                  </div>
                )}
                {invoice.customerAddress && (
                  <div className="pt-1 text-[11px] text-slate-600 dark:text-slate-300 border-t border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-slate-500 dark:text-slate-400">آدرس: </span>
                    <span>{invoice.customerAddress}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Financial Status Card (Hidden for warehouse role) */}
            {!isWarehouse && (
            <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-2">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-200 dark:border-slate-700/80">
                <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-bold">
                  <Coins className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                  <span>وضعیت تسویه و پرداخت:</span>
                </div>
                {onOpenPaymentModal && canSettle && !isPaid && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPaymentModal(invoice);
                    }}
                    className="text-[11px] text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 font-bold cursor-pointer underline"
                  >
                    ثبت دریافت / تسویه
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <span
                  className={`px-3 py-1 rounded-xl font-bold text-xs flex items-center gap-1.5 border shadow-2xs ${
                    isPaid
                      ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80'
                      : isPartial
                      ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/80'
                      : 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700/80'
                  }`}
                >
                  {isPaid && <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                  {isPartial && <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />}
                  {isUnpaid && <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />}
                  <span>
                    {isPaid ? 'تسویه کامل شده' : isPartial ? 'بیعانه / پرداخت اقساطی' : 'نسیه / پرداخت نشده'}
                  </span>
                </span>

                <span className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 px-2.5 py-1 rounded-xl font-bold text-slate-700 dark:text-slate-200">
                  {invoice.paymentMethod === 'cheque'
                    ? 'چک بانکی'
                    : invoice.paymentMethod === 'cash'
                    ? 'نقد'
                    : invoice.paymentMethod === 'transfer'
                    ? 'حواله بانکی'
                    : invoice.paymentMethod === 'pos'
                    ? 'کارتخوان'
                    : 'دفتری'}
                </span>
              </div>

              {/* Financial summary numbers */}
              <div className="space-y-1 pt-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">مبلغ کل فاکتور:</span>
                  <span className="font-bold font-mono text-slate-900 dark:text-slate-100 text-sm">{formatPrice(invoice.finalTotal, settings.currency)}</span>
                </div>
                {(effectiveDirectPaid > 0 || isPaid) && (
                  <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300 font-bold">
                    <span>پرداخت‌شده تا کنون:</span>
                    <span className="font-mono">{formatPrice(isPaid ? invoice.finalTotal : effectiveDirectPaid, settings.currency)}</span>
                  </div>
                )}
                {!isPaid && (
                  <div className="flex items-center justify-between text-rose-700 dark:text-rose-300 font-bold">
                    <span>مانده طلب (بدهی):</span>
                    <span className="font-mono">{formatPrice(remainingDebt, settings.currency)}</span>
                  </div>
                )}
              </div>

              {Array.isArray(invoice.paymentHistory) && invoice.paymentHistory.length > 0 && (
                <div className="pt-2 mt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <div className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                    دریافتی‌های ثبت‌شده ({toPersianDigits(invoice.paymentHistory.length)} مورد):
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1 pr-0.5">
                    {invoice.paymentHistory.map((p, idx) => (
                      <div
                        key={p.id || idx}
                        className="flex items-center justify-between gap-2 text-[10.5px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/70 rounded-lg px-2 py-1"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                            {toPersianDigits(p.date || invoice.date)}
                          </span>
                          <span className="text-slate-700 dark:text-slate-200 truncate">
                            {p.paymentMethod === 'cheque'
                              ? `چک${p.chequeNumber ? ` (${toPersianDigits(p.chequeNumber)})` : ''}`
                              : p.paymentMethod === 'cash'
                              ? 'نقد'
                              : p.paymentMethod === 'pos'
                              ? 'کارتخوان'
                              : p.paymentMethod === 'transfer'
                              ? 'حواله'
                              : 'دریافتی'}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                          {formatPrice(p.amount, settings.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            )}
          </div>

          {/* Cheque Details Box (if applicable and non-warehouse) */}
          {!isWarehouse && invoice.paymentMethod === 'cheque' && (invoice.chequeNumber || invoice.chequeDueDate || invoice.chequeName) && (
            <div className="bg-sky-50 dark:bg-sky-950/50 p-3.5 rounded-2xl border border-sky-200/90 text-xs space-y-1.5 text-sky-900 dark:text-sky-200">
              <div className="font-bold flex items-center gap-1.5 pb-1 border-b border-sky-200 dark:border-sky-800/70">
                <CreditCard className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <span>مشخصات چک دریافتی</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <div>
                  <span className="text-sky-700 dark:text-sky-300">شماره چک: </span>
                  <strong className="font-mono">{toPersianDigits(invoice.chequeNumber || '---')}</strong>
                </div>
                <div>
                  <span className="text-sky-700 dark:text-sky-300">تاریخ سررسید: </span>
                  <strong className="font-mono">{toPersianDigits(invoice.chequeDueDate || '---')}</strong>
                </div>
                <div>
                  <span className="text-sky-700 dark:text-sky-300">صاحب چک: </span>
                  <strong>{invoice.chequeName || '---'}</strong>
                </div>
              </div>
            </div>
          )}

          {/* Items Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>اقلام فاکتور ({toPersianDigits(invoice.items.length)} ردیف کالایی)</span>
              </div>
              <span className="font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-lg">
                مجموع تعداد: <strong className="font-mono font-black text-emerald-700 dark:text-emerald-300">{toPersianDigits(totalItemCount)}</strong>
              </span>
            </div>

            <div className="border border-slate-200 dark:border-slate-700/80 rounded-2xl overflow-hidden bg-white dark:bg-slate-900">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                    <th className="p-2.5 font-bold text-center w-10">#</th>
                    <th className="p-2.5 font-bold">شرح کالا</th>
                    <th className="p-2.5 font-bold text-center">تعداد</th>
                    <th className="p-2.5 font-bold text-center">واحد</th>
                    {!isWarehouse && <th className="p-2.5 font-bold text-left">قیمت واحد</th>}
                    {!isWarehouse && <th className="p-2.5 font-bold text-left">مبلغ کل</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {invoice.items.map((item, idx) => {
                    const itemName = item.productName || item.name || 'کالای بدون نام';
                    const itemCode = item.productCode || item.code;
                    const itemPrice = typeof item.unitPrice === 'number' && !isNaN(item.unitPrice)
                      ? item.unitPrice
                      : typeof item.price === 'number' && !isNaN(item.price)
                      ? item.price
                      : 0;
                    const rowTotal = typeof item.total === 'number' && item.total > 0
                      ? item.total
                      : (Number(item.quantity) || 0) * itemPrice;

                    return (
                      <tr key={item.id || idx} className={idx % 2 === 1 ? 'bg-slate-50/50 dark:bg-slate-800/40' : 'bg-white dark:bg-slate-900'}>
                        <td className="p-2.5 text-center text-slate-400 font-mono">{toPersianDigits(idx + 1)}</td>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{itemName}</div>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 flex-wrap">
                            {itemCode && (
                              <span className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-300">
                                کد: {toPersianDigits(itemCode)}
                              </span>
                            )}
                            {item.variantName && (
                              <span className="text-purple-700 dark:text-purple-300 font-medium bg-purple-50 dark:bg-purple-950/50 px-1.5 py-0.5 rounded">
                                تنوع: {item.variantName}
                              </span>
                            )}
                            {item.barcode && (
                              <span className="font-mono text-slate-400">
                                بارکد: {toPersianDigits(item.barcode)}
                              </span>
                            )}
                          </div>
                          {(item.description || item.notes) && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-snug item-description" data-item-description="true">
                              <span className="text-slate-400 font-medium">توضیح: </span>{item.description || item.notes}
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold text-slate-800 dark:text-slate-100">
                          {toPersianDigits(item.quantity)}
                        </td>
                        <td className="p-2.5 text-center text-slate-500 dark:text-slate-400">{item.unit || 'عدد'}</td>
                        {!isWarehouse && (
                          <td className="p-2.5 text-left font-mono text-slate-700 dark:text-slate-200">
                            {formatPrice(itemPrice, settings.currency)}
                          </td>
                        )}
                        {!isWarehouse && (
                          <td className="p-2.5 text-left font-mono font-bold text-slate-900 dark:text-slate-100">
                            {formatPrice(rowTotal, settings.currency)}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Notes if present */}
          {cleanInvoiceNotes(invoice.notes) && (
            <div className="bg-slate-50 dark:bg-slate-800/70 p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-bold block mb-1">یادداشت و توضیحات فاکتور:</span>
              <p className="text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line font-medium">{cleanInvoiceNotes(invoice.notes)}</p>
            </div>
          )}
        </div>

        {/* Footer Actions Toolbar - بهینه‌سازی و خلوت‌سازی با منوی دراپ‌دان عملیات */}
        <div className="p-3 sm:p-4 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2.5 shrink-0">
          {/* Primary View & Print Button (سمت راست - دسترسی سریع و برجسته) */}
          <div className="flex-1 sm:flex-initial flex items-center gap-2">
            <button
              type="button"
              id="invoice-details-view-print-btn"
              onClick={() => {
                onClose();
                onViewInvoice(invoice);
              }}
              className="min-h-[40px] px-3.5 sm:px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-md shadow-emerald-200/70 cursor-pointer"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>{isProformaInvoice ? 'مشاهده و چاپ پیش‌فاکتور' : 'مشاهده و چاپ فاکتور'}</span>
            </button>
          </div>

          {/* Secondary Actions & Close (سمت چپ - تجمیع در دراپ‌دان خلوت و دکمه بستن) */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Actions Dropdown */}
            <div className="relative" ref={actionsDropdownRef}>
              <button
                type="button"
                id="invoice-details-actions-dropdown-btn"
                data-testid="invoice-details-actions-btn"
                onClick={() => setIsActionsOpen((prev) => !prev)}
                className={`min-h-[40px] px-3 sm:px-3.5 py-2 border rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer ${
                  isActionsOpen
                    ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border-slate-300 dark:border-slate-600'
                    : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300/80'
                }`}
                title="سایر عملیات فاکتور"
                aria-expanded={isActionsOpen}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
                <span>عملیات</span>
                {(!isPaid || isProformaInvoice) && (
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                )}
                <ChevronUp className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform duration-200 ${isActionsOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Dropup Menu (Opens upward inside modal) */}
              {isActionsOpen && (
                <div 
                  className="absolute bottom-full left-0 mb-2 w-56 sm:w-64 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 shadow-2xl z-50 p-1.5 space-y-1 animate-in fade-in zoom-in-95 duration-100 text-right"
                  role="menu"
                >
                  {/* Convert Proforma if proforma */}
                  {isProformaInvoice && canCreate && onConvertProforma && (
                    <button
                      type="button"
                      id="details-actions-convert-proforma-btn"
                      onClick={() => {
                        setIsActionsOpen(false);
                        onClose();
                        if (onConvertProforma) {
                          onConvertProforma(invoice);
                        }
                      }}
                      className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-bold rounded-xl text-indigo-950 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200/80 dark:border-indigo-800/70 transition-all cursor-pointer shadow-2xs group"
                      role="menuitem"
                      title="تبدیل پیش‌فاکتور به فاکتور فروش نهایی و کسر از موجودی انبار"
                    >
                      <div className="flex items-center gap-2">
                        <ArrowRightLeft className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 group-hover:rotate-180 transition-transform duration-300" />
                        <span className="font-extrabold text-indigo-900 dark:text-indigo-200">تبدیل به فاکتور</span>
                      </div>
                      <span className="text-[10px] bg-indigo-200/80 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 px-1.5 py-0.5 rounded-md font-semibold">
                        فروش
                      </span>
                    </button>
                  )}

                  {/* Register Payment (if unpaid/partial) */}
                  {onOpenPaymentModal && canSettle && !isPaid && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsOpen(false);
                        onClose();
                        onOpenPaymentModal(invoice);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold rounded-xl text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/45 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer"
                      role="menuitem"
                    >
                      <div className="flex items-center gap-2.5">
                        <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>ثبت دریافتی (تسویه)</span>
                      </div>
                      <span className="text-[10px] bg-emerald-200/60 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 px-1.5 py-0.5 rounded-md font-mono">
                        {toPersianDigits(formatPrice(remainingDebt, settings.currency))}
                      </span>
                    </button>
                  )}

                  {/* Edit Invoice */}
                  {onEditInvoice && canCreate && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsOpen(false);
                        onClose();
                        onEditInvoice(invoice);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold rounded-xl text-blue-800 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 transition-colors cursor-pointer"
                      role="menuitem"
                    >
                      <Pencil className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>ویرایش فاکتور</span>
                    </button>
                  )}

                  {/* Public Web Link for Customer */}
                  {onOpenShareLinkModal && !isReadOnly && settings.webInvoiceEnabled !== false && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsOpen(false);
                        onClose();
                        onOpenShareLinkModal(invoice);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold rounded-xl text-sky-800 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/60 transition-colors cursor-pointer"
                      role="menuitem"
                    >
                      <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                      <span>لینک آنلاین مشتری</span>
                    </button>
                  )}

                  {/* Export Customer to Excel */}
                  {onExportCustomer && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsOpen(false);
                        onClose();
                        onExportCustomer(invoice);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold rounded-xl text-purple-800 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/60 transition-colors cursor-pointer"
                      role="menuitem"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                      <span>اکسپورت مشتری</span>
                    </button>
                  )}

                  {/* Destructive actions (Divider + Return / Delete) */}
                  {canDelete && (
                    <>
                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                      {/* Return to stock */}
                      {onReturnInvoiceToStock && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsActionsOpen(false);
                            onClose();
                            onReturnInvoiceToStock(invoice);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold rounded-xl text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/60 transition-colors cursor-pointer"
                          role="menuitem"
                        >
                          <RotateCcw className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>{invoice.isProforma ? 'لغو و حذف پیش‌فاکتور' : 'مرجوعی به انبار'}</span>
                        </button>
                      )}

                      {/* Delete */}
                      {onDeleteInvoice && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsActionsOpen(false);
                            onClose();
                            onDeleteInvoice(invoice.id);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold rounded-xl text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                          role="menuitem"
                        >
                          <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                          <span>حذف سند</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-3.5 sm:px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 active:scale-95 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-xs transition-all cursor-pointer"
            >
              بستن
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
