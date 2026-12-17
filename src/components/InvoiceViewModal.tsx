import React, { useState, useEffect, useMemo } from 'react';
import { Invoice, StoreSettings } from '../types';
import { formatPrice, toPersianDigits, getCurrentJalaliDate, cleanInvoiceNotes } from '../utils/jalali';
import { exportElementToPdf, printElementDirectly, printElementInNewWindow, generatePdfBlob, getInvoicePdfFilename } from '../utils/pdfHelper';
import { TelegramSendPdfModal } from './TelegramSendPdfModal';
import { formatInvoiceTelegramCaption } from '../utils/telegramService';
import { 
  Printer, 
  X, 
  FileText, 
  CheckCircle, 
  Receipt, 
  Building2, 
  Share2, 
  MessageCircle, 
  Copy, 
  Check, 
  FileDown, 
  Loader2, 
  Globe, 
  ArrowRightLeft, 
  Pencil,
  Send,
  ExternalLink,
  Smartphone,
  Download,
  FileSpreadsheet,
  SlidersHorizontal,
  Calendar
} from 'lucide-react';
import { SimpleInvoiceLayout } from './SimpleInvoiceLayout';
import { InvoiceShareLinkModal } from './InvoiceShareLinkModal';
import { InvoiceDateModal } from './InvoiceDateModal';
import { InvoiceTableDimensionsPanel } from './InvoiceTableDimensionsPanel';
import { getPrintLayoutCssVariables, getPrintLayoutCssRules } from '../utils/printLayoutHelper';
import { StorageService } from '../utils/storage';
import { resolveInvoiceCreatorInfo } from '../utils/invoiceCreator';
import { DEFAULT_PRINT_LAYOUT, PrintLayoutSettings } from '../types';

interface InvoiceViewModalProps {
  invoice: Invoice | null;
  settings: StoreSettings;
  onClose: () => void;
  onConvertProforma?: (invoice: Invoice) => void;
  onEditInvoice?: (invoice: Invoice) => void;
}

export const InvoiceViewModal: React.FC<InvoiceViewModalProps> = ({
  invoice,
  settings,
  onClose,
  onConvertProforma,
  onEditInvoice,
}) => {
  const [template, setTemplate] = useState<'standard' | 'official' | 'thermal' | 'simple'>(() => {
    const prefs = StorageService.getInvoicePrintPreferences();
    if (prefs.template) return prefs.template;
    return invoice?.type || settings.defaultTemplate || 'standard';
  });
  const [copied, setCopied] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showSocialModal, setShowSocialModal] = useState(false);
  const [isTelegramModalOpen, setIsTelegramModalOpen] = useState(false);
  const [isShareLinkModalOpen, setIsShareLinkModalOpen] = useState(false);
  const [isDateModalOpen, setIsDateModalOpen] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<Invoice | null>(invoice);
  const [activeSettings, setActiveSettings] = useState<StoreSettings>(settings);
  const [notification, setNotification] = useState<string | null>(null);
  const [isDimensionsPanelOpen, setIsDimensionsPanelOpen] = useState(false);
  const [currentPrintLayout, setCurrentPrintLayout] = useState<PrintLayoutSettings>(() => ({
    ...DEFAULT_PRINT_LAYOUT,
    ...(settings.printLayout || {}),
  }));

  const currentInvoice = activeInvoice || invoice;

  useEffect(() => {
    if (settings.printLayout) {
      setCurrentPrintLayout((prev) => ({
        ...prev,
        ...settings.printLayout,
      }));
    }
  }, [settings.printLayout]);

  const handleSavePrintLayout = () => {
    const updatedSettings = {
      ...activeSettings,
      printLayout: currentPrintLayout,
    };
    StorageService.saveSettings(updatedSettings);
    setActiveSettings(updatedSettings);
    setNotification('ابعاد و تنظیمات جدول فاکتور با موفقیت ذخیره گردید.');
    setTimeout(() => setNotification(null), 3500);
  };

  const handleResetPrintLayout = () => {
    setCurrentPrintLayout({ ...DEFAULT_PRINT_LAYOUT });
    const updatedSettings = {
      ...activeSettings,
      printLayout: { ...DEFAULT_PRINT_LAYOUT },
    };
    StorageService.saveSettings(updatedSettings);
    setActiveSettings(updatedSettings);
    setNotification('ابعاد جدول به مقادیر پیش‌فرض بازگردانده شد.');
    setTimeout(() => setNotification(null), 3500);
  };

  useEffect(() => {
    setActiveInvoice(invoice);
  }, [invoice]);

  useEffect(() => {
    setActiveSettings(settings);
  }, [settings]);

  const handleDirectLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        setNotification('حجم فایل تصویر باید کمتر از ۲ مگابایت باشد.');
        setTimeout(() => setNotification(null), 3500);
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        const newSettings = { ...activeSettings, logo: base64 };
        StorageService.saveSettings(newSettings);
        setActiveSettings(newSettings);
        setNotification('لوگوی فروشگاه با موفقیت بارگذاری و ذخیره شد.');
        setTimeout(() => setNotification(null), 3500);
      };
      reader.readAsDataURL(file);
    }
  };

  useEffect(() => {
    if (template) {
      StorageService.saveInvoicePrintPreferences({ template });
    }
  }, [template]);

  // Paper format & orientation settings (persisted in localStorage and StorageService)
  const [pageSize, setPageSize] = useState<'a4' | 'a5'>(() => {
    const prefs = StorageService.getInvoicePrintPreferences();
    return prefs.pageSize || 'a4';
  });
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(() => {
    const prefs = StorageService.getInvoicePrintPreferences();
    return prefs.orientation || 'portrait';
  });

  useEffect(() => {
    StorageService.saveInvoicePrintPreferences({ pageSize });
  }, [pageSize]);

  useEffect(() => {
    StorageService.saveInvoicePrintPreferences({ orientation });
  }, [orientation]);

  const buyerMobile = useMemo(() => {
    if (!currentInvoice) return '';
    if (currentInvoice.customerPhone && currentInvoice.customerPhone.trim()) return currentInvoice.customerPhone.trim();
    try {
      const customers = StorageService.getCustomers();
      if (currentInvoice.customerId) {
        const found = customers.find((c) => c.id === currentInvoice.customerId);
        if (found?.phone) return found.phone;
      }
      if (currentInvoice.customerName) {
        const found = customers.find(
          (c) => c.name.trim().toLowerCase() === currentInvoice.customerName.trim().toLowerCase()
        );
        if (found?.phone) return found.phone;
      }
    } catch {}
    return '';
  }, [currentInvoice?.customerPhone, currentInvoice?.customerId, currentInvoice?.customerName]);

  const creatorInfo = useMemo(() => {
    return resolveInvoiceCreatorInfo(currentInvoice);
  }, [currentInvoice]);

  if (!currentInvoice) return null;

  const currentTemplate = template;
  const isA5 = pageSize === 'a5';
  const isLandscape = orientation === 'landscape';
  const isA5Landscape = isA5 && isLandscape;
  const isA5Portrait = isA5 && !isLandscape;
  const isA4Landscape = !isA5 && isLandscape;
  const isA4Portrait = !isA5 && !isLandscape;
  const scaleRatio = isA5 ? (isLandscape ? 0.88 : 0.85) : (isLandscape ? 0.96 : 1.0);
  const isProformaInvoice = Boolean(
    currentInvoice.isProforma || 
    currentInvoice.invoiceNumber?.toUpperCase().startsWith('PF') || 
    currentInvoice.invoiceNumber?.toUpperCase().startsWith('PRE') || 
    (currentInvoice.type as string) === 'proforma'
  );
  const liveRowMinH = Math.max(18, Math.round((currentPrintLayout.tableRowMinHeight || 34) * scaleRatio));
  const liveRowPy = Math.max(0, Math.round((currentPrintLayout.tableRowPaddingY ?? 6) * scaleRatio));
  const liveCellPx = Math.max(2, Math.round((currentPrintLayout.tableCellPaddingX ?? 8) * scaleRatio));
  const liveHeaderH = Math.max(24, Math.round(liveRowMinH * 1.08));
  const liveTableBodyFontSize = Math.max(8, Math.round((currentPrintLayout.tableBodySize || 11) * scaleRatio));
  const liveTableHeaderFontSize = Math.max(8, Math.round((currentPrintLayout.tableHeaderSize || 11) * scaleRatio));
  const liveBaseFontSize = Math.max(8, Math.round((currentPrintLayout.baseFontSize || 12) * scaleRatio));
  const liveHeaderTitleSize = Math.max(11, Math.round((currentPrintLayout.headerTitleSize || 18) * scaleRatio));
  const liveHeaderMetaSize = Math.max(8, Math.round((currentPrintLayout.headerMetaSize || 11) * scaleRatio));
  const liveTotalsSize = Math.max(10, Math.round((currentPrintLayout.totalsSize || 13) * scaleRatio));
  const liveNotesSize = Math.max(8, Math.round((currentPrintLayout.notesFontSize || 10) * scaleRatio));
  const liveColWidthIndex = Math.round((currentPrintLayout.colWidthIndex || 38) * scaleRatio);
  const liveColWidthCode = Math.round((currentPrintLayout.colWidthCode || 75) * scaleRatio);
  const liveColWidthQty = Math.round((currentPrintLayout.colWidthQty || 60) * scaleRatio);
  const liveColWidthUnit = Math.round((currentPrintLayout.colWidthUnit || 52) * scaleRatio);
  const liveColWidthPrice = Math.round((currentPrintLayout.colWidthPrice || 110) * scaleRatio);
  const liveColWidthDiscount = Math.round((currentPrintLayout.colWidthDiscount || 75) * scaleRatio);
  const liveColWidthTotal = Math.round((currentPrintLayout.colWidthTotal || 155) * scaleRatio);

  const officialTaxPercent = Math.min(100, Math.max(0, Number(settings.officialTaxPercent ?? settings.taxPercent ?? 10) || 0));
  const autoApplyOfficialTax = settings.autoApplyOfficialTax !== false;
  const isOfficial = currentTemplate === 'official';

  const effectiveTaxRate = (currentInvoice.taxRate && currentInvoice.taxRate > 0)
    ? currentInvoice.taxRate
    : (isOfficial && autoApplyOfficialTax ? officialTaxPercent : 0);

  const taxableAmount = Math.max(0, currentInvoice.subtotal - currentInvoice.totalDiscount);

  const effectiveTaxAmount = (currentInvoice.taxAmount && currentInvoice.taxAmount > 0 && (!isOfficial || currentInvoice.taxRate === effectiveTaxRate))
    ? currentInvoice.taxAmount
    : (effectiveTaxRate > 0 ? Math.round((taxableAmount * effectiveTaxRate) / 100) : 0);

  const effectiveFinalTotal = (effectiveTaxAmount > 0 && (!currentInvoice.taxAmount || currentInvoice.taxAmount === 0))
    ? taxableAmount + effectiveTaxAmount
    : currentInvoice.finalTotal;

  const rawPaidAmount = Math.max(0, Number(currentInvoice.paidAmount) || 0);
  const effectivePaidAmount = currentInvoice.paymentStatus === 'paid' && rawPaidAmount === 0
    ? effectiveFinalTotal
    : rawPaidAmount;
  const remainingPayable = Math.max(0, effectiveFinalTotal - effectivePaidAmount);

  const handlePrint = () => {
    const docTitle = currentInvoice.isProforma
      ? `پیش‌فاکتور فروش شماره ${currentInvoice.invoiceNumber} (${pageSize.toUpperCase()} ${orientation === 'portrait' ? 'عمودی' : 'افقی'})`
      : `فاکتور فروش شماره ${currentInvoice.invoiceNumber} (${pageSize.toUpperCase()} ${orientation === 'portrait' ? 'عمودی' : 'افقی'})`;
    const printOptions = {
      pageSize,
      orientation,
      documentType: 'invoice' as const,
      marginMm: currentPrintLayout.pageMarginMm,
      printLayout: currentPrintLayout,
    };
    const opened = printElementInNewWindow('printable-invoice', docTitle, printOptions);
    if (!opened) {
      printElementDirectly('printable-invoice', printOptions);
    }
  };

  const handleExportPdf = async () => {
    try {
      setIsExportingPdf(true);
      // Yield to browser paint cycle so loading spinner and feedback appear instantly (0ms delay)
      await new Promise((resolve) => setTimeout(resolve, 25));
      const filename = getInvoicePdfFilename(currentInvoice);
      await exportElementToPdf('printable-invoice', filename, {
        pageSize,
        orientation,
        documentType: 'invoice',
        marginMm: currentPrintLayout.pageMarginMm,
        printLayout: currentPrintLayout,
        author: creatorInfo.hasCreator ? creatorInfo.name : settings.storeName,
        creator: creatorInfo.hasCreator ? creatorInfo.name : settings.storeName,
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const getInvoiceShareText = () => {
    const titleText = currentInvoice.isProforma
      ? `🧾 *پیش‌فاکتور فروش ${settings.storeName || 'فروشگاه'}*`
      : `🧾 *فاکتور فروش ${settings.storeName || 'فروشگاه'}*`;
    const numLabel = currentInvoice.isProforma ? 'شماره پیش‌فاکتور' : 'شماره فاکتور';
    const lines = [
      titleText,
      `${numLabel}: ${toPersianDigits(currentInvoice.invoiceNumber)}`,
      `تاریخ صدور: ${currentInvoice.date}`,
      `خریدار: ${currentInvoice.customerName}`,
      creatorInfo.hasCreator && creatorInfo.phone ? `تلفن: ${toPersianDigits(creatorInfo.phone)}` : '',
      `---------------------------------`,
      ...currentInvoice.items.map(
        (it, idx) =>
          `${toPersianDigits(idx + 1)}. ${it.productName} (${toPersianDigits(it.quantity)} ${it.unit || 'عدد'}) - ${formatPrice(it.total, settings.currency)}`
      ),
      `---------------------------------`,
      `جمع کل: *${formatPrice(currentInvoice.finalTotal, settings.currency)}*`,
      settings.phone ? `تلفن فروشگاه: ${toPersianDigits(settings.phone)}` : '',
      `با تشکر از حسن انتخاب شما`
    ].filter(Boolean);
    return lines.join('\n');
  };

  const showToast = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3000);
  };

  const handleCopyText = async () => {
    const text = getInvoiceShareText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      showToast('متن کامل فاکتور در حافظه کپی شد.');
    } catch {
      showToast('خطا در کپی متن');
    }
  };

  // Direct native PDF sharing (uses Android/iOS/Desktop share sheet with actual PDF file)
  const handleSharePdfDirectly = async () => {
    setIsExportingPdf(true);
    try {
      const filename = getInvoicePdfFilename(currentInvoice, { includeExtension: true });
      const { success, blob, file, error } = await generatePdfBlob('printable-invoice', filename, {
        pageSize,
        orientation,
        documentType: 'invoice',
        marginMm: currentPrintLayout.pageMarginMm,
        printLayout: currentPrintLayout,
        author: creatorInfo.hasCreator ? creatorInfo.name : settings.storeName,
        creator: creatorInfo.hasCreator ? creatorInfo.name : settings.storeName,
      });
      if (!success || (!file && !blob)) {
        showToast(error || 'خطا در تولید فایل PDF');
        return;
      }
      const shareFile = file || new File([blob!], filename, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [shareFile] })) {
        await navigator.share({
          files: [shareFile],
          title: currentInvoice.isProforma ? `پیش‌فاکتور شماره ${toPersianDigits(currentInvoice.invoiceNumber)}` : `فاکتور شماره ${toPersianDigits(currentInvoice.invoiceNumber)}`,
          text: `فایل PDF ${currentInvoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} برای ${currentInvoice.customerName}`,
        });
        showToast('فایل PDF فاکتور با موفقیت به اشتراک گذاشته شد.');
      } else {
        // Fallback: auto download + inform user
        const url = URL.createObjectURL(shareFile);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('فایل PDF دانلود شد و آماده ارسال در برنامه‌هاست.');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error(err);
        showToast('خطا در اشتراک‌گذاری مستقیم فایل PDF');
      }
    } finally {
      setIsExportingPdf(false);
    }
  };

  const openExternalShareUrl = (url: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  // Text-only direct messengers sending
  const handleSendWhatsApp = () => {
    const text = encodeURIComponent(getInvoiceShareText());
    const phone = currentInvoice.customerPhone ? currentInvoice.customerPhone.replace(/[^0-9]/g, '') : (settings.whatsappNumber ? settings.whatsappNumber.replace(/[^0-9]/g, '') : '');
    const intlPhone = phone.startsWith('09') ? `98${phone.slice(1)}` : phone;
    const url = intlPhone ? `https://api.whatsapp.com/send?phone=${intlPhone}&text=${text}` : `https://api.whatsapp.com/send?text=${text}`;
    openExternalShareUrl(url);
    showToast('متن فاکتور در واتساپ ارسال شد.');
  };

  const handleSendTelegram = () => {
    setIsTelegramModalOpen(true);
  };

  const handleSendEitaa = () => {
    const text = encodeURIComponent(getInvoiceShareText());
    const url = `https://eitaa.com/share/url?url=&text=${text}`;
    openExternalShareUrl(url);
    showToast('متن فاکتور در ایتا ارسال شد.');
  };

  const handleSendBale = () => {
    const text = encodeURIComponent(getInvoiceShareText());
    const url = `https://ble.ir/share/compile?text=${text}`;
    openExternalShareUrl(url);
    showToast('متن فاکتور در بله ارسال شد.');
  };

  const handleSendRubika = () => {
    const text = getInvoiceShareText();
    navigator.clipboard.writeText(text).then(() => {
      showToast('متن فاکتور کپی شد و سامانه روبیکا باز گردید.');
      openExternalShareUrl('https://web.rubika.ir');
    }).catch(() => {
      openExternalShareUrl('https://web.rubika.ir');
    });
  };

  const handleSendSms = () => {
    const text = encodeURIComponent(getInvoiceShareText());
    const phone = currentInvoice.customerPhone ? currentInvoice.customerPhone.replace(/[^0-9]/g, '') : '';
    const url = `sms:${phone}?body=${text}`;
    window.location.href = url;
  };

  const handleShare = async () => {
    const text = getInvoiceShareText();
    if (navigator.share) {
      try {
        await navigator.share({
          title: `فاکتور فروش شماره ${currentInvoice.invoiceNumber}`,
          text: text,
        });
      } catch (err) {
        // user cancelled or share failed
      }
    } else {
      await handleCopyText();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      {/* Visible Notification Toast across main modal & nested share modal */}
      {notification && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[80] no-print pointer-events-none px-4 w-full max-w-md flex justify-center">
          <div className="bg-emerald-600 text-white px-4 py-2.5 rounded-xl shadow-xl border border-emerald-400/50 text-xs font-bold flex items-center gap-2 pointer-events-auto animate-in fade-in slide-in-from-top-2 duration-150">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{notification}</span>
          </div>
        </div>
      )}

      {/* Modal Dialog Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-4xl my-auto overflow-hidden flex flex-col max-h-[95vh]">
        {/* Modal Top Control Bar (Hidden on Print) */}
        <div className="no-print shrink-0 flex flex-col">
          {/* Tier 1: Main Document Header Bar (Title, Number & Essential Action Tools) */}
          <div className="bg-slate-900 dark:bg-slate-800 text-white px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 border-b border-slate-800">
            {/* Title & Document Badges */}
            <div className="flex items-center gap-2 min-w-0">
              <span className={`p-1.5 rounded-lg ${currentInvoice.isProforma ? 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/30' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'} shrink-0`}>
                <Receipt className="w-4 h-4" />
              </span>
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <h3 className="font-bold text-xs sm:text-sm text-white truncate">
                  {currentInvoice.isProforma ? 'پیش‌فاکتور شماره' : 'فاکتور شماره'} {toPersianDigits(currentInvoice.invoiceNumber)}
                </h3>
                {currentInvoice.isProforma && (
                  <span className="text-[10px] bg-indigo-500/25 text-indigo-300 font-bold px-1.5 py-0.5 rounded border border-indigo-400/30 whitespace-nowrap">
                    غیرقطعی - بدون کسر انبار
                  </span>
                )}
                {currentInvoice.convertedFromProforma && (
                  <span className="text-[10px] bg-emerald-500/25 text-emerald-300 font-bold px-1.5 py-0.5 rounded border border-emerald-400/30 whitespace-nowrap">
                    تبدیل‌شده از پیش‌فاکتور
                  </span>
                )}
              </div>
            </div>

            {/* Top Essential Action Buttons (PDF, Print, Close) - Always visible & Never clipped on mobile */}
            <div className="flex items-center gap-1.5 shrink-0">
              {/* PDF Export Button */}
              <button
                type="button"
                id="modal-pdf-btn"
                onClick={handleExportPdf}
                disabled={isExportingPdf}
                title="دانلود فایل PDF فاکتور"
                className="flex items-center gap-1 bg-rose-700 hover:bg-rose-600 disabled:opacity-60 text-white px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 shrink-0"
              >
                {isExportingPdf ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>در حال ساخت...</span>
                  </>
                ) : (
                  <>
                    <FileDown className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </>
                )}
              </button>

              {/* Print Button (High priority) */}
              <button
                type="button"
                id="modal-print-btn"
                onClick={handlePrint}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs shrink-0"
                title="چاپ فاکتور"
              >
                <Printer className="w-4 h-4" />
                <span>چاپ</span>
              </button>

              {/* Close Button */}
              <button
                type="button"
                id="modal-close-btn"
                onClick={onClose}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer shrink-0"
                title="بستن پنجره"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Tier 2: Controls & Customization Bar (Visual Separation, Touch-friendly & Horizontal Scrolling on Mobile) */}
          <div className="bg-slate-800/95 border-b border-slate-700/80 px-2.5 sm:px-4 py-1.5 text-slate-200">
            <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto no-scrollbar py-0.5">
              
              {/* Group 1: Templates (فروشگاهی، ساده، رسمی، حرارتی) */}
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[10px] text-slate-400 font-bold ml-0.5 hidden md:inline">قالب:</span>
                <div className="inline-flex items-center bg-slate-900 rounded-lg p-0.5 border border-slate-700/80 text-xs shrink-0">
                  {settings.enableStandardTemplate !== false && (
                    <button
                      id="modal-tpl-standard"
                      type="button"
                      onClick={() => setTemplate('standard')}
                      className={`px-2 py-1 rounded-md transition-all cursor-pointer text-[11px] whitespace-nowrap ${
                        currentTemplate === 'standard' ? 'bg-emerald-600 text-white font-bold shadow-2xs' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      فروشگاهی
                    </button>
                  )}
                  {settings.enableSimpleTemplate !== false && (
                    <button
                      id="modal-tpl-simple"
                      type="button"
                      onClick={() => setTemplate('simple')}
                      className={`px-2 py-1 rounded-md transition-all cursor-pointer text-[11px] whitespace-nowrap ${
                        currentTemplate === 'simple' ? 'bg-emerald-600 text-white font-bold shadow-2xs' : 'text-slate-300 hover:text-white'
                      }`}
                      title="قالب ساده و خوانا با حاشیه‌ها و فونت منظم"
                    >
                      ساده
                    </button>
                  )}
                  {settings.enableOfficialTemplate !== false && (
                    <button
                      id="modal-tpl-official"
                      type="button"
                      onClick={() => setTemplate('official')}
                      className={`px-2 py-1 rounded-md transition-all cursor-pointer text-[11px] whitespace-nowrap flex items-center gap-1 ${
                        currentTemplate === 'official' ? 'bg-emerald-600 text-white font-bold shadow-2xs' : 'text-slate-300 hover:text-white'
                      }`}
                      title={`قالب رسمی دارایی (افزودن ${toPersianDigits(officialTaxPercent)}٪ ارزش افزوده)`}
                    >
                      <span>رسمی</span>
                      <span className={`text-[9px] px-1 py-0.2 rounded font-mono ${currentTemplate === 'official' ? 'bg-white/20 text-white' : 'bg-emerald-800 text-emerald-200'}`}>
                        {toPersianDigits(effectiveTaxRate > 0 ? effectiveTaxRate : officialTaxPercent)}٪
                      </span>
                    </button>
                  )}
                  {settings.enableThermalTemplate !== false && (
                    <button
                      id="modal-tpl-thermal"
                      type="button"
                      onClick={() => setTemplate('thermal')}
                      className={`px-2 py-1 rounded-md transition-all cursor-pointer text-[11px] whitespace-nowrap ${
                        currentTemplate === 'thermal' ? 'bg-emerald-600 text-white font-bold shadow-2xs' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      حرارتی
                    </button>
                  )}
                </div>
              </div>

              {/* Group 2: Paper Size & Orientation (for non-thermal templates) */}
              {currentTemplate !== 'thermal' && (
                <>
                  <div className="h-4 w-px bg-slate-700 shrink-0" />
                  
                  {/* Paper Size: A4 / A5 */}
                  <div className="inline-flex items-center bg-slate-900 rounded-lg p-0.5 border border-slate-700/80 text-xs shrink-0">
                    <button
                      type="button"
                      id="invoice-size-a4-btn"
                      onClick={() => setPageSize('a4')}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                        pageSize === 'a4'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      A4
                    </button>
                    <button
                      type="button"
                      id="invoice-size-a5-btn"
                      onClick={() => setPageSize('a5')}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                        pageSize === 'a5'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      A5
                    </button>
                  </div>

                  {/* Orientation: عمودی / افقی */}
                  <div className="inline-flex items-center bg-slate-900 rounded-lg p-0.5 border border-slate-700/80 text-xs shrink-0">
                    <button
                      type="button"
                      id="invoice-orientation-portrait-btn"
                      onClick={() => setOrientation('portrait')}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                        orientation === 'portrait'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                      title="چاپ عمودی"
                    >
                      عمودی
                    </button>
                    <button
                      type="button"
                      id="invoice-orientation-landscape-btn"
                      onClick={() => setOrientation('landscape')}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                        orientation === 'landscape'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                      title="چاپ افقی"
                    >
                      افقی
                    </button>
                  </div>

                  {/* Table Dimensions Adjustment Button */}
                  <button
                    type="button"
                    id="invoice-table-dimensions-btn"
                    onClick={() => setIsDimensionsPanelOpen((prev) => !prev)}
                    className={`px-3 py-1 rounded-md text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 shrink-0 border shadow-xs ${
                      isDimensionsPanelOpen
                        ? 'bg-emerald-600 border-emerald-400 text-white shadow-emerald-900/50 ring-2 ring-emerald-500/40'
                        : 'bg-emerald-950/70 border-emerald-600/50 text-emerald-300 hover:bg-emerald-900 hover:text-white'
                    }`}
                    title="تنظیم مستقیم ارتفاع ردیف‌ها و عرض ستون‌های جدول فاکتور"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                    <span>تنظیم ابعاد، ارتفاع و فونت جدول</span>
                  </button>
                </>
              )}

              {/* Divider before auxiliary tools */}
              <div className="h-4 w-px bg-slate-700 shrink-0" />

              {/* Group 3: Auxiliary Actions (Convert Proforma, Edit, WhatsApp, Share) */}
              <div className="flex items-center gap-1.5 shrink-0">
                {/* Convert Proforma to Official Invoice button */}
                {isProformaInvoice && onConvertProforma && (
                  <button
                    type="button"
                    id="modal-convert-proforma-btn"
                    onClick={() => onConvertProforma(currentInvoice)}
                    className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs whitespace-nowrap shrink-0"
                    title="تبدیل به فاکتور رسمی و کسر از انبار"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>تبدیل به فاکتور</span>
                  </button>
                )}

                {/* Edit Invoice Button */}
                {onEditInvoice && (
                  <button
                    type="button"
                    id="modal-edit-invoice-btn"
                    onClick={() => {
                      onClose();
                      onEditInvoice(currentInvoice);
                    }}
                    title={currentInvoice.isProforma ? 'ویرایش پیش‌فاکتور' : 'ویرایش فاکتور'}
                    className="flex items-center gap-1 bg-slate-700 hover:bg-slate-600 text-slate-200 hover:text-white px-2.5 py-1 rounded-lg text-xs font-bold border border-slate-600 transition-all cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Pencil className="w-3 h-3 text-blue-400" />
                    <span>ویرایش</span>
                  </button>
                )}

                {/* WhatsApp Quick Share */}
                <button
                  type="button"
                  id="invoice-header-whatsapp-btn"
                  onClick={handleSendWhatsApp}
                  title="ارسال فاکتور به واتساپ"
                  className="flex items-center gap-1 bg-emerald-950/70 hover:bg-emerald-900 text-emerald-300 hover:text-white px-2 py-1 rounded-lg border border-emerald-600/40 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="hidden xs:inline">واتساپ</span>
                </button>

                {/* Customer Public Web Link Trigger */}
                {settings.webInvoiceEnabled !== false && (
                  <button
                    type="button"
                    id="invoice-header-weblink-btn"
                    onClick={() => setIsShareLinkModalOpen(true)}
                    title="ارسال و تنظیم لینک نسخه تحت وب برای مشتری"
                    className="flex items-center gap-1 bg-indigo-950/70 hover:bg-indigo-900 text-indigo-300 hover:text-white px-2 py-1 rounded-lg border border-indigo-600/40 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Globe className="w-3.5 h-3.5 text-indigo-400" />
                    <span className="hidden xs:inline">لینک آنلاین</span>
                  </button>
                )}

                {/* Social Media & Messengers Modal Trigger */}
                <button
                  type="button"
                  id="invoice-header-social-btn"
                  onClick={() => setShowSocialModal(true)}
                  title="ارسال به پیام‌رسان‌ها و شبکه‌های اجتماعی"
                  className="flex items-center gap-1 bg-sky-950/70 hover:bg-sky-900 text-sky-300 hover:text-white px-2 py-1 rounded-lg border border-sky-600/40 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5 text-sky-400" />
                  <span className="hidden xs:inline">ارسال</span>
                </button>
              </div>

            </div>
          </div>

          {/* Interactive Table Cell Dimensions Panel */}
          <InvoiceTableDimensionsPanel
            isOpen={isDimensionsPanelOpen}
            onClose={() => setIsDimensionsPanelOpen(false)}
            layout={currentPrintLayout}
            onChangeLayout={(newLayout) => setCurrentPrintLayout(newLayout)}
            onSaveAsDefault={handleSavePrintLayout}
            onResetToDefault={handleResetPrintLayout}
            pageSize={pageSize}
            orientation={orientation}
          />
        </div>

        {/* Dynamic Paper Format & Orientation Styles for Invoices */}
        {currentTemplate !== 'thermal' && (
          <style>{`
            ${getPrintLayoutCssRules('#printable-invoice, .standard-invoice-layout, .simple-invoice-layout')}

            @media print {
              @page {
                size: ${pageSize.toUpperCase()} ${orientation} !important;
                margin: ${isA5 ? '4mm' : '6mm'} !important;
              }
              body {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              #printable-invoice {
                border: none !important;
                box-shadow: none !important;
                padding: 0 !important;
                margin: 0 !important;
                width: 100% !important;
                max-width: none !important;
                min-height: calc(100vh - ${isA5 ? '8mm' : '12mm'}) !important;
                height: calc(100vh - ${isA5 ? '8mm' : '12mm'}) !important;
                background: white !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
                page-break-inside: avoid !important;
                page-break-after: avoid !important;
              }
              #printable-invoice button,
              #printable-invoice .no-print,
              #printable-invoice .no-pdf {
                display: none !important;
                visibility: hidden !important;
              }
            }

            #printable-invoice {
              box-sizing: border-box !important;
              background-color: ${currentPrintLayout.pageBgColor || '#ffffff'} !important;
              background: ${currentPrintLayout.pageBgColor || '#ffffff'} !important;
              margin: 0 auto;
              min-height: 100%;
              display: flex;
              flex-direction: column;
              justify-content: space-between;
            }

            #printable-invoice table {
              width: 100% !important;
              border-collapse: collapse !important;
              table-layout: auto !important;
              border: 1px solid ${currentPrintLayout.tableBorderColor || '#cbd5e1'} !important;
            }
            #printable-invoice table th {
              vertical-align: middle !important;
              box-sizing: border-box !important;
              border: 1px solid ${currentPrintLayout.tableBorderColor || '#cbd5e1'} !important;
              background-color: ${currentPrintLayout.tableHeaderBg || '#f1f5f9'} !important;
              background: ${currentPrintLayout.tableHeaderBg || '#f1f5f9'} !important;
              color: ${currentPrintLayout.tableHeaderTextColor || '#0f172a'} !important;
              font-weight: 700 !important;
              padding-top: ${liveRowPy}px !important;
              padding-bottom: ${liveRowPy}px !important;
              padding-left: ${liveCellPx}px !important;
              padding-right: ${liveCellPx}px !important;
              height: ${liveHeaderH}px !important;
              font-size: ${liveTableHeaderFontSize}px !important;
            }
            #printable-invoice table tbody tr {
              height: ${liveRowMinH}px !important;
              page-break-inside: avoid !important;
              break-inside: avoid !important;
            }
            #printable-invoice table tbody td {
              border: 1px solid #cbd5e1 !important;
              padding-top: ${liveRowPy}px !important;
              padding-bottom: ${liveRowPy}px !important;
              padding-left: ${liveCellPx}px !important;
              padding-right: ${liveCellPx}px !important;
              height: ${liveRowMinH}px !important;
              vertical-align: middle !important;
              box-sizing: border-box !important;
              line-height: 1.4 !important;
              word-break: break-word !important;
              overflow-wrap: break-word !important;
              font-size: ${liveTableBodyFontSize}px !important;
            }
            #printable-invoice .invoice-header h1,
            #printable-invoice .invoice-header h2 {
              font-size: ${liveHeaderTitleSize}px !important;
            }
            #printable-invoice .invoice-meta,
            #printable-invoice .customer-info-bar,
            #printable-invoice .invoice-customer-card {
              font-size: ${liveHeaderMetaSize}px !important;
            }
            #printable-invoice .invoice-totals-box,
            #printable-invoice .invoice-totals-box * {
              font-size: ${liveTotalsSize}px !important;
            }

            /* === A4 PORTRAIT === */
            #printable-invoice.paper-a4.paper-portrait {
              width: 100% !important;
              max-width: 820px !important;
              min-height: 1175px !important;
              padding: 18px 22px !important;
              font-size: 12.5px !important;
            }

            /* === A4 LANDSCAPE === */
            #printable-invoice.paper-a4.paper-landscape {
              width: 100% !important;
              max-width: 1180px !important;
              min-height: 824px !important;
              padding: 14px 20px !important;
              font-size: 12px !important;
            }
            #printable-invoice.paper-a4.paper-landscape .invoice-signatures {
              padding-top: 8px !important;
            }

            /* === A5 PORTRAIT === */
            #printable-invoice.paper-a5.paper-portrait {
              width: 100% !important;
              max-width: 620px !important;
              min-height: 892px !important;
              padding: 10px 14px !important;
              font-size: 10.5px !important;
              line-height: 1.35 !important;
            }
            #printable-invoice.paper-a5.paper-portrait h1 {
              font-size: 14px !important;
            }
            #printable-invoice.paper-a5.paper-portrait h2 {
              font-size: 15px !important;
            }
            #printable-invoice.paper-a5.paper-portrait .invoice-header {
              padding-bottom: 6px !important;
              margin-bottom: 4px !important;
            }
            #printable-invoice.paper-a5.paper-portrait .space-y-5 {
              gap: 6px !important;
            }
            #printable-invoice.paper-a5.paper-portrait .space-y-4 {
              gap: 6px !important;
            }
            #printable-invoice.paper-a5.paper-portrait .space-y-12 {
              gap: 12px !important;
            }
            #printable-invoice.paper-a5.paper-portrait .invoice-signatures {
              padding-top: 6px !important;
              padding-bottom: 2px !important;
            }

            /* === A5 LANDSCAPE === */
            #printable-invoice.paper-a5.paper-landscape {
              width: 100% !important;
              max-width: 900px !important;
              min-height: 625px !important;
              padding: 10px 14px !important;
              font-size: 9.5px !important;
              line-height: 1.3 !important;
            }
            #printable-invoice.paper-a5.paper-landscape h1 {
              font-size: 13px !important;
            }
            #printable-invoice.paper-a5.paper-landscape h2 {
              font-size: 14px !important;
            }
            #printable-invoice.paper-a5.paper-landscape .invoice-header {
              padding-bottom: 6px !important;
              margin-bottom: 4px !important;
            }
            #printable-invoice.paper-a5.paper-landscape .space-y-5 {
              gap: 6px !important;
            }
            #printable-invoice.paper-a5.paper-landscape .space-y-4 {
              gap: 6px !important;
            }
            #printable-invoice.paper-a5.paper-landscape .space-y-12 {
              gap: 10px !important;
            }
            #printable-invoice.paper-a5.paper-landscape .invoice-signatures {
              padding-top: 6px !important;
              padding-bottom: 2px !important;
            }

            /* Universal Persian typography fixes */
            #printable-invoice * {
              letter-spacing: normal !important;
              word-spacing: normal !important;
              font-variant-ligatures: normal !important;
              text-rendering: geometricPrecision !important;
            }
          `}</style>
        )}

        {/* Printable Paper Area */}
        <div className="overflow-x-auto overflow-y-auto p-2 sm:p-8 bg-slate-100/60 dark:bg-slate-800/60 print:p-0 print:bg-white flex flex-col items-center">
          {/* Quick interactive toolbar right above paper in preview */}
          {currentTemplate !== 'thermal' && (
            <div className="no-print max-w-[840px] w-full mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs px-1">
              <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>پیش‌نمایش چاپ ({pageSize.toUpperCase()} {orientation === 'portrait' ? 'عمودی' : 'افقی'})</span>
              </span>

              {/* Quick dimension & font action buttons right above sheet */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {/* Quick Font Size Controls */}
                <div className="inline-flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-0.5 shadow-3xs text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">سایز قلم:</span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextBody = Math.max(8, (currentPrintLayout.tableBodySize || 11) - 1);
                      const nextHdr = Math.max(8, (currentPrintLayout.tableHeaderSize || 11) - 1);
                      const nextBase = Math.max(8, (currentPrintLayout.baseFontSize || 12) - 1);
                      setCurrentPrintLayout((prev) => ({ ...prev, tableBodySize: nextBody, tableHeaderSize: nextHdr, baseFontSize: nextBase }));
                    }}
                    className="w-5 h-5 flex items-center justify-center rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                    title="کاهش سایز فونت جدول"
                  >
                    -
                  </button>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-100 px-1">
                    {toPersianDigits(currentPrintLayout.tableBodySize || 11)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextBody = Math.min(18, (currentPrintLayout.tableBodySize || 11) + 1);
                      const nextHdr = Math.min(18, (currentPrintLayout.tableHeaderSize || 11) + 1);
                      const nextBase = Math.min(18, (currentPrintLayout.baseFontSize || 12) + 1);
                      setCurrentPrintLayout((prev) => ({ ...prev, tableBodySize: nextBody, tableHeaderSize: nextHdr, baseFontSize: nextBase }));
                    }}
                    className="w-5 h-5 flex items-center justify-center rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                    title="افزایش سایز فونت جدول"
                  >
                    +
                  </button>
                </div>

                {/* Quick Row Height Controls */}
                <div className="inline-flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-0.5 shadow-3xs text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">ارتفاع ردیف:</span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextH = Math.max(18, (currentPrintLayout.tableRowMinHeight || 34) - 2);
                      const nextPy = Math.max(0, Math.min(22, Math.round((nextH - 18) * 0.35)));
                      setCurrentPrintLayout((prev) => ({ ...prev, tableRowMinHeight: nextH, tableRowPaddingY: nextPy }));
                    }}
                    className="w-5 h-5 flex items-center justify-center rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                    title="کاهش ارتفاع و فشرده‌سازی ردیف‌ها"
                  >
                    -
                  </button>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-100 px-1">
                    {toPersianDigits(currentPrintLayout.tableRowMinHeight || 34)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextH = Math.min(85, (currentPrintLayout.tableRowMinHeight || 34) + 2);
                      const nextPy = Math.max(0, Math.min(22, Math.round((nextH - 18) * 0.35)));
                      setCurrentPrintLayout((prev) => ({ ...prev, tableRowMinHeight: nextH, tableRowPaddingY: nextPy }));
                    }}
                    className="w-5 h-5 flex items-center justify-center rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                    title="افزایش ارتفاع ردیف‌های جدول"
                  >
                    +
                  </button>
                </div>

                {/* Full Dimensions & Typography Panel Toggle */}
                <button
                  type="button"
                  onClick={() => setIsDimensionsPanelOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border font-bold text-xs transition-all cursor-pointer shadow-2xs ${
                    isDimensionsPanelOpen
                      ? 'bg-emerald-600 border-emerald-500 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border-slate-300 dark:border-slate-600 hover:border-emerald-400 dark:hover:border-emerald-600 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300'
                  }`}
                  title="باز کردن پنل کامل تنظیم ارتفاع، ابعاد و فونت‌ها"
                >
                  <SlidersHorizontal className={`w-3.5 h-3.5 ${isDimensionsPanelOpen ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`} />
                  <span>{isDimensionsPanelOpen ? 'بستن تنظیمات ابعاد' : 'تنظیمات پیشرفته ابعاد و فونت'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Paper Container */}
          <div
            id="printable-invoice"
            style={{
              ...(currentTemplate !== 'thermal' ? getPrintLayoutCssVariables(currentPrintLayout, pageSize, orientation) : {}),
              backgroundColor: currentPrintLayout.pageBgColor || '#ffffff',
              background: currentPrintLayout.pageBgColor || '#ffffff'
            }}
            className={`print-container shadow-none print:shadow-none print:border-none border-0 transition-all flex flex-col justify-between ${
              currentTemplate === 'thermal'
                ? 'w-full max-w-[340px] p-4 text-[12px]'
                : `w-full transition-all ${isA5 ? 'paper-a5' : 'paper-a4'} ${
                    isLandscape ? 'paper-landscape' : 'paper-portrait'
                  }`
            }`}
          >
            {/* TEMPLATE: SIMPLE & HIGH READABILITY */}
            {currentTemplate === 'simple' ? (
              <SimpleInvoiceLayout 
                invoice={currentInvoice} 
                settings={{ ...activeSettings, printLayout: currentPrintLayout }} 
                pageSize={pageSize}
                orientation={orientation}
              />
            ) : currentTemplate !== 'thermal' ? (
              /* TEMPLATE: STANDARD OR OFFICIAL */
              <div 
                className={`standard-invoice-layout bg-white h-full flex-1 flex flex-col justify-between w-full border-0 ${isA5 ? 'space-y-2.5' : 'space-y-4'}`}
                style={{ backgroundColor: '#ffffff', borderWidth: '0px' }}
              >
                {/* ZONE 1: TOP (Header, Seller & Buyer details) */}
                <div className={`shrink-0 ${isA5 ? 'space-y-2' : 'space-y-3'}`}>
                  {/* Header: Seller Brand + Invoice Title & Meta */}
                  {/* Header: Seller Brand + Invoice Title & Meta */}
                  <div className={`invoice-header border-b-2 border-slate-900 ${isA5 ? 'pb-2' : 'pb-3'}`}>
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
                          <h1 className={`font-black text-slate-900 tracking-wide ${isA5 ? 'text-sm' : 'text-lg'}`}>
                            {currentInvoice.isProforma ? 'پیش‌فاکتور فروش' : 'فاکتور فروش'}
                          </h1>
                        </div>

                        {/* Left: Date & Invoice Number in one single line on the top-left */}
                        <div className="w-auto sm:w-1/3 flex justify-end text-left shrink-0">
                          <div className={`flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-slate-700 font-bold ${isA5 ? 'text-[9.5px]' : 'text-xs'}`}>
                            <div className="flex items-center gap-1">
                              <span>{currentInvoice.isProforma ? 'شماره پیش‌فاکتور:' : 'شماره فاکتور:'}</span>
                              <strong className="font-mono text-slate-900 font-black tracking-wide">
                                {toPersianDigits(currentInvoice.invoiceNumber)}
                              </strong>
                            </div>
                            <span className="text-slate-300">|</span>
                            <div className="flex items-center gap-1">
                              <span>تاریخ:</span>
                              <strong className="text-slate-900 font-bold">
                                {toPersianDigits(currentInvoice.date || getCurrentJalaliDate())}
                              </strong>
                              <button
                                type="button"
                                onClick={() => setIsDateModalOpen(true)}
                                className="no-print no-pdf p-0.5 hover:bg-emerald-50 hover:text-emerald-800 text-slate-400 rounded-md transition-colors cursor-pointer"
                                title="کلیک برای تغییر تاریخ فاکتور"
                              >
                                <Pencil className="w-3 h-3 text-slate-400 hover:text-emerald-600" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                        <div className="flex items-start gap-2.5">
                          {/* Store Logo with Direct Upload / Change Capability */}
                          <div className="relative group shrink-0">
                            {(activeSettings.printLayout?.customLogoUrl || activeSettings.logo) ? (
                              <img 
                                src={activeSettings.printLayout?.customLogoUrl || activeSettings.logo} 
                                alt={activeSettings.storeName} 
                                className={`object-contain bg-white rounded-lg border border-slate-200 shadow-2xs ${
                                  isA5 ? 'h-8 max-h-8 max-w-[80px]' : 'h-11 max-h-11 max-w-[120px]'
                                }`}
                              />
                            ) : (
                              <span className={`rounded-lg bg-slate-900 text-white flex items-center justify-center font-black shadow-2xs ${
                                isA5 ? 'w-8 h-8 text-xs' : 'w-11 h-11 text-base'
                              }`}>
                                {activeSettings.storeName ? activeSettings.storeName.charAt(0) : 'ف'}
                              </span>
                            )}
                            <label 
                              className="no-print no-pdf absolute inset-0 bg-black/60 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center rounded-lg cursor-pointer transition-opacity text-[10px] font-bold"
                              title="کلیک برای بارگذاری یا تغییر لوگوی فروشگاه"
                            >
                              <span>لوگو</span>
                              <input type="file" accept="image/*" onChange={handleDirectLogoUpload} className="hidden" />
                            </label>
                          </div>

                          <div>
                            <h2 className={`font-extrabold text-slate-900 leading-tight ${isA5 ? 'text-base' : 'text-xl'}`}>
                              {activeSettings.storeName || 'فروشگاه سپهر'}
                            </h2>
                            {activeSettings.tagline && (
                              <p className={`text-slate-600 mt-0.5 ${isA5 ? 'text-[10px]' : 'text-xs'}`}>
                                {activeSettings.tagline}
                              </p>
                            )}
                            {/* Seller Phone (آدرس از هدر حذف شد) */}
                            <div className={`flex flex-wrap items-center gap-x-3 text-slate-600 pt-1 ${
                              isA5 ? 'text-[9.5px]' : 'text-[11px]'
                            }`}>
                              {(activeSettings.phone || activeSettings.mobile) && (
                                <span>
                                  تلفن: <strong className="text-slate-800 font-semibold">{toPersianDigits(activeSettings.phone || activeSettings.mobile)}</strong>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Badge / Title */}
                        <div className="text-center sm:text-left self-center sm:self-auto shrink-0">
                          <h1 className={`font-black text-slate-900 tracking-wide border-b-2 border-slate-800 pb-0.5 ${isA5 ? 'text-sm' : 'text-lg'}`}>
                            {currentInvoice.isProforma
                              ? 'پیش‌فاکتور فروش کالا'
                              : 'فاکتور فروش کالا'}
                          </h1>
                          <div className={`flex flex-col items-center sm:items-start gap-1 mt-1 text-slate-600 ${isA5 ? 'text-[10px]' : 'text-xs'}`}>
                            <div className="flex items-center gap-1.5">
                              <span>تاریخ:</span>
                              <strong className="text-slate-900 font-bold">
                                {toPersianDigits(currentInvoice.date || getCurrentJalaliDate())}
                              </strong>
                              <button
                                type="button"
                                onClick={() => setIsDateModalOpen(true)}
                                className="no-print no-pdf p-0.5 hover:bg-emerald-50 hover:text-emerald-800 text-slate-400 rounded-md transition-colors cursor-pointer"
                                title="کلیک برای تغییر تاریخ فاکتور"
                              >
                                <Pencil className="w-3 h-3 text-slate-400 hover:text-emerald-600" />
                              </button>
                            </div>
                            <div className="flex items-center gap-1.5 pt-0.5">
                              <span>{currentInvoice.isProforma ? 'شماره پیش‌فاکتور:' : 'شماره فاکتور:'}</span>
                              <strong className={`text-slate-900 font-black tracking-wide ${isA5 ? 'text-xs' : 'text-sm'}`}>
                                {toPersianDigits(currentInvoice.invoiceNumber)}
                              </strong>
                            </div>
                            {creatorInfo.hasCreator && creatorInfo.phone && (
                              <div className="flex items-center gap-1.5 text-slate-600">
                                <span>تلفن:</span>
                                <strong className="font-mono text-slate-800" dir="ltr">
                                  {toPersianDigits(creatorInfo.phone)}
                                </strong>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Seller & Buyer Info Blocks */}
                  {currentTemplate === 'official' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {/* Seller Box */}
                      <div className="border border-slate-300 rounded-lg p-2 bg-slate-50/50">
                        <div className="font-bold text-slate-800 pb-1 mb-1 border-b border-slate-200 flex items-center justify-between">
                          <div className="flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5 text-emerald-700" />
                            <span>مشخصات فروشنده:</span>
                          </div>
                        </div>
                        <div className="space-y-0.5 text-slate-700">
                          <p><strong>نام فروشنده / شرکت:</strong> {currentInvoice.sellerName || settings.sellerName || settings.storeName || '---'}</p>
                          <p><strong>شماره اقتصادی:</strong> <span className="font-mono font-bold" dir="ltr">{toPersianDigits(currentInvoice.sellerEconomicCode || settings.economicCode || '---')}</span></p>
                          <p><strong>شماره ثبت / مجوز:</strong> <span className="font-mono" dir="ltr">{toPersianDigits(currentInvoice.sellerRegistrationNumber || settings.registrationNumber || currentInvoice.sellerNationalCode || settings.nationalCode || '---')}</span></p>
                          <p><strong>شماره تلفن:</strong> <span className="font-mono" dir="ltr">{toPersianDigits(currentInvoice.sellerPhone || settings.phone || settings.mobile || '---')}</span></p>
                          <p><strong>نشانی و آدرس:</strong> {currentInvoice.sellerAddress || settings.address || '---'}</p>
                        </div>
                      </div>

                      {/* Buyer Box */}
                      <div className="border border-slate-300 rounded-lg p-2 bg-slate-50/50">
                        <div className="font-bold text-slate-800 pb-1 mb-1 border-b border-slate-200">
                          مشخصات خریدار:
                        </div>
                        <div className="space-y-0.5 text-slate-700">
                          <p><strong>نام خریدار / شرکت:</strong> {currentInvoice.customerName || 'مشتری محترم'}</p>
                          <p><strong>شناسه ملی / کد اقتصادی:</strong> {toPersianDigits(currentInvoice.customerNationalId || '---')}</p>
                          <p><strong>نشانی خریدار:</strong> {currentInvoice.customerAddress || '---'}</p>
                          <p><strong>موبایل خریدار:</strong> {buyerMobile ? toPersianDigits(buyerMobile) : '---'}</p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Standard customer info bar */
                    <div className={`bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap justify-between items-center gap-2 text-slate-700 ${isA5 ? 'p-1.5 text-[10px]' : 'p-2 text-xs'}`}>
                      <div><strong>خریدار:</strong> {currentInvoice.customerName || 'مشتری محترم'}</div>
                      <div><strong>موبایل خریدار:</strong> <span className="font-mono">{buyerMobile ? toPersianDigits(buyerMobile) : '---'}</span></div>
                      {currentInvoice.customerAddress && <div><strong>آدرس:</strong> {currentInvoice.customerAddress}</div>}
                    </div>
                  )}
                </div>

                {/* ZONE 2: MIDDLE (Items Table - Anchored directly under header/buyer info) */}
                <div className="invoice-table-box overflow-x-auto flex-1 flex flex-col justify-start mb-auto py-1">
                  <table className="w-full text-right border-collapse text-xs border border-slate-300">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800 border-b border-slate-300" style={{ height: `${liveHeaderH}px` }}>
                        <th 
                          className="border-l border-slate-300 text-center align-middle" 
                          style={{ 
                            width: `${liveColWidthIndex}px`,
                            minWidth: `${liveColWidthIndex}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            height: `${liveHeaderH}px`,
                            fontSize: `${liveTableHeaderFontSize}px`
                          }}
                        >
                          ردیف
                        </th>
                        {currentPrintLayout.showItemCodeCol !== false && (
                          <th 
                            className="border-l border-slate-300 align-middle"
                            style={{ 
                              width: `${liveColWidthCode}px`,
                              minWidth: `${liveColWidthCode}px`,
                              paddingTop: `${liveRowPy}px`,
                              paddingBottom: `${liveRowPy}px`,
                              paddingLeft: `${liveCellPx}px`,
                              paddingRight: `${liveCellPx}px`,
                              height: `${liveHeaderH}px`,
                              fontSize: `${liveTableHeaderFontSize}px`
                            }}
                          >
                            کد کالا
                          </th>
                        )}
                        <th 
                          className="border-l border-slate-300 align-middle"
                          style={{
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            height: `${liveHeaderH}px`,
                            fontSize: `${liveTableHeaderFontSize}px`
                          }}
                        >
                          شرح کالا یا خدمات
                        </th>
                        <th 
                          className="border-l border-slate-300 text-center align-middle"
                          style={{ 
                            width: `${liveColWidthQty}px`,
                            minWidth: `${liveColWidthQty}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            height: `${liveHeaderH}px`,
                            fontSize: `${liveTableHeaderFontSize}px`
                          }}
                        >
                          تعداد
                        </th>
                        {currentPrintLayout.showItemUnitCol !== false && (
                          <th 
                            className="border-l border-slate-300 text-center align-middle"
                            style={{ 
                              width: `${liveColWidthUnit}px`,
                              minWidth: `${liveColWidthUnit}px`,
                              paddingTop: `${liveRowPy}px`,
                              paddingBottom: `${liveRowPy}px`,
                              paddingLeft: `${liveCellPx}px`,
                              paddingRight: `${liveCellPx}px`,
                              height: `${liveHeaderH}px`,
                              fontSize: `${liveTableHeaderFontSize}px`
                            }}
                          >
                            واحد
                          </th>
                        )}
                        <th 
                          className="border-l border-slate-300 text-left align-middle"
                          style={{ 
                            width: `${liveColWidthPrice}px`,
                            minWidth: `${liveColWidthPrice}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            height: `${liveHeaderH}px`,
                            fontSize: `${liveTableHeaderFontSize}px`
                          }}
                        >
                          قیمت واحد ({settings.currency})
                        </th>
                        {currentPrintLayout.showItemDiscountCol !== false && (
                          <th 
                            className="border-l border-slate-300 text-left align-middle"
                            style={{ 
                              width: `${liveColWidthDiscount}px`,
                              minWidth: `${liveColWidthDiscount}px`,
                              paddingTop: `${liveRowPy}px`,
                              paddingBottom: `${liveRowPy}px`,
                              paddingLeft: `${liveCellPx}px`,
                              paddingRight: `${liveCellPx}px`,
                              height: `${liveHeaderH}px`,
                              fontSize: `${liveTableHeaderFontSize}px`
                            }}
                          >
                            تخفیف
                          </th>
                        )}
                        {isOfficial && (
                          <th 
                            className="border-l border-slate-300 text-center align-middle"
                            style={{ 
                              width: '65px',
                              minWidth: '55px',
                              paddingTop: `${liveRowPy}px`,
                              paddingBottom: `${liveRowPy}px`,
                              paddingLeft: `${liveCellPx}px`,
                              paddingRight: `${liveCellPx}px`,
                              height: `${liveHeaderH}px`,
                              fontSize: `${liveTableHeaderFontSize}px`
                            }}
                          >
                            ٪ ارزش افزوده
                          </th>
                        )}
                        <th 
                          className="text-left align-middle"
                          style={{ 
                            width: `${liveColWidthTotal}px`,
                            minWidth: `${liveColWidthTotal}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            height: `${liveHeaderH}px`,
                            fontSize: `${liveTableHeaderFontSize}px`
                          }}
                        >
                          {isOfficial ? `مبلغ کل با ارزش افزوده (${settings.currency})` : `مبلغ کل (${settings.currency})`}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {currentInvoice.items.map((item, idx) => {
                        const itemNet = Math.max(0, item.total);
                        const itemTotalWithTax = isOfficial
                          ? Math.round(itemNet + (itemNet * effectiveTaxRate) / 100)
                          : item.total;

                        return (
                          <tr
                            key={item.id || idx}
                            className={`border-b border-slate-200 ${
                              idx % 2 === 1 ? 'bg-slate-50/80' : 'bg-white'
                            }`}
                            style={{ height: `${liveRowMinH}px` }}
                          >
                            <td 
                              className="border-l border-slate-200 text-center align-middle font-['Vazirmatn']"
                              style={{
                                width: `${liveColWidthIndex}px`,
                                minWidth: `${liveColWidthIndex}px`,
                                paddingTop: `${liveRowPy}px`,
                                paddingBottom: `${liveRowPy}px`,
                                paddingLeft: `${liveCellPx}px`,
                                paddingRight: `${liveCellPx}px`,
                                height: `${liveRowMinH}px`,
                                fontSize: `${liveTableBodyFontSize}px`
                              }}
                            >
                              {toPersianDigits(idx + 1)}
                            </td>
                            {currentPrintLayout.showItemCodeCol !== false && (
                              <td 
                                className="border-l border-slate-200 text-slate-600 align-middle font-mono"
                                style={{
                                  width: `${liveColWidthCode}px`,
                                  minWidth: `${liveColWidthCode}px`,
                                  paddingTop: `${liveRowPy}px`,
                                  paddingBottom: `${liveRowPy}px`,
                                  paddingLeft: `${liveCellPx}px`,
                                  paddingRight: `${liveCellPx}px`,
                                  height: `${liveRowMinH}px`,
                                  fontSize: `${liveTableBodyFontSize}px`
                                }}
                              >
                                {toPersianDigits(item.productCode || '---')}
                              </td>
                            )}
                            <td 
                              className="border-l border-slate-200 font-medium text-slate-900 align-middle"
                              style={{
                                paddingTop: `${liveRowPy}px`,
                                paddingBottom: `${liveRowPy}px`,
                                paddingLeft: `${liveCellPx}px`,
                                paddingRight: `${liveCellPx}px`,
                                height: `${liveRowMinH}px`,
                                fontSize: `${liveTableBodyFontSize}px`
                              }}
                            >
                              <div>{item.productName}</div>
                              {item.variantName && (
                                <div className="text-[10px] text-purple-700 mt-0.5">
                                  تنوع: {item.variantName}
                                </div>
                              )}
                              {(item.description || item.notes) && (
                                <div className="text-[10px] text-slate-500 font-normal mt-0.5 leading-snug whitespace-pre-wrap item-description" data-item-description="true">
                                  <span className="text-slate-400">توضیح: </span>{item.description || item.notes}
                                </div>
                              )}
                            </td>
                            <td 
                              className="border-l border-slate-200 text-center font-bold align-middle font-['Vazirmatn']"
                              style={{
                                width: `${liveColWidthQty}px`,
                                minWidth: `${liveColWidthQty}px`,
                                paddingTop: `${liveRowPy}px`,
                                paddingBottom: `${liveRowPy}px`,
                                paddingLeft: `${liveCellPx}px`,
                                paddingRight: `${liveCellPx}px`,
                                height: `${liveRowMinH}px`,
                                fontSize: `${liveTableBodyFontSize}px`
                              }}
                            >
                              {toPersianDigits(item.quantity)}
                            </td>
                            {currentPrintLayout.showItemUnitCol !== false && (
                              <td 
                                className="border-l border-slate-200 text-center text-slate-600 align-middle"
                                style={{
                                  width: `${liveColWidthUnit}px`,
                                  minWidth: `${liveColWidthUnit}px`,
                                  paddingTop: `${liveRowPy}px`,
                                  paddingBottom: `${liveRowPy}px`,
                                  paddingLeft: `${liveCellPx}px`,
                                  paddingRight: `${liveCellPx}px`,
                                  height: `${liveRowMinH}px`,
                                  fontSize: `${liveTableBodyFontSize}px`
                                }}
                              >
                                {item.unit || 'عدد'}
                              </td>
                            )}
                            <td 
                              className="border-l border-slate-200 text-left font-['Vazirmatn'] align-middle"
                              style={{
                                width: `${liveColWidthPrice}px`,
                                minWidth: `${liveColWidthPrice}px`,
                                paddingTop: `${liveRowPy}px`,
                                paddingBottom: `${liveRowPy}px`,
                                paddingLeft: `${liveCellPx}px`,
                                paddingRight: `${liveCellPx}px`,
                                height: `${liveRowMinH}px`,
                                fontSize: `${liveTableBodyFontSize}px`
                              }}
                            >
                              {formatPrice(item.unitPrice, '', true)}
                            </td>
                            {currentPrintLayout.showItemDiscountCol !== false && (
                              <td 
                                className="border-l border-slate-200 text-left text-slate-600 font-['Vazirmatn'] align-middle"
                                style={{
                                  width: `${liveColWidthDiscount}px`,
                                  minWidth: `${liveColWidthDiscount}px`,
                                  paddingTop: `${liveRowPy}px`,
                                  paddingBottom: `${liveRowPy}px`,
                                  paddingLeft: `${liveCellPx}px`,
                                  paddingRight: `${liveCellPx}px`,
                                  height: `${liveRowMinH}px`,
                                  fontSize: `${liveTableBodyFontSize}px`
                                }}
                              >
                                {item.discount > 0 ? formatPrice(item.discount, '', true) : '۰'}
                              </td>
                            )}
                            {isOfficial && (
                              <td 
                                className="border-l border-slate-200 text-center font-['Vazirmatn'] font-bold text-slate-700 align-middle"
                                style={{
                                  paddingTop: `${liveRowPy}px`,
                                  paddingBottom: `${liveRowPy}px`,
                                  paddingLeft: `${liveCellPx}px`,
                                  paddingRight: `${liveCellPx}px`,
                                  height: `${liveRowMinH}px`,
                                  fontSize: `${liveTableBodyFontSize}px`
                                }}
                              >
                                {toPersianDigits(effectiveTaxRate)}٪
                              </td>
                            )}
                            <td 
                              className="text-left font-bold text-slate-900 font-['Vazirmatn'] align-middle"
                              style={{
                                width: `${liveColWidthTotal}px`,
                                minWidth: `${liveColWidthTotal}px`,
                                paddingTop: `${liveRowPy}px`,
                                paddingBottom: `${liveRowPy}px`,
                                paddingLeft: `${liveCellPx}px`,
                                paddingRight: `${liveCellPx}px`,
                                height: `${liveRowMinH}px`,
                                fontSize: `${liveTableBodyFontSize}px`
                              }}
                            >
                              {formatPrice(itemTotalWithTax, '', true)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* ZONE 3: BOTTOM (Totals, Payments & Signatures anchored at sheet bottom) */}
                <div className={`shrink-0 ${isA5 ? 'space-y-2' : 'space-y-3'}`}>
                  {/* Totals and Payment Summary Box */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start pt-1">
                    {/* Notes, Payment Details & Cheque/Transfer Info */}
                    <div className="border border-slate-200 rounded-xl p-2.5 bg-slate-50/70 text-xs text-slate-700 space-y-2">
                      {/* مشخصات و روش دریافت وجه */}
                      <div className="space-y-1 pb-1.5 border-b border-slate-200">
                        <div className="flex items-center justify-between font-bold text-slate-800">
                          <span>روش دریافت وجه:</span>
                          <span className="text-sky-800 bg-sky-100/80 px-2 py-0.5 rounded text-[11px]">
                            {currentInvoice.paymentMethod === 'cheque' 
                              ? 'چک بانکی' 
                              : currentInvoice.paymentMethod === 'cash' 
                              ? 'نقدی' 
                              : currentInvoice.paymentMethod === 'transfer' 
                              ? 'واریز به حساب' 
                              : currentInvoice.paymentMethod === 'pos' 
                              ? 'کارتخوان (POS)' 
                              : 'حساب دفتری / نسیه'}
                          </span>
                        </div>

                        {/* اطلاعات چک در صورت وجود */}
                        {currentInvoice.paymentMethod === 'cheque' && (
                          <div className="bg-sky-50/80 border border-sky-200/80 rounded-lg p-1.5 text-[11px] space-y-1 text-slate-800">
                            <div className="font-bold text-sky-900 flex items-center gap-1">
                              <span>📑 مشخصات چک:</span>
                            </div>
                            {currentInvoice.chequeNumber && (
                              <div>شماره چک / صیادی: <strong>{toPersianDigits(currentInvoice.chequeNumber)}</strong></div>
                            )}
                            {currentInvoice.chequeDueDate && (
                              <div>تاریخ سررسید چک: <strong>{toPersianDigits(currentInvoice.chequeDueDate)}</strong></div>
                            )}
                            {currentInvoice.chequeName && (
                              <div>نام چک (صاحب حساب/بانک): <strong>{currentInvoice.chequeName}</strong></div>
                            )}
                          </div>
                        )}

                        {/* اطلاعات واریز به حساب در صورت وجود */}
                        {currentInvoice.paymentMethod === 'transfer' && (
                          <div className="bg-indigo-50/80 border border-indigo-200/80 rounded-lg p-1.5 text-[11px] space-y-1 text-slate-800">
                            <div className="font-bold text-indigo-900 flex items-center gap-1">
                              <span>🏦 مشخصات واریز به حساب:</span>
                            </div>
                            {currentInvoice.transferDescription ? (
                              <div className="leading-relaxed">{currentInvoice.transferDescription.replace(/فروشگاه/g, '').replace(/\s+/g, ' ').trim()}</div>
                            ) : (
                              <div className="text-slate-500 italic">واریز به حساب بانکی</div>
                            )}
                          </div>
                        )}

                        {/* اطلاعات نقدی */}
                        {currentInvoice.paymentMethod === 'cash' && (
                          <div className="text-[11px] text-emerald-800 bg-emerald-50/80 border border-emerald-200/80 rounded-lg p-1">
                            ✓ دریافت کامل وجه به صورت نقدی در صندوق
                          </div>
                        )}
                      </div>

                      {cleanInvoiceNotes(currentInvoice.notes) && (
                        <div className="text-slate-800 leading-relaxed text-xs">
                          <strong className="text-slate-900 font-bold">توضیحات فاکتور:</strong>
                          <p className="mt-0.5 whitespace-pre-line font-medium leading-relaxed">{cleanInvoiceNotes(currentInvoice.notes)}</p>
                        </div>
                      )}
                      {cleanInvoiceNotes(settings.invoiceFooterText) && (
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          {cleanInvoiceNotes(settings.invoiceFooterText) || 'از اعتماد و همکاری شما صمیمانه متشکریم.'}
                        </p>
                      )}
                    </div>

                    {/* Calculations Table */}
                    <div className="border border-slate-300 rounded-xl overflow-hidden text-xs">
                      {!isOfficial && (currentInvoice.totalDiscount > 0 || effectiveTaxAmount > 0) && (
                        <>
                          <div className="p-2 flex justify-between border-b border-slate-200 bg-slate-50">
                            <span className="text-slate-600">جمع ناخالص اقلام:</span>
                            <span className="font-semibold text-slate-800 tabular-nums">{formatPrice(currentInvoice.subtotal, settings.currency)}</span>
                          </div>
                          {currentInvoice.totalDiscount > 0 && (
                            <div className="p-2 flex justify-between border-b border-slate-200 text-rose-700 bg-white">
                              <span>مجموع تخفیفات:</span>
                              <span className="tabular-nums">-{formatPrice(currentInvoice.totalDiscount, settings.currency)}</span>
                            </div>
                          )}
                          {effectiveTaxAmount > 0 && (
                            <div className="p-2 flex justify-between border-b border-slate-200 bg-slate-50">
                              <span className="text-slate-600">
                                مالیات و ارزش افزوده ({toPersianDigits(effectiveTaxRate)}٪):
                              </span>
                              <span className="font-semibold text-slate-800 tabular-nums">
                                +{formatPrice(effectiveTaxAmount, settings.currency)}
                              </span>
                            </div>
                          )}
                        </>
                      )}

                      {/* خط اول: مبلغ کل فاکتور */}
                      <div className="p-2.5 flex justify-between items-center border-b border-slate-200 bg-slate-50 font-bold text-slate-800">
                        <span>
                          {isOfficial
                            ? 'مبلغ کل با ارزش افزوده:'
                            : isProformaInvoice
                            ? 'مبلغ کل پیش‌فاکتور:'
                            : 'مبلغ کل فاکتور:'}
                        </span>
                        <span className="font-extrabold text-slate-900 tabular-nums">
                          {formatPrice(effectiveFinalTotal, settings.currency)}
                        </span>
                      </div>

                      {/* خط بعدی: در صورت وجود مبلغ پرداخت‌شده */}
                      {effectivePaidAmount > 0 && (
                        <div className="p-2.5 flex justify-between items-center border-b border-slate-200 bg-emerald-50/80 text-emerald-900 font-semibold">
                          <span>مبلغ پرداخت‌شده:</span>
                          <span className="font-bold tabular-nums">
                            {formatPrice(effectivePaidAmount, settings.currency)}
                          </span>
                        </div>
                      )}

                      {/* خط آخر: مبلغ مانده قابل پرداخت */}
                      <div className="p-2.5 flex justify-between items-center bg-slate-900 text-white font-bold text-sm">
                        <span>مبلغ مانده قابل پرداخت:</span>
                        <span className="text-emerald-400 font-extrabold tabular-nums">
                          {remainingPayable > 0
                            ? formatPrice(remainingPayable, settings.currency)
                            : `${formatPrice(0, settings.currency)} (تسویه)`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Signatures & Stamps */}
                  {currentPrintLayout.showSignaturesBlock !== false && (
                    <div 
                      className={`invoice-signatures grid grid-cols-2 text-center text-slate-600 border-t border-slate-200 items-end ${
                        isA5 ? 'pt-1.5 text-[10px]' : 'pt-2 text-xs'
                      }`}
                      style={{ minHeight: `${currentPrintLayout.signatureBoxHeight || (isA5 ? 45 : 55)}px` }}
                    >
                      <div className="border-t border-dashed border-slate-300 pt-1 mx-4">
                        <span className="font-bold text-slate-800 block">مهر و امضای خریدار</span>
                        <span className="text-[9.5px] text-slate-400">کالا صحیح و سالم تحویل گردید</span>
                      </div>
                      <div className="border-t border-dashed border-slate-300 pt-1 mx-4">
                        <span className="font-bold text-slate-800 block">مهر و امضای فروشنده</span>
                        {creatorInfo.hasCreator && creatorInfo.phone && (
                          <span className="text-[9px] text-slate-500 font-mono block" dir="ltr">
                            {toPersianDigits(creatorInfo.phone)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* TEMPLATE 3: THERMAL RECEIPT (فیش پرینتر) */
              <div className="font-mono text-center space-y-3">
                <div className="border-b-2 border-dashed border-slate-400 pb-2">
                  <h2 className="font-bold text-sm text-slate-900">{settings.storeName}</h2>
                  <p className="text-[11px] text-slate-500">{settings.phone}</p>
                  <p className="text-[11px] font-bold text-slate-800 mt-1">
                    {currentInvoice.isProforma ? 'پیش‌فاکتور فروش کالا' : 'رسید فروش کالا'}
                  </p>
                </div>

                <div className="text-right text-[11px] space-y-1 border-b border-dashed border-slate-300 pb-2">
                  <div>
                    {currentInvoice.isProforma ? 'پیش‌فاکتور:' : 'فاکتور:'}{' '}
                    <strong>{toPersianDigits(currentInvoice.invoiceNumber)}</strong>
                  </div>
                  <div>تاریخ: {currentInvoice.date}</div>
                  <div>مشتری: {currentInvoice.customerName}</div>
                  {creatorInfo.hasCreator && creatorInfo.phone && (
                    <div>تلفن: <span dir="ltr">{toPersianDigits(creatorInfo.phone)}</span></div>
                  )}
                </div>

                {/* Items */}
                <div className="text-right text-[11px] space-y-2 border-b-2 border-dashed border-slate-400 pb-2">
                  {currentInvoice.items.map((item, idx) => (
                    <div key={idx} className="flex justify-between items-start">
                      <div>
                        <div className="font-bold text-slate-800">{item.productName}</div>
                        {item.variantName && (
                          <div className="text-[9px] text-purple-700">تنوع: {item.variantName}</div>
                        )}
                        {(item.description || item.notes) && (
                          <div className="text-[9.5px] text-slate-500 leading-snug item-description" data-item-description="true">
                            <span className="text-slate-400">توضیح: </span>{item.description || item.notes}
                          </div>
                        )}
                        <div className="text-[10px] text-slate-500 font-['Vazirmatn']">
                          {toPersianDigits(item.quantity)} × {formatPrice(item.unitPrice, '', true)}
                        </div>
                      </div>
                      <span className="font-bold font-['Vazirmatn']">{formatPrice(item.total, '', true)}</span>
                    </div>
                  ))}
                </div>

                {/* Totals */}
                <div className="text-right text-[11px] space-y-1 border-b border-dashed border-slate-300 pb-2">
                  {(currentInvoice.totalDiscount > 0 || effectiveTaxAmount > 0) && (
                    <>
                      <div className="flex justify-between">
                        <span>جمع اقلام:</span>
                        <span>{formatPrice(currentInvoice.subtotal, settings.currency)}</span>
                      </div>
                      {currentInvoice.totalDiscount > 0 && (
                        <div className="flex justify-between text-rose-600">
                          <span>تخفیف:</span>
                          <span>-{formatPrice(currentInvoice.totalDiscount, settings.currency)}</span>
                        </div>
                      )}
                      {effectiveTaxAmount > 0 && (
                        <div className="flex justify-between">
                          <span>مالیات ({toPersianDigits(effectiveTaxRate)}٪):</span>
                          <span>+{formatPrice(effectiveTaxAmount, settings.currency)}</span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex justify-between font-semibold text-slate-800 pt-0.5">
                    <span>{isProformaInvoice ? 'مبلغ کل پیش‌فاکتور:' : 'مبلغ کل فاکتور:'}</span>
                    <span>{formatPrice(effectiveFinalTotal, settings.currency)}</span>
                  </div>
                  {effectivePaidAmount > 0 && (
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>مبلغ پرداخت‌شده:</span>
                      <span>{formatPrice(effectivePaidAmount, settings.currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-xs pt-1 border-t border-slate-300">
                    <span>مبلغ مانده قابل پرداخت:</span>
                    <span>
                      {remainingPayable > 0
                        ? formatPrice(remainingPayable, settings.currency)
                        : `${formatPrice(0, settings.currency)} (تسویه)`}
                    </span>
                  </div>
                  {/* روش پرداخت فیش */}
                  <div className="pt-1.5 border-t border-dotted border-slate-300 text-[10px] text-slate-700">
                    <div>
                      روش پرداخت: <strong>
                        {currentInvoice.paymentMethod === 'cheque' 
                          ? 'چک' 
                          : currentInvoice.paymentMethod === 'cash' 
                          ? 'نقدی' 
                          : currentInvoice.paymentMethod === 'transfer' 
                          ? 'واریز به حساب' 
                          : currentInvoice.paymentMethod === 'pos' 
                          ? 'کارتخوان' 
                          : 'دفتری'}
                      </strong>
                    </div>
                    {currentInvoice.paymentMethod === 'cheque' && currentInvoice.chequeNumber && (
                      <div className="text-[9px] text-slate-600">
                        چک: {currentInvoice.chequeNumber} {currentInvoice.chequeDueDate ? `(سررسید: ${currentInvoice.chequeDueDate})` : ''}
                      </div>
                    )}
                    {currentInvoice.paymentMethod === 'transfer' && currentInvoice.transferDescription && (
                      <div className="text-[9px] text-slate-600">
                        پیگیری: {currentInvoice.transferDescription}
                      </div>
                    )}
                  </div>
                </div>

                <div className="text-[10px] text-slate-500 pt-1">
                  {settings.invoiceFooterText || 'از خرید شما متشکریم'}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Modal Bottom Actions (Hidden on Print) */}
        <div className="no-print bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 px-6 py-3 flex items-center justify-between shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            برای ذخیره فایل PDF، در پنجره چاپگر مقصد را بر روی <strong>Save as PDF</strong> قرار دهید.
          </span>
          <div className="flex items-center gap-2">
            <button
              id="modal-bottom-cancel-btn"
              onClick={onClose}
              className="px-4 py-1.5 text-xs text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
            >
              بستن
            </button>
            <button
              id="modal-bottom-print-btn"
              onClick={handlePrint}
              className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ فاکتور</span>
            </button>
          </div>
        </div>
      </div>

      {/* SOCIAL MEDIA & MESSENGERS MODAL */}
      {showSocialModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs font-['Vazirmatn']">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Social Modal Header */}
            <div className="bg-slate-900 dark:bg-slate-800 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-sky-400" />
                <h3 className="font-bold text-sm">ارسال فاکتور به شبکه‌های اجتماعی و پیام‌رسان‌ها</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSocialModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* PRIMARY OPTION: ONLINE WEB INVOICE (RECOMMENDED - ZERO DOWNLOAD REQUIRED) */}
              <div className="bg-gradient-to-r from-indigo-50 dark:from-indigo-950/50 via-sky-50 dark:via-sky-950/40 to-indigo-50 dark:to-indigo-950/40 border-2 border-indigo-200/90 rounded-2xl p-4 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                      <Globe className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-900 dark:text-slate-100">
                        نسخه تحت وب فاکتور برای مشتری
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        مشاهده فوری و آنلاین فاکتور در مرورگر مشتری بدون نیاز به دانلود فایل
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-bold px-2 py-0.5 rounded-full border border-emerald-300 dark:border-emerald-700/80 shrink-0">
                    ویژه مشتریان
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSocialModal(false);
                      setIsShareLinkModalOpen(true);
                    }}
                    className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 active:scale-98 text-white py-2.5 px-3 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                  >
                    <Globe className="w-4 h-4" />
                    <span>مدیریت و ارسال لینک تحت وب</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const shareToken = activeInvoice.shareLink?.token;
                      if (shareToken) {
                        const url = StorageService.buildInvoicePublicUrl(shareToken, settings.webInvoiceCustomDomain);
                        navigator.clipboard.writeText(url).then(() => showToast('پیوند آنلاین کپی شد.'));
                      } else {
                        setShowSocialModal(false);
                        setIsShareLinkModalOpen(true);
                      }
                    }}
                    className="flex items-center justify-center gap-1.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 active:scale-98 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 py-2.5 px-3 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    <span>کپی مستقیم لینک مشتری</span>
                  </button>
                </div>
              </div>

              {/* PRIMARY: DIRECT PDF SHARE & DOWNLOAD (REMAINS EXACTLY AS PDF) */}
              <div className="bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/70 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileDown className="w-4 h-4 text-sky-700 dark:text-sky-300 shrink-0" />
                    <span className="text-xs font-bold text-sky-950 dark:text-sky-200">
                      ارسال فاکتور به صورت فایل PDF
                    </span>
                  </div>
                  <span className="text-[10px] bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 font-bold px-2 py-0.5 rounded">
                    سند رسمی دیجیتال
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 bg-white/90 dark:bg-slate-900/90 p-2 rounded-lg border border-sky-200 dark:border-sky-800/70 text-[11px]">
                  <span className="text-slate-700 dark:text-slate-200 font-medium">قالب اعمال شده روی فایل PDF:</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setTemplate('simple')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer transition-all ${
                        template === 'simple'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      ساده و خوانا
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplate('standard')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer transition-all ${
                        template === 'standard'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      فروشگاهی
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplate('official')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer transition-all ${
                        template === 'official'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      رسمی
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    id="invoice-share-pdf-direct-btn"
                    onClick={handleSharePdfDirectly}
                    disabled={isExportingPdf}
                    className="flex items-center justify-center gap-2 bg-sky-600 hover:bg-sky-700 active:scale-98 disabled:opacity-60 text-white py-2.5 px-3 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                  >
                    {isExportingPdf ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>در حال آماده‌سازی PDF...</span>
                      </>
                    ) : (
                      <>
                        <Share2 className="w-4 h-4" />
                        <span>📲 اشتراک‌گذاری فایل PDF</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    id="invoice-modal-download-pdf-btn"
                    onClick={handleExportPdf}
                    disabled={isExportingPdf}
                    className="flex items-center justify-center gap-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-98 disabled:opacity-60 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 py-2.5 px-3 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
                  >
                    {isExportingPdf ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-rose-600 dark:text-rose-400" />
                        <span className="text-rose-700 dark:text-rose-300 font-bold">در حال ساخت و دانلود PDF...</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                        <span>دانلود مستقیم فایل PDF</span>
                      </>
                    )}
                  </button>

                  {/* Telegram Direct PDF Dispatch Button */}
                  <button
                    type="button"
                    id="invoice-send-telegram-pdf-btn"
                    onClick={() => setIsTelegramModalOpen(true)}
                    className="flex items-center justify-center gap-2 bg-[#229ED9] hover:bg-[#1C8AC2] active:scale-98 text-white py-2.5 px-3 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer sm:col-span-2"
                  >
                    <Send className="w-4 h-4" />
                    <span>✈️ ارسال مستقیم فایل PDF به تلگرام (ربات)</span>
                  </button>
                </div>
              </div>

              {/* QUICK MESSENGERS LIST (TEXT ONLY) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    ارسال اختصاصی به پیام‌رسان‌ها (بصورت متنی):
                  </span>
                  <span className="text-[10px] text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded-full font-medium border border-indigo-200 dark:border-indigo-800/70">
                    متن آماده و سریع
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {/* WhatsApp */}
                  <button
                    type="button"
                    onClick={handleSendWhatsApp}
                    className="flex items-center justify-center gap-1.5 bg-[#25D366] hover:bg-[#1EBE5D] text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all active:scale-95 shadow-2xs"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>واتساپ (متنی)</span>
                  </button>

                  {/* Telegram */}
                  <button
                    type="button"
                    onClick={handleSendTelegram}
                    className="flex items-center justify-center gap-1.5 bg-[#229ED9] hover:bg-[#1C8AC2] text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all active:scale-95 shadow-2xs"
                  >
                    <Send className="w-4 h-4" />
                    <span>تلگرام (متنی)</span>
                  </button>

                  {/* Eitaa */}
                  <button
                    type="button"
                    onClick={handleSendEitaa}
                    className="flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all active:scale-95 shadow-2xs"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>ایتا (متنی)</span>
                  </button>

                  {/* Bale */}
                  <button
                    type="button"
                    onClick={handleSendBale}
                    className="flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all active:scale-95 shadow-2xs"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>بله (متنی)</span>
                  </button>

                  {/* Rubika */}
                  <button
                    type="button"
                    onClick={handleSendRubika}
                    className="flex items-center justify-center gap-1.5 bg-purple-600 hover:bg-purple-700 text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all active:scale-95 shadow-2xs"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>روبیکا (متنی)</span>
                  </button>

                  {/* SMS */}
                  <button
                    type="button"
                    onClick={handleSendSms}
                    className="flex items-center justify-center gap-1.5 bg-slate-700 hover:bg-slate-800 text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all active:scale-95 shadow-2xs"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>پیامک (SMS)</span>
                  </button>
                </div>
              </div>

              {/* COPY COMPLETE TEXT */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400">کپی متن خلاصه فاکتور در حافظه:</span>
                <button
                  type="button"
                  onClick={handleCopyText}
                  className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'کپی شد!' : 'کپی متن فاکتور'}</span>
                </button>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 px-5 py-3 flex justify-end">
              <button
                type="button"
                onClick={() => setShowSocialModal(false)}
                className="px-4 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
              >
                بستن پنجره
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Telegram Send PDF Modal */}
      {isTelegramModalOpen && (
        <TelegramSendPdfModal
          isOpen={isTelegramModalOpen}
          onClose={() => setIsTelegramModalOpen(false)}
          settings={settings}
          documentTitle={`فاکتور فروش شماره ${currentInvoice.invoiceNumber}`}
          defaultFilename={getInvoicePdfFilename(currentInvoice, { includeExtension: true })}
          defaultCaption={formatInvoiceTelegramCaption(currentInvoice, settings)}
          customerName={currentInvoice.customerName}
          pdfBlobGenerator={async () => {
            const filename = getInvoicePdfFilename(currentInvoice, { includeExtension: true });
            const invoiceQualityPreset = (settings?.pdfInvoiceQuality as any) || 'standard';
            return await generatePdfBlob('printable-invoice', filename, {
              pageSize,
              orientation,
              documentType: 'invoice',
              quality: invoiceQualityPreset,
              marginMm: currentPrintLayout.pageMarginMm,
              printLayout: currentPrintLayout,
            });
          }}
        />
      )}

      {/* Customer Web Share Link Management Modal */}
      {isShareLinkModalOpen && (
        <InvoiceShareLinkModal
          isOpen={isShareLinkModalOpen}
          invoice={currentInvoice}
          settings={settings}
          onClose={() => setIsShareLinkModalOpen(false)}
          onUpdateInvoice={(updated) => {
            setActiveInvoice(updated);
          }}
        />
      )}

      {/* Date Picker Modal */}
      {currentInvoice && (
        <InvoiceDateModal
          isOpen={isDateModalOpen}
          currentDate={currentInvoice.date}
          invoiceNumber={currentInvoice.invoiceNumber}
          isProforma={currentInvoice.isProforma}
          onSave={(newDate) => {
            const updated = { ...currentInvoice, date: newDate };
            StorageService.updateInvoice(updated);
            setActiveInvoice(updated);
            setNotification(`تاریخ فاکتور به ${toPersianDigits(newDate)} تغییر یافت.`);
            setTimeout(() => setNotification(null), 3500);
          }}
          onClose={() => setIsDateModalOpen(false)}
        />
      )}
    </div>
  );
};
