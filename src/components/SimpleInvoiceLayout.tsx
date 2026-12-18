import React, { useMemo } from 'react';
import { Invoice, StoreSettings } from '../types';
import { formatPrice, toPersianDigits, cleanInvoiceNotes } from '../utils/jalali';
import { getPrintLayoutCssVariables } from '../utils/printLayoutHelper';
import { StorageService } from '../utils/storage';
import { resolveInvoiceCreatorInfo } from '../utils/invoiceCreator';

interface SimpleInvoiceLayoutProps {
  invoice: Invoice;
  settings: StoreSettings;
  pageSize?: 'a4' | 'a5';
  orientation?: 'portrait' | 'landscape';
}

export const SimpleInvoiceLayout: React.FC<SimpleInvoiceLayoutProps> = ({ 
  invoice, 
  settings,
  pageSize = 'a4',
  orientation = 'portrait'
}) => {
  const isA5 = pageSize === 'a5';
  const isLandscape = orientation === 'landscape';
  const isA5Landscape = isA5 && isLandscape;
  const isA5Portrait = isA5 && !isLandscape;
  const isA4Portrait = !isA5 && !isLandscape;
  const isA4Landscape = !isA5 && isLandscape;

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

  const creatorInfo = useMemo(() => resolveInvoiceCreatorInfo(invoice), [invoice]);

  const totalQuantity = invoice.items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  const showCodeCol = settings.printLayout?.showItemCodeCol !== false;
  const showUnitCol = settings.printLayout?.showItemUnitCol !== false;
  const showDiscountCol = settings.printLayout?.showItemDiscountCol !== false;

  const officialTaxPercent = Math.min(100, Math.max(0, Number(settings.officialTaxPercent ?? settings.taxPercent ?? 10) || 0));
  const autoApplyOfficialTax = settings.autoApplyOfficialTax !== false;
  const isOfficialDoc = invoice.type === 'official';
  const effectiveTaxRate = (invoice.taxRate && invoice.taxRate > 0)
    ? invoice.taxRate
    : (isOfficialDoc && autoApplyOfficialTax ? officialTaxPercent : 0);
  const taxableAmount = Math.max(0, (invoice.subtotal || 0) - (invoice.totalDiscount || 0));
  const effectiveTaxAmount = (invoice.taxAmount && invoice.taxAmount > 0 && (!isOfficialDoc || invoice.taxRate === effectiveTaxRate))
    ? invoice.taxAmount
    : (effectiveTaxRate > 0 ? Math.round((taxableAmount * effectiveTaxRate) / 100) : 0);
  const effectiveFinalTotal = (effectiveTaxAmount > 0 && (!invoice.taxAmount || invoice.taxAmount === 0))
    ? taxableAmount + effectiveTaxAmount
    : (invoice.finalTotal ?? 0);

  const rawPaidAmount = Math.max(0, Number(invoice.paidAmount) || 0);
  const effectivePaidAmount = invoice.paymentStatus === 'paid' && rawPaidAmount === 0
    ? effectiveFinalTotal
    : rawPaidAmount;
  const remainingBalance = Math.max(0, effectiveFinalTotal - effectivePaidAmount);
  const partyRowGridClass = isA5 ? 'grid-cols-[74px_1fr]' : 'grid-cols-[90px_1fr]';

  // Pure Persian price formatter with commas
  const formatPersianPrice = (val: number) => toPersianDigits(Math.round(val || 0).toLocaleString('en-US'));

  // Adaptive typography and spacing based on sheet size and orientation
  const scaleRatio = isA5 ? (isLandscape ? 0.88 : 0.85) : (isLandscape ? 0.96 : 1.0);
  const layout = settings.printLayout;
  const customRowMinH = layout?.tableRowMinHeight;
  const defaultRowMin = isA5 ? (isLandscape ? 24 : 28) : (isLandscape ? 32 : 36);
  const rowMinH = customRowMinH ? Math.max(18, Math.round(customRowMinH * scaleRatio)) : defaultRowMin;
  const rowPy = layout?.tableRowPaddingY !== undefined ? Math.max(1, Math.round(layout.tableRowPaddingY * scaleRatio)) : (isA5Landscape ? 4 : isA5Portrait ? 6 : 8);
  const cellPx = layout?.tableCellPaddingX !== undefined ? Math.max(2, Math.round(layout.tableCellPaddingX * scaleRatio)) : (isA5Landscape ? 6 : isA5Portrait ? 8 : 10);
  const headerH = Math.max(24, Math.round(rowMinH * 1.08));

  const tableFontSize = isA5Landscape ? 'text-[9px]' : isA5Portrait ? 'text-[10px]' : isA4Landscape ? 'text-[11.5px]' : 'text-xs';
  const defaultSigMinH = isA5Landscape ? 46 : isA5Portrait ? 60 : isA4Landscape ? 72 : 82;
  const signatureMinH = layout?.signatureBoxHeight ? Math.max(40, Math.round(layout.signatureBoxHeight * scaleRatio)) : defaultSigMinH;
  const colWIndex = Math.round((layout?.colWidthIndex || 32) * scaleRatio);
  const colWCode = Math.round((layout?.colWidthCode || 80) * scaleRatio);
  const colWQty = Math.round((layout?.colWidthQty || 64) * scaleRatio);
  const colWUnit = Math.round((layout?.colWidthUnit || 56) * scaleRatio);
  const colWPrice = Math.round((layout?.colWidthPrice || 112) * scaleRatio);
  const colWDiscount = Math.round((layout?.colWidthDiscount || 80) * scaleRatio);
  const colWTotal = Math.round((layout?.colWidthTotal || (isA5 ? 135 : 165)) * scaleRatio);
  const minWTotal = Math.min(colWTotal, isA5 ? 120 : 150);
  const effectiveLayout = useMemo(() => ({
    ...settings.printLayout,
    tableZebraStriping: false,
    tableZebraBg: settings.printLayout?.tableBodyBg || '#ffffff',
  }), [settings.printLayout]);
  const tableBorderStyle = layout?.tableBorderStyle || 'bordered';
  const tableBorderColor = layout?.tableBorderColor || '#334155';
  const tableWrapperClass =
    tableBorderStyle === 'minimal'
      ? 'rounded-md overflow-hidden bg-white'
      : tableBorderStyle === 'striped'
      ? 'border-y rounded-md overflow-hidden bg-white shadow-2xs'
      : 'border rounded-md overflow-hidden bg-white shadow-2xs';

  return (
    <div 
      style={{
        ...getPrintLayoutCssVariables(effectiveLayout, pageSize, orientation),
        backgroundColor: settings.printLayout?.pageBgColor || '#ffffff',
        borderWidth: '0px'
      }}
      className={`simple-invoice-layout print-white-bg bg-white h-full flex-1 flex flex-col justify-between text-slate-900 font-sans leading-snug w-full border-0 ${
        isA5Landscape 
          ? 'space-y-1.5 text-[9.5px]' 
          : isA5Portrait 
          ? 'space-y-2 text-[10.5px]' 
          : isA4Landscape 
          ? 'space-y-3 text-[12px]' 
          : 'space-y-3.5 text-[13px]'
      }`} 
      dir="rtl"
    >
      {/* 1. SECTION: TOP ZONE (Header + Notices + Seller/Buyer Cards) */}
      <div className={`shrink-0 ${isA5Landscape ? 'space-y-1.5' : isA5Portrait ? 'space-y-2' : 'space-y-2.5'}`}>
        
        {/* سربرگ فاکتور (Header) */}
        <div className={`invoice-header border-b-2 border-slate-800 flex flex-row justify-between items-center gap-2 ${
          isA5Landscape ? 'pb-1.5' : isA5Portrait ? 'pb-2' : 'pb-2.5'
        }`}>
          {/* راست: مشخصات فروشگاه */}
          <div className="flex items-center gap-2.5">
            {settings.printLayout?.showStoreLogo !== false && (
              (settings.printLayout?.customLogoUrl || settings.logo) ? (
                <img 
                  src={settings.printLayout?.customLogoUrl || settings.logo} 
                  alt={settings.storeName} 
                  className={`object-contain bg-white rounded-lg border border-slate-200 shrink-0 ${
                    isA5Landscape ? 'h-7 max-h-7 max-w-[80px]' : isA5Portrait ? 'h-8 max-h-8 max-w-[100px]' : 'h-10 max-h-10 max-w-[120px]'
                  }`}
                  style={settings.printLayout?.logoHeight ? { height: `${settings.printLayout.logoHeight}px`, maxHeight: `${settings.printLayout.logoHeight}px` } : undefined}
                />
              ) : (
                <span className={`rounded-lg bg-slate-900 text-white flex items-center justify-center font-black shrink-0 print:border print:border-slate-800 ${
                  isA5Landscape ? 'w-7 h-7 text-xs' : isA5Portrait ? 'w-8 h-8 text-sm' : 'w-9 h-9 text-base'
                }`}>
                  {settings.storeName ? settings.storeName.charAt(0) : 'ف'}
                </span>
              )
            )}
            <div>
              <h1 className={`font-black text-slate-900 leading-tight ${
                isA5Landscape ? 'text-sm' : isA5Portrait ? 'text-base' : isA4Landscape ? 'text-lg' : 'text-xl'
              }`}>
                {settings.storeName || 'فروشگاه سپهر'}
              </h1>
              {settings.tagline && (
                <p className={`text-slate-600 font-medium ${isA5Landscape ? 'text-[9px]' : isA5Portrait ? 'text-[10px]' : 'text-xs'}`}>
                  {settings.tagline}
                </p>
              )}
              {/* نشانی طبق درخواست کاربر از هدر حذف شد */}
              <div className={`flex flex-col gap-0.5 text-slate-600 pt-0.5 ${
                isA5Landscape ? 'text-[8.5px]' : isA5Portrait ? 'text-[9.5px]' : 'text-[11px]'
              }`}>
                {settings.phone && (
                  <span>تلفن: <strong className="text-slate-800 font-bold">{toPersianDigits(settings.phone)}</strong></span>
                )}
                {creatorInfo.hasCreator && creatorInfo.phone && (
                  <span>
                    موبایل: <strong className="font-mono text-slate-800 font-bold" dir="ltr">{toPersianDigits(creatorInfo.phone)}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* چپ: عنوان سند و اطلاعات شماره/تاریخ */}
          <div className={`invoice-meta border border-slate-400 rounded-md bg-slate-50/80 text-right shrink-0 ${
            isA5Landscape ? 'p-1.5 min-w-[170px]' : isA5Portrait ? 'p-2 min-w-[190px]' : 'p-2.5 min-w-[220px]'
          }`}>
            <div className={`text-center font-black text-slate-900 pb-1 mb-1 border-b border-slate-300 ${
              isA5Landscape ? 'text-xs' : isA5Portrait ? 'text-sm' : 'text-base'
            }`}>
              {invoice.isProforma ? 'پیش‌فاکتور فروش کالا' : 'فاکتور فروش کالا'}
            </div>
            <div className={`space-y-0.5 ${isA5Landscape ? 'text-[9px]' : isA5Portrait ? 'text-[10px]' : 'text-xs'}`}>
              <div className="flex justify-between items-center gap-2">
                <span className="text-slate-600 font-medium">تاریخ صدور:</span>
                <span className="font-bold text-slate-900">{toPersianDigits(invoice.date)}</span>
              </div>
              <div className="flex justify-between items-center gap-2 pt-0.5">
                <span className="text-slate-600 font-medium">شماره سند:</span>
                <span className={`font-black text-slate-900 tracking-wider font-['Vazirmatn'] ${isA5Landscape ? 'text-[10px]' : isA5Portrait ? 'text-[11.5px]' : 'text-sm'}`}>
                  {toPersianDigits(invoice.invoiceNumber)}
                </span>
              </div>
              {invoice.dueDate && (
                <div className="flex justify-between items-center gap-2">
                  <span className="text-slate-600 font-medium">تاریخ سررسید:</span>
                  <span className="font-bold text-slate-800">{toPersianDigits(invoice.dueDate)}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* مشخصات خریدار و فروشنده در ۲ ستون تراز و مشخص */}
        <div className={`invoice-parties grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 ${
          isA5Landscape ? 'gap-1.5 text-[9px]' : isA5Portrait ? 'gap-2 text-[10px]' : 'gap-3 text-xs'
        }`}>
          {/* مشخصات فروشنده */}
          <div className="border border-slate-400 rounded-md overflow-hidden bg-white shadow-2xs">
            <div className={`bg-slate-100 font-bold text-slate-900 border-b border-slate-300 ${
              isA5Landscape ? 'px-2 py-0.5 text-[9px]' : isA5Portrait ? 'px-2.5 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
            }`}>
              مشخصات فروشنده
            </div>
            <div className={`space-y-1 text-slate-800 ${
              isA5Landscape ? 'p-1.5' : isA5Portrait ? 'p-2' : 'p-2.5'
            }`}>
              <div className={`grid ${partyRowGridClass} items-start gap-1.5`}>
                <span className="text-slate-600 font-medium">نام / برند:</span>
                <span className="font-bold text-slate-900 truncate">
                  {invoice.type === 'official'
                    ? (invoice.sellerName || settings.sellerName || settings.storeName)
                    : (settings.storeName || invoice.sellerName || 'فروشگاه')}
                </span>
              </div>
              {(invoice.sellerEconomicCode || (invoice.type === 'official' && settings.economicCode)) && (
                <div className={`grid ${partyRowGridClass} items-start gap-1.5`}>
                  <span className="text-slate-600 font-medium">کد اقتصادی:</span>
                  <span className="font-bold font-['Vazirmatn'] font-mono">{toPersianDigits(invoice.sellerEconomicCode || settings.economicCode || '')}</span>
                </div>
              )}
              {(invoice.sellerRegistrationNumber || (invoice.type === 'official' && (settings.registrationNumber || settings.nationalCode))) && (
                <div className={`grid ${partyRowGridClass} items-start gap-1.5`}>
                  <span className="text-slate-600 font-medium">شماره ثبت/ملی:</span>
                  <span className="font-bold font-['Vazirmatn'] font-mono">{toPersianDigits(invoice.sellerRegistrationNumber || settings.registrationNumber || invoice.sellerNationalCode || settings.nationalCode || '')}</span>
                </div>
              )}
              <div className={`grid ${partyRowGridClass} items-start gap-1.5`}>
                <span className="text-slate-600 font-medium">شماره تماس:</span>
                <span className="font-bold font-['Vazirmatn'] font-mono">
                  {toPersianDigits(
                    invoice.type === 'official'
                      ? (invoice.sellerPhone || settings.phone || settings.mobile || '---')
                      : (creatorInfo.phone || invoice.sellerPhone || settings.phone || settings.mobile || '---')
                  )}
                </span>
              </div>
              <div className={`grid ${partyRowGridClass} items-start gap-1.5`}>
                <span className="text-slate-600 font-medium">نشانی:</span>
                <span className="leading-snug">{invoice.sellerAddress || settings.address || '---'}</span>
              </div>
              {(invoice.sellerPostalCode || (invoice.type === 'official' && settings.postalCode)) && (
                <div className={`grid ${partyRowGridClass} items-start gap-1.5`}>
                  <span className="text-slate-600 font-medium">کد پستی:</span>
                  <span className="font-bold font-['Vazirmatn'] font-mono">{toPersianDigits(invoice.sellerPostalCode || settings.postalCode || '')}</span>
                </div>
              )}
            </div>
          </div>

          {/* مشخصات خریدار */}
          <div className="border border-slate-400 rounded-md overflow-hidden bg-white shadow-2xs">
            <div className={`bg-slate-100 font-bold text-slate-900 border-b border-slate-300 ${
              isA5Landscape ? 'px-2 py-0.5 text-[9px]' : isA5Portrait ? 'px-2.5 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
            }`}>
              مشخصات خریدار
            </div>
            <div className={`space-y-1 text-slate-800 ${
              isA5Landscape ? 'p-1.5' : isA5Portrait ? 'p-2' : 'p-2.5'
            }`}>
              <div className={`grid ${partyRowGridClass} items-start gap-1.5`}>
                <span className="text-slate-600 font-medium">نام خریدار:</span>
                <span className="font-bold text-slate-900 truncate">{invoice.customerName || 'مشتری محترم'}</span>
              </div>
              <div className={`grid ${partyRowGridClass} items-start gap-1.5`}>
                <span className="text-slate-600 font-medium">موبایل خریدار:</span>
                <span className="font-bold font-['Vazirmatn'] font-mono">{buyerMobile ? toPersianDigits(buyerMobile) : '---'}</span>
              </div>
              {invoice.customerNationalId && (
                <div className={`grid ${partyRowGridClass} items-start gap-1.5`}>
                  <span className="text-slate-600 font-medium">کد ملی/اقتصادی:</span>
                  <span className="font-bold font-['Vazirmatn'] font-mono">{toPersianDigits(invoice.customerNationalId)}</span>
                </div>
              )}
              <div className={`grid ${partyRowGridClass} items-start gap-1.5`}>
                <span className="text-slate-600 font-medium">نشانی:</span>
                <span className="leading-snug">{invoice.customerAddress || '---'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. SECTION: MIDDLE ZONE (جدول اقلام کالا و خدمات با خوانایی بالا) */}
      <div className="simple-invoice-table-box flex-1 flex flex-col justify-start w-full mb-auto py-1 overflow-x-auto">
        <div
          className={tableWrapperClass}
          style={tableBorderStyle === 'minimal' ? undefined : { borderColor: tableBorderColor }}
        >
          <table className={`no-zebra print-table w-full text-right border-collapse ${tableFontSize}`}>
            <thead>
              <tr className="bg-slate-100 text-slate-900 font-bold border-b border-slate-700 divide-x divide-x-reverse divide-slate-400" style={{ height: `${headerH}px` }}>
                <th className="text-center align-middle" style={{ width: `${colWIndex}px`, minWidth: `${colWIndex}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px`, height: `${headerH}px` }}>ردیف</th>
                {showCodeCol && (
                  <th className="text-center align-middle" style={{ width: `${colWCode}px`, minWidth: `${colWCode}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px`, height: `${headerH}px` }}>کد کالا</th>
                )}
                <th className="text-right align-middle" style={{ paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px`, height: `${headerH}px` }}>شرح کالا یا خدمات</th>
                <th className="text-center align-middle" style={{ width: `${colWQty}px`, minWidth: `${colWQty}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px`, height: `${headerH}px` }}>تعداد</th>
                {showUnitCol && (
                  <th className="text-center align-middle" style={{ width: `${colWUnit}px`, minWidth: `${colWUnit}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px`, height: `${headerH}px` }}>واحد</th>
                )}
                <th className="text-left align-middle" style={{ width: `${colWPrice}px`, minWidth: `${colWPrice}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px`, height: `${headerH}px` }}>قیمت واحد ({settings.currency})</th>
                {showDiscountCol && (
                  <th className="text-left align-middle" style={{ width: `${colWDiscount}px`, minWidth: `${colWDiscount}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px`, height: `${headerH}px` }}>تخفیف</th>
                )}
                <th className="text-left align-middle" style={{ width: `${colWTotal}px`, minWidth: `${minWTotal}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px`, height: `${headerH}px` }}>مبلغ کل ({settings.currency})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300">
              {invoice.items.map((item, idx) => (
                <tr
                  key={item.id || idx}
                  className="divide-x divide-x-reverse divide-slate-300 bg-white"
                  style={{ height: `${rowMinH}px` }}
                >
                  <td className="text-center text-slate-700 font-medium font-['Vazirmatn'] align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    {toPersianDigits(idx + 1)}
                  </td>
                  {showCodeCol && (
                    <td className="text-center text-slate-600 font-mono text-[10px] align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                      {toPersianDigits(item.productCode || '---')}
                    </td>
                  )}
                  <td className="text-right align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    <div className="font-bold text-slate-900">{item.productName}</div>
                    {item.variantName && (
                      <div className="text-[10px] text-slate-600 mt-0.5">
                        تنوع: <span className="font-semibold text-slate-800">{item.variantName}</span>
                      </div>
                    )}
                    {(item.description || item.notes) && (
                      <div className={`text-slate-600 font-normal mt-0.5 leading-snug whitespace-pre-wrap item-description ${isA5 ? 'text-[8px]' : 'text-[9.5px]'}`} data-item-description="true">
                        <span className="text-slate-400 font-medium">توضیح: </span>{item.description || item.notes}
                      </div>
                    )}
                  </td>
                  <td className="text-center font-black text-slate-900 font-['Vazirmatn'] align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    {toPersianDigits(item.quantity)}
                  </td>
                  {showUnitCol && (
                    <td className="text-center text-slate-700 align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                      {item.unit || 'عدد'}
                    </td>
                  )}
                  <td className="text-left font-medium text-slate-800 font-['Vazirmatn'] tabular-nums align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    {formatPersianPrice(item.unitPrice)}
                  </td>
                  {showDiscountCol && (
                    <td className="text-left text-slate-700 font-['Vazirmatn'] tabular-nums align-middle" style={{ height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                      {(item.discount || 0) > 0 ? formatPersianPrice(item.discount || 0) : '۰'}
                    </td>
                  )}
                  <td className="text-left font-black text-slate-900 font-['Vazirmatn'] tabular-nums align-middle" style={{ width: `${colWTotal}px`, minWidth: `${minWTotal}px`, height: `${rowMinH}px`, paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    {formatPersianPrice(item.total)}
                  </td>
                </tr>
              ))}
            </tbody>
            {/* ردیف جمع جدول */}
            <tfoot>
              <tr className="bg-slate-100/95 font-bold border-t-2 border-slate-700 divide-x divide-x-reverse divide-slate-400 text-slate-900" style={{ height: `${rowMinH}px` }}>
                <td colSpan={showCodeCol ? 2 : 1} className="text-center text-slate-700 align-middle" style={{ paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                  جمع اقلام:
                </td>
                <td className="text-right align-middle" style={{ paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                  {toPersianDigits(invoice.items.length)} ردیف کالایی
                </td>
                <td className="text-center font-black font-['Vazirmatn'] align-middle" style={{ paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                  {toPersianDigits(totalQuantity)}
                </td>
                {showUnitCol && (
                  <td className="text-center text-slate-600 align-middle" style={{ paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                    مجموع
                  </td>
                )}
                <td colSpan={showDiscountCol ? 2 : 1} className="text-left text-slate-700 align-middle" style={{ paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                  جمع ناخالص:
                </td>
                <td className="text-left font-black text-slate-900 font-['Vazirmatn'] tabular-nums align-middle" style={{ paddingTop: `${rowPy}px`, paddingBottom: `${rowPy}px`, paddingLeft: `${cellPx}px`, paddingRight: `${cellPx}px` }}>
                  {formatPersianPrice(invoice.subtotal)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* 3. SECTION: BOTTOM ZONE (ستون راست: روش دریافت وجه + امضاها در زیر آن، ستون چپ: محاسبات مالی) */}
      <div className={`shrink-0 ${isA5Landscape ? 'space-y-1.5' : isA5Portrait ? 'space-y-2' : 'space-y-2.5'}`}>
        <div className={`invoice-financials-deck grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 items-stretch ${
          isA5Landscape ? 'gap-1.5' : isA5Portrait ? 'gap-2' : 'gap-3 sm:gap-4'
        }`}>
          {/* ستون راست: اطلاعات و روش پرداخت + کادر امضا در زیر آن */}
          <div className={`${isA5 ? 'sm:col-span-6 print:col-span-6' : 'sm:col-span-7 print:col-span-7'} flex flex-col justify-between gap-2.5`}>
            <div className={`flex-1 border border-slate-400 rounded-md bg-white text-slate-800 shadow-2xs flex flex-col justify-between ${
              isA5Landscape ? 'p-1.5 space-y-1 text-[9px]' : isA5Portrait ? 'p-2 space-y-1.5 text-[10px]' : 'p-2.5 space-y-2 text-xs'
            }`}>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between pb-1 border-b border-slate-300 font-bold">
                  <span className="text-slate-700">روش دریافت وجه:</span>
                  <span className="font-extrabold text-slate-900 border border-slate-400 rounded px-1.5 py-0.5 bg-slate-50">
                    {invoice.paymentMethod === 'cheque'
                      ? 'چک بانکی'
                      : invoice.paymentMethod === 'cash'
                      ? 'نقدی'
                      : invoice.paymentMethod === 'transfer'
                      ? 'واریز بانکی / پایا'
                      : invoice.paymentMethod === 'pos'
                      ? 'کارتخوان (POS)'
                      : 'نسیه / حساب دفتری'}
                  </span>
                </div>

                {/* مشخصات چک در صورت انتخاب چک */}
                {invoice.paymentMethod === 'cheque' && (
                  <div className="border border-slate-300 rounded p-1.5 bg-slate-50/80 space-y-0.5 text-[9.5px]">
                    <div className="font-bold text-slate-900">مشخصات چک دریافتی:</div>
                    {invoice.chequeNumber && (
                      <div>شماره صیادی: <strong>{toPersianDigits(invoice.chequeNumber)}</strong></div>
                    )}
                    {invoice.chequeDueDate && (
                      <div>سررسید: <strong>{toPersianDigits(invoice.chequeDueDate)}</strong></div>
                    )}
                    {invoice.chequeName && (
                      <div>بانک / صاحب حساب: <strong>{invoice.chequeName}</strong></div>
                    )}
                  </div>
                )}

                {/* مشخصات واریز بانکی در صورت وجود */}
                {invoice.paymentMethod === 'transfer' && (
                  <div className="border border-slate-300 rounded p-1.5 bg-slate-50/80 space-y-0.5 text-[9.5px]">
                    <div className="font-bold text-slate-900">مشخصات واریز:</div>
                    <div>{toPersianDigits((invoice.transferDescription || 'واریز به شماره حساب بانکی').replace(/فروشگاه/g, '').replace(/\s+/g, ' ').trim())}</div>
                  </div>
                )}

                {/* توضیحات فاکتور */}
                {cleanInvoiceNotes(invoice.notes) && (
                  <div className="invoice-notes pt-0.5 text-slate-800 leading-relaxed whitespace-pre-line">
                    <span className="font-bold text-slate-900">توضیحات: </span>
                    <span className="text-slate-700 font-medium leading-relaxed whitespace-pre-line">{cleanInvoiceNotes(invoice.notes)}</span>
                  </div>
                )}
              </div>

              {/* متن پایانی و تشکر */}
              {settings.printLayout?.showTermsBlock !== false && (
                <div className="invoice-footer-terms text-slate-500 pt-1 border-t border-slate-200 text-[8.5px] sm:text-[9.5px]">
                  {cleanInvoiceNotes(settings.printLayout?.customFooterNotes || settings.invoiceFooterText) || 'از اعتماد و همکاری شما صمیمانه سپاسگزاریم.'}
                </div>
              )}
            </div>

            {/* محل مهر و امضای خریدار و فروشنده دقیقاً زیر کادر روش دریافت وجه با حداکثر فاصله */}
            {settings.printLayout?.showSignaturesBlock !== false && (
              <div
                className={`invoice-signatures border border-slate-400 rounded-md bg-slate-50/60 flex items-end justify-between gap-4 ${
                  isA5Landscape ? 'px-2 py-1.5 text-[9px]' : isA5Portrait ? 'px-2.5 py-2 text-[10px]' : 'px-3 py-2 text-xs'
                }`}
                style={{ minHeight: `${signatureMinH}px` }}
              >
                <div className="border-t border-dashed border-slate-400 pt-1 text-right shrink-0">
                  <div className="font-black text-slate-900">مهر و امضای خریدار</div>
                  <div className="text-[8.5px] text-slate-400">کالا صحیح و سالم تحویل گردید</div>
                </div>

                <div className="border-t border-dashed border-slate-400 pt-1 text-left shrink-0">
                  <div className="font-black text-slate-900">مهر و امضای فروشنده</div>
                </div>
              </div>
            )}
          </div>

          {/* ستون چپ: جدول محاسبات نهایی (Clean Totals Table) */}
          <div className={`${isA5 ? 'sm:col-span-6 print:col-span-6' : 'sm:col-span-5 print:col-span-5'} flex flex-col`}>
            <div className="invoice-totals-box h-full border border-slate-700 rounded-md overflow-hidden bg-white shadow-2xs flex flex-col justify-between">
              <div>
                {((invoice.totalDiscount || 0) > 0 || effectiveTaxAmount > 0) && (
                  <>
                    <div className={`invoice-totals-meta flex justify-between border-b border-slate-300 bg-slate-50 ${
                      isA5Landscape ? 'p-1 text-[9px]' : isA5Portrait ? 'p-1.5 text-[10px]' : 'p-2 text-xs'
                    }`}>
                      <span className="text-slate-700 font-medium">مجموع اقلام (ناخالص):</span>
                      <span className="font-bold text-slate-900 font-['Vazirmatn'] tabular-nums">
                        {formatPrice(invoice.subtotal, settings.currency)}
                      </span>
                    </div>

                    {(invoice.totalDiscount || 0) > 0 && (
                      <div className={`invoice-totals-meta flex justify-between border-b border-slate-300 bg-white ${
                        isA5Landscape ? 'p-1 text-[9px]' : isA5Portrait ? 'p-1.5 text-[10px]' : 'p-2 text-xs'
                      }`}>
                        <span className="text-slate-700 font-medium">مجموع تخفیفات:</span>
                        <span className="font-bold text-slate-800 font-['Vazirmatn'] tabular-nums">
                          -{formatPrice(invoice.totalDiscount, settings.currency)}
                        </span>
                      </div>
                    )}

                    {effectiveTaxAmount > 0 && (
                      <div className={`invoice-totals-meta flex justify-between border-b border-slate-300 bg-slate-50 ${
                        isA5Landscape ? 'p-1 text-[9px]' : isA5Portrait ? 'p-1.5 text-[10px]' : 'p-2 text-xs'
                      }`}>
                        <span className="text-slate-700 font-medium">
                          مالیات ارزش افزوده ({toPersianDigits(effectiveTaxRate)}٪):
                        </span>
                        <span className="font-bold text-slate-900 font-['Vazirmatn'] tabular-nums">
                          +{formatPrice(effectiveTaxAmount, settings.currency)}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div>
                {/* خط اول: مبلغ کل فاکتور */}
                <div className={`invoice-totals-meta flex justify-between items-center border-b border-slate-300 bg-slate-50 font-bold text-slate-900 ${
                  isA5Landscape ? 'p-1.5 text-[9.5px]' : isA5Portrait ? 'p-1.5 text-[10.5px]' : 'p-2 text-xs'
                }`}>
                  <span>{invoice.isProforma ? 'مبلغ کل پیش‌فاکتور:' : 'مبلغ کل فاکتور:'}</span>
                  <span className="font-extrabold text-slate-900 font-['Vazirmatn'] tabular-nums">
                    {formatPrice(effectiveFinalTotal, settings.currency)}
                  </span>
                </div>

                {/* خط بعدی: در صورت وجود پرداختی */}
                {effectivePaidAmount > 0 && (
                  <div className={`invoice-totals-meta flex justify-between items-center border-b border-slate-300 bg-emerald-50/80 text-emerald-900 font-semibold ${
                    isA5Landscape ? 'p-1.5 text-[9.5px]' : isA5Portrait ? 'p-1.5 text-[10.5px]' : 'p-2 text-xs'
                  }`}>
                    <span>مبلغ پرداخت‌شده:</span>
                    <span className="font-bold font-['Vazirmatn'] tabular-nums">
                      {formatPrice(effectivePaidAmount, settings.currency)}
                    </span>
                  </div>
                )}

                {/* خط آخر: مبلغ مانده قابل پرداخت */}
                <div className={`invoice-payable-highlight flex justify-between items-center bg-white text-black font-black border-t-2 border-slate-900 ${
                  isA5Landscape ? 'p-1.5' : isA5Portrait ? 'p-2' : 'p-2.5'
                }`}>
                  <span className={`text-black font-black ${isA5Landscape ? 'text-[10px]' : isA5Portrait ? 'text-xs' : 'text-sm'}`}>
                    مبلغ مانده قابل پرداخت:
                  </span>
                  <span className={`font-black text-black font-['Vazirmatn'] tabular-nums tracking-wide ${
                    isA5Landscape ? 'text-xs' : isA5Portrait ? 'text-sm' : 'text-base sm:text-lg'
                  }`}>
                    {remainingBalance > 0
                      ? formatPrice(remainingBalance, settings.currency)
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

