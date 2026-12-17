import React from 'react';
import { InboundReceipt, StoreSettings, AppUser } from '../types';
import { toPersianDigits, getCurrentJalaliDate, getCurrentJalaliTime } from '../utils/jalali';
import {
  AlertTriangle,
  FileSpreadsheet,
  Warehouse,
} from 'lucide-react';

interface InboundReceiptPrintLayoutProps {
  id?: string;
  receipt: InboundReceipt;
  settings: StoreSettings;
  currentUser?: AppUser;
  pageSize?: 'a4' | 'a5';
  orientation?: 'portrait' | 'landscape';
  className?: string;
}

export const InboundReceiptPrintLayout: React.FC<InboundReceiptPrintLayoutProps> = ({
  id = 'printable-inbound-receipt',
  receipt,
  settings,
  currentUser,
  pageSize = 'a4',
  orientation = 'portrait',
  className = '',
}) => {
  const hasDiscrepancy = receipt.items.some((i) => i.discrepancy !== 0);

  return (
    <div
      id={id}
      className={`w-full print-white-bg bg-white p-6 sm:p-8 rounded-2xl shadow-xl border border-slate-300 text-slate-800 text-xs sm:text-sm print:m-0 print:p-0 print:border-none print:shadow-none print:w-full print:rounded-none transition-all ${
        pageSize === 'a5'
          ? orientation === 'landscape'
            ? 'max-w-[210mm] min-h-[148mm]'
            : 'max-w-[148mm] min-h-[210mm]'
          : orientation === 'landscape'
          ? 'max-w-[297mm] min-h-[210mm]'
          : 'max-w-[210mm] min-h-[297mm]'
      } ${className}`}
    >
      {/* Header Tier */}
      <div className="border-b-2 border-slate-900 pb-4 mb-4">
        <div className="flex items-center justify-between gap-4">
          {/* Store Info & Logo */}
          <div className="flex items-center gap-3">
            {settings.logo ? (
              <img
                src={settings.logo}
                alt="لوگو"
                className="w-14 h-14 object-contain rounded-xl border border-slate-200 bg-white p-1 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-emerald-700 text-white flex items-center justify-center font-bold text-xl print:border print:border-slate-800 shadow-xs shrink-0">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
            )}
            <div>
              <h1 className="text-base sm:text-lg font-black text-slate-900">
                {settings.storeName || 'سامانه انبارداری و بازرگانی'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {settings.tagline || 'رسید رسمی تحویل و ورود کالا به انبار (Good Receipt Note)'}
              </p>
              {settings.phone && (
                <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
                  تلفن: {toPersianDigits(settings.phone)}
                </p>
              )}
            </div>
          </div>

          {/* Document Title Badge */}
          <div className="text-center shrink-0">
            <div className="inline-block px-4 py-1.5 rounded-xl bg-emerald-50 border-2 border-emerald-500 font-black text-emerald-950 text-sm sm:text-base mb-1 shadow-2xs">
              حواله ورود کالا به انبار
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              (رسید انبار / Goods Receipt Note)
            </div>
          </div>

          {/* Document Numbers & Dates */}
          <div className="text-left text-xs space-y-1 font-medium text-slate-600 shrink-0">
            <div className="bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200">
              شماره حواله ورود:{' '}
              <strong className="text-emerald-800 font-mono text-sm">
                {toPersianDigits(receipt.receiptNumber)}
              </strong>
            </div>
            {receipt.purchaseInvoiceNumber && (
              <div>
                شماره فاکتور خرید:{' '}
                <strong className="text-slate-900 font-mono">
                  {toPersianDigits(receipt.purchaseInvoiceNumber)}
                </strong>
              </div>
            )}
            <div>
              تاریخ صدور:{' '}
              <span className="text-slate-900 font-mono font-bold">
                {toPersianDigits(receipt.date)}
              </span>
            </div>
            {receipt.verifiedDate && (
              <div>
                تاریخ تایید انبار:{' '}
                <span className="text-emerald-800 font-mono font-bold">
                  {toPersianDigits(receipt.verifiedDate)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Supplier & Warehouse Metadata Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-slate-50 rounded-2xl border border-slate-200 mb-4 text-xs">
        <div>
          <span className="text-slate-500 block text-[11px]">تامین‌کننده / فروشنده:</span>
          <div className="font-black text-slate-900 mt-0.5 text-xs sm:text-sm">
            {receipt.supplierName}
          </div>
        </div>

        <div>
          <span className="text-slate-500 block text-[11px]">انبار مقصد:</span>
          <div className="font-bold text-slate-800 mt-0.5 flex items-center gap-1">
            <Warehouse className="w-3.5 h-3.5 text-slate-400" />
            <span>{settings.originWarehouseName || 'انبار مرکزی'}</span>
            {settings.originWarehouseCode && (
              <span className="text-[10px] text-slate-400 font-mono">
                ({toPersianDigits(settings.originWarehouseCode)})
              </span>
            )}
          </div>
        </div>

        <div>
          <span className="text-slate-500 block text-[11px]">وضعیت رسیدگی انبار:</span>
          <div className="mt-0.5 font-bold">
            {receipt.status === 'confirmed' ? (
              <span className="text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-md inline-block text-[11px]">
                ✓ تایید کامل و ورود به انبار
              </span>
            ) : receipt.status === 'has_discrepancy' ? (
              <span className="text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded-md inline-block text-[11px]">
                ⚠ تایید با مغایرت (کسری/مازاد)
              </span>
            ) : receipt.status === 'rejected' ? (
              <span className="text-rose-800 bg-rose-100/80 px-2 py-0.5 rounded-md inline-block text-[11px]">
                ✕ عدم تایید / مرجوعی
              </span>
            ) : (
              <span className="text-blue-800 bg-blue-100/80 px-2 py-0.5 rounded-md inline-block text-[11px]">
                ⏳ در انتظار شمارش انباردار
              </span>
            )}
          </div>
        </div>

        <div>
          <span className="text-slate-500 block text-[11px]">مسئول انبار / تاییدکننده:</span>
          <div className="font-bold text-slate-900 mt-0.5">
            {receipt.verifiedBy || currentUser?.fullName || 'انباردار مرکزی'}
          </div>
        </div>
      </div>

      {/* Items Table */}
      <div className="overflow-x-auto mb-4">
        <table className="w-full text-right border-collapse text-xs border border-slate-300">
          <thead>
            <tr className="bg-slate-100 text-slate-900 border-b-2 border-slate-300 font-bold">
              <th className="p-2 border-l border-slate-300 text-center w-10">#</th>
              <th className="p-2 border-l border-slate-300 w-24">کد کالا</th>
              <th className="p-2 border-l border-slate-300">شرح کالا / قطعه</th>
              <th className="p-2 border-l border-slate-300 text-center w-16">واحد</th>
              <th className="p-2 border-l border-slate-300 text-center w-24 bg-slate-200/50">تعداد فاکتور</th>
              <th className="p-2 border-l border-slate-300 text-center w-28 bg-emerald-100/60 font-black text-emerald-950">
                تعداد دریافتی انبار
              </th>
              <th className="p-2 border-l border-slate-300 text-center w-24">مغایرت</th>
              <th className="p-2">توضیحات و علت مغایرت</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {receipt.items.map((item, index) => {
              const isDiff = item.discrepancy !== 0;
              return (
                <tr
                  key={item.id || index}
                  className={isDiff ? 'bg-amber-50/60' : index % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}
                >
                  <td className="p-2 border-l border-slate-200 text-center font-mono text-slate-500">
                    {toPersianDigits(index + 1)}
                  </td>
                  <td className="p-2 border-l border-slate-200 font-mono text-slate-700">
                    {toPersianDigits(item.productCode)}
                  </td>
                  <td className="p-2 border-l border-slate-200 font-bold text-slate-900">
                    {item.productName}
                  </td>
                  <td className="p-2 border-l border-slate-200 text-center text-slate-600">
                    {item.unit || 'عدد'}
                  </td>
                  <td className="p-2 border-l border-slate-200 text-center font-bold bg-slate-50 font-mono">
                    {toPersianDigits(item.expectedQuantity)}
                  </td>
                  <td className="p-2 border-l border-slate-200 text-center font-black text-emerald-900 bg-emerald-50 font-mono text-sm">
                    {toPersianDigits(item.receivedQuantity)}
                  </td>
                  <td className="p-2 border-l border-slate-200 text-center font-bold">
                    {item.discrepancy === 0 ? (
                      <span className="text-emerald-700 font-medium">۰ (تطبیق کامل)</span>
                    ) : item.discrepancy < 0 ? (
                      <span className="text-rose-700 font-black bg-rose-100/70 px-1.5 py-0.5 rounded font-mono">
                        {toPersianDigits(item.discrepancy)} (کسری)
                      </span>
                    ) : (
                      <span className="text-blue-700 font-black bg-blue-100/70 px-1.5 py-0.5 rounded font-mono">
                        +{toPersianDigits(item.discrepancy)} (مازاد)
                      </span>
                    )}
                  </td>
                  <td className="p-2 text-slate-700 text-[11px]">
                    {item.discrepancyReason || (item.discrepancy === 0 ? 'تحویل کامل و سالم' : '—')}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-slate-100 font-bold border-t-2 border-slate-400">
              <td colSpan={4} className="p-2.5 text-left pl-3 border-l border-slate-300 text-slate-800">
                مجموع کل اقلام حواله ورود:
              </td>
              <td className="p-2.5 text-center border-l border-slate-300 font-black font-mono text-slate-900">
                {toPersianDigits(receipt.totalExpectedQuantity)}
              </td>
              <td className="p-2.5 text-center border-l border-slate-300 font-black text-emerald-950 bg-emerald-200/70 font-mono text-sm">
                {toPersianDigits(receipt.totalReceivedQuantity)}
              </td>
              <td className="p-2.5 text-center border-l border-slate-300 font-black font-mono">
                {receipt.totalDiscrepancy === 0 ? (
                  <span className="text-emerald-700 font-bold">تطبیق ۱۰۰٪</span>
                ) : (
                  <span className={receipt.totalDiscrepancy < 0 ? 'text-rose-700 font-bold' : 'text-blue-700 font-bold'}>
                    {toPersianDigits(receipt.totalDiscrepancy)}
                  </span>
                )}
              </td>
              <td className="p-2 text-[11px] text-slate-600">
                {receipt.totalDiscrepancy !== 0 ? 'دارای مغایرت در تحویل' : 'تایید بدون مغایرت'}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Discrepancy & Warehouse Notes Box */}
      {(receipt.notes || receipt.warehouseNotes || hasDiscrepancy) && (
        <div className="mb-4 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
          {receipt.notes && (
            <div>
              <strong className="text-slate-700">توضیحات فاکتور خرید:</strong>{' '}
              <span className="text-slate-600">{receipt.notes}</span>
            </div>
          )}
          {receipt.warehouseNotes && (
            <div>
              <strong className="text-emerald-900">گزارش و یادداشت مسئول انبار:</strong>{' '}
              <span className="text-slate-800 font-medium">{receipt.warehouseNotes}</span>
            </div>
          )}
          {hasDiscrepancy && (
            <div className="flex items-center gap-1.5 text-amber-900 font-bold pt-1 bg-amber-50 p-2 rounded-xl border border-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                توجه: این حواله دارای مغایرت بین اقلام فاکتور خرید و تعداد فیزیکی ورودی به انبار است و صورت‌جلسه آن ثبت گردید.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Official Signatures Box */}
      <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-300 text-center text-xs text-slate-700">
        <div className="border border-dashed border-slate-300 rounded-2xl p-3 h-24 flex flex-col justify-between bg-slate-50/50">
          <div className="font-bold text-slate-800">تحویل‌دهنده (راننده / تامین‌کننده)</div>
          <div className="text-[11px] text-slate-400">نام و امضا</div>
        </div>
        <div className="border border-dashed border-slate-300 rounded-2xl p-3 h-24 flex flex-col justify-between bg-slate-50/50">
          <div className="font-bold text-slate-800">تحویل‌گیرنده (انباردار)</div>
          <div className="text-[11px] text-slate-700 font-bold">
            {receipt.verifiedBy || currentUser?.fullName || 'نام و امضا'}
          </div>
        </div>
        <div className="border border-dashed border-slate-300 rounded-2xl p-3 h-24 flex flex-col justify-between bg-slate-50/50">
          <div className="font-bold text-slate-800">مدیر انبار / کنترل کیفی</div>
          <div className="text-[11px] text-slate-400">مهر و امضا</div>
        </div>
      </div>

      {/* Print Footer Note */}
      <div className="text-center text-[10px] text-slate-400 mt-4 pt-2 border-t border-slate-100 flex items-center justify-between">
        <span>سامانه یکپارچه انبارداری و حسابداری — سند رسمی حواله ورود کالا</span>
        <span>
          تاریخ و زمان چاپ: {toPersianDigits(getCurrentJalaliDate())} - ساعت {toPersianDigits(getCurrentJalaliTime())}
        </span>
      </div>
    </div>
  );
};
