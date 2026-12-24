import React, { useState, useEffect, useMemo } from 'react';
import { Invoice, StoreSettings } from '../types';
import { formatPrice, toPersianDigits, getCurrentJalaliDate, cleanInvoiceNotes } from '../utils/jalali';
import { exportElementToPdf, exportElementToJpg, printElementDirectly, generatePdfBlob, generateJpgBlob, getInvoicePdfFilename, getInvoiceJpgFilename } from '../utils/pdfHelper';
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
  ImageDown,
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
  const [isExportingJpg, setIsExportingJpg] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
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

  const officialTaxPercent = Math.min(100, Math.max(0, Number(activeSettings.officialTaxPercent ?? activeSettings.taxPercent ?? 10) || 0));
  const autoApplyOfficialTax = activeSettings.autoApplyOfficialTax !== false;
  const isOfficial = currentTemplate === 'official';
  const effectivePrintLayout =
    currentTemplate !== 'thermal'
      ? {
          ...currentPrintLayout,
          tableZebraStriping: false,
          tableZebraBg: currentPrintLayout.tableBodyBg || '#ffffff',
        }
      : currentPrintLayout;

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
  const totalQuantity = currentInvoice.items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  const displayFooterNotes = cleanInvoiceNotes(currentPrintLayout.customFooterNotes || activeSettings.invoiceFooterText) || 'از اعتماد و همکاری شما صمیمانه متشکریم.';

  const handlePrint = () => {
    if (isPrinting) return;
    setIsPrinting(true);

    const docTitle = currentInvoice.isProforma
      ? `پیش‌فاکتور فروش شماره ${currentInvoice.invoiceNumber} (${currentTemplate === 'thermal' ? 'حرارتی ۸۰ میلی‌متر' : `${pageSize.toUpperCase()} ${orientation === 'portrait' ? 'عمودی' : 'افقی'}`})`
      : `فاکتور فروش شماره ${currentInvoice.invoiceNumber} (${currentTemplate === 'thermal' ? 'حرارتی ۸۰ میلی‌متر' : `${pageSize.toUpperCase()} ${orientation === 'portrait' ? 'عمودی' : 'افقی'}`})`;

    const printOptions = {
      pageSize: currentTemplate === 'thermal' ? ('thermal' as const) : pageSize,
      orientation: currentTemplate === 'thermal' ? ('portrait' as const) : orientation,
      documentType: 'invoice' as const,
      marginMm: currentTemplate === 'thermal' ? 2 : currentPrintLayout.pageMarginMm,
      printLayout: effectivePrintLayout,
      title: docTitle,
      author: creatorInfo.hasCreator ? creatorInfo.name : settings.storeName,
      creator: creatorInfo.hasCreator ? creatorInfo.name : settings.storeName,
      onPrintFinished: () => {
        setIsPrinting(false);
      },
      onPrintBlocked: async () => {
        try {
          const filename = getInvoicePdfFilename(currentInvoice);
          const res = await exportElementToPdf('printable-invoice', filename, {
            pageSize: currentTemplate === 'thermal' ? ('thermal' as const) : pageSize,
            orientation: currentTemplate === 'thermal' ? ('portrait' as const) : orientation,
            documentType: 'invoice',
            marginMm: currentTemplate === 'thermal' ? 2 : currentPrintLayout.pageMarginMm,
            printLayout: effectivePrintLayout,
            author: creatorInfo.hasCreator ? creatorInfo.name : settings.storeName,
            creator: creatorInfo.hasCreator ? creatorInfo.name : settings.storeName,
          });
          if (res.success) {
            showToast('پنجره چاپ مستقیم توسط مرورگر مسدود است؛ نسخه PDF آماده چاپ دانلود شد.');
          } else {
            showToast(res.error || 'خطا در آماده‌سازی خروجی چاپ');
          }
        } finally {
          setIsPrinting(false);
        }
      },
    };

    const ok = printElementDirectly('printable-invoice', printOptions);
    if (!ok) {
      setIsPrinting(false);
    }
  };

  const handleExportPdf = async () => {
    try {
      setIsExportingPdf(true);
      // Yield to browser paint cycle so loading spinner and feedback appear instantly (0ms delay)
      await new Promise((resolve) => setTimeout(resolve, 25));
      const filename = getInvoicePdfFilename(currentInvoice);
      await exportElementToPdf('printable-invoice', filename, {
        pageSize: currentTemplate === 'thermal' ? ('thermal' as const) : pageSize,
        orientation: currentTemplate === 'thermal' ? ('portrait' as const) : orientation,
        documentType: 'invoice',
        marginMm: currentTemplate === 'thermal' ? 2 : currentPrintLayout.pageMarginMm,
        printLayout: effectivePrintLayout,
        author: creatorInfo.hasCreator ? creatorInfo.name : settings.storeName,
        creator: creatorInfo.hasCreator ? creatorInfo.name : settings.storeName,
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportJpg = async () => {
    try {
      setIsExportingJpg(true);
      await new Promise((resolve) => setTimeout(resolve, 25));
      const filename = getInvoiceJpgFilename(currentInvoice, { includeExtension: true });
      const { success, error } = await exportElementToJpg('printable-invoice', filename, {
        pageSize: currentTemplate === 'thermal' ? ('thermal' as const) : pageSize,
        orientation: currentTemplate === 'thermal' ? ('portrait' as const) : orientation,
        documentType: 'invoice',
        marginMm: currentTemplate === 'thermal' ? 2 : currentPrintLayout.pageMarginMm,
        printLayout: effectivePrintLayout,
      });
      if (success) {
        showToast('تصویر JPG فاکتور با موفقیت دانلود شد.');
      } else {
        showToast(error || 'خطا در تولید فایل JPG');
      }
    } finally {
      setIsExportingJpg(false);
    }
  };

  const handleShareJpgDirectly = async () => {
    setIsExportingJpg(true);
    try {
      const filename = getInvoiceJpgFilename(currentInvoice, { includeExtension: true });
      const { success, blob, file, error } = await generateJpgBlob('printable-invoice', filename, {
        pageSize: currentTemplate === 'thermal' ? ('thermal' as const) : pageSize,
        orientation: currentTemplate === 'thermal' ? ('portrait' as const) : orientation,
        documentType: 'invoice',
        marginMm: currentTemplate === 'thermal' ? 2 : currentPrintLayout.pageMarginMm,
        printLayout: effectivePrintLayout,
      });
      if (!success || (!file && !blob)) {
        showToast(error || 'خطا در تولید تصویر JPG');
        return;
      }
      const shareFile = file || new File([blob!], filename, { type: 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [shareFile] })) {
        await navigator.share({
          files: [shareFile],
          title: currentInvoice.isProforma ? `پیش‌فاکتور شماره ${toPersianDigits(currentInvoice.invoiceNumber)}` : `فاکتور شماره ${toPersianDigits(currentInvoice.invoiceNumber)}`,
          text: `تصویر ${currentInvoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} برای ${currentInvoice.customerName}`,
        });
        showToast('تصویر JPG فاکتور با موفقیت به اشتراک گذاشته شد.');
      } else {
        const url = URL.createObjectURL(shareFile);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('تصویر JPG دانلود شد و آماده ارسال در پیام‌رسان‌هاست.');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error(err);
        showToast('خطا در اشتراک‌گذاری تصویر JPG');
      }
    } finally {
      setIsExportingJpg(false);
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
        pageSize: currentTemplate === 'thermal' ? ('thermal' as const) : pageSize,
        orientation: currentTemplate === 'thermal' ? ('portrait' as const) : orientation,
        documentType: 'invoice',
        marginMm: currentTemplate === 'thermal' ? 2 : currentPrintLayout.pageMarginMm,
        printLayout: effectivePrintLayout,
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
        setTimeout(() => URL.revokeObjectURL(url), 1500);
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
          <div className="bg-slate-900 dark:bg-slate-800 text-white px-2.5 sm:px-5 py-2 sm:py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-800">
            {/* Title & Document Badges */}
            <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto">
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

            {/* Top Essential Action Buttons (PDF, JPG, Print, Close) - Full tap targets on mobile, compact row on desktop */}
            <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto">
              {/* PDF Export Button */}
              <button
                type="button"
                id="modal-pdf-btn"
                onClick={handleExportPdf}
                disabled={isExportingPdf || isExportingJpg}
                title="دانلود فایل PDF فاکتور"
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1 bg-rose-700 hover:bg-rose-600 disabled:opacity-60 text-white px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 shrink-0"
              >
                {isExportingPdf ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span className="hidden sm:inline">در حال ساخت...</span>
                  </>
                ) : (
                  <>
                    <FileDown className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </>
                )}
              </button>

              {/* JPG Export Button */}
              <button
                type="button"
                id="modal-jpg-btn"
                onClick={handleExportJpg}
                disabled={isExportingJpg || isExportingPdf}
                title="دانلود تصویر JPG فاکتور"
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1 bg-sky-700 hover:bg-sky-600 disabled:opacity-60 text-white px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 shrink-0"
              >
                {isExportingJpg ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span className="hidden sm:inline">در حال ساخت...</span>
                  </>
                ) : (
                  <>
                    <ImageDown className="w-3.5 h-3.5" />
                    <span>JPG</span>
                  </>
                )}
              </button>

              {/* Print Button (High priority) */}
              <button
                type="button"
                id="modal-print-btn"
                onClick={handlePrint}
                disabled={isPrinting}
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1 bg-emerald-600 hover:bg-emerald-500 active:scale-95 disabled:opacity-70 text-white px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs shrink-0"
                title="چاپ مستقیم فاکتور"
              >
                {isPrinting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span className="hidden sm:inline">در حال چاپ...</span>
                  </>
                ) : (
                  <>
                    <Printer className="w-3.5 h-3.5" />
                    <span>چاپ</span>
                  </>
                )}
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

          {/* Tier 2: Clean, Decluttered Controls & Quick Social Bar */}
          <div className="bg-slate-800/95 border-b border-slate-700/80 px-2.5 sm:px-3.5 py-1.5 text-slate-200 overflow-x-auto">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2 min-w-0">

              {/* Right Group: Template & Paper Setup */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-start gap-1.5 w-full sm:w-auto shrink-0">
                {/* Templates */}
                <div className="flex sm:inline-flex items-center bg-slate-900/90 rounded-lg p-0.5 border border-slate-700/60 w-full sm:w-auto justify-between sm:justify-start">
                  {settings.enableStandardTemplate !== false && (
                    <button
                      id="modal-tpl-standard"
                      type="button"
                      onClick={() => setTemplate('standard')}
                      className={`flex-1 sm:flex-initial px-2 py-1 rounded-md transition-all cursor-pointer text-[11px] font-medium whitespace-nowrap text-center ${
                        currentTemplate === 'standard' ? 'bg-emerald-600 text-white font-bold' : 'text-slate-300 hover:text-white'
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
                      className={`flex-1 sm:flex-initial px-2 py-1 rounded-md transition-all cursor-pointer text-[11px] font-medium whitespace-nowrap text-center ${
                        currentTemplate === 'simple' ? 'bg-emerald-600 text-white font-bold' : 'text-slate-300 hover:text-white'
                      }`}
                      title="قالب ساده و خوانا"
                    >
                      ساده
                    </button>
                  )}
                  {settings.enableOfficialTemplate !== false && (
                    <button
                      id="modal-tpl-official"
                      type="button"
                      onClick={() => setTemplate('official')}
                      className={`flex-1 sm:flex-initial px-2 py-1 rounded-md transition-all cursor-pointer text-[11px] font-medium whitespace-nowrap text-center ${
                        currentTemplate === 'official' ? 'bg-emerald-600 text-white font-bold' : 'text-slate-300 hover:text-white'
                      }`}
                      title={`قالب رسمی (${toPersianDigits(effectiveTaxRate > 0 ? effectiveTaxRate : officialTaxPercent)}٪ ارزش افزوده)`}
                    >
                      رسمی ({toPersianDigits(effectiveTaxRate > 0 ? effectiveTaxRate : officialTaxPercent)}٪)
                    </button>
                  )}
                  {settings.enableThermalTemplate !== false && (
                    <button
                      id="modal-tpl-thermal"
                      type="button"
                      onClick={() => setTemplate('thermal')}
                      className={`flex-1 sm:flex-initial px-2 py-1 rounded-md transition-all cursor-pointer text-[11px] font-medium whitespace-nowrap text-center ${
                        currentTemplate === 'thermal' ? 'bg-emerald-600 text-white font-bold' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      حرارتی
                    </button>
                  )}
                </div>

                {/* Paper Size & Single Orientation Toggle */}
                {currentTemplate !== 'thermal' && (
                  <div className="flex sm:inline-flex items-center justify-between sm:justify-start gap-1.5 w-full sm:w-auto shrink-0">
                    <div className="inline-flex items-center bg-slate-900/90 rounded-lg p-0.5 border border-slate-700/60 flex-1 sm:flex-initial justify-center">
                      <button
                        type="button"
                        id="invoice-size-a4-btn"
                        onClick={() => setPageSize('a4')}
                        className={`flex-1 sm:flex-initial px-2 sm:px-1.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                          pageSize === 'a4' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        A4
                      </button>
                      <button
                        type="button"
                        id="invoice-size-a5-btn"
                        onClick={() => setPageSize('a5')}
                        className={`flex-1 sm:flex-initial px-2 sm:px-1.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                          pageSize === 'a5' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        A5
                      </button>
                    </div>

                    <button
                      type="button"
                      id={orientation === 'portrait' ? 'invoice-orientation-portrait-btn' : 'invoice-orientation-landscape-btn'}
                      onClick={() => setOrientation((prev) => (prev === 'portrait' ? 'landscape' : 'portrait'))}
                      className="flex-1 sm:flex-initial px-2 py-1 rounded-lg bg-slate-900/90 hover:bg-slate-700 border border-slate-700/60 text-slate-200 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap text-center"
                      title="تغییر جهت صفحه (عمودی / افقی)"
                    >
                      {orientation === 'portrait' ? 'عمودی' : 'افقی'}
                    </button>

                    <button
                      type="button"
                      id="invoice-table-dimensions-btn"
                      onClick={() => setIsDimensionsPanelOpen((prev) => !prev)}
                      className={`flex-1 sm:flex-initial justify-center px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1 border ${
                        isDimensionsPanelOpen
                          ? 'bg-emerald-600 border-emerald-500 text-white'
                          : 'bg-slate-900/90 border-slate-700/60 text-slate-300 hover:text-white hover:bg-slate-700'
                      }`}
                      title="تنظیم ابعاد و فونت جدول"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span className="sm:hidden md:inline">جدول</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Left Group: Document Actions & 1-Click Social Sharing */}
              <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1 w-full sm:w-auto shrink-0">
                {isProformaInvoice && onConvertProforma && (
                  <button
                    type="button"
                    id="modal-convert-proforma-btn"
                    onClick={() => onConvertProforma(currentInvoice)}
                    className="flex items-center justify-center gap-1 bg-indigo-600 hover:bg-indigo-500 text-white px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="تبدیل به فاکتور رسمی"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>تبدیل</span>
                  </button>
                )}

                {onEditInvoice && (
                  <button
                    type="button"
                    id="modal-edit-invoice-btn"
                    onClick={() => {
                      onClose();
                      onEditInvoice(currentInvoice);
                    }}
                    title={currentInvoice.isProforma ? 'ویرایش پیش‌فاکتور' : 'ویرایش فاکتور'}
                    className="flex items-center justify-center gap-1 text-slate-300 hover:text-white bg-slate-900/60 sm:bg-transparent hover:bg-slate-700/80 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span className="sm:hidden lg:inline">ویرایش</span>
                  </button>
                )}

                <div className="hidden sm:block h-4 w-px bg-slate-700/80 mx-0.5 shrink-0" />

                {/* 1-Click WhatsApp */}
                <button
                  type="button"
                  id="invoice-header-whatsapp-btn"
                  onClick={handleSendWhatsApp}
                  title="ارسال سریع به واتساپ"
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-1 bg-[#25D366]/15 hover:bg-[#25D366] text-[#4ADE80] hover:text-white px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>واتساپ</span>
                </button>

                {/* 1-Click Telegram PDF */}
                <button
                  type="button"
                  id="invoice-header-telegram-btn"
                  onClick={() => setIsTelegramModalOpen(true)}
                  title="ارسال مستقیم فایل به تلگرام"
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-1 bg-[#229ED9]/15 hover:bg-[#229ED9] text-[#38BDF8] hover:text-white px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>تلگرام</span>
                </button>

                {/* Online Customer Link */}
                {settings.webInvoiceEnabled !== false && (
                  <button
                    type="button"
                    id="invoice-header-weblink-btn"
                    onClick={() => setIsShareLinkModalOpen(true)}
                    title="لینک آنلاین برای مشتری"
                    className="flex items-center justify-center gap-1 text-slate-300 hover:text-white bg-slate-900/60 sm:bg-transparent hover:bg-slate-700/80 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Globe className="w-3.5 h-3.5 text-indigo-400" />
                    <span className="hidden xl:inline">لینک</span>
                  </button>
                )}

                {/* Unified Easy Share Modal (JPG, PDF, Eitaa, Bale, Rubika, SMS) */}
                <button
                  type="button"
                  id="invoice-header-social-btn"
                  onClick={() => setShowSocialModal(true)}
                  title="سایر شبکه‌ها و ارسال تصویر یا PDF"
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-1 bg-slate-700/80 hover:bg-sky-600 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>ارسال</span>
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
            template={currentTemplate}
          />
        </div>

        {/* Dynamic Paper Format & Orientation Styles for Invoices */}
        {currentTemplate !== 'thermal' && (
          <style>{`
            ${getPrintLayoutCssRules('#printable-invoice, .standard-invoice-layout, .simple-invoice-layout', effectivePrintLayout)}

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
                border-width: 0 !important;
                outline: none !important;
                box-shadow: none !important;
                padding: 0 0 ${isA5 ? '7mm' : '11mm'} 0 !important;
                margin: 0 !important;
                width: 100% !important;
                max-width: none !important;
                min-height: auto !important;
                height: auto !important;
                background: white !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
                page-break-inside: auto !important;
                page-break-after: auto !important;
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
              border: none !important;
              border-width: 0 !important;
              outline: none !important;
              box-shadow: none !important;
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
            }
            #printable-invoice table th {
              vertical-align: middle !important;
              box-sizing: border-box !important;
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
            #printable-invoice table tbody tr,
            #printable-invoice table tbody tr:nth-child(even) {
              height: ${liveRowMinH}px !important;
              page-break-inside: avoid !important;
              break-inside: avoid !important;
              background-color: ${effectivePrintLayout.tableBodyBg || '#ffffff'} !important;
              background: ${effectivePrintLayout.tableBodyBg || '#ffffff'} !important;
            }
            #printable-invoice table tbody td {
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
            #printable-invoice table tfoot td {
              padding-top: ${liveRowPy}px !important;
              padding-bottom: ${liveRowPy}px !important;
              padding-left: ${liveCellPx}px !important;
              padding-right: ${liveCellPx}px !important;
              vertical-align: middle !important;
              font-size: ${liveTableBodyFontSize}px !important;
            }
            #printable-invoice .invoice-header h1,
            #printable-invoice .invoice-header h2 {
              font-size: ${liveHeaderTitleSize}px !important;
            }
            #printable-invoice .invoice-meta,
            #printable-invoice .customer-info-bar,
            #printable-invoice .invoice-customer-card,
            #printable-invoice .invoice-parties {
              font-size: ${liveHeaderMetaSize}px !important;
            }
            #printable-invoice .invoice-totals-box,
            #printable-invoice .invoice-totals-box * {
              font-size: ${liveTotalsSize}px !important;
            }
            #printable-invoice .invoice-totals-box .invoice-totals-meta,
            #printable-invoice .invoice-totals-box .invoice-totals-meta * {
              font-size: ${Math.max(9, liveTotalsSize - 2)}px !important;
            }
            #printable-invoice .invoice-totals-box .invoice-payable-highlight,
            #printable-invoice .invoice-totals-box .invoice-payable-highlight * {
              font-size: ${Math.min(20, liveTotalsSize + 1)}px !important;
              background-color: #ffffff !important;
              color: #000000 !important;
              font-weight: 900 !important;
            }
            #printable-invoice .invoice-notes,
            #printable-invoice .invoice-footer-terms {
              font-size: ${liveNotesSize}px !important;
            }

            /* === A4 PORTRAIT === */
            #printable-invoice.paper-a4.paper-portrait {
              width: 100% !important;
              max-width: 820px !important;
              min-height: 1173px !important;
              padding: 20px 24px 40px 24px !important;
              font-size: ${liveBaseFontSize}px !important;
            }

            /* === A4 LANDSCAPE === */
            #printable-invoice.paper-a4.paper-landscape {
              width: 100% !important;
              max-width: 1180px !important;
              min-height: 825px !important;
              padding: 16px 22px 32px 22px !important;
              font-size: ${liveBaseFontSize}px !important;
            }
            #printable-invoice.paper-a4.paper-landscape .invoice-signatures {
              padding-top: 8px !important;
            }

            /* === A5 PORTRAIT === */
            #printable-invoice.paper-a5.paper-portrait {
              width: 100% !important;
              max-width: 620px !important;
              min-height: 891px !important;
              padding: 14px 16px 28px 16px !important;
              font-size: ${liveBaseFontSize}px !important;
              line-height: 1.35 !important;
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
              min-height: 626px !important;
              padding: 12px 16px 24px 16px !important;
              font-size: ${liveBaseFontSize}px !important;
              line-height: 1.3 !important;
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

        {/* Dedicated 80mm Thermal Receipt Print Styles */}
        {currentTemplate === 'thermal' && (
          <style>{`
            @media print {
              @page {
                size: 80mm auto !important;
                margin: 2mm !important;
              }
              body {
                background: #ffffff !important;
                color: #000000 !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              #printable-invoice {
                width: 76mm !important;
                max-width: 76mm !important;
                margin: 0 auto !important;
                padding: 2mm !important;
                background: #ffffff !important;
                color: #000000 !important;
                border: none !important;
                box-shadow: none !important;
              }
            }
            #printable-invoice.thermal-receipt-layout,
            #printable-invoice.thermal-receipt-layout * {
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

              {/* Quick dimension & font action buttons right above sheet (2x2 balanced grid on mobile, compact row on desktop) */}
              <div className="grid grid-cols-2 sm:flex sm:items-center sm:flex-wrap gap-1.5 w-full sm:w-auto">
                {/* Quick Font Size Controls */}
                <div className="flex sm:inline-flex items-center justify-between sm:justify-start gap-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-1 sm:py-0.5 shadow-3xs text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">سایز قلم:</span>
                  <div className="inline-flex items-center gap-1">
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
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-100 px-0.5">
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
                </div>

                {/* Quick Row Height Controls */}
                <div className="flex sm:inline-flex items-center justify-between sm:justify-start gap-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-1 sm:py-0.5 shadow-3xs text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">ارتفاع ردیف:</span>
                  <div className="inline-flex items-center gap-1">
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
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-100 px-0.5">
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
                </div>

                {/* Quick Toggle Discount Column */}
                <button
                  type="button"
                  id="invoice-toggle-discount-col-btn"
                  onClick={() => {
                    const nextVal = currentPrintLayout.showItemDiscountCol === false;
                    const nextLayout: PrintLayoutSettings = {
                      ...currentPrintLayout,
                      showItemDiscountCol: nextVal,
                    };
                    setCurrentPrintLayout(nextLayout);
                    const updatedSettings = {
                      ...activeSettings,
                      printLayout: nextLayout,
                    };
                    StorageService.saveSettings(updatedSettings);
                    setActiveSettings(updatedSettings);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer shadow-3xs whitespace-nowrap ${
                    currentPrintLayout.showItemDiscountCol !== false
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/70'
                      : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  title={currentPrintLayout.showItemDiscountCol !== false ? 'کلیک برای حذف ستون تخفیف از جدول' : 'کلیک برای افزودن ستون تخفیف به جدول'}
                >
                  <span className={`w-2 h-2 rounded-full shrink-0 ${currentPrintLayout.showItemDiscountCol !== false ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  <span>{currentPrintLayout.showItemDiscountCol !== false ? 'ستون تخفیف: نمایش' : 'ستون تخفیف: حذف'}</span>
                </button>

                {/* Full Dimensions & Typography Panel Toggle */}
                <button
                  type="button"
                  onClick={() => setIsDimensionsPanelOpen((prev) => !prev)}
                  className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-lg border font-bold text-[11px] sm:text-xs transition-all cursor-pointer shadow-2xs whitespace-nowrap ${
                    isDimensionsPanelOpen
                      ? 'bg-emerald-600 border-emerald-500 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border-slate-300 dark:border-slate-600 hover:border-emerald-400 dark:hover:border-emerald-600 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300'
                  }`}
                  title="باز کردن پنل کامل تنظیم ارتفاع، ابعاد و فونت‌ها"
                >
                  <SlidersHorizontal className={`w-3.5 h-3.5 shrink-0 ${isDimensionsPanelOpen ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`} />
                  <span className="sm:hidden">{isDimensionsPanelOpen ? 'بستن تنظیمات' : 'ابعاد و فونت'}</span>
                  <span className="hidden sm:inline">{isDimensionsPanelOpen ? 'بستن تنظیمات ابعاد' : 'تنظیمات پیشرفته ابعاد و فونت'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Paper Container */}
          <div
            id="printable-invoice"
            style={{
              ...(currentTemplate !== 'thermal' ? getPrintLayoutCssVariables(effectivePrintLayout, pageSize, orientation) : {}),
              backgroundColor: currentTemplate === 'thermal' ? '#ffffff' : (currentPrintLayout.pageBgColor || '#ffffff'),
              background: currentTemplate === 'thermal' ? '#ffffff' : (currentPrintLayout.pageBgColor || '#ffffff')
            }}
            className={`print-container shadow-none print:shadow-none print:border-none border-0 transition-all flex flex-col justify-between ${
              currentTemplate === 'thermal'
                ? 'thermal-receipt-layout w-full max-w-[320px] p-3 text-[12px] text-black bg-white mx-auto'
                : `w-full transition-all text-slate-900 ${isA5 ? 'paper-a5' : 'paper-a4'} ${
                    isLandscape ? 'paper-landscape' : 'paper-portrait'
                  }`
            }`}
          >
            {/* TEMPLATE: SIMPLE & HIGH READABILITY */}
            {currentTemplate === 'simple' ? (
              <SimpleInvoiceLayout 
                invoice={currentInvoice} 
                settings={{ ...activeSettings, printLayout: effectivePrintLayout }} 
                pageSize={pageSize}
                orientation={orientation}
              />
            ) : currentTemplate !== 'thermal' ? (
              /* TEMPLATE: STANDARD OR OFFICIAL */
              <div 
                className={`standard-invoice-layout ${isOfficial ? 'official-invoice-layout' : 'store-standard-invoice-layout'} bg-white text-slate-900 h-full flex-1 flex flex-col justify-between w-full border-0 outline-none ${
                  isA5Landscape ? 'space-y-1.5' : isA5 ? 'space-y-2' : 'space-y-3.5'
                }`}
                style={{ backgroundColor: currentPrintLayout.pageBgColor || '#ffffff', border: 'none', borderWidth: '0px', outline: 'none' }}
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
                        <div className="hidden sm:block sm:w-1/3"></div>

                        {/* Center: Title centered */}
                        <div className="flex-1 text-center">
                          <h1 className={`font-black text-slate-900 tracking-wide ${isA5 ? 'text-sm' : 'text-lg'}`}>
                            {currentInvoice.isProforma ? 'پیش‌فاکتور فروش' : 'فاکتور فروش'}
                          </h1>
                        </div>

                        {/* Left: Date & Invoice Number in one single line on the top-left */}
                        <div className="w-auto sm:w-1/3 flex justify-end text-left shrink-0">
                          <div className={`invoice-meta flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-slate-700 font-bold ${isA5 ? 'text-[9.5px]' : 'text-xs'}`}>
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
                          {currentPrintLayout.showStoreLogo !== false && (
                            <div className="relative group shrink-0">
                              {(currentPrintLayout.customLogoUrl || activeSettings.logo) ? (
                                <img 
                                  src={currentPrintLayout.customLogoUrl || activeSettings.logo} 
                                  alt={activeSettings.storeName} 
                                  className={`object-contain bg-white rounded-lg border border-slate-200 shadow-2xs ${
                                    isA5 ? 'h-8 max-h-8 max-w-[80px]' : 'h-11 max-h-11 max-w-[120px]'
                                  }`}
                                  style={currentPrintLayout.logoHeight ? { height: `${currentPrintLayout.logoHeight}px`, maxHeight: `${currentPrintLayout.logoHeight}px` } : undefined}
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
                          )}

                          <div>
                            <h2 className={`font-extrabold text-slate-900 leading-tight ${isA5 ? 'text-base' : 'text-xl'}`}>
                              {activeSettings.storeName || 'فروشگاه سپهر'}
                            </h2>
                            {activeSettings.tagline && (
                              <p className={`text-slate-600 mt-0.5 ${isA5 ? 'text-[10px]' : 'text-xs'}`}>
                                {activeSettings.tagline}
                              </p>
                            )}
                            {/* Seller Phone & Mobile (آدرس از هدر حذف شد) */}
                            <div className={`flex flex-col gap-0.5 text-slate-600 pt-1 ${
                              isA5 ? 'text-[9.5px]' : 'text-[11px]'
                            }`}>
                              {(activeSettings.phone || activeSettings.mobile) && (
                                <span>
                                  تلفن: <strong className="text-slate-800 font-semibold">{toPersianDigits(activeSettings.phone || activeSettings.mobile)}</strong>
                                </span>
                              )}
                              {creatorInfo.hasCreator && creatorInfo.phone && (
                                <span>
                                  موبایل: <strong className="font-mono text-slate-800 font-semibold" dir="ltr">{toPersianDigits(creatorInfo.phone)}</strong>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Badge / Title */}
                        <div className="invoice-meta text-center sm:text-left self-center sm:self-auto shrink-0">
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
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Seller & Buyer Info Blocks */}
                  {currentTemplate === 'official' ? (
                    <div className={`invoice-parties space-y-2 ${isA5 ? 'text-[9px]' : 'text-xs'}`}>
                      {/* جدول مشخصات فروشنده رسمی */}
                      <div className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-2xs">
                        <div className={`bg-slate-100 font-black text-slate-900 border-b border-slate-300 flex items-center justify-between ${
                          isA5 ? 'px-2.5 py-1 text-[9.5px]' : 'px-3 py-1.5 text-xs'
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
                              <strong className="text-slate-900 font-bold break-words">{currentInvoice.sellerName || activeSettings.sellerName || activeSettings.storeName || '---'}</strong>
                            </div>
                            <div className="sm:col-span-4 print:col-span-4 flex items-baseline gap-1.5 min-w-0">
                              <span className="text-slate-500 font-medium shrink-0">شماره اقتصادی:</span>
                              <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">{toPersianDigits(currentInvoice.sellerEconomicCode || activeSettings.economicCode || '---')}</strong>
                            </div>
                            <div className="sm:col-span-3 print:col-span-3 flex items-baseline gap-1.5 min-w-0">
                              <span className="text-slate-500 font-medium shrink-0">شماره ثبت / ملی:</span>
                              <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">
                                {toPersianDigits(currentInvoice.sellerRegistrationNumber || activeSettings.registrationNumber || currentInvoice.sellerNationalCode || activeSettings.nationalCode || '---')}
                              </strong>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-x-3 gap-y-1 pt-1.5 border-t border-slate-200/80">
                            <div className="sm:col-span-6 print:col-span-6 flex items-baseline gap-1.5 min-w-0">
                              <span className="text-slate-500 font-medium shrink-0">نشانی:</span>
                              <span className="text-slate-800 font-medium break-words">{currentInvoice.sellerAddress || activeSettings.address || '---'}</span>
                            </div>
                            <div className="sm:col-span-3 print:col-span-3 flex items-baseline gap-1.5 min-w-0">
                              <span className="text-slate-500 font-medium shrink-0">کد پستی:</span>
                              <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">{toPersianDigits(currentInvoice.sellerPostalCode || activeSettings.postalCode || '---')}</strong>
                            </div>
                            <div className="sm:col-span-3 print:col-span-3 flex items-baseline gap-1.5 min-w-0">
                              <span className="text-slate-500 font-medium shrink-0">شماره تلفن:</span>
                              <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">{toPersianDigits(currentInvoice.sellerPhone || activeSettings.phone || activeSettings.mobile || '---')}</strong>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* جدول مشخصات خریدار رسمی */}
                      <div className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-2xs">
                        <div className={`bg-slate-100 font-black text-slate-900 border-b border-slate-300 flex items-center justify-between ${
                          isA5 ? 'px-2.5 py-1 text-[9.5px]' : 'px-3 py-1.5 text-xs'
                        }`}>
                          <span>مشخصات خریدار</span>
                        </div>
                        <div className={`text-slate-700 ${isA5 ? 'p-2 space-y-1.5 leading-snug' : 'p-2.5 space-y-1.5 leading-normal'}`}>
                          <div className="grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-x-3 gap-y-1">
                            <div className="sm:col-span-5 print:col-span-5 flex items-baseline gap-1.5 min-w-0">
                              <span className="text-slate-500 font-medium shrink-0">نام شخص حقیقی / حقوقی:</span>
                              <strong className="text-slate-900 font-bold break-words">{currentInvoice.customerName || 'مشتری محترم'}</strong>
                            </div>
                            <div className="sm:col-span-4 print:col-span-4 flex items-baseline gap-1.5 min-w-0">
                              <span className="text-slate-500 font-medium shrink-0">شماره اقتصادی / کد ملی:</span>
                              <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">{toPersianDigits(currentInvoice.customerNationalId || '---')}</strong>
                            </div>
                            <div className="sm:col-span-3 print:col-span-3 flex items-baseline gap-1.5 min-w-0">
                              <span className="text-slate-500 font-medium shrink-0">شماره تماس:</span>
                              <strong className="font-mono text-slate-900 font-bold tabular-nums" dir="ltr">{buyerMobile ? toPersianDigits(buyerMobile) : '---'}</strong>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-x-3 gap-y-1 pt-1.5 border-t border-slate-200/80">
                            <div className="sm:col-span-9 print:col-span-9 flex items-baseline gap-1.5 min-w-0">
                              <span className="text-slate-500 font-medium shrink-0">نشانی خریدار:</span>
                              <span className="text-slate-800 font-medium break-words">{currentInvoice.customerAddress || '---'}</span>
                            </div>
                            <div className="sm:col-span-3 print:col-span-3 flex items-baseline gap-1.5 min-w-0">
                              <span className="text-slate-500 font-medium shrink-0">روش پرداخت:</span>
                              <strong className="text-slate-900 font-bold">
                                {currentInvoice.paymentMethod === 'cash' ? 'نقدی' : currentInvoice.paymentMethod === 'pos' ? 'کارتخوان' : currentInvoice.paymentMethod === 'cheque' ? 'چک' : currentInvoice.paymentMethod === 'credit' ? 'نسیه' : 'انتقال بانکی'}
                              </strong>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Standard customer info bar */
                    <div className={`invoice-customer-card customer-info-bar bg-slate-50 border border-slate-300 rounded-lg flex flex-wrap justify-between items-center gap-x-4 gap-y-1 text-slate-700 ${isA5 ? 'p-1.5 text-[9.5px]' : 'p-2.5 text-xs'}`}>
                      <div><strong>خریدار:</strong> <span className="font-bold text-slate-900">{currentInvoice.customerName || 'مشتری محترم'}</span></div>
                      <div><strong>موبایل خریدار:</strong> <span className="font-mono text-slate-900 font-semibold">{buyerMobile ? toPersianDigits(buyerMobile) : '---'}</span></div>
                      {currentInvoice.customerNationalId && (
                        <div><strong>کد ملی / شناسه:</strong> <span className="font-mono text-slate-900">{toPersianDigits(currentInvoice.customerNationalId)}</span></div>
                      )}
                      {currentInvoice.dueDate && (
                        <div><strong>سررسید:</strong> <span className="font-mono text-slate-900 font-semibold">{toPersianDigits(currentInvoice.dueDate)}</span></div>
                      )}
                      {currentInvoice.customerAddress && <div className="max-w-full sm:max-w-[360px] break-words"><strong>نشانی:</strong> {currentInvoice.customerAddress}</div>}
                    </div>
                  )}
                </div>

                {/* ZONE 2: MIDDLE (Items Table - Anchored directly under header/buyer info) */}
                <div className="invoice-table-box overflow-x-auto flex-1 flex flex-col justify-start mb-auto py-1">
                  <table className="no-zebra print-table w-full text-right border-collapse text-xs border border-slate-300">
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
                          قیمت واحد ({activeSettings.currency})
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
                          {isOfficial ? `قیمت کل (${activeSettings.currency})` : `مبلغ کل (${activeSettings.currency})`}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {currentInvoice.items.map((item, idx) => {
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
                              className="border-l border-slate-200 text-left font-['Vazirmatn'] tabular-nums align-middle"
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
                                className="border-l border-slate-200 text-left text-slate-600 font-['Vazirmatn'] tabular-nums align-middle"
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
                            <td 
                              className="text-left font-bold text-slate-900 font-['Vazirmatn'] tabular-nums align-middle"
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

                {/* ZONE 3: BOTTOM (Payment & Signatures stacked on right, Totals on left) */}
                <div className={`shrink-0 ${
                  isOfficial
                    ? (isA5Landscape ? 'space-y-1.5' : isA5 ? 'space-y-2' : 'space-y-2.5')
                    : (isA5Landscape ? 'space-y-1.5 pb-1.5' : isA5 ? 'space-y-2 pb-2' : 'space-y-2.5 pb-4')
                }`}>
                  <div className="grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-3 items-stretch pt-1">
                    {/* Right Column: Payment Method + Notes on top, Buyer & Seller Signatures directly underneath */}
                    <div className={`${isA5 && !isLandscape ? 'sm:col-span-6 print:col-span-6' : 'sm:col-span-7 print:col-span-7'} flex flex-col justify-between gap-2.5`}>
                      {/* Notes, Payment Details & Cheque/Transfer Info */}
                      <div className={`flex-1 border border-slate-200 rounded-xl bg-slate-50/70 text-slate-700 flex flex-col justify-between space-y-2 ${isA5 ? 'p-2 text-[10px]' : 'p-2.5 text-xs'}`}>
                        <div className="space-y-1.5">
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
                                  <div className="leading-relaxed">{toPersianDigits(currentInvoice.transferDescription.replace(/فروشگاه/g, '').replace(/\s+/g, ' ').trim())}</div>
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
                            <div className="invoice-notes text-slate-800 leading-relaxed text-xs">
                              <strong className="text-slate-900 font-bold">توضیحات فاکتور:</strong>
                              <p className="mt-0.5 whitespace-pre-line font-medium leading-relaxed">{cleanInvoiceNotes(currentInvoice.notes)}</p>
                            </div>
                          )}
                        </div>

                        {currentPrintLayout.showTermsBlock !== false && displayFooterNotes && (
                          <p className="invoice-footer-terms text-[10.5px] text-slate-600 leading-relaxed border-t border-slate-200/80 pt-1">
                            {displayFooterNotes}
                          </p>
                        )}
                      </div>

                      {/* Signatures & Stamps directly underneath Payment Method box with maximum separation */}
                      {currentPrintLayout.showSignaturesBlock !== false && (
                        <div 
                          className={`invoice-signatures flex items-end justify-between gap-4 border border-slate-300 rounded-xl bg-slate-50/50 text-slate-600 ${
                            isA5 ? 'px-2.5 py-1.5 text-[10px]' : 'px-3 py-2 text-xs'
                          }`}
                          style={{ minHeight: `${Math.max(40, currentPrintLayout.signatureBoxHeight || (isA5 ? 48 : 60))}px` }}
                        >
                          <div className="border-t border-dashed border-slate-400 pt-1 text-right shrink-0">
                            <span className="font-bold text-slate-800 block">مهر و امضای خریدار</span>
                            <span className="text-[9px] text-slate-400 block">کالا صحیح و سالم تحویل گردید</span>
                          </div>
                          <div className="border-t border-dashed border-slate-400 pt-1 text-left shrink-0">
                            <span className="font-bold text-slate-800 block">مهر و امضای فروشنده</span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Left Column: Calculations Table */}
                    <div className={`${isA5 && !isLandscape ? 'sm:col-span-6 print:col-span-6' : 'sm:col-span-5 print:col-span-5'} flex flex-col`}>
                      <div className="invoice-totals-box h-full border border-slate-300 rounded-xl overflow-hidden text-xs bg-white flex flex-col justify-between shadow-2xs">
                        <div>
                          <div className={`invoice-totals-meta flex justify-between border-b border-slate-200 bg-slate-50/70 text-slate-600 ${isA5 ? 'p-1.5 text-[10px]' : 'p-2 text-[11px]'}`}>
                            <span>تعداد کل اقلام:</span>
                            <span className="font-bold text-slate-900 tabular-nums">{toPersianDigits(currentInvoice.items.length)} ردیف ({toPersianDigits(totalQuantity)} واحد)</span>
                          </div>
                          {(currentInvoice.totalDiscount > 0 || effectiveTaxAmount > 0) && (
                            <>
                              {(!isOfficial || currentInvoice.totalDiscount > 0) && (
                                <div className={`invoice-totals-meta flex justify-between border-b border-slate-200 bg-slate-50 ${isA5 ? 'p-1.5 text-[10px]' : 'p-2 text-xs'}`}>
                                  <span className="text-slate-600">جمع ناخالص اقلام:</span>
                                  <span className="font-semibold text-slate-800 tabular-nums">{formatPrice(currentInvoice.subtotal, activeSettings.currency)}</span>
                                </div>
                              )}
                              {currentInvoice.totalDiscount > 0 && (
                                <div className={`invoice-totals-meta flex justify-between border-b border-slate-200 text-rose-700 bg-white ${isA5 ? 'p-1.5 text-[10px]' : 'p-2 text-xs'}`}>
                                  <span>مجموع تخفیفات:</span>
                                  <span className="tabular-nums">-{formatPrice(currentInvoice.totalDiscount, activeSettings.currency)}</span>
                                </div>
                              )}
                              {isOfficial && effectiveTaxAmount > 0 && (
                                <div className={`invoice-totals-meta flex justify-between border-b border-slate-200 bg-slate-50 ${isA5 ? 'p-1.5 text-[10px]' : 'p-2 text-xs'}`}>
                                  <span className="text-slate-600">جمع قبل از ارزش افزوده:</span>
                                  <span className="font-semibold text-slate-800 tabular-nums">{formatPrice(taxableAmount, activeSettings.currency)}</span>
                                </div>
                              )}
                              {effectiveTaxAmount > 0 && (
                                <div className={`invoice-totals-meta flex justify-between border-b border-slate-200 bg-white ${isA5 ? 'p-1.5 text-[10px]' : 'p-2 text-xs'}`}>
                                  <span className="text-slate-600">
                                    مالیات و ارزش افزوده ({toPersianDigits(effectiveTaxRate)}٪):
                                  </span>
                                  <span className="font-semibold text-slate-800 tabular-nums">
                                    +{formatPrice(effectiveTaxAmount, activeSettings.currency)}
                                  </span>
                                </div>
                              )}
                            </>
                          )}
                        </div>

                        <div>
                          {/* خط اول: مبلغ کل فاکتور */}
                          <div className={`invoice-totals-meta flex justify-between items-center border-b border-slate-200 bg-slate-50 font-bold text-slate-800 ${isA5 ? 'p-2 text-[11px]' : 'p-2.5 text-xs'}`}>
                            <span>
                              {isOfficial
                                ? 'مبلغ کل با ارزش افزوده:'
                                : isProformaInvoice
                                ? 'مبلغ کل پیش‌فاکتور:'
                                : 'مبلغ کل فاکتور:'}
                            </span>
                            <span className="font-extrabold text-slate-900 tabular-nums">
                              {formatPrice(effectiveFinalTotal, activeSettings.currency)}
                            </span>
                          </div>

                          {/* خط بعدی: در صورت وجود مبلغ پرداخت‌شده */}
                          {effectivePaidAmount > 0 && (
                            <div className={`invoice-totals-meta flex justify-between items-center border-b border-slate-200 bg-emerald-50/80 text-emerald-900 font-semibold ${isA5 ? 'p-2 text-[11px]' : 'p-2.5 text-xs'}`}>
                              <span>مبلغ پرداخت‌شده:</span>
                              <span className="font-bold tabular-nums">
                                {formatPrice(effectivePaidAmount, activeSettings.currency)}
                              </span>
                            </div>
                          )}

                          {/* خط آخر: مبلغ مانده قابل پرداخت */}
                          <div className={`invoice-payable-highlight flex justify-between items-center bg-white text-black font-black border-t-2 border-slate-900 ${isA5 ? 'p-2 text-xs' : 'p-2.5 text-sm'}`}>
                            <span className="text-black font-black">مبلغ مانده قابل پرداخت:</span>
                            <span className="text-black font-black tabular-nums">
                              {remainingPayable > 0
                                ? formatPrice(remainingPayable, activeSettings.currency)
                                : `${formatPrice(0, activeSettings.currency)} (تسویه)`}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* TEMPLATE 4: THERMAL RECEIPT (فیش پرینتر ۸۰ میلی‌متری بهینه‌شده و پُرکنتراست) */
              <div className="font-['Vazirmatn'] text-center text-black bg-white space-y-2.5 leading-snug">
                {/* Store Header */}
                <div className="border-b-2 border-dashed border-black pb-2 space-y-1">
                  {currentPrintLayout.showStoreLogo !== false && (currentPrintLayout.customLogoUrl || activeSettings.logo) && (
                    <img
                      src={currentPrintLayout.customLogoUrl || activeSettings.logo}
                      alt={activeSettings.storeName}
                      className="h-9 max-h-9 max-w-[110px] object-contain mx-auto mb-1"
                    />
                  )}
                  <h2 className="font-black text-base text-black tracking-tight">
                    {activeSettings.storeName || 'فروشگاه سپهر'}
                  </h2>
                  {activeSettings.tagline && (
                    <p className="text-[10px] text-slate-900 font-medium">{activeSettings.tagline}</p>
                  )}
                  {(activeSettings.phone || activeSettings.mobile) && (
                    <p className="text-[11px] font-bold text-black font-mono" dir="ltr">
                      {toPersianDigits(activeSettings.phone || activeSettings.mobile)}
                    </p>
                  )}
                  {creatorInfo.hasCreator && creatorInfo.phone && (
                    <p className="text-[11px] font-bold text-black">
                      موبایل: <strong className="font-mono font-bold" dir="ltr">{toPersianDigits(creatorInfo.phone)}</strong>
                    </p>
                  )}
                  <div className="mt-1 py-1 border-y border-black font-black text-xs text-black bg-white">
                    {currentInvoice.isProforma ? 'پیش‌فاکتور فروش کالا' : 'رسید فروش کالا'}
                  </div>
                </div>

                {/* Invoice & Customer Meta */}
                <div className="text-right text-[11px] space-y-1 border-b border-dashed border-black pb-2 text-black">
                  <div className="flex justify-between items-center gap-2">
                    <span>
                      {currentInvoice.isProforma ? 'شماره پیش‌فاکتور:' : 'شماره سند:'}{' '}
                      <strong className="font-black font-mono">{toPersianDigits(currentInvoice.invoiceNumber)}</strong>
                    </span>
                    <span className="font-semibold">
                      تاریخ: <strong className="font-bold">{toPersianDigits(currentInvoice.date || getCurrentJalaliDate())}</strong>
                    </span>
                  </div>
                  <div>
                    خریدار: <strong className="font-black">{currentInvoice.customerName || 'مشتری محترم'}</strong>
                  </div>
                  {buyerMobile && (
                    <div>
                      موبایل: <strong className="font-mono font-bold" dir="ltr">{toPersianDigits(buyerMobile)}</strong>
                    </div>
                  )}
                  {currentInvoice.dueDate && (
                    <div>
                      سررسید: <strong className="font-mono font-bold">{toPersianDigits(currentInvoice.dueDate)}</strong>
                    </div>
                  )}
                  {currentInvoice.customerNationalId && (
                    <div>
                      کد ملی / شناسه: <strong className="font-mono font-bold">{toPersianDigits(currentInvoice.customerNationalId)}</strong>
                    </div>
                  )}
                </div>

                {/* Itemized Rows */}
                <div className="text-right text-[11px] space-y-1.5 border-b-2 border-dashed border-black pb-2 text-black">
                  <div className="flex justify-between text-[10px] font-black border-b border-black pb-1">
                    <span>ردیف / شرح کالا</span>
                    <span>جمع ({activeSettings.currency})</span>
                  </div>
                  {currentInvoice.items.map((item, idx) => (
                    <div key={item.id || idx} className="border-b border-dotted border-slate-400 pb-1 last:border-b-0 last:pb-0">
                      <div className="flex justify-between items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-black text-black leading-tight">
                            {toPersianDigits(idx + 1)}. {item.productName}
                          </div>
                          {item.variantName && (
                            <div className="text-[9.5px] font-semibold text-slate-900">تنوع: {item.variantName}</div>
                          )}
                          {(item.description || item.notes) && (
                            <div className="text-[9.5px] text-slate-900 leading-snug item-description" data-item-description="true">
                              توضیح: {item.description || item.notes}
                            </div>
                          )}
                        </div>
                        <span className="font-black font-mono tabular-nums text-black shrink-0">
                          {formatPrice(item.total, '', true)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-[10px] font-semibold text-slate-900 mt-0.5 tabular-nums">
                        <span>
                          {toPersianDigits(item.quantity)} {item.unit || 'عدد'} × {formatPrice(item.unitPrice, '', true)}
                        </span>
                        {currentPrintLayout.showItemDiscountCol !== false && (item.discount || 0) > 0 && (
                          <span>تخفیف: -{formatPrice(item.discount, '', true)}</span>
                        )}
                      </div>
                    </div>
                  ))}
                  <div className="flex justify-between items-center text-[10px] font-bold pt-1 border-t border-black">
                    <span>تعداد اقلام: {toPersianDigits(currentInvoice.items.length)} ردیف</span>
                    <span>جمع تعداد: {toPersianDigits(totalQuantity)}</span>
                  </div>
                </div>

                {/* Totals */}
                <div className="text-right text-[11px] space-y-1 border-b border-dashed border-black pb-2 text-black">
                  {(currentInvoice.totalDiscount > 0 || effectiveTaxAmount > 0) && (
                    <>
                      <div className="flex justify-between font-medium">
                        <span>جمع کل اقلام:</span>
                        <span className="font-bold tabular-nums">{formatPrice(currentInvoice.subtotal, activeSettings.currency)}</span>
                      </div>
                      {currentInvoice.totalDiscount > 0 && (
                        <div className="flex justify-between font-semibold">
                          <span>تخفیف:</span>
                          <span className="font-bold tabular-nums">-{formatPrice(currentInvoice.totalDiscount, activeSettings.currency)}</span>
                        </div>
                      )}
                      {effectiveTaxAmount > 0 && (
                        <div className="flex justify-between font-medium">
                          <span>مالیات ({toPersianDigits(effectiveTaxRate)}٪):</span>
                          <span className="font-bold tabular-nums">+{formatPrice(effectiveTaxAmount, activeSettings.currency)}</span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex justify-between font-bold text-black pt-0.5">
                    <span>{isProformaInvoice ? 'مبلغ کل پیش‌فاکتور:' : 'مبلغ کل فاکتور:'}</span>
                    <span className="font-extrabold tabular-nums">{formatPrice(effectiveFinalTotal, activeSettings.currency)}</span>
                  </div>
                  {effectivePaidAmount > 0 && (
                    <div className="flex justify-between font-bold text-black">
                      <span>مبلغ پرداخت‌شده:</span>
                      <span className="font-extrabold tabular-nums">{formatPrice(effectivePaidAmount, activeSettings.currency)}</span>
                    </div>
                  )}

                  {/* خط آخر: مبلغ مانده قابل پرداخت با پس‌زمینه سفید و نوشته مشکی بولد */}
                  <div className="flex justify-between items-center bg-white text-black font-black text-xs py-1.5 px-1 border-y-2 border-black mt-1">
                    <span className="text-black font-black">مبلغ مانده قابل پرداخت:</span>
                    <span className="text-black font-black tabular-nums">
                      {remainingPayable > 0
                        ? formatPrice(remainingPayable, activeSettings.currency)
                        : `${formatPrice(0, activeSettings.currency)} (تسویه)`}
                    </span>
                  </div>

                  {/* روش پرداخت فیش */}
                  <div className="pt-1.5 text-[10px] text-black space-y-0.5">
                    <div>
                      روش پرداخت: <strong className="font-black">
                        {currentInvoice.paymentMethod === 'cheque' 
                          ? 'چک بانکی' 
                          : currentInvoice.paymentMethod === 'cash' 
                          ? 'نقدی' 
                          : currentInvoice.paymentMethod === 'transfer' 
                          ? 'واریز به حساب' 
                          : currentInvoice.paymentMethod === 'pos' 
                          ? 'کارتخوان' 
                          : 'دفتری / نسیه'}
                      </strong>
                    </div>
                    {currentInvoice.paymentMethod === 'cheque' && currentInvoice.chequeNumber && (
                      <div className="text-[9.5px] font-semibold text-black">
                        چک: {toPersianDigits(currentInvoice.chequeNumber)} {currentInvoice.chequeDueDate ? `(سررسید: ${toPersianDigits(currentInvoice.chequeDueDate)})` : ''}
                      </div>
                    )}
                    {currentInvoice.paymentMethod === 'transfer' && currentInvoice.transferDescription && (
                      <div className="text-[9.5px] font-semibold text-black">
                        پیگیری: {toPersianDigits(currentInvoice.transferDescription.replace(/فروشگاه/g, '').replace(/\s+/g, ' ').trim())}
                      </div>
                    )}
                  </div>
                </div>

                {cleanInvoiceNotes(currentInvoice.notes) && (
                  <div className="text-right text-[10px] text-black border-b border-dashed border-black pb-1.5 whitespace-pre-line">
                    <strong className="font-black">توضیحات: </strong>
                    <span>{cleanInvoiceNotes(currentInvoice.notes)}</span>
                  </div>
                )}

                <div className="text-[10px] font-bold text-black pt-0.5">
                  {displayFooterNotes || 'از خرید شما متشکریم'}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Modal Bottom Actions (Hidden on Print) */}
        <div className="no-print bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            می‌توانید خروجی فاکتور را مستقیماً به صورت <strong>PDF</strong> یا تصویر <strong>JPG</strong> دریافت کرده یا چاپ کنید.
          </span>
          <div className="flex items-center gap-2">
            <button
              id="modal-bottom-cancel-btn"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
            >
              بستن
            </button>
            <button
              type="button"
              id="modal-bottom-jpg-btn"
              onClick={handleExportJpg}
              disabled={isExportingJpg || isExportingPdf}
              className="flex items-center gap-1.5 bg-sky-700 hover:bg-sky-600 disabled:opacity-60 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer"
            >
              {isExportingJpg ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageDown className="w-4 h-4" />}
              <span>دانلود JPG</span>
            </button>
            <button
              type="button"
              id="modal-bottom-print-btn"
              onClick={handlePrint}
              disabled={isPrinting}
              className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-70 text-white px-4 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer"
            >
              {isPrinting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
              <span>{isPrinting ? 'در حال چاپ...' : 'چاپ فاکتور'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* SOCIAL MEDIA & MESSENGERS MODAL (Simplified & 1-Click Friendly) */}
      {showSocialModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs font-['Vazirmatn']">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 dark:bg-slate-800 text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-sky-400" />
                <h3 className="font-bold text-sm">ارسال و اشتراک‌گذاری سریع</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSocialModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* 1. Primary 1-Click Social File/Image Share */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  اشتراک‌گذاری فایل یا تصویر در شبکه‌ها:
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    id="invoice-share-jpg-direct-btn"
                    onClick={handleShareJpgDirectly}
                    disabled={isExportingJpg || isExportingPdf}
                    className="flex items-center justify-center gap-1.5 bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white py-2.5 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  >
                    {isExportingJpg ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageDown className="w-4 h-4" />}
                    <span>ارسال تصویر JPG</span>
                  </button>

                  <button
                    type="button"
                    id="invoice-share-pdf-direct-btn"
                    onClick={handleSharePdfDirectly}
                    disabled={isExportingPdf || isExportingJpg}
                    className="flex items-center justify-center gap-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white py-2.5 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  >
                    {isExportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
                    <span>ارسال فایل PDF</span>
                  </button>

                  <button
                    type="button"
                    id="invoice-modal-download-jpg-btn"
                    onClick={handleExportJpg}
                    disabled={isExportingJpg || isExportingPdf}
                    className="flex items-center justify-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 text-slate-700 dark:text-slate-200 py-2 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>دانلود JPG</span>
                  </button>

                  <button
                    type="button"
                    id="invoice-modal-download-pdf-btn"
                    onClick={handleExportPdf}
                    disabled={isExportingPdf || isExportingJpg}
                    className="flex items-center justify-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 text-slate-700 dark:text-slate-200 py-2 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>دانلود PDF</span>
                  </button>
                </div>
              </div>

              {/* 2. Direct Social Apps */}
              <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  ارسال مستقیم به پیام‌رسان‌ها:
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={handleSendWhatsApp}
                    className="flex items-center justify-center gap-1.5 bg-[#25D366] hover:bg-[#1EBE5D] text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>واتساپ</span>
                  </button>

                  <button
                    type="button"
                    id="invoice-send-telegram-pdf-btn"
                    onClick={() => {
                      setShowSocialModal(false);
                      setIsTelegramModalOpen(true);
                    }}
                    className="flex items-center justify-center gap-1.5 bg-[#229ED9] hover:bg-[#1C8AC2] text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all"
                  >
                    <Send className="w-4 h-4" />
                    <span>تلگرام (PDF)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSendTelegram}
                    className="flex items-center justify-center gap-1.5 bg-sky-500 hover:bg-sky-600 text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all"
                  >
                    <Send className="w-4 h-4" />
                    <span>تلگرام (متنی)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSendEitaa}
                    className="flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>ایتا</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSendBale}
                    className="flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>بله</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSendRubika}
                    className="flex items-center justify-center gap-1.5 bg-purple-600 hover:bg-purple-700 text-white py-2.5 px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>روبیکا</span>
                  </button>
                </div>
              </div>

              {/* 3. Quick Utility Links (Web Link, SMS, Copy Text) */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const shareToken = activeInvoice?.shareLink?.token;
                    if (shareToken) {
                      const url = StorageService.buildInvoicePublicUrl(shareToken, settings.webInvoiceCustomDomain);
                      navigator.clipboard.writeText(url).then(() => showToast('لینک آنلاین مشتری کپی شد.'));
                    } else {
                      setShowSocialModal(false);
                      setIsShareLinkModalOpen(true);
                    }
                  }}
                  className="flex items-center justify-center gap-1 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 py-2 px-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>لینک آنلاین</span>
                </button>

                <button
                  type="button"
                  onClick={handleSendSms}
                  className="flex items-center justify-center gap-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 py-2 px-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>پیامک</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyText}
                  className="flex items-center justify-center gap-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 py-2 px-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'کپی شد' : 'کپی متن'}</span>
                </button>
              </div>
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
              pageSize: currentTemplate === 'thermal' ? ('thermal' as const) : pageSize,
              orientation: currentTemplate === 'thermal' ? ('portrait' as const) : orientation,
              documentType: 'invoice',
              quality: invoiceQualityPreset,
              marginMm: currentTemplate === 'thermal' ? 2 : currentPrintLayout.pageMarginMm,
              printLayout: effectivePrintLayout,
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
