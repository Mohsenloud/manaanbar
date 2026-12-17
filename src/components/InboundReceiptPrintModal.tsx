import React, { useState } from 'react';
import { InboundReceipt, StoreSettings, AppUser } from '../types';
import { toPersianDigits } from '../utils/jalali';
import { exportElementToPdf, printElementDirectly } from '../utils/pdfHelper';
import { InboundReceiptPrintLayout } from './InboundReceiptPrintLayout';
import {
  Printer,
  X,
  CheckCircle2,
  Package,
  FileDown,
  Copy,
  Check,
  Loader2,
} from 'lucide-react';

interface InboundReceiptPrintModalProps {
  receipt: InboundReceipt;
  settings: StoreSettings;
  currentUser?: AppUser;
  onClose: () => void;
}

export const InboundReceiptPrintModal: React.FC<InboundReceiptPrintModalProps> = ({
  receipt,
  settings,
  currentUser,
  onClose,
}) => {
  const [pageSize, setPageSize] = useState<'a4' | 'a5'>('a4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);

  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 4000);
  };

  const hasDiscrepancy = receipt.items.some((i) => i.discrepancy !== 0);

  // Direct Print Handler
  const handlePrint = () => {
    const printed = printElementDirectly('printable-inbound-receipt', {
      pageSize,
      orientation,
    });
    if (!printed) {
      window.print();
    }
  };

  const handleExportPdf = async () => {
    try {
      setIsExportingPdf(true);
      await new Promise((resolve) => setTimeout(resolve, 25));
      const filename = `حواله_ورود_انبار_${receipt.receiptNumber}_فاکتور_${receipt.purchaseInvoiceNumber}_${pageSize}_${orientation}`;
      const result = await exportElementToPdf('printable-inbound-receipt', filename, {
        pageSize,
        orientation,
        documentType: 'exit_slip',
      });

      if (result.success) {
        showNotification(`فایل PDF حواله ورود انبار با موفقیت ایجاد و دانلود شد.`);
      } else {
        showNotification(result.error || 'خطا در تولید فایل PDF.');
      }
    } catch (err: any) {
      console.error(err);
      showNotification('خطا در تبدیل حواله به فایل PDF.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Share text summary handler
  const handleCopyText = () => {
    const text = [
      `📥 *حواله ورود کالا به انبار (رسید انبار / GRN)*`,
      `شماره حواله ورود: ${toPersianDigits(receipt.receiptNumber)}`,
      `شماره فاکتور خرید متناظر: ${toPersianDigits(receipt.purchaseInvoiceNumber)}`,
      `تاریخ صدور: ${toPersianDigits(receipt.date)}`,
      receipt.verifiedDate ? `تاریخ تایید انباردار: ${toPersianDigits(receipt.verifiedDate)}` : `وضعیت: در انتظار تایید انباردار`,
      `تامین‌کننده / فروشنده: ${receipt.supplierName}`,
      `مسئول انبار: ${receipt.verifiedBy || currentUser?.fullName || 'انباردار مرکزی'}`,
      `---------------------------------`,
      `📋 *اقلام دریافتی:*`,
      ...receipt.items.map(
        (it, idx) =>
          `${toPersianDigits(idx + 1)}. ${it.productName} ➔ تعداد فاکتور: ${toPersianDigits(it.expectedQuantity)} | تحویلی: ${toPersianDigits(it.receivedQuantity)} ${it.unit || 'واحد'}${it.discrepancy !== 0 ? ` (${it.discrepancy < 0 ? 'کسری' : 'مازاد'}: ${toPersianDigits(Math.abs(it.discrepancy))})` : ''}`
      ),
      `---------------------------------`,
      `مجموع تعداد فاکتور: ${toPersianDigits(receipt.totalExpectedQuantity)}`,
      `مجموع دریافتی انبار: ${toPersianDigits(receipt.totalReceivedQuantity)}`,
      receipt.totalDiscrepancy !== 0 ? `⚠️ مغایرت کل: ${toPersianDigits(receipt.totalDiscrepancy)}` : `✅ تطبیق ۱۰۰٪ اقلام`,
      receipt.warehouseNotes ? `یادداشت انباردار: ${receipt.warehouseNotes}` : '',
      `فروشگاه: ${settings.storeName || 'سامانه انبارداری'}`
    ].filter(Boolean).join('\n');

    navigator.clipboard.writeText(text);
    setIsCopied(true);
    showNotification('خلاصه متنی حواله ورود کالا در حافظه کپی شد.');
    setTimeout(() => setIsCopied(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      {/* Toast Notification */}
      {notification && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-60 pointer-events-none animate-in fade-in slide-in-from-top-3">
          <div className="bg-slate-900 dark:bg-slate-800 text-white px-4 py-2.5 rounded-2xl shadow-2xl border border-slate-700 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{notification}</span>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 w-full max-w-5xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[96vh] border border-slate-200 dark:border-slate-700/80">
        {/* Top Control Bar (Hidden in Print) */}
        <div className="no-print bg-slate-900 dark:bg-slate-800 text-white px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 shrink-0 select-none">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-black text-xs sm:text-sm text-white">
                  پیش‌نمایش، چاپ و خروجی PDF حواله ورود کالا
                </span>
                <span className="text-[11px] font-mono bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/30 font-bold">
                  #{toPersianDigits(receipt.receiptNumber)}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium truncate mt-0.5">
                رسید انبار متناظر با فاکتور خرید {toPersianDigits(receipt.purchaseInvoiceNumber)} • {receipt.supplierName}
              </p>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Paper Size Selector */}
            <div className="flex items-center bg-slate-800 rounded-xl p-0.5 border border-slate-700 text-xs font-bold">
              <button
                type="button"
                onClick={() => setPageSize('a4')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer font-mono ${
                  pageSize === 'a4'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="اندازه استاندارد اداری A4"
              >
                A4
              </button>
              <button
                type="button"
                onClick={() => setPageSize('a5')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer font-mono ${
                  pageSize === 'a5'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="اندازه فشرده و صرفه‌جویی A5"
              >
                A5
              </button>
            </div>

            {/* Orientation Selector */}
            <div className="flex items-center bg-slate-800 rounded-xl p-0.5 border border-slate-700 text-xs font-bold">
              <button
                type="button"
                onClick={() => setOrientation('portrait')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  orientation === 'portrait'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                عمودی
              </button>
              <button
                type="button"
                onClick={() => setOrientation('landscape')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  orientation === 'landscape'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                افقی
              </button>
            </div>

            {/* Copy / Share Button */}
            <button
              type="button"
              onClick={handleCopyText}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition-all cursor-pointer active:scale-95"
              title="کپی خلاصه متنی حواله برای شبکه‌های اجتماعی و پیام‌رسان‌ها"
            >
              {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
              <span className="hidden sm:inline">{isCopied ? 'کپی شد' : 'کپی متن'}</span>
            </button>

            {/* PDF Export Button */}
            <button
              type="button"
              id="btn-download-inbound-receipt-pdf"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="flex items-center gap-1.5 px-3.5 sm:px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-bold text-xs sm:text-sm shadow-md transition-all cursor-pointer disabled:opacity-50"
              title="دانلود فایل کم‌حجم و استاندارد PDF حواله ورود"
            >
              {isExportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
              <span>دانلود PDF</span>
            </button>

            {/* Direct Print Button */}
            <button
              type="button"
              id="btn-print-inbound-receipt"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3.5 sm:px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-xs sm:text-sm shadow-md transition-all cursor-pointer"
              title="ارسال مستقیم به چاپگر"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ حواله</span>
            </button>

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              title="بستن پنجره"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Preview Canvas Container */}
        <div className="p-3 sm:p-8 overflow-y-auto bg-slate-200/90 flex-1 flex justify-center items-start">
          <InboundReceiptPrintLayout
            id="printable-inbound-receipt"
            receipt={receipt}
            settings={settings}
            currentUser={currentUser}
            pageSize={pageSize}
            orientation={orientation}
          />
        </div>
      </div>
    </div>
  );
};
