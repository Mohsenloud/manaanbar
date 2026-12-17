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

  const officialTaxPercent = settings.officialTaxPercent ?? settings.taxPercent ?? 10;
  const isOfficial = invoice.type === 'official';
  const effectiveTaxRate = (invoice.taxRate && invoice.taxRate > 0)
    ? invoice.taxRate
    : (isOfficial ? officialTaxPercent : 0);

  const taxableAmount = Math.max(0, (invoice.subtotal || 0) - (invoice.totalDiscount || 0));
  const effectiveTaxAmount = (invoice.taxAmount && invoice.taxAmount > 0 && (!isOfficial || invoice.taxRate === effectiveTaxRate))
    ? invoice.taxAmount
    : (effectiveTaxRate > 0 ? Math.round((taxableAmount * effectiveTaxRate) / 100) : 0);
  const effectiveFinalTotal = isOfficial
    ? (invoice.finalTotal > 0
        ? (invoice.taxAmount > 0
            ? invoice.finalTotal
            : Math.round(taxableAmount + (taxableAmount * effectiveTaxRate) / 100))
        : 0)
    : ((effectiveTaxAmount > 0 && (!invoice.taxAmount || invoice.taxAmount === 0))
        ? taxableAmount + effectiveTaxAmount
        : invoice.finalTotal);
  const rawPaidAmount = Math.max(0, Number(invoice.paidAmount) || 0);
  const effectivePaidAmount = invoice.paymentStatus === 'paid' && rawPaidAmount === 0
    ? effectiveFinalTotal
    : rawPaidAmount;
  const remainingPayable = Math.max(0, effectiveFinalTotal - effectivePaidAmount);

  const displayNotes = useMemo(() => cleanInvoiceNotes(invoice.notes), [invoice.notes]);
  const displayFooterNotes = useMemo(() => {
    const raw = settings.printLayout?.customFooterNotes || settings.invoiceFooterText || 'از حسن انتخاب و همکاری صمیمانه شما سپاسگزاریم.';
    return cleanInvoiceNotes(raw) || 'از حسن انتخاب و همکاری صمیمانه شما سپاسگزاریم.';
  }, [settings.printLayout?.customFooterNotes, settings.invoiceFooterText]);

  const creatorInfo = useMemo(() => resolveInvoiceCreatorInfo(invoice), [invoice]);

  return (
    <div
      style={getPrintLayoutCssVariables(settings.printLayout, pageSize, orientation)}
      className={`standard-invoice-layout print-white-bg bg-white h-full flex-1 flex flex-col justify-between w-full text-slate-900 font-sans ${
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
              <div className="w-1/3 invisible sm:block"></div>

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
                <div className={`flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-slate-700 font-bold ${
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
                {/* Seller Phone */}
                <div className={`flex flex-wrap items-center gap-x-3 text-slate-600 pt-0.5 ${
                  isA5 ? 'text-[9px]' : 'text-[11px]'
                }`}>
                  {(settings.phone || settings.mobile) && (
                    <span>
                      تلفن: <strong className="text-slate-800 font-semibold">{toPersianDigits(settings.phone || settings.mobile)}</strong>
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
                  {creatorInfo.hasCreator && creatorInfo.phone && (
                    <div className="flex items-center gap-1.5 text-slate-600">
                      <span>تلفن:</span>
                      <strong className="font-mono text-slate-800" dir="ltr">{toPersianDigits(creatorInfo.phone)}</strong>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Customer & Transaction info bar */}
        {invoice.type === 'official' ? (
          <div className={`space-y-1.5 ${isA5 ? 'text-[8.5px]' : 'text-xs'}`}>
            {/* جدول مشخصات فروشنده رسمی */}
            <div className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-2xs">
              <div className={`bg-slate-100 font-black text-slate-900 border-b border-slate-200 flex items-center justify-between ${
                isA5 ? 'px-2 py-0.5 text-[9px]' : 'px-3 py-1 text-xs'
              }`}>
                <div className="flex items-center gap-1.5">
                  <Building2 className={`text-emerald-700 ${isA5 ? 'w-3 h-3' : 'w-3.5 h-3.5'}`} />
                  <span>مشخصات فروشنده</span>
                </div>
              </div>
              <div className={`grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-slate-700 ${
                isA5 ? 'p-1.5 leading-snug' : 'p-2.5 leading-normal'
              }`}>
                <div>
                  <span className="text-slate-500 font-medium">نام شخص حقیقی / حقوقی: </span>
                  <strong className="text-slate-900 font-bold">{invoice.sellerName || settings.sellerName || settings.storeName || '---'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 font-medium">شماره اقتصادی: </span>
                  <strong className="font-mono text-slate-900 font-bold">{toPersianDigits(invoice.sellerEconomicCode || settings.economicCode || '---')}</strong>
                </div>
                <div>
                  <span className="text-slate-500 font-medium">شماره ثبت / مجوز: </span>
                  <strong className="font-mono text-slate-900 font-bold">
                    {toPersianDigits(invoice.sellerRegistrationNumber || settings.registrationNumber || invoice.sellerNationalCode || settings.nationalCode || '---')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 font-medium">شماره تلفن: </span>
                  <strong className="font-mono text-slate-900 font-bold">{toPersianDigits(invoice.sellerPhone || settings.phone || settings.mobile || '---')}</strong>
                </div>
                <div className="col-span-2 sm:col-span-4 pt-0.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-slate-500 font-medium">نشانی: </span>
                    <span className="text-slate-800 font-medium">{invoice.sellerAddress || settings.address || '---'}</span>
                  </div>
                  {(invoice.sellerPostalCode || settings.postalCode) && (
                    <div>
                      <span className="text-slate-500 font-medium">کد پستی: </span>
                      <strong className="font-mono text-slate-900 font-bold">{toPersianDigits(invoice.sellerPostalCode || settings.postalCode || '')}</strong>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* جدول مشخصات خریدار */}
            <div className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-2xs">
              <div className={`bg-slate-100 font-black text-slate-900 border-b border-slate-200 flex items-center justify-between ${
                isA5 ? 'px-2 py-0.5 text-[9px]' : 'px-3 py-1 text-xs'
              }`}>
                <span>مشخصات خریدار</span>
              </div>
              <div className={`grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-slate-700 ${
                isA5 ? 'p-1.5 leading-snug' : 'p-2.5 leading-normal'
              }`}>
                <div>
                  <span className="text-slate-500 font-medium">نام شخص حقیقی / حقوقی: </span>
                  <strong className="text-slate-900 font-bold">{invoice.customerName || 'مشتری محترم'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 font-medium">شماره اقتصادی / کد ملی: </span>
                  <strong className="font-mono text-slate-900 font-bold">{toPersianDigits(invoice.customerNationalId || '---')}</strong>
                </div>
                <div>
                  <span className="text-slate-500 font-medium">شماره تماس: </span>
                  <strong className="font-mono text-slate-900 font-bold">{buyerMobile ? toPersianDigits(buyerMobile) : '---'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 font-medium">روش پرداخت: </span>
                  <strong className="text-slate-900 font-bold">
                    {invoice.paymentMethod === 'cash' ? 'نقدی' : invoice.paymentMethod === 'pos' ? 'کارتخوان' : invoice.paymentMethod === 'cheque' ? 'چک' : invoice.paymentMethod === 'credit' ? 'نسیه' : 'انتقال بانکی'}
                  </strong>
                </div>
                {invoice.customerAddress && (
                  <div className="col-span-2 sm:col-span-4 pt-0.5 border-t border-slate-100">
                    <span className="text-slate-500 font-medium">نشانی خریدار: </span>
                    <span className="text-slate-800">{invoice.customerAddress}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className={`bg-slate-50 border border-slate-300 rounded-lg flex flex-wrap justify-between items-center gap-2 text-slate-700 ${
            isA5 ? 'p-1.5 text-[9.5px]' : 'p-2.5 text-xs'
          }`}>
            <div>
              <strong>خریدار:</strong> <span className="font-bold text-slate-900">{invoice.customerName || 'مشتری محترم'}</span>
            </div>
            <div>
              <strong>موبایل خریدار:</strong> <span className="font-mono text-slate-900">{buyerMobile ? toPersianDigits(buyerMobile) : '---'}</span>
            </div>
            {invoice.customerNationalId && (
              <div>
                <strong>شناسه/کد ملی:</strong> <span className="font-mono text-slate-900">{toPersianDigits(invoice.customerNationalId)}</span>
              </div>
            )}
            {invoice.customerAddress && (
              <div className="truncate max-w-[280px]">
                <strong>نشانی:</strong> {invoice.customerAddress}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ZONE 2: MIDDLE (Items Table) */}
      <div className="invoice-table-box overflow-x-auto flex-1 flex flex-col justify-start mb-auto py-1">
        <table className="w-full text-right border-collapse text-xs border border-slate-300">
          <thead>
            <tr className="bg-slate-100 text-slate-900 border-b border-slate-300 font-bold" style={{ height: `${headerH}px` }}>
              <th className="border-l border-slate-300 text-center align-middle" style={{ width: settings.printLayout?.colWidthIndex ? `${settings.printLayout.colWidthIndex}px` : '38px', minWidth: settings.printLayout?.colWidthIndex ? `${settings.printLayout.colWidthIndex}px` : '38px', height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>ردیف</th>
              {settings.printLayout?.showItemCodeCol !== false && (
                <th className="border-l border-slate-300 align-middle" style={{ width: settings.printLayout?.colWidthCode ? `${settings.printLayout.colWidthCode}px` : '75px', minWidth: settings.printLayout?.colWidthCode ? `${settings.printLayout.colWidthCode}px` : '75px', height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>کد کالا</th>
              )}
              <th className="border-l border-slate-300 align-middle" style={{ height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>شرح کالا یا خدمات</th>
              <th className="border-l border-slate-300 text-center align-middle" style={{ width: settings.printLayout?.colWidthQty ? `${settings.printLayout.colWidthQty}px` : '60px', minWidth: settings.printLayout?.colWidthQty ? `${settings.printLayout.colWidthQty}px` : '60px', height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>تعداد</th>
              {settings.printLayout?.showItemUnitCol !== false && (
                <th className="border-l border-slate-300 text-center align-middle" style={{ width: settings.printLayout?.colWidthUnit ? `${settings.printLayout.colWidthUnit}px` : '55px', minWidth: settings.printLayout?.colWidthUnit ? `${settings.printLayout.colWidthUnit}px` : '55px', height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>واحد</th>
              )}
              <th className="border-l border-slate-300 text-left align-middle" style={{ width: settings.printLayout?.colWidthPrice ? `${settings.printLayout.colWidthPrice}px` : '95px', minWidth: settings.printLayout?.colWidthPrice ? `${settings.printLayout.colWidthPrice}px` : '95px', height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>قیمت واحد ({settings.currency})</th>
              {settings.printLayout?.showItemDiscountCol !== false && (
                <th className="border-l border-slate-300 text-left align-middle" style={{ width: settings.printLayout?.colWidthDiscount ? `${settings.printLayout.colWidthDiscount}px` : '75px', minWidth: settings.printLayout?.colWidthDiscount ? `${settings.printLayout.colWidthDiscount}px` : '75px', height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>تخفیف</th>
              )}
              {isOfficial && (
                <th className="border-l border-slate-300 text-center align-middle" style={{ width: '65px', minWidth: '55px', height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                  ٪ ارزش افزوده
                </th>
              )}
              <th className="text-left align-middle" style={{ width: settings.printLayout?.colWidthTotal ? `${settings.printLayout.colWidthTotal}px` : (isA5 ? '135px' : '165px'), minWidth: isA5 ? '120px' : '150px', height: `${headerH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                {isOfficial ? `مبلغ کل با ارزش افزوده (${settings.currency})` : `مبلغ کل (${settings.currency})`}
              </th>
            </tr>
          </thead>
          <tbody>
            {invoice.items.map((item, idx) => {
              const itemNet = Math.max(0, item.total);
              const itemTotalWithTax = isOfficial
                ? Math.round(itemNet + (itemNet * effectiveTaxRate) / 100)
                : item.total;

              return (
                <tr
                  key={item.id || idx}
                  className={`border-b border-slate-200 ${
                    idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'
                  }`}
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
                  <td className="border-l border-slate-200 text-left font-['Vazirmatn'] align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    {formatPrice(item.unitPrice, '', true)}
                  </td>
                  {settings.printLayout?.showItemDiscountCol !== false && (
                    <td className="border-l border-slate-200 text-left text-slate-600 font-['Vazirmatn'] align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                      {item.discount > 0 ? formatPrice(item.discount, '', true) : '۰'}
                    </td>
                  )}
                  {isOfficial && (
                    <td className="border-l border-slate-200 text-center font-['Vazirmatn'] font-bold text-slate-700 align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                      {toPersianDigits(effectiveTaxRate)}٪
                    </td>
                  )}
                  <td className="text-left font-bold text-slate-900 font-['Vazirmatn'] align-middle" style={{ width: settings.printLayout?.colWidthTotal ? `${settings.printLayout.colWidthTotal}px` : (isA5 ? '135px' : '165px'), minWidth: isA5 ? '120px' : '150px', height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    {formatPrice(itemTotalWithTax, '', true)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ZONE 3: BOTTOM (Totals, Payments, Notes & Signatures - Highly Optimized) */}
      <div className={`shrink-0 ${isA5Landscape ? 'space-y-1.5' : isA5 ? 'space-y-2' : 'space-y-2.5'}`}>
        {isLandscape ? (
          /* Landscape Multi-Column Footer: Space-saving 3-zone layout with WIDE totals */
          <div className="grid grid-cols-12 gap-3 items-end border-t border-slate-200 pt-2">
            {/* Notes & Payment description (col-span-4) */}
            <div className={`col-span-4 border border-slate-200 rounded-xl bg-slate-50/80 text-slate-700 space-y-1 ${
              isA5 ? 'p-1.5 text-[9px]' : 'p-2 text-[11px]'
            }`}>
              <div className="flex items-center justify-between font-bold text-slate-800 pb-0.5 border-b border-slate-200">
                <span>روش دریافت وجه:</span>
                <span className="text-sky-900 bg-sky-100/90 px-1.5 py-0.5 rounded text-[9.5px]">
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
                <div className="text-slate-800 leading-relaxed whitespace-pre-line">
                  <strong>توضیحات:</strong>
                  <p className="mt-0.5 whitespace-pre-line font-medium leading-relaxed">{displayNotes}</p>
                </div>
              )}
              {settings.printLayout?.showTermsBlock !== false && displayFooterNotes && (
                <p className="text-slate-500 leading-relaxed text-[9.5px]">
                  {displayFooterNotes}
                </p>
              )}
            </div>

            {/* Signatures in Landscape (col-span-3) */}
            <div className="col-span-3 text-center text-slate-600">
              {settings.printLayout?.showSignaturesBlock !== false && (
                <div 
                  className="grid grid-cols-2 gap-2 items-end pb-1 border border-slate-200 rounded-xl p-2 bg-slate-50/50"
                  style={{ minHeight: `${Math.max(35, Math.round((settings.printLayout?.signatureBoxHeight || 60) * 0.85))}px` }}
                >
                  <div className="border-t border-dashed border-slate-300 pt-1 text-[10px]">
                    <span className="font-bold text-slate-800 block">امضای خریدار</span>
                  </div>
                  <div className="border-t border-dashed border-slate-300 pt-1 text-[10px]">
                    <span className="font-bold text-slate-800 block">امضای فروشنده</span>
                  </div>
                </div>
              )}
            </div>

            {/* Calculations Table in Landscape with Wide Totals (col-span-5) */}
            <div className="col-span-5 border border-slate-300 rounded-xl overflow-hidden text-xs shadow-2xs">
              {!isOfficial && (invoice.totalDiscount > 0 || effectiveTaxAmount > 0) && (
                <>
                  <div className={`flex justify-between border-b border-slate-200 bg-slate-50 ${isA5 ? 'p-1 text-[9px]' : 'p-1.5 text-[11px]'}`}>
                    <span className="text-slate-600">جمع کل:</span>
                    <span className="font-bold text-slate-800 tabular-nums">{formatPrice(invoice.subtotal, settings.currency)}</span>
                  </div>
                  {invoice.totalDiscount > 0 && (
                    <div className={`flex justify-between border-b border-slate-200 text-rose-700 bg-white ${isA5 ? 'p-1 text-[9px]' : 'p-1.5 text-[11px]'}`}>
                      <span>مجموع تخفیف:</span>
                      <span className="tabular-nums">-{formatPrice(invoice.totalDiscount, settings.currency)}</span>
                    </div>
                  )}
                  {effectiveTaxAmount > 0 && (
                    <div className={`flex justify-between border-b border-slate-200 bg-slate-50 ${isA5 ? 'p-1 text-[9px]' : 'p-1.5 text-[11px]'}`}>
                      <span className="text-slate-600">مالیات ({toPersianDigits(effectiveTaxRate)}٪):</span>
                      <span className="font-bold text-slate-800 tabular-nums">+{formatPrice(effectiveTaxAmount, settings.currency)}</span>
                    </div>
                  )}
                </>
              )}

              {/* خط اول: مبلغ کل فاکتور */}
              <div className={`flex justify-between items-center border-b border-slate-200 bg-slate-50 font-bold text-slate-800 ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2 text-[11px]'}`}>
                <span>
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
                <div className={`flex justify-between items-center border-b border-slate-200 bg-emerald-50/80 text-emerald-900 font-semibold ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2 text-[11px]'}`}>
                  <span>مبلغ پرداخت‌شده:</span>
                  <span className="font-bold tabular-nums">{formatPrice(effectivePaidAmount, settings.currency)}</span>
                </div>
              )}

              {/* خط آخر: مبلغ مانده قابل پرداخت */}
              <div className={`flex justify-between bg-slate-900 text-white font-bold items-center ${isA5 ? 'p-1.5 text-[11px]' : 'p-2 text-xs sm:text-sm'}`}>
                <span>مبلغ مانده قابل پرداخت:</span>
                <span className="text-emerald-400 font-black tracking-wide tabular-nums">
                  {remainingPayable > 0
                    ? formatPrice(remainingPayable, settings.currency)
                    : `${formatPrice(0, settings.currency)} (تسویه)`}
                </span>
              </div>
            </div>
          </div>
        ) : (
          /* Portrait Optimized Footer with Wide Totals (sm:col-span-6) */
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-stretch">
              {/* Notes & Payment description (sm:col-span-6) */}
              <div className={`sm:col-span-6 border border-slate-200 rounded-xl bg-slate-50/80 text-slate-700 space-y-1.5 flex flex-col justify-between ${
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
                    <div className="mt-1 text-slate-800 leading-relaxed whitespace-pre-line">
                      <strong>توضیحات:</strong>
                      <p className="mt-0.5 whitespace-pre-line font-medium leading-relaxed">{displayNotes}</p>
                    </div>
                  )}
                </div>
                {settings.printLayout?.showTermsBlock !== false && displayFooterNotes && (
                  <p className="text-slate-500 leading-relaxed text-[10px] border-t border-slate-200/80 pt-1">
                    {displayFooterNotes}
                  </p>
                )}
              </div>

              {/* Calculations Table with Wide, Prominent Total Box (sm:col-span-6) */}
              <div className="sm:col-span-6 border border-slate-300 rounded-xl overflow-hidden text-xs shadow-2xs flex flex-col justify-center">
                {!isOfficial && (invoice.totalDiscount > 0 || effectiveTaxAmount > 0) && (
                  <div>
                    <div className={`flex justify-between border-b border-slate-200 bg-slate-50 ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2 text-xs'}`}>
                      <span className="text-slate-600">جمع کل:</span>
                      <span className="font-bold text-slate-800 tabular-nums">{formatPrice(invoice.subtotal, settings.currency)}</span>
                    </div>
                    {invoice.totalDiscount > 0 && (
                      <div className={`flex justify-between border-b border-slate-200 text-rose-700 bg-white ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2 text-xs'}`}>
                        <span>تخفیفات:</span>
                        <span className="tabular-nums">-{formatPrice(invoice.totalDiscount, settings.currency)}</span>
                      </div>
                    )}
                    {effectiveTaxAmount > 0 && (
                      <div className={`flex justify-between border-b border-slate-200 bg-slate-50 ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2 text-xs'}`}>
                        <span className="text-slate-600">مالیات ({toPersianDigits(effectiveTaxRate)}٪):</span>
                        <span className="font-bold text-slate-800 tabular-nums">+{formatPrice(effectiveTaxAmount, settings.currency)}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* خط اول: مبلغ کل فاکتور */}
                <div className={`flex justify-between items-center border-b border-slate-200 bg-slate-50 font-bold text-slate-800 ${isA5 ? 'p-2 text-[10px]' : 'p-2.5 text-xs'}`}>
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
                  <div className={`flex justify-between items-center border-b border-slate-200 bg-emerald-50/80 text-emerald-900 font-semibold ${isA5 ? 'p-2 text-[10px]' : 'p-2.5 text-xs'}`}>
                    <span className="shrink-0">مبلغ پرداخت‌شده:</span>
                    <span className="font-bold tabular-nums">{formatPrice(effectivePaidAmount, settings.currency)}</span>
                  </div>
                )}

                {/* خط آخر: مبلغ مانده قابل پرداخت */}
                <div className={`flex justify-between bg-slate-900 text-white font-bold items-center ${isA5 ? 'p-2 text-xs' : 'p-2.5 text-sm'}`}>
                  <span className="shrink-0">مبلغ مانده قابل پرداخت:</span>
                  <span className="text-emerald-400 font-black tracking-tight tabular-nums">
                    {remainingPayable > 0
                      ? formatPrice(remainingPayable, settings.currency)
                      : `${formatPrice(0, settings.currency)} (تسویه)`}
                  </span>
                </div>
              </div>
            </div>

            {/* Signatures */}
            {settings.printLayout?.showSignaturesBlock !== false && (
              <div 
                className={`invoice-signatures grid grid-cols-2 text-center text-slate-600 border-t border-slate-200 items-end ${
                  isA5 ? 'pt-1.5' : 'pt-2'
                }`}
                style={{ minHeight: `${settings.printLayout?.signatureBoxHeight || 55}px` }}
              >
                <div className="border-t border-dashed border-slate-300 pt-1 mx-4">
                  <span className="font-bold text-slate-800 text-[11px] block">مهر و امضای خریدار</span>
                  <span className="text-[9.5px] text-slate-400">کالا صحیح و سالم تحویل گردید</span>
                </div>
                <div className="border-t border-dashed border-slate-300 pt-1 mx-4">
                  <span className="font-bold text-slate-800 text-[11px] block">مهر و امضای فروشنده</span>
                  {creatorInfo.hasCreator && creatorInfo.phone && (
                    <span className="text-[9px] text-slate-500 font-mono block" dir="ltr">
                      {toPersianDigits(creatorInfo.phone)}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
