import React, { useMemo } from 'react';
import { Invoice, StoreSettings } from '../types';
import { formatPrice, toPersianDigits, cleanInvoiceNotes } from '../utils/jalali';
import { Building2 } from 'lucide-react';
import { getPrintLayoutCssVariables } from '../utils/printLayoutHelper';
import { StorageService } from '../utils/storage';
import { resolveInvoiceCreatorInfo } from '../utils/invoiceCreator';

export interface StandardInvoiceLayoutProps {
  invoice: Invoice;
  settings: StoreSettings;
  pageSize?: 'a4' | 'a5';
  orientation?: 'portrait' | 'landscape';
}

export const StandardInvoiceLayout: React.FC<StandardInvoiceLayoutProps> = ({
  invoice,
  settings,
  pageSize = 'a4',
  orientation = 'portrait',
}) => {
  const isA5 = pageSize === 'a5';
  const isLandscape = orientation === 'landscape';
  const isA5Landscape = isA5 && isLandscape;
  const scaleRatio = isA5 ? (isLandscape ? 0.88 : 0.85) : (isLandscape ? 0.96 : 1.0);
  const layout = settings.printLayout;
  const customRowMinH = layout?.tableRowMinHeight;
  const defaultRowMin = isA5 ? (isLandscape ? 24 : 28) : (isLandscape ? 32 : 36);
  const rowMinH = customRowMinH ? Math.max(18, Math.round(customRowMinH * scaleRatio)) : defaultRowMin;
  const rowPy = layout?.tableRowPaddingY !== undefined ? Math.max(1, Math.round(layout.tableRowPaddingY * scaleRatio)) : (isA5 ? 4 : 6);
  const cellPx = layout?.tableCellPaddingX !== undefined ? Math.max(2, Math.round(layout.tableCellPaddingX * scaleRatio)) : (isA5 ? 6 : 8);
  const headerH = Math.max(24, Math.round(rowMinH * 1.08));
  const colWIndex = Math.round((layout?.colWidthIndex || 38) * scaleRatio);
  const colWCode = Math.round((layout?.colWidthCode || 75) * scaleRatio);
  const colWQty = Math.round((layout?.colWidthQty || 60) * scaleRatio);
  const colWUnit = Math.round((layout?.colWidthUnit || 55) * scaleRatio);
  const colWPrice = Math.round((layout?.colWidthPrice || 95) * scaleRatio);
  const colWDiscount = Math.round((layout?.colWidthDiscount || 75) * scaleRatio);
  const colWTotal = Math.round((layout?.colWidthTotal || (isA5 ? 135 : 165)) * scaleRatio);
  const minWTotal = Math.min(colWTotal, isA5 ? 120 : 150);

  const buyerMobile = useMemo(() => {
    if (invoice.customerPhone && invoice.customerPhone.trim()) return invoice.customerPhone.trim();
    try {
      const customers = StorageService.getCustomers();
      if (invoice.customerId) {
        const found = customers.find((c) => c.id === invoice.customerId);
        if (found?.phone) return found.phone;
      }
      if (invoice.customerName) {
        const found = customers.find(
          (c) => c.name.trim().toLowerCase() === invoice.customerName.trim().toLowerCase()
        );
        if (found?.phone) return found.phone;
      }
    } catch {}
    return '';
  }, [invoice.customerPhone, invoice.customerId, invoice.customerName]);

  const officialTaxPercent = Math.min(100, Math.max(0, Number(settings.officialTaxPercent ?? settings.taxPercent ?? 10) || 0));
  const autoApplyOfficialTax = settings.autoApplyOfficialTax !== false;
  const isOfficial = invoice.type === 'official';
  const effectiveTaxRate = (invoice.taxRate && invoice.taxRate > 0)
    ? invoice.taxRate
    : (isOfficial && autoApplyOfficialTax ? officialTaxPercent : 0);

  const taxableAmount = Math.max(0, (invoice.subtotal || 0) - (invoice.totalDiscount || 0));
  const effectiveTaxAmount = (invoice.taxAmount && invoice.taxAmount > 0 && (!isOfficial || invoice.taxRate === effectiveTaxRate))
    ? invoice.taxAmount
    : (effectiveTaxRate > 0 ? Math.round((taxableAmount * effectiveTaxRate) / 100) : 0);
  const effectiveFinalTotal = (effectiveTaxAmount > 0 && (!invoice.taxAmount || invoice.taxAmount === 0))
    ? taxableAmount + effectiveTaxAmount
    : (invoice.finalTotal ?? 0);
  const rawPaidAmount = Math.max(0, Number(invoice.paidAmount) || 0);
  const effectivePaidAmount = invoice.paymentStatus === 'paid' && rawPaidAmount === 0
    ? effectiveFinalTotal
    : rawPaidAmount;
  const remainingPayable = Math.max(0, effectiveFinalTotal - effectivePaidAmount);
  const totalQuantity = useMemo(
    () => invoice.items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0),
    [invoice.items]
  );

  const displayNotes = useMemo(() => cleanInvoiceNotes(invoice.notes), [invoice.notes]);
  const displayFooterNotes = useMemo(() => {
    const raw = settings.printLayout?.customFooterNotes || settings.invoiceFooterText || 'از حسن انتخاب و همکاری صمیمانه شما سپاسگزاریم.';
    return cleanInvoiceNotes(raw) || 'از حسن انتخاب و همکاری صمیمانه شما سپاسگزاریم.';
  }, [settings.printLayout?.customFooterNotes, settings.invoiceFooterText]);

  const creatorInfo = useMemo(() => resolveInvoiceCreatorInfo(invoice), [invoice]);

  const effectiveLayout = useMemo(() => {
    return {
      ...settings.printLayout,
      tableZebraStriping: false,
      tableZebraBg: settings.printLayout?.tableBodyBg || '#ffffff',
    };
  }, [settings.printLayout]);

  return (
    <div
      style={getPrintLayoutCssVariables(effectiveLayout, pageSize, orientation)}
      className={`standard-invoice-layout ${isOfficial ? 'official-invoice-layout' : 'store-standard-invoice-layout'} print-white-bg bg-white h-full flex-1 flex flex-col justify-between w-full text-slate-900 font-sans ${
        isA5Landscape ? 'space-y-1.5 text-[10px]' : isA5 ? 'space-y-2 text-[11px]' : 'space-y-3.5 text-xs'
      }`}
      dir="rtl"
    >
      {/* ZONE 1: TOP (Header, Seller & Buyer details) */}
      <div className={`shrink-0 ${isA5Landscape ? 'space-y-1.5' : isA5 ? 'space-y-2' : 'space-y-2.5'}`}>
        {/* Header: Seller Brand + Invoice Title & Meta */}
        <div className={`invoice-header border-b-2 border-slate-900 ${isA5 ? 'pb-1.5' : 'pb-2.5'}`}>
          {isOfficial ? (
            /* OFFICIAL INVOICE HEADER:
               - No brand/storeName or phone on the right (removed per user request)
               - Title centered: "فاکتور فروش" (or "پیش‌فاکتور فروش")
               - Date and Invoice Number in ONE line on the top-left
            */
            <div className="flex flex-row items-center justify-between gap-3">
              {/* Right empty spacer for perfect center alignment of title */}
              <div className="hidden sm:block sm:w-1/3"></div>

              {/* Center: Title centered */}
              <div className="flex-1 text-center">
                <h1 className={`font-black text-slate-900 tracking-wide ${
                  isA5 ? 'text-sm' : 'text-lg'
                }`}>
                  {invoice.isProforma ? 'پیش‌فاکتور فروش' : 'فاکتور فروش'}
                </h1>
              </div>

              {/* Left: Date & Invoice Number in one single line on the top-left */}
              <div className="w-auto sm:w-1/3 flex justify-end text-left shrink-0">
                <div className={`invoice-meta flex flex-wrap items-center justify-end gap-x-2.5 gap-y-1 text-slate-700 font-bold ${
                  isA5 ? 'text-[9.5px]' : 'text-xs'
                }`}>
                  <div className="flex items-center gap-1">
                    <span>{invoice.isProforma ? 'شماره پیش‌فاکتور:' : 'شماره فاکتور:'}</span>
                    <strong className="font-mono text-slate-900 font-black tracking-wide">
                      {toPersianDigits(invoice.invoiceNumber)}
                    </strong>
                  </div>
                  <span className="text-slate-300">|</span>
                  <div className="flex items-center gap-1">
                    <span>تاریخ:</span>
                    <strong className="text-slate-900 font-bold">{toPersianDigits(invoice.date)}</strong>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* STANDARD INVOICE HEADER */
            <div className="flex flex-row justify-between items-center gap-3">
              <div>
                <div className="flex items-center gap-2">
                  {settings.printLayout?.showStoreLogo !== false && (
                    (settings.printLayout?.customLogoUrl || settings.logo) ? (
                      <img 
                        src={settings.printLayout?.customLogoUrl || settings.logo} 
                        alt={settings.storeName} 
                        className={`object-contain bg-white rounded-lg border border-slate-200 shrink-0 ${
                          isA5 ? 'h-7 max-h-7 max-w-[80px]' : 'h-9 max-h-9 max-w-[120px]'
                        }`}
                        style={settings.printLayout?.logoHeight ? { height: `${settings.printLayout.logoHeight}px`, maxHeight: `${settings.printLayout.logoHeight}px` } : undefined}
                      />
                    ) : (
                      <span className={`rounded-lg bg-slate-900 text-white flex items-center justify-center font-black shrink-0 ${
                        isA5 ? 'w-7 h-7 text-xs' : 'w-8 h-8 text-sm'
                      }`}>
                        {settings.storeName ? settings.storeName.charAt(0) : 'ف'}
                      </span>
                    )
                  )}
                  <h2 className={`font-black text-slate-900 leading-tight ${isA5 ? 'text-sm' : 'text-lg'}`}>
                    {settings.storeName || 'فروشگاه سپهر'}
                  </h2>
                </div>
                {settings.tagline && (
                  <p className={`text-slate-600 mt-0.5 font-medium ${isA5 ? 'text-[9.5px]' : 'text-xs'}`}>
                    {settings.tagline}
                  </p>
                )}
                {/* Seller Phone & Creator Mobile */}
                <div className={`flex flex-col gap-0.5 text-slate-600 pt-0.5 ${
                  isA5 ? 'text-[9px]' : 'text-[11px]'
                }`}>
                  {(settings.phone || settings.mobile) && (
                    <span>
                      تلفن: <strong className="text-slate-800 font-semibold">{toPersianDigits(settings.phone || settings.mobile)}</strong>
                    </span>
                  )}
                  {creatorInfo.hasCreator && creatorInfo.phone && (
                    <span>
                      موبایل: <strong className="font-mono text-slate-800 font-semibold" dir="ltr">{toPersianDigits(creatorInfo.phone)}</strong>
                    </span>
                  )}
                </div>
              </div>

              {/* Title / Meta */}
              <div className="text-left shrink-0">
                <h1 className={`font-black text-slate-900 tracking-wide border-b-2 border-slate-800 pb-0.5 text-center ${
                  isA5 ? 'text-xs' : 'text-base'
                }`}>
                  {invoice.isProforma ? 'پیش‌فاکتور فروش کالا' : 'فاکتور فروش کالا'}
                </h1>
                <div className={`flex flex-col items-center sm:items-start gap-0.5 mt-1 text-slate-600 ${isA5 ? 'text-[9.5px]' : 'text-xs'}`}>
                  <div className="flex items-center gap-1.5">
                    <span>تاریخ:</span>
                    <strong className="text-slate-900 font-bold">{toPersianDigits(invoice.date)}</strong>
                  </div>
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <span>{invoice.isProforma ? 'شماره پیش‌فاکتور:' : 'شماره فاکتور:'}</span>
                    <strong className={`text-slate-900 font-black tracking-wide ${isA5 ? 'text-[11px]' : 'text-sm'}`}>
                      {toPersianDigits(invoice.invoiceNumber)}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Customer & Transaction info bar */}
        {invoice.type === 'official' ? (
          <div className={`invoice-parties space-y-2 ${isA5 ? 'text-[8.5px]' : 'text-xs'}`}>
            {/* جدول مشخصات فروشنده رسمی */}
            <div className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-2xs">
              <div className={`bg-slate-100 font-black text-slate-900 border-b border-slate-300 flex items-center justify-between ${
                isA5 ? 'px-2.5 py-1 text-[9px]' : 'px-3 py-1.5 text-xs'
              }`}>
                <div className="flex items-center gap-1.5">
                  <Building2 className={`text-emerald-700 ${isA5 ? 'w-3 h-3' : 'w-3.5 h-3.5'}`} />
                  <span>مشخصات فروشنده</span>
                </div>
              </div>
              <div className={`text-slate-700 ${isA5 ? 'p-2 space-y-1.5 leading-snug' : 'p-2.5 space-y-1.5 leading-normal'}`}>
                <div className="grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-x-3 gap-y-1">
                  <div className="sm:col-span-5 print:col-span-5 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">نام شخص حقیقی / حقوقی:</span>
                    <strong className="text-slate-900 font-bold break-words">{invoice.sellerName || settings.sellerName || settings.storeName || '---'}</strong>
                  </div>
                  <div className="sm:col-span-4 print:col-span-4 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">شماره اقتصادی:</span>
                    <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">{toPersianDigits(invoice.sellerEconomicCode || settings.economicCode || '---')}</strong>
                  </div>
                  <div className="sm:col-span-3 print:col-span-3 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">شماره ثبت / ملی:</span>
                    <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">
                      {toPersianDigits(invoice.sellerRegistrationNumber || settings.registrationNumber || invoice.sellerNationalCode || settings.nationalCode || '---')}
                    </strong>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-x-3 gap-y-1 pt-1.5 border-t border-slate-200/80">
                  <div className="sm:col-span-6 print:col-span-6 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">نشانی:</span>
                    <span className="text-slate-800 font-medium break-words">{invoice.sellerAddress || settings.address || '---'}</span>
                  </div>
                  <div className="sm:col-span-3 print:col-span-3 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">کد پستی:</span>
                    <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">{toPersianDigits(invoice.sellerPostalCode || settings.postalCode || '---')}</strong>
                  </div>
                  <div className="sm:col-span-3 print:col-span-3 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">شماره تلفن:</span>
                    <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">{toPersianDigits(invoice.sellerPhone || settings.phone || settings.mobile || '---')}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* جدول مشخصات خریدار */}
            <div className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-2xs">
              <div className={`bg-slate-100 font-black text-slate-900 border-b border-slate-300 flex items-center justify-between ${
                isA5 ? 'px-2.5 py-1 text-[9px]' : 'px-3 py-1.5 text-xs'
              }`}>
                <span>مشخصات خریدار</span>
              </div>
              <div className={`text-slate-700 ${isA5 ? 'p-2 space-y-1.5 leading-snug' : 'p-2.5 space-y-1.5 leading-normal'}`}>
                <div className="grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-x-3 gap-y-1">
                  <div className="sm:col-span-5 print:col-span-5 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">نام شخص حقیقی / حقوقی:</span>
                    <strong className="text-slate-900 font-bold break-words">{invoice.customerName || 'مشتری محترم'}</strong>
                  </div>
                  <div className="sm:col-span-4 print:col-span-4 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">شماره اقتصادی / کد ملی:</span>
                    <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">{toPersianDigits(invoice.customerNationalId || '---')}</strong>
                  </div>
                  <div className="sm:col-span-3 print:col-span-3 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">شماره تماس:</span>
                    <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">{buyerMobile ? toPersianDigits(buyerMobile) : '---'}</strong>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-x-3 gap-y-1 pt-1.5 border-t border-slate-200/80">
                  <div className="sm:col-span-9 print:col-span-9 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">نشانی خریدار:</span>
                    <span className="text-slate-800 font-medium break-words">{invoice.customerAddress || '---'}</span>
                  </div>
                  <div className="sm:col-span-3 print:col-span-3 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-slate-500 font-medium shrink-0">روش پرداخت:</span>
                    <strong className="text-slate-900 font-bold">
                      {invoice.paymentMethod === 'cash' ? 'نقدی' : invoice.paymentMethod === 'pos' ? 'کارتخوان' : invoice.paymentMethod === 'cheque' ? 'چک' : invoice.paymentMethod === 'credit' ? 'نسیه' : 'انتقال بانکی'}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className={`invoice-customer-card bg-slate-50 border border-slate-300 rounded-lg flex flex-wrap justify-between items-center gap-x-4 gap-y-1 text-slate-700 ${
            isA5 ? 'p-1.5 text-[9.5px]' : 'p-2.5 text-xs'
          }`}>
            <div>
              <strong>خریدار:</strong> <span className="font-bold text-slate-900">{invoice.customerName || 'مشتری محترم'}</span>
            </div>
            <div>
              <strong>موبایل خریدار:</strong> <span className="font-mono text-slate-900 font-semibold">{buyerMobile ? toPersianDigits(buyerMobile) : '---'}</span>
            </div>
            {invoice.customerNationalId && (
              <div>
                <strong>کد ملی / شناسه:</strong> <span className="font-mono text-slate-900">{toPersianDigits(invoice.customerNationalId)}</span>
              </div>
            )}
            {invoice.dueDate && (
              <div>
                <strong>سررسید:</strong> <span className="font-mono text-slate-900 font-semibold">{toPersianDigits(invoice.dueDate)}</span>
              </div>
            )}
            {invoice.customerAddress && (
              <div className="max-w-full sm:max-w-[360px] break-words">
                <strong>نشانی:</strong> {invoice.customerAddress}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ZONE 2: MIDDLE (Items Table) */}
      <div className="invoice-table-box overflow-x-auto flex-1 flex flex-col justify-start mb-auto py-1">
        <table className="no-zebra print-table w-full text-right border-collapse text-xs border border-slate-300">
          <thead>
            <tr className="bg-slate-100 text-slate-900 border-b border-slate-300 font-bold" style={{ height: `${headerH}px` }}>
              <th className="border-l border-slate-300 text-center align-middle" style={{ width: `${colWIndex}px`, minWidth: `${colWIndex}px`, height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>ردیف</th>
              {settings.printLayout?.showItemCodeCol !== false && (
                <th className="border-l border-slate-300 align-middle" style={{ width: `${colWCode}px`, minWidth: `${colWCode}px`, height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>کد کالا</th>
              )}
              <th className="border-l border-slate-300 align-middle" style={{ height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>شرح کالا یا خدمات</th>
              <th className="border-l border-slate-300 text-center align-middle" style={{ width: `${colWQty}px`, minWidth: `${colWQty}px`, height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>تعداد</th>
              {settings.printLayout?.showItemUnitCol !== false && (
                <th className="border-l border-slate-300 text-center align-middle" style={{ width: `${colWUnit}px`, minWidth: `${colWUnit}px`, height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>واحد</th>
              )}
              <th className="border-l border-slate-300 text-left align-middle" style={{ width: `${colWPrice}px`, minWidth: `${colWPrice}px`, height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>قیمت واحد ({settings.currency})</th>
              {settings.printLayout?.showItemDiscountCol !== false && (
                <th className="border-l border-slate-300 text-left align-middle" style={{ width: `${colWDiscount}px`, minWidth: `${colWDiscount}px`, height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>تخفیف</th>
              )}
              <th className="text-left align-middle" style={{ width: `${colWTotal}px`, minWidth: `${minWTotal}px`, height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                {isOfficial ? `قیمت کل (${settings.currency})` : `مبلغ کل (${settings.currency})`}
              </th>
            </tr>
          </thead>
          <tbody>
            {invoice.items.map((item, idx) => {
              const rowBaseNet =
                typeof item.total === 'number' && !Number.isNaN(item.total)
                  ? Math.max(0, item.total)
                  : Math.max(0, (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0) - (Number(item.discount) || 0));
              const itemTotalWithTax = isOfficial
                ? Math.round(rowBaseNet + (rowBaseNet * effectiveTaxRate) / 100)
                : rowBaseNet;

              return (
                <tr
                  key={item.id || idx}
                  className="border-b border-slate-200 bg-white"
                  style={{ height: `${rowMinH}px` }}
                >
                  <td className="border-l border-slate-200 text-center align-middle font-['Vazirmatn']" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    {toPersianDigits(idx + 1)}
                  </td>
                  {settings.printLayout?.showItemCodeCol !== false && (
                    <td className="border-l border-slate-200 text-slate-600 font-mono align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                      {toPersianDigits(item.productCode || '---')}
                    </td>
                  )}
                  <td className="border-l border-slate-200 font-bold text-slate-900 align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    <div>{item.productName}</div>
                    {item.variantName && (
                      <div className={`text-purple-700 font-normal mt-0.5 ${isA5 ? 'text-[8px]' : 'text-[9px]'}`}>
                        تنوع: {item.variantName}
                      </div>
                    )}
                    {(item.description || item.notes) && (
                      <div className={`text-slate-600 font-normal mt-0.5 leading-snug whitespace-pre-wrap item-description ${isA5 ? 'text-[8px]' : 'text-[9.5px]'}`} data-item-description="true">
                        <span className="text-slate-400 font-medium">توضیح: </span>{item.description || item.notes}
                      </div>
                    )}
                  </td>
                  <td className="border-l border-slate-200 text-center font-bold align-middle font-['Vazirmatn']" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    {toPersianDigits(item.quantity)}
                  </td>
                  {settings.printLayout?.showItemUnitCol !== false && (
                    <td className="border-l border-slate-200 text-center text-slate-600 align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                      {item.unit || 'عدد'}
                    </td>
                  )}
                  <td className="border-l border-slate-200 text-left font-['Vazirmatn'] tabular-nums align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    {formatPrice(item.unitPrice, '', true)}
                  </td>
                  {settings.printLayout?.showItemDiscountCol !== false && (
                    <td className="border-l border-slate-200 text-left text-slate-600 font-['Vazirmatn'] tabular-nums align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                      {item.discount > 0 ? formatPrice(item.discount, '', true) : '۰'}
                    </td>
                  )}
                  <td className="text-left font-bold text-slate-900 font-['Vazirmatn'] tabular-nums align-middle" style={{ width: `${colWTotal}px`, minWidth: `${minWTotal}px`, height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    {formatPrice(itemTotalWithTax, '', true)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ZONE 3: BOTTOM (Payment & Signatures stacked on right, Totals on left) */}
      <div className={`shrink-0 ${
        isOfficial
          ? (isA5Landscape ? 'space-y-1.5' : isA5 ? 'space-y-2' : 'space-y-2.5')
          : (isA5Landscape ? 'space-y-1.5 pb-1.5' : isA5 ? 'space-y-2 pb-2' : 'space-y-2.5 pb-4')
      }`}>
        <div className="grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-2.5 items-stretch pt-1">
          {/* Right Column: Payment Method + Notes on top, Buyer & Seller Signatures directly underneath */}
          <div className={`${isA5 && !isLandscape ? 'sm:col-span-6 print:col-span-6' : 'sm:col-span-7 print:col-span-7'} flex flex-col justify-between gap-2.5`}>
            {/* Notes & Payment description */}
            <div className={`flex-1 border border-slate-200 rounded-xl bg-slate-50/80 text-slate-700 space-y-1.5 flex flex-col justify-between ${
              isA5 ? 'p-2 text-[9.5px]' : 'p-2.5 text-xs'
            }`}>
              <div>
                <div className="flex items-center justify-between font-bold text-slate-800 pb-1 border-b border-slate-200">
                  <span>روش دریافت وجه:</span>
                  <span className="text-sky-900 bg-sky-100/90 px-2 py-0.5 rounded text-[10px]">
                    {invoice.paymentMethod === 'cheque' 
                      ? 'چک صیادی' 
                      : invoice.paymentMethod === 'cash' 
                      ? 'نقدی' 
                      : invoice.paymentMethod === 'transfer' 
                      ? 'واریز به حساب / کارت به کارت' 
                      : invoice.paymentMethod === 'pos' 
                      ? 'کارتخوان' 
                      : 'حساب دفتری / نسیه'}
                  </span>
                </div>

                {displayNotes && (
                  <div className="invoice-notes mt-1 text-slate-800 leading-relaxed whitespace-pre-line">
                    <strong>توضیحات:</strong>
                    <p className="mt-0.5 whitespace-pre-line font-medium leading-relaxed">{displayNotes}</p>
                  </div>
                )}
                {invoice.paymentMethod === 'cheque' && invoice.chequeNumber && (
                  <div className="mt-1 text-[10px] text-slate-800 bg-white border border-slate-200 rounded px-2 py-1">
                    چک صیادی: <strong className="font-mono">{toPersianDigits(invoice.chequeNumber)}</strong>
                    {invoice.chequeDueDate ? ` • سررسید: ${toPersianDigits(invoice.chequeDueDate)}` : ''}
                    {invoice.chequeName ? ` • ${invoice.chequeName}` : ''}
                  </div>
                )}
                {invoice.paymentMethod === 'transfer' && invoice.transferDescription && (
                  <div className="mt-1 text-[10px] text-slate-800 bg-white border border-slate-200 rounded px-2 py-1">
                    واریز: {toPersianDigits(invoice.transferDescription.replace(/فروشگاه/g, '').replace(/\s+/g, ' ').trim())}
                  </div>
                )}
              </div>
              {settings.printLayout?.showTermsBlock !== false && displayFooterNotes && (
                <p className="invoice-footer-terms text-slate-500 leading-relaxed text-[10px] border-t border-slate-200/80 pt-1">
                  {displayFooterNotes}
                </p>
              )}
            </div>

            {/* Signatures directly underneath Payment Method card with maximum separation */}
            {settings.printLayout?.showSignaturesBlock !== false && (
              <div 
                className={`invoice-signatures flex items-end justify-between gap-4 border border-slate-300 rounded-xl bg-slate-50/50 text-slate-600 ${
                  isA5 ? 'px-2.5 py-1.5 text-[10px]' : 'px-3 py-2 text-xs'
                }`}
                style={{ minHeight: `${Math.max(40, settings.printLayout?.signatureBoxHeight || (isA5 ? 48 : 60))}px` }}
              >
                <div className="border-t border-dashed border-slate-400 pt-1 text-right shrink-0">
                  <span className="font-bold text-slate-800 text-[11px] block">مهر و امضای خریدار</span>
                  <span className="text-[9px] text-slate-400 block">کالا صحیح و سالم تحویل گردید</span>
                </div>
                <div className="border-t border-dashed border-slate-400 pt-1 text-left shrink-0">
                  <span className="font-bold text-slate-800 text-[11px] block">مهر و امضای فروشنده</span>
                </div>
              </div>
            )}
          </div>

          {/* Left Column: Calculations Table */}
          <div className={`${isA5 && !isLandscape ? 'sm:col-span-6 print:col-span-6' : 'sm:col-span-5 print:col-span-5'} flex flex-col`}>
            <div className="invoice-totals-box h-full border border-slate-300 rounded-xl overflow-hidden text-xs shadow-2xs flex flex-col justify-between bg-white">
              <div>
                <div className={`invoice-totals-meta flex justify-between border-b border-slate-200 bg-slate-50/70 text-slate-600 ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2 text-[11px]'}`}>
                  <span>تعداد کل اقلام:</span>
                  <span className="font-bold text-slate-900 tabular-nums">{toPersianDigits(invoice.items.length)} ردیف ({toPersianDigits(totalQuantity)} واحد)</span>
                </div>
                {(invoice.totalDiscount > 0 || effectiveTaxAmount > 0) && (
                  <div>
                    {(!isOfficial || invoice.totalDiscount > 0) && (
                      <div className={`invoice-totals-meta flex justify-between border-b border-slate-200 bg-slate-50 ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2 text-xs'}`}>
                        <span className="text-slate-600">جمع کل:</span>
                        <span className="font-bold text-slate-800 tabular-nums">{formatPrice(invoice.subtotal, settings.currency)}</span>
                      </div>
                    )}
                    {invoice.totalDiscount > 0 && (
                      <div className={`invoice-totals-meta flex justify-between border-b border-slate-200 text-rose-700 bg-white ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2 text-xs'}`}>
                        <span>تخفیفات:</span>
                        <span className="tabular-nums">-{formatPrice(invoice.totalDiscount, settings.currency)}</span>
                      </div>
                    )}
                    {isOfficial && effectiveTaxAmount > 0 && (
                      <div className={`invoice-totals-meta flex justify-between border-b border-slate-200 bg-slate-50 ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2 text-xs'}`}>
                        <span className="text-slate-600">جمع قبل از ارزش افزوده:</span>
                        <span className="font-bold text-slate-800 tabular-nums">{formatPrice(taxableAmount, settings.currency)}</span>
                      </div>
                    )}
                    {effectiveTaxAmount > 0 && (
                      <div className={`invoice-totals-meta flex justify-between border-b border-slate-200 bg-white ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2 text-xs'}`}>
                        <span className="text-slate-600">مالیات ارزش افزوده ({toPersianDigits(effectiveTaxRate)}٪):</span>
                        <span className="font-bold text-slate-800 tabular-nums">+{formatPrice(effectiveTaxAmount, settings.currency)}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                {/* خط اول: مبلغ کل فاکتور */}
                <div className={`invoice-totals-meta flex justify-between items-center border-b border-slate-200 bg-slate-50 font-bold text-slate-800 ${isA5 ? 'p-2 text-[10px]' : 'p-2.5 text-xs'}`}>
                  <span className="shrink-0">
                    {isOfficial
                      ? 'مبلغ کل با ارزش افزوده:'
                      : invoice.isProforma
                      ? 'مبلغ کل پیش‌فاکتور:'
                      : 'مبلغ کل فاکتور:'}
                  </span>
                  <span className="font-extrabold text-slate-900 tabular-nums">
                    {formatPrice(effectiveFinalTotal, settings.currency)}
                  </span>
                </div>

                {/* خط بعدی: در صورت وجود پرداختی */}
                {effectivePaidAmount > 0 && (
                  <div className={`invoice-totals-meta flex justify-between items-center border-b border-slate-200 bg-emerald-50/80 text-emerald-900 font-semibold ${isA5 ? 'p-2 text-[10px]' : 'p-2.5 text-xs'}`}>
                    <span className="shrink-0">مبلغ پرداخت‌شده:</span>
                    <span className="font-bold tabular-nums">{formatPrice(effectivePaidAmount, settings.currency)}</span>
                  </div>
                )}

                {/* خط آخر: مبلغ مانده قابل پرداخت */}
                <div className={`invoice-payable-highlight flex justify-between bg-white text-black font-black border-t-2 border-slate-900 items-center ${isA5 ? 'p-2 text-xs' : 'p-2.5 text-sm'}`}>
                  <span className="shrink-0 text-black font-black">مبلغ مانده قابل پرداخت:</span>
                  <span className="text-black font-black tracking-tight tabular-nums">
                    {remainingPayable > 0
                      ? formatPrice(remainingPayable, settings.currency)
                      : `${formatPrice(0, settings.currency)} (تسویه)`}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
