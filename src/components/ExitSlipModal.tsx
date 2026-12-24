import React, { useState, useEffect } from 'react';
import { Invoice, StoreSettings, AppUser, ExitSlipData, PrintLayoutSettings, DEFAULT_PRINT_LAYOUT } from '../types';
import { toPersianDigits, getCurrentJalaliTime, toEnglishDigits } from '../utils/jalali';
import { exportElementToPdf, printElementDirectly, printElementInNewWindow, generatePdfBlob } from '../utils/pdfHelper';
import { StorageService } from '../utils/storage';
import { isReadOnlyUser } from '../utils/permissions';
import { TelegramSendPdfModal } from './TelegramSendPdfModal';
import { formatExitSlipTelegramCaption } from '../utils/telegramService';
import { getPrintLayoutCssVariables, getPrintLayoutCssRules } from '../utils/printLayoutHelper';
import { InvoiceTableDimensionsPanel } from './InvoiceTableDimensionsPanel';
import { 
  Printer, 
  X, 
  PackageCheck, 
  History, 
  Calendar, 
  User, 
  Phone, 
  MapPin, 
  FileText, 
  CheckSquare, 
  ShieldCheck,
  Clock,
  FileDown,
  Share2,
  Send,
  Copy,
  Check,
  Loader2,
  MessageCircle,
  ExternalLink,
  AlertCircle,
  Settings,
  Smartphone,
  Download,
  Truck,
  Warehouse,
  Building2,
  SlidersHorizontal
} from 'lucide-react';
import { ExitSlipDeliveryModal } from './ExitSlipDeliveryModal';
import { SimpleExitSlipLayout } from './SimpleExitSlipLayout';
import { parseVehicleInfo } from './IranPlatePicker';
import { hasPhysicalGoods, getInvoicePhysicalItems } from '../utils/serviceHelper';
import { getExitSlipItemProgress } from '../utils/exitSlipHelper';

// Mini graphic Iranian license plate for clean display in delivery slip
const MiniIranPlate: React.FC<{ plateInfo: string }> = ({ plateInfo }) => {
  const parsed = parseVehicleInfo(plateInfo);
  if (!parsed || parsed.isFreeText || !parsed.part1 || !parsed.letter || !parsed.part2 || !parsed.iranCode) {
    return (
      <span className="font-bold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 font-['Vazirmatn'] text-[11px]">
        {plateInfo}
      </span>
    );
  }

  const isYellow = parsed.letter === 'ع' || parsed.letter === 'ت';

  return (
    <div className="inline-flex items-center gap-1.5 flex-wrap">
      {parsed.vehicleType && (
        <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
          {parsed.vehicleType}
          {parsed.colorDesc ? ` (${parsed.colorDesc})` : ''}:
        </span>
      )}
      <div 
        dir="ltr"
        className={`inline-flex items-stretch border border-slate-900 rounded-sm overflow-hidden text-slate-950 dark:text-slate-50 font-black shadow-2xs select-none ${
          isYellow ? 'bg-amber-300' : 'bg-white dark:bg-slate-900'
        }`}
        style={{ height: '22px' }}
      >
        {/* Blue band */}
        <div className="bg-[#003399] text-white w-3.5 flex flex-col items-center justify-between py-0.5 px-0.5 shrink-0">
          <div className="w-2 h-1 flex flex-col justify-between">
            <span className="h-[0.5px] bg-[#239f40] w-full block"></span>
            <span className="h-[0.5px] bg-white dark:bg-slate-900 w-full block"></span>
            <span className="h-[0.5px] bg-[#da0000] w-full block"></span>
          </div>
          <span className="text-[5px] font-sans font-bold leading-none">IR</span>
        </div>

        {/* 2 digits */}
        <div className="px-1 flex items-center justify-center font-['Vazirmatn'] text-[11px] font-black min-w-[16px]">
          {toPersianDigits(parsed.part1)}
        </div>

        {/* Letter */}
        <div className="px-1 flex items-center justify-center font-['Vazirmatn'] text-[10px] font-black min-w-[14px]">
          {parsed.letter}
        </div>

        {/* 3 digits */}
        <div className="px-1 flex items-center justify-center font-['Vazirmatn'] text-[11px] font-black min-w-[22px]">
          {toPersianDigits(parsed.part2)}
        </div>

        {/* Iran code */}
        <div className="border-r border-slate-900 bg-slate-50/70 dark:bg-slate-800/60 px-1 flex flex-col items-center justify-center leading-none">
          <span className="text-[5px] text-slate-600 dark:text-slate-300 font-bold">ایران</span>
          <span className="font-['Vazirmatn'] text-[10px] font-black text-slate-950 dark:text-slate-50">
            {toPersianDigits(parsed.iranCode)}
          </span>
        </div>
      </div>
    </div>
  );
};

// Helper to extract or fallback issuance time
export const getInvoiceIssueTime = (inv: Invoice): string => {
  const anyInv = inv as any;
  if (anyInv.time && typeof anyInv.time === 'string' && anyInv.time.includes(':')) {
    return anyInv.time;
  }
  if (anyInv.invoiceTime && typeof anyInv.invoiceTime === 'string' && anyInv.invoiceTime.includes(':')) {
    return anyInv.invoiceTime;
  }
  if (inv.createdAt) {
    try {
      const d = new Date(inv.createdAt);
      if (!isNaN(d.getTime())) {
        const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
        return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      }
    } catch {}

    const english = toEnglishDigits(inv.createdAt);
    const match = english.match(/(\d{1,2}):(\d{2})/);
    if (match) {
      const pad = (s: string) => (s.length === 1 ? `0${s}` : s);
      return `${pad(match[1])}:${match[2]}`;
    }
  }
  return getCurrentJalaliTime();
};

interface ExitSlipModalProps {
  invoice: Invoice | null;
  settings: StoreSettings;
  currentUser?: AppUser;
  slipLog: ExitSlipData;
  initialBatchId?: string | null;
  onRecordPrint: (currentSlipLog?: ExitSlipData) => void;
  onUpdateDelivery?: (deliveryData: any) => void;
  onUpdateSettings?: (settings: StoreSettings) => void;
  onClose: () => void;
}

export const ExitSlipModal: React.FC<ExitSlipModalProps> = ({
  invoice,
  settings,
  currentUser,
  slipLog,
  initialBatchId = null,
  onRecordPrint,
  onUpdateDelivery,
  onUpdateSettings,
  onClose,
}) => {
  const isReadOnly = isReadOnlyUser(currentUser);
  const [selectedBatchId, setSelectedBatchId] = useState<string>(() => initialBatchId || 'all');
  useEffect(() => {
    setSelectedBatchId(initialBatchId || 'all');
  }, [initialBatchId, invoice?.id]);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showDeliveryModal, setShowDeliveryModal] = useState(false);
  const [showWarehouseConfigModal, setShowWarehouseConfigModal] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showSocialModal, setShowSocialModal] = useState(false);
  const [isTelegramModalOpen, setIsTelegramModalOpen] = useState(false);
  const [statusNotification, setStatusNotification] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Paper format, orientation & template settings (persisted across sessions via StorageService)
  const [pageSize, setPageSize] = useState<'a4' | 'a5'>(() => {
    return StorageService.getExitSlipPrintPreferences().pageSize;
  });
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(() => {
    return StorageService.getExitSlipPrintPreferences().orientation;
  });

  // Exit Slip Template: 'standard' or 'simple'
  const [template, setTemplate] = useState<'standard' | 'simple'>(() => {
    const prefs = StorageService.getExitSlipPrintPreferences();
    return prefs.template || settings.defaultExitSlipTemplate || 'standard';
  });

  useEffect(() => {
    StorageService.saveExitSlipPrintPreferences({ template });
  }, [template]);

  useEffect(() => {
    StorageService.saveExitSlipPrintPreferences({ pageSize });
  }, [pageSize]);

  useEffect(() => {
    StorageService.saveExitSlipPrintPreferences({ orientation });
  }, [orientation]);

  // Dimensions & layout settings panel state
  const [isDimensionsPanelOpen, setIsDimensionsPanelOpen] = useState(false);
  const [currentPrintLayout, setCurrentPrintLayout] = useState<PrintLayoutSettings>(() => {
    return StorageService.getExitSlipPrintPreferences().printLayout || settings.printLayout || DEFAULT_PRINT_LAYOUT;
  });

  const handleSavePrintLayout = (layoutToSave: PrintLayoutSettings) => {
    StorageService.saveExitSlipPrintPreferences({ printLayout: layoutToSave });
    setCurrentPrintLayout(layoutToSave);
    showNotification('تنظیمات ابعاد، فونت‌ها و رنگ‌های برگه خروج کالا به عنوان پیش‌فرض ذخیره شد.');
  };

  const handleResetPrintLayout = () => {
    const reset = DEFAULT_PRINT_LAYOUT;
    setCurrentPrintLayout(reset);
    StorageService.saveExitSlipPrintPreferences({ printLayout: reset });
    showNotification('تنظیمات چیدمان و ابعاد برگه خروج به حالت کارخانه‌ای بازگشت.');
  };

  // Proportional layout helpers
  const isA5 = pageSize === 'a5';
  const isLandscape = orientation === 'landscape';
  const isA5Landscape = isA5 && isLandscape;
  const isA5Portrait = isA5 && !isLandscape;
  const isA4Landscape = !isA5 && isLandscape;
  const isA4Portrait = !isA5 && !isLandscape;

  const scaleRatio = isA5 ? (isLandscape ? 0.88 : 0.85) : (isLandscape ? 0.96 : 1.0);
  const liveRowMinH = Math.max(18, Math.round((currentPrintLayout.tableRowMinHeight || 34) * scaleRatio));
  const liveRowPy = Math.max(0, Math.round((currentPrintLayout.tableRowPaddingY ?? 6) * scaleRatio));
  const liveCellPx = Math.max(2, Math.round((currentPrintLayout.tableCellPaddingX ?? 8) * scaleRatio));
  const liveHeaderH = Math.max(24, Math.round(liveRowMinH * 1.08));
  const liveTableBodyFontSize = Math.max(8, Math.round((currentPrintLayout.tableBodySize || 11) * scaleRatio));
  const liveTableHeaderFontSize = Math.max(8, Math.round((currentPrintLayout.tableHeaderSize || 11) * scaleRatio));

  // Derive issuance time from invoice or fallback to current time
  const issuedTime = React.useMemo(() => {
    return invoice ? getInvoiceIssueTime(invoice) : getCurrentJalaliTime();
  }, [invoice?.id, invoice?.createdAt]);

  // شماره ترتیبی و منظم حواله خروج انبار
  const slipNumber = slipLog?.slipNumber || invoice?.invoiceNumber || '';

  const originWarehouseName = settings.originWarehouseName || 
    settings.warehouses?.find(w => w.id === settings.defaultWarehouseId)?.name || 
    'انبار مرکزی سپهر';

  const [originWarehouseFormData, setOriginWarehouseFormData] = useState({
    originWarehouseName: settings.originWarehouseName || 'انبار مرکزی سپهر',
    originWarehouseCode: settings.originWarehouseCode || 'WH-01',
    originWarehouseAddress: settings.originWarehouseAddress || '',
    originWarehousePhone: settings.originWarehousePhone || '',
    originWarehouseManager: settings.originWarehouseManager || '',
  });

  useEffect(() => {
    setOriginWarehouseFormData({
      originWarehouseName: settings.originWarehouseName || 'انبار مرکزی سپهر',
      originWarehouseCode: settings.originWarehouseCode || 'WH-01',
      originWarehouseAddress: settings.originWarehouseAddress || '',
      originWarehousePhone: settings.originWarehousePhone || '',
      originWarehouseManager: settings.originWarehouseManager || '',
    });
  }, [settings]);

  const handleSaveOriginWarehouse = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    const updatedSettings: StoreSettings = {
      ...settings,
      originWarehouseName: originWarehouseFormData.originWarehouseName.trim() || 'انبار مرکزی سپهر',
      originWarehouseCode: originWarehouseFormData.originWarehouseCode.trim(),
      originWarehouseAddress: originWarehouseFormData.originWarehouseAddress.trim(),
      originWarehousePhone: originWarehouseFormData.originWarehousePhone.trim(),
      originWarehouseManager: originWarehouseFormData.originWarehouseManager.trim(),
    };
    if (onUpdateSettings) {
      onUpdateSettings(updatedSettings);
    } else {
      StorageService.saveSettings(updatedSettings);
    }
    setShowWarehouseConfigModal(false);
    showNotification('نام و مشخصات انبار مبدأ با موفقیت ذخیره شد.');
  };

  if (!invoice) return null;

  // پیش‌فاکتورها به هیچ عنوان حواله خروج انبار ندارند!
  if (invoice.isProforma) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs font-['Vazirmatn']">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-md w-full text-center shadow-2xl border border-slate-200 dark:border-slate-700/80 animate-scaleUp">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h3 className="font-bold text-base text-slate-900 dark:text-slate-100 mb-2">امکان صدور حواله خروج برای پیش‌فاکتور وجود ندارد</h3>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
            سند شماره <b className="text-slate-800 dark:text-slate-100 font-mono">{toPersianDigits(invoice.invoiceNumber)}</b> در وضعیت پیش‌فاکتور است. حواله خروج انبار صرفاً زمانی که سند به فاکتور قطعی و رسمی فروش تبدیل گردد صادر خواهد شد.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
          >
            متوجه شدم و بازگشت
          </button>
        </div>
      </div>
    );
  }

  // ثبت خدمات نیازی به حواله خروج ندارد و نیازی به تولید حواله خروج نیست
  if (!hasPhysicalGoods(invoice)) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs font-['Vazirmatn']">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-md w-full text-center shadow-2xl border border-slate-200 dark:border-slate-700/80 animate-scaleUp">
          <div className="w-14 h-14 rounded-2xl bg-sky-100 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h3 className="font-bold text-base text-slate-900 dark:text-slate-100 mb-2">ثبت خدمات نیازی به حواله خروج ندارد</h3>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
            سند شماره <b className="text-slate-800 dark:text-slate-100 font-mono">{toPersianDigits(invoice.invoiceNumber)}</b> مربوط به ثبت خدمات بوده و فاقد کالای فیزیکی در انبار است. در ثبت خدمات نیازی به تولید یا چاپ حواله خروج انبار نمی‌باشد.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
          >
            متوجه شدم و بازگشت
          </button>
        </div>
      </div>
    );
  }

  // استخراج اقلام فیزیکی قابل خروج از انبار (خدمات از حواله خروج فیلتر و مستثنی می‌شوند)
  const physicalItems = getInvoicePhysicalItems(invoice);
  const totalUnits = physicalItems.reduce((sum, item) => sum + (Number(item?.quantity) || 0), 0);
  const progress = getExitSlipItemProgress(invoice, slipLog);
  const activeBatch =
    selectedBatchId !== 'all'
      ? progress.batches.find((b) => b.id === selectedBatchId) || null
      : null;

  const batchQtyByKey = new Map<string, number>();
  if (activeBatch) {
    activeBatch.items.forEach((bi) => {
      batchQtyByKey.set(bi.itemKey, (batchQtyByKey.get(bi.itemKey) || 0) + (Number(bi.quantity) || 0));
    });
  }
  const standardDisplayRows = activeBatch
    ? progress.items
        .map((r) => ({ ...r, batchQty: batchQtyByKey.get(r.itemKey) || 0 }))
        .filter((r) => r.batchQty > 0)
    : progress.items.map((r) => ({
        ...r,
        batchQty: progress.hasPartialHistory ? r.deliveredQty : r.orderedQty,
      }));
  const standardDisplayTotalOrdered = standardDisplayRows.reduce((s, r) => s + r.orderedQty, 0) || totalUnits;
  const standardDisplayTotalDelivered = standardDisplayRows.reduce((s, r) => s + r.batchQty, 0);

  const effectiveReceiverName = activeBatch ? activeBatch.receiverName : slipLog.receiverName;
  const effectiveReceiverPhone = activeBatch ? activeBatch.receiverPhone : slipLog.receiverPhone;
  const effectiveVehicleInfo = activeBatch ? activeBatch.vehicleInfo : slipLog.vehicleInfo;
  const effectiveDeliveredAt = activeBatch ? activeBatch.deliveredAt : slipLog.deliveredAt;
  const effectiveDeliveredBy = activeBatch ? activeBatch.deliveredBy : slipLog.deliveredBy;
  const effectiveDeliveryNotes = activeBatch ? activeBatch.deliveryNotes : slipLog.deliveryNotes;

  const showNotification = (text: string) => {
    setStatusNotification(text);
    setTimeout(() => {
      setStatusNotification(null);
    }, 4500);
  };

  // 1. PRINT HANDLER
  const handlePrint = (mode: 'new-window' | 'direct' = 'new-window') => {
    // 1. Record print log in storage, explicitly preserving driver and vehicle info (skipped for read-only users)
    if (!isReadOnly) {
      onRecordPrint(slipLog);
    }
    
    const printOptions = {
      pageSize,
      orientation,
      documentType: 'exit_slip' as const,
      marginMm: currentPrintLayout.pageMarginMm,
      printLayout: currentPrintLayout,
    };

    if (mode === 'new-window') {
      const opened = printElementInNewWindow(
        'printable-exit-slip', 
        `برگ خروج انبار (${pageSize.toUpperCase()} ${orientation === 'portrait' ? 'عمودی' : 'افقی'}) - فاکتور ${invoice.invoiceNumber}`,
        printOptions
      );
      if (opened) {
        showNotification(`سند چاپی در اندازه ${pageSize.toUpperCase()} ${orientation === 'portrait' ? 'عمودی' : 'افقی'} آماده‌سازی شد.`);
      } else {
        printElementDirectly('printable-exit-slip', printOptions);
        showNotification('دستور چاپ مستقیم ارسال شد.');
      }
    } else {
      const printed = printElementDirectly('printable-exit-slip', printOptions);
      if (printed) {
        showNotification('دستور چاپ مستقیم در همین صفحه ارسال شد.');
      } else {
        printElementInNewWindow(
          'printable-exit-slip', 
          `برگ خروج انبار - فاکتور ${invoice.invoiceNumber}`,
          printOptions
        );
      }
    }
  };

  const handleExportPdf = async () => {
    try {
      setIsExportingPdf(true);
      // Yield to browser paint cycle so loading spinner and feedback appear instantly (0ms delay)
      await new Promise((resolve) => setTimeout(resolve, 25));
      if (!isReadOnly) {
        onRecordPrint(slipLog);
      }
      
      const tplPrefix = template === 'simple' ? 'ساده_' : '';
      const filename = `برگه_خروج_انبار_فاکتور_${invoice.invoiceNumber}_${tplPrefix}${pageSize}_${orientation}`;
      const result = await exportElementToPdf('printable-exit-slip', filename, {
        pageSize,
        orientation,
        documentType: 'exit_slip',
        marginMm: currentPrintLayout.pageMarginMm,
        printLayout: currentPrintLayout,
      });
      
      if (result.success) {
        showNotification(`فایل PDF برگه خروج (${template === 'simple' ? 'قالب ساده و خوانا' : 'قالب استاندارد'}) در اندازه ${pageSize.toUpperCase()} ${orientation === 'portrait' ? 'عمودی' : 'افقی'} با موفقیت تولید و دانلود شد.`);
      } else {
        showNotification(result.error || 'خطا در تبدیل به PDF');
      }
    } catch (err: any) {
      console.error(err);
      showNotification('خطا در ایجاد فایل PDF برگه خروج.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // 3. GENERATE EXIT SLIP TEXT FOR SOCIAL MEDIA
  const getExitSlipShareText = () => {
    const lines = [
      `📦 *برگ خروج کالا از انبار${activeBatch ? ` (مرحله ${toPersianDigits(activeBatch.batchNumber)})` : progress.status === 'partial' ? ' (تحویل جزئی)' : ''}*`,
      `شماره حواله انبار: ${toPersianDigits(slipNumber)}`,
      slipLog?.slipNumber && invoice.invoiceNumber && slipLog.slipNumber !== invoice.invoiceNumber
        ? `شماره فاکتور متناظر: ${toPersianDigits(invoice.invoiceNumber)}`
        : '',
      `تاریخ و ساعت صدور: ${toPersianDigits(invoice.date)} - ساعت ${toPersianDigits(issuedTime)}`,
      `قالب سند: ${pageSize.toUpperCase()} (${orientation === 'portrait' ? 'عمودی' : 'افقی'})`,
      `🏭 انبار مبدأ بارگیری: ${originWarehouseName}${settings.originWarehouseCode ? ` (کد: ${toPersianDigits(settings.originWarehouseCode)})` : ''}`,
      settings.originWarehouseAddress ? `📍 نشانی انبار مبدأ: ${settings.originWarehouseAddress}` : '',
      `تحویل‌گیرنده: ${invoice.customerName}`,
      invoice.customerPhone ? `شماره تماس: ${toPersianDigits(invoice.customerPhone)}` : '',
      invoice.customerAddress ? `نشانی تحویل: ${invoice.customerAddress}` : '',
      `---------------------------------`,
      `📋 *اقلام فیزیکی تحویلی:*`,
      ...standardDisplayRows.map(
        (row, idx) =>
          `${toPersianDigits(idx + 1)}. ${row.item.productName} ➔ تعداد: *${toPersianDigits(row.batchQty)} ${row.item.unit || 'واحد'}*${row.remainingQty > 0 ? ` (مانده: ${toPersianDigits(row.remainingQty)})` : ''}`
      ),
      `---------------------------------`,
      `مجموع واحدهای تحویلی: *${toPersianDigits(standardDisplayTotalDelivered)} واحد فیزیکی*${progress.totalRemaining > 0 ? ` (باقیمانده در انبار: ${toPersianDigits(progress.totalRemaining)})` : ''}`,
      progress.status === 'delivered'
        ? `✅ *وضعیت: بار تحویل کامل شد* ${effectiveDeliveredAt ? `[${toPersianDigits(effectiveDeliveredAt)}]` : ''}`
        : progress.status === 'partial'
          ? `📦 *وضعیت: تحویل جزئی (${toPersianDigits(progress.totalDelivered)} از ${toPersianDigits(progress.totalOrdered)})*`
          : `⏳ *وضعیت: در انتظار بارگیری و تحویل بار*`,
      effectiveReceiverName ? `👤 تحویل‌گیرنده / راننده: ${effectiveReceiverName}` : '',
      effectiveReceiverPhone ? `📞 تلفن راننده: ${toPersianDigits(effectiveReceiverPhone)}` : '',
      effectiveVehicleInfo ? `🚚 مشخصات ماشین: ${effectiveVehicleInfo}` : '',
      effectiveDeliveryNotes ? `📝 یادداشت / بارنامه: ${effectiveDeliveryNotes}` : '',
      currentUser?.fullName ? `انباردار صادرکننده: ${currentUser.fullName}` : '',
      settings.originWarehouseManager ? `مسئول انبار مبدأ: ${settings.originWarehouseManager}` : '',
      settings.originWarehousePhone ? `تلفن انبار: ${toPersianDigits(settings.originWarehousePhone)}` : (settings.phone ? `تلفن انبار: ${toPersianDigits(settings.phone)}` : ''),
      settings.storeName ? `مرکز فروشگاه: ${settings.storeName}` : '',
    ].filter(Boolean);
    return lines.join('\n');
  };

  // Copy share text
  const handleCopyText = async () => {
    const text = getExitSlipShareText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      showNotification('متن کامل برگه خروج با موفقیت در کلیپ‌بورد کپی شد.');
    } catch {
      showNotification('خطا در کپی متن');
    }
  };

  const handleSharePdfDirectly = async () => {
    setIsExportingPdf(true);
    await new Promise((resolve) => setTimeout(resolve, 25));
    try {
      const filename = `برگه_خروج_انبار_فاکتور_${invoice.invoiceNumber}_${pageSize}_${orientation}.pdf`;
      const { success, blob, file, error } = await generatePdfBlob('printable-exit-slip', filename, {
        pageSize,
        orientation,
        documentType: 'exit_slip',
        marginMm: currentPrintLayout.pageMarginMm,
        printLayout: currentPrintLayout,
      });
      if (!success || (!file && !blob)) {
        showNotification(error || 'خطا در تولید فایل PDF');
        return;
      }
      const shareFile = file || new File([blob!], filename, { type: 'application/pdf' });
      onRecordPrint();

      if (navigator.canShare && navigator.canShare({ files: [shareFile] })) {
        await navigator.share({
          files: [shareFile],
          title: `برگه خروج انبار - فاکتور ${toPersianDigits(invoice.invoiceNumber)}`,
          text: `فایل PDF حواله خروج کالا برای ${invoice.customerName} (فاکتور: ${toPersianDigits(invoice.invoiceNumber)})`,
        });
        showNotification('فایل PDF برگه خروج با موفقیت به اشتراک گذاشته شد.');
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
        showNotification('فایل PDF برگه خروج دانلود شد و آماده ارسال در هر برنامه و پیام‌رسان است.');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error(err);
        showNotification('خطا در اشتراک‌گذاری مستقیم فایل PDF');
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
    const text = encodeURIComponent(getExitSlipShareText());
    const phone = invoice.customerPhone ? invoice.customerPhone.replace(/[^0-9]/g, '') : (settings.whatsappNumber ? settings.whatsappNumber.replace(/[^0-9]/g, '') : '');
    const intlPhone = phone.startsWith('09') ? `98${phone.slice(1)}` : phone;
    const url = intlPhone ? `https://api.whatsapp.com/send?phone=${intlPhone}&text=${text}` : `https://api.whatsapp.com/send?text=${text}`;
    openExternalShareUrl(url);
    showNotification('متن حواله در واتساپ ارسال شد.');
  };

  const handleSendTelegram = () => {
    setIsTelegramModalOpen(true);
  };

  const handleSendEitaa = () => {
    const text = encodeURIComponent(getExitSlipShareText());
    const url = `https://eitaa.com/share/url?url=${encodeURIComponent(window.location.origin)}&text=${text}`;
    openExternalShareUrl(url);
    showNotification('متن حواله در ایتا ارسال شد.');
  };

  const handleSendBale = () => {
    const text = encodeURIComponent(getExitSlipShareText());
    const url = `https://ble.ir/share/compile?text=${text}`;
    openExternalShareUrl(url);
    showNotification('متن حواله در بله ارسال شد.');
  };

  const handleSendRubika = () => {
    const text = getExitSlipShareText();
    navigator.clipboard.writeText(text).then(() => {
      showNotification('متن حواله کپی شد و سامانه روبیکا باز گردید.');
      openExternalShareUrl('https://web.rubika.ir');
    }).catch(() => {
      openExternalShareUrl('https://web.rubika.ir');
    });
  };

  const handleSendSms = () => {
    const text = encodeURIComponent(getExitSlipShareText());
    const phone = invoice.customerPhone ? invoice.customerPhone.replace(/[^0-9+]/g, '') : '';
    const url = `sms:${phone}?body=${text}`;
    if (!url.startsWith('sms:')) return;
    const link = document.createElement('a');
    link.href = url;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto print:p-0 print:bg-white print:static print:overflow-visible font-['Vazirmatn']">
      {/* Container Dialog */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden my-auto print:max-h-none print:shadow-none print:border-none print:w-full print:rounded-none">
        
        {/* MODAL HEADER (No Print - Unified Decluttered Toolbar) */}
        <div className="no-print shrink-0 flex flex-col">
          {/* Tier 1: Main Header Bar (Title, Slip Badges, Delivery Button, PDF, Print, Close) */}
          <div className="bg-slate-900 dark:bg-slate-800 text-white px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 border-b border-slate-800">
            {/* Title & Slip Badges */}
            <div className="flex items-center gap-2 min-w-0">
              <span className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0">
                <PackageCheck className="w-4 h-4" />
              </span>
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <h3 className="font-bold text-xs sm:text-sm text-white truncate">
                  برگ خروج کالا
                </h3>
                <span className="text-[11px] font-['Vazirmatn'] text-emerald-300 bg-emerald-950/80 border border-emerald-600/40 px-1.5 py-0.5 rounded font-bold whitespace-nowrap">
                  حواله: {toPersianDigits(slipNumber)}
                </span>
                {slipLog?.slipNumber && invoice.invoiceNumber && slipLog.slipNumber !== invoice.invoiceNumber && (
                  <span className="text-[10px] font-['Vazirmatn'] text-slate-300 bg-slate-800 px-1.5 py-0.5 rounded border border-slate-700 whitespace-nowrap hidden sm:inline-block">
                    فاکتور: {toPersianDigits(invoice.invoiceNumber)}
                  </span>
                )}
              </div>
            </div>

            {/* Essential Action Tools: Delivery Status, PDF, Print, Close */}
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Delivery Status / Register Button */}
              {!isReadOnly && (
                <button
                  type="button"
                  id="exit-slip-header-delivery-btn"
                  onClick={() => setShowDeliveryModal(true)}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 shrink-0 ${
                    progress.status === 'delivered'
                      ? 'bg-emerald-700 hover:bg-emerald-600 text-white border border-emerald-500/50'
                      : progress.status === 'partial'
                        ? 'bg-sky-600 hover:bg-sky-500 text-white border border-sky-400/50'
                        : 'bg-amber-600 hover:bg-amber-500 text-white'
                  }`}
                  title="ثبت مشخصات خودرو، راننده و وضعیت تحویل"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span className="whitespace-nowrap">
                    {progress.status === 'delivered'
                      ? 'تحویل شد'
                      : progress.status === 'partial'
                        ? 'تحویل بعدی'
                        : 'ثبت تحویل'}
                  </span>
                </button>
              )}

              {/* PDF Button */}
              <button
                type="button"
                id="exit-slip-header-pdf-btn"
                onClick={handleExportPdf}
                disabled={isExportingPdf}
                className="flex items-center gap-1 bg-rose-700 hover:bg-rose-600 disabled:opacity-60 text-white px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 shrink-0"
                title="دانلود فایل PDF حواله خروج"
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

              {/* Main Print Button */}
              <button
                type="button"
                id="exit-slip-print-action-btn"
                onClick={() => handlePrint('new-window')}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer shrink-0"
                title="چاپ برگه خروج انبار"
              >
                <Printer className="w-4 h-4" />
                <span>چاپ</span>
              </button>

              {/* Close Button */}
              <button
                type="button"
                id="exit-slip-close-modal-btn"
                onClick={onClose}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer shrink-0"
                title="بستن پنجره"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Tier 2: Controls & Options Bar (Horizontal Scrolling on Mobile, Clean Visual Separation) */}
          <div className="bg-slate-800/95 border-b border-slate-700/80 px-2.5 sm:px-4 py-1.5 text-slate-200">
            <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto no-scrollbar py-0.5">
              
              {/* Group 1: Template Selection (ساده / استاندارد) */}
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[10px] text-slate-400 font-bold ml-0.5 hidden md:inline">طرح:</span>
                <div className="inline-flex items-center bg-slate-900 rounded-lg p-0.5 border border-slate-700/80 text-xs shrink-0">
                  <button
                    type="button"
                    id="exit-slip-tpl-simple-btn"
                    onClick={() => setTemplate('simple')}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                      template === 'simple'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'text-slate-300 hover:text-white'
                    }`}
                    title="قالب ساده و خوانا"
                  >
                    ساده
                  </button>
                  <button
                    type="button"
                    id="exit-slip-tpl-standard-btn"
                    onClick={() => setTemplate('standard')}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                      template === 'standard'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'text-slate-300 hover:text-white'
                    }`}
                    title="قالب استاندارد انبارداری"
                  >
                    استاندارد
                  </button>
                </div>
              </div>

              {/* Divider */}
              <div className="h-4 w-px bg-slate-700 shrink-0" />

              {/* Group 2: Paper Size: A4 / A5 */}
              <div className="inline-flex items-center bg-slate-900 rounded-lg p-0.5 border border-slate-700/80 text-xs shrink-0">
                <button
                  type="button"
                  id="exit-slip-size-a4-btn"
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
                  id="exit-slip-size-a5-btn"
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
                  id="exit-slip-orientation-portrait-btn"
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
                  id="exit-slip-orientation-landscape-btn"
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

              {/* Divider */}
              <div className="h-4 w-px bg-slate-700 shrink-0" />

              {/* Batch Selector (when partial delivery batches exist) */}
              {progress.batches.length > 0 && (progress.status === 'partial' || progress.batches.length > 1) && (
                <>
                  <div className="inline-flex items-center bg-slate-900 rounded-lg p-0.5 border border-slate-700/80 text-xs shrink-0 gap-0.5">
                    <button
                      type="button"
                      onClick={() => setSelectedBatchId('all')}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                        selectedBatchId === 'all'
                          ? 'bg-sky-600 text-white shadow-2xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      کل حواله
                    </button>
                    {progress.batches.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setSelectedBatchId(b.id)}
                        className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                          selectedBatchId === b.id
                            ? 'bg-sky-600 text-white shadow-2xs'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        مرحله {toPersianDigits(b.batchNumber)}
                      </button>
                    ))}
                  </div>
                  <div className="h-4 w-px bg-slate-700 shrink-0" />
                </>
              )}

              {/* Group 3: Warehouse & Auxiliary Actions */}
              <div className="flex items-center gap-1.5 shrink-0">
                {/* Origin Warehouse Button */}
                {!isReadOnly && onUpdateSettings && (
                  <button
                    type="button"
                    id="exit-slip-header-warehouse-settings-btn"
                    onClick={() => {
                      setOriginWarehouseFormData({
                        originWarehouseName: settings.originWarehouseName || 'انبار مرکزی سپهر',
                        originWarehouseCode: settings.originWarehouseCode || 'WH-01',
                        originWarehouseAddress: settings.originWarehouseAddress || '',
                        originWarehousePhone: settings.originWarehousePhone || '',
                        originWarehouseManager: settings.originWarehouseManager || '',
                      });
                      setShowWarehouseConfigModal(true);
                    }}
                    className="flex items-center gap-1 bg-slate-700 hover:bg-slate-600 text-slate-200 hover:text-white px-2 py-1 rounded-lg border border-slate-600 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="تنظیمات انبار مبدأ"
                  >
                    <Warehouse className="w-3.5 h-3.5 text-amber-400" />
                    <span className="hidden xs:inline">انبار مبدأ</span>
                  </button>
                )}

                {/* History Button */}
                <button
                  type="button"
                  id="exit-slip-history-toggle-btn"
                  onClick={() => setShowHistoryModal(!showHistoryModal)}
                  className="flex items-center gap-1 bg-slate-700 hover:bg-slate-600 text-slate-200 hover:text-white px-2 py-1 rounded-lg border border-slate-600 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title="تاریخچه دفعات چاپ حواله"
                >
                  <History className="w-3.5 h-3.5 text-blue-400" />
                  <span className="hidden xs:inline">تاریخچه</span>
                  {slipLog.printCount > 0 && (
                    <span className="font-['Vazirmatn'] font-bold text-blue-300 text-[10px] bg-blue-950 px-1.5 py-0.2 rounded-full border border-blue-500/40">
                      {toPersianDigits(slipLog.printCount)}
                    </span>
                  )}
                </button>

                {/* Social Share Button */}
                <button
                  type="button"
                  id="exit-slip-header-social-btn"
                  onClick={() => setShowSocialModal(true)}
                  className="flex items-center gap-1 bg-sky-950/70 hover:bg-sky-900 text-sky-300 hover:text-white px-2 py-1 rounded-lg border border-sky-600/40 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title="ارسال حواله به پیام‌رسان‌ها و شبکه‌های اجتماعی"
                >
                  <Share2 className="w-3.5 h-3.5 text-sky-400" />
                  <span className="hidden xs:inline">ارسال</span>
                </button>

                {/* Dimensions & Color Customizer Button */}
                <button
                  type="button"
                  id="exit-slip-header-dimensions-btn"
                  onClick={() => setIsDimensionsPanelOpen((prev) => !prev)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    isDimensionsPanelOpen
                      ? 'bg-emerald-600 text-white border-emerald-500 shadow-xs'
                      : 'bg-slate-700 hover:bg-slate-600 text-slate-200 border-slate-600 hover:text-white'
                  }`}
                  title="تنظیمات پیشرفته ابعاد جدول، ارتفاع، فونت‌ها و رنگ پس‌زمینه برگه خروج"
                >
                  <SlidersHorizontal className={`w-3.5 h-3.5 ${isDimensionsPanelOpen ? 'text-white' : 'text-emerald-400'}`} />
                  <span className="hidden xs:inline">{isDimensionsPanelOpen ? 'بستن ابعاد' : 'ابعاد و رنگ'}</span>
                </button>
              </div>

            </div>
          </div>

          {/* Interactive Table Dimensions and Color Customizer Panel */}
          <InvoiceTableDimensionsPanel
            isOpen={isDimensionsPanelOpen}
            onClose={() => setIsDimensionsPanelOpen(false)}
            layout={currentPrintLayout}
            onChangeLayout={(newLayout) => setCurrentPrintLayout(newLayout)}
            onSaveAsDefault={() => handleSavePrintLayout(currentPrintLayout)}
            onResetToDefault={handleResetPrintLayout}
            pageSize={pageSize}
            orientation={orientation}
          />
        </div>

        {/* STATUS NOTIFICATION BANNER */}
        {statusNotification && (
          <div className="no-print bg-blue-50 dark:bg-blue-950/50 border-b border-blue-200 dark:border-blue-800/70 text-blue-900 dark:text-blue-200 px-4 py-2.5 text-xs flex items-center justify-between animate-fadeIn">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{statusNotification}</span>
            </div>
            <button
              onClick={() => setStatusNotification(null)}
              className="text-blue-500 hover:text-blue-800 dark:hover:text-blue-200 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* PRINT HISTORY PANEL (If toggled - No Print) */}
        {showHistoryModal && (
          <div className="no-print bg-amber-50/70 dark:bg-amber-950/45 border-b border-amber-200 dark:border-amber-800/70 p-4 shrink-0 transition-all">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                <Clock className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                <span>سوابق و دفعات چاپ این برگ خروج:</span>
              </div>
              <button
                onClick={() => setShowHistoryModal(false)}
                className="text-[11px] text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
              >
                بستن تاریخچه
              </button>
            </div>

            {(!slipLog.history || slipLog.history.length === 0) ? (
              <p className="text-xs text-amber-700/80">
                تاکنون هیچ پرینتی از این برگه خروج ثبت نشده است (نسخه اولیه).
              </p>
            ) : (
              <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                {slipLog.history.map((h, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-xs bg-white dark:bg-slate-900 px-3 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800/70 shadow-2xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 text-[10px] font-bold flex items-center justify-center font-['Vazirmatn']">
                        {toPersianDigits(slipLog.history.length - idx)}
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        چاپ نوبت {toPersianDigits(slipLog.history.length - idx)}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-slate-600 dark:text-slate-300 font-['Vazirmatn'] text-[11px]">
                      <span>{toPersianDigits(h.printedAt)}</span>
                      <span className="text-slate-400 font-sans">توسط: {h.printedBy || 'انباردار'}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Dynamic print stylesheet for selected paper size and orientation */}
        <style>{`
          ${getPrintLayoutCssRules('#printable-exit-slip, .standard-exit-slip-layout, .simple-exit-slip-layout')}

          @media print {
            @page {
              size: ${pageSize.toUpperCase()} ${orientation} !important;
              margin: ${isA5 ? '4mm' : '6mm'} !important;
            }
            body {
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            #printable-exit-slip {
              border: none !important;
              box-shadow: none !important;
              padding: 0 !important;
              margin: 0 !important;
              width: 100% !important;
              max-width: none !important;
              min-height: calc(100vh - ${isA5 ? '8mm' : '12mm'}) !important;
              height: calc(100vh - ${isA5 ? '8mm' : '12mm'}) !important;
              background-color: ${currentPrintLayout.pageBgColor || '#ffffff'} !important;
              background: ${currentPrintLayout.pageBgColor || '#ffffff'} !important;
              display: flex !important;
              flex-direction: column !important;
              justify-content: space-between !important;
              page-break-inside: avoid !important;
              page-break-after: avoid !important;
            }
            #printable-exit-slip button,
            #printable-exit-slip .no-print,
            #printable-exit-slip .no-pdf {
              display: none !important;
              visibility: hidden !important;
            }
          }

          /* Universal #printable-exit-slip Full-Page Layout Distribution */
          #printable-exit-slip {
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            box-sizing: border-box !important;
            margin: 0 auto !important;
            overflow: visible !important;
            background-color: ${currentPrintLayout.pageBgColor || '#ffffff'} !important;
            background: ${currentPrintLayout.pageBgColor || '#ffffff'} !important;
          }

          /* === A4 PORTRAIT (210mm x 297mm - Ratio 1 : 1.414) === */
          #printable-exit-slip.paper-a4.paper-portrait {
            width: 100% !important;
            max-width: 840px !important;
            min-height: 1188px !important;
            padding: 22px 28px !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .exit-slip-header {
            padding-bottom: 12px !important;
            margin-bottom: 12px !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .exit-slip-title {
            font-size: 20px !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .exit-slip-badge {
            font-size: 13px !important;
            padding: 4px 14px !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .exit-slip-badge-box {
            padding: 8px 12px !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .exit-slip-info-deck {
            display: grid !important;
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 12px !important;
            margin-bottom: 12px !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .exit-slip-card {
            padding: 10px 14px !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .exit-slip-table-box {
            margin-bottom: 12px !important;
            flex: 1 1 auto !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .exit-slip-terms {
            padding: 10px 14px !important;
            margin-bottom: 12px !important;
            font-size: 11px !important;
            line-height: 1.5 !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .exit-slip-signatures {
            display: grid !important;
            grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
            gap: 12px !important;
            padding-top: 10px !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .signature-box {
            min-height: 88px !important;
            height: auto !important;
            padding: 8px 12px !important;
          }
          #printable-exit-slip.paper-a4.paper-portrait .exit-slip-tracking {
            padding-top: 8px !important;
            margin-top: 8px !important;
            font-size: 10px !important;
          }

          /* === A4 LANDSCAPE (297mm x 210mm - Ratio 1.414 : 1) === */
          #printable-exit-slip.paper-a4.paper-landscape {
            width: 100% !important;
            max-width: 1140px !important;
            min-height: 806px !important;
            padding: 18px 24px !important;
          }
          #printable-exit-slip.paper-a4.paper-landscape .exit-slip-header {
            padding-bottom: 10px !important;
            margin-bottom: 10px !important;
          }
          #printable-exit-slip.paper-a4.paper-landscape .exit-slip-title {
            font-size: 18px !important;
          }
          #printable-exit-slip.paper-a4.paper-landscape .exit-slip-badge {
            font-size: 12px !important;
            padding: 3px 12px !important;
          }
          #printable-exit-slip.paper-a4.paper-landscape .exit-slip-badge-box {
            padding: 6px 10px !important;
          }
          #printable-exit-slip.paper-a4.paper-landscape .exit-slip-table-box {
            margin-bottom: 10px !important;
            flex: 1 1 auto !important;
          }
          #printable-exit-slip.paper-a4.paper-landscape .signature-box {
            min-height: 72px !important;
            height: auto !important;
            padding: 6px 10px !important;
          }

          /* === A5 PORTRAIT (148mm x 210mm - Ratio 1 : 1.414) === */
          #printable-exit-slip.paper-a5.paper-portrait {
            width: 100% !important;
            max-width: 600px !important;
            min-height: 850px !important;
            padding: 14px 18px !important;
            font-size: 10.5px !important;
          }
          #printable-exit-slip.paper-a5.paper-portrait .exit-slip-header {
            padding-bottom: 8px !important;
            margin-bottom: 8px !important;
          }
          #printable-exit-slip.paper-a5.paper-portrait .exit-slip-title {
            font-size: 15px !important;
          }
          #printable-exit-slip.paper-a5.paper-portrait .exit-slip-badge {
            font-size: 11px !important;
            padding: 2px 8px !important;
          }
          #printable-exit-slip.paper-a5.paper-portrait .exit-slip-badge-box {
            padding: 5px 8px !important;
          }
          #printable-exit-slip.paper-a5.paper-portrait .exit-slip-meta-grid {
            gap: 3px 8px !important;
            font-size: 9.5px !important;
            padding-top: 4px !important;
            margin-top: 4px !important;
          }
          #printable-exit-slip.paper-a5.paper-portrait .exit-slip-info-deck {
            gap: 8px !important;
            margin-bottom: 8px !important;
          }
          #printable-exit-slip.paper-a5.paper-portrait .exit-slip-card {
            padding: 6px 10px !important;
          }
          #printable-exit-slip.paper-a5.paper-portrait .exit-slip-table-box {
            margin-bottom: 8px !important;
            flex: 1 1 auto !important;
          }
          #printable-exit-slip.paper-a5.paper-portrait .exit-slip-terms {
            padding: 6px 10px !important;
            margin-bottom: 8px !important;
            font-size: 9.5px !important;
          }
          #printable-exit-slip.paper-a5.paper-portrait .signature-box {
            min-height: 64px !important;
            height: auto !important;
            padding: 4px 8px !important;
          }

          /* === A5 LANDSCAPE (210mm x 148mm - Ratio 1.414 : 1) === */
          #printable-exit-slip.paper-a5.paper-landscape {
            width: 100% !important;
            max-width: 850px !important;
            min-height: 600px !important;
            padding: 10px 14px !important;
            font-size: 9.5px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-header {
            padding-bottom: 4px !important;
            margin-bottom: 4px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-title {
            font-size: 13px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-badge {
            font-size: 10px !important;
            padding: 2px 6px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-badge-box {
            padding: 4px 6px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-meta-grid {
            gap: 2px 6px !important;
            font-size: 9px !important;
            padding-top: 3px !important;
            margin-top: 3px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-info-deck {
            gap: 6px !important;
            margin-bottom: 6px !important;
            font-size: 9.5px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-card {
            padding: 5px 8px !important;
            border-radius: 8px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-table-box {
            margin-bottom: 6px !important;
            border-radius: 8px !important;
            flex: 1 1 auto !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-table-header {
            padding: 3px 8px !important;
            font-size: 9.5px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-terms {
            padding: 4px 8px !important;
            margin-bottom: 6px !important;
            font-size: 8.5px !important;
            line-height: 1.35 !important;
            border-radius: 8px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .signature-box {
            min-height: 48px !important;
            height: auto !important;
            padding: 3px 6px !important;
            border-radius: 8px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .signature-box-title {
            font-size: 9px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .signature-box-subtitle {
            font-size: 8px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .signature-box-line {
            font-size: 8px !important;
            padding-top: 2px !important;
          }
          #printable-exit-slip.paper-a5.paper-landscape .exit-slip-tracking {
            padding-top: 4px !important;
            margin-top: 4px !important;
            font-size: 8.5px !important;
          }

          /* Ensure proper Persian text rendering without disjointed cursive glyphs */
          #printable-exit-slip * {
            letter-spacing: normal !important;
            word-spacing: normal !important;
          }
        `}</style>

        {/* PRINTABLE SLIP CONTENT VIEW (Scrollable on screen, Full page on Print) */}
        <div className="flex-1 overflow-y-auto p-2.5 sm:p-5 md:p-8 bg-slate-100/70 dark:bg-slate-800/70 print:p-0 print:bg-white flex flex-col items-center">
          {/* Quick interactive toolbar right above paper in preview */}
          <div className="no-print max-w-[840px] w-full mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs px-1">
            <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>پیش‌نمایش برگه خروج ({pageSize.toUpperCase()} {orientation === 'portrait' ? 'عمودی' : 'افقی'})</span>
            </span>

            <div className="flex items-center gap-2">
              {/* Quick Font Size Controls */}
              <div className="inline-flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-0.5 shadow-3xs text-[11px]">
                <span className="text-slate-500 dark:text-slate-400 font-medium">فونت:</span>
                <button
                  type="button"
                  onClick={() => {
                    const nextBody = Math.max(8, (currentPrintLayout.tableBodySize || 11) - 1);
                    const nextHdr = Math.max(8, (currentPrintLayout.tableHeaderSize || 11) - 1);
                    const nextBase = Math.max(8, (currentPrintLayout.baseFontSize || 12) - 1);
                    setCurrentPrintLayout((prev) => ({ ...prev, tableBodySize: nextBody, tableHeaderSize: nextHdr, baseFontSize: nextBase }));
                  }}
                  className="w-5 h-5 flex items-center justify-center rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                  title="کاهش سایز فونت"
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
                  title="افزایش سایز فونت"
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
                  title="کاهش ارتفاع ردیف‌ها"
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
                  title="افزایش ارتفاع ردیف‌ها"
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
                title="باز کردن پنل تنظیم کامل ابعاد و رنگ‌ها"
              >
                <SlidersHorizontal className={`w-3.5 h-3.5 ${isDimensionsPanelOpen ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`} />
                <span>{isDimensionsPanelOpen ? 'بستن تنظیمات ابعاد' : 'تنظیمات ابعاد و رنگ'}</span>
              </button>
            </div>
          </div>

          {/* Interactive Table Dimensions Panel */}
          <div className="no-print max-w-[840px] w-full mb-3">
            <InvoiceTableDimensionsPanel
              isOpen={isDimensionsPanelOpen}
              onClose={() => setIsDimensionsPanelOpen(false)}
              layout={currentPrintLayout}
              onChangeLayout={(newLayout) => setCurrentPrintLayout(newLayout)}
              onSaveAsDefault={() => handleSavePrintLayout(currentPrintLayout)}
              onResetToDefault={handleResetPrintLayout}
              pageSize={pageSize}
              orientation={orientation}
            />
          </div>

          <div 
            id="printable-exit-slip"
            style={{
              ...(getPrintLayoutCssVariables(currentPrintLayout, pageSize, orientation)),
              backgroundColor: currentPrintLayout.pageBgColor || '#ffffff',
              background: currentPrintLayout.pageBgColor || '#ffffff'
            }}
            className={`print-container print-white-bg border border-slate-300 rounded-2xl text-slate-900 shadow-sm print:border-none print:shadow-none print:p-0 print:m-0 print:max-w-none print:rounded-none w-full transition-all flex flex-col justify-between ${
              isA5 ? 'paper-a5' : 'paper-a4'
            } ${isLandscape ? 'paper-landscape' : 'paper-portrait'}`}
          >
            {template === 'simple' ? (
              <SimpleExitSlipLayout
                invoice={invoice}
                settings={settings}
                slipLog={slipLog}
                currentUser={currentUser}
                slipNumber={slipNumber}
                issuedTime={issuedTime}
                originWarehouseName={originWarehouseName}
                totalUnits={totalUnits}
                pageSize={pageSize}
                orientation={orientation}
                activeBatch={activeBatch}
              />
            ) : (
              <div className="standard-exit-slip-layout h-full flex-1 flex flex-col justify-between w-full">
                {/* Header: Store details & Exit Voucher Title */}
                <div className="exit-slip-header border-b-2 border-slate-900 pb-3 sm:pb-4 mb-3 sm:mb-4">
              <div className="exit-slip-header-row flex flex-row items-start justify-between gap-2.5 sm:gap-4">
                {/* Store Branding */}
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-black text-sm shrink-0 print:border print:border-slate-800">
                      {settings.storeName ? settings.storeName.charAt(0) : 'ا'}
                    </span>
                    <h1 className="exit-slip-title text-base sm:text-xl font-black text-slate-900">
                      {settings.storeName || 'فروشگاه و انبار مرکزی'}
                    </h1>
                  </div>
                  {settings.tagline && (
                    <p className="text-[11px] sm:text-xs text-slate-500 font-medium">{settings.tagline}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 pt-0.5">
                    {settings.phone && (
                      <span className="flex items-center gap-1">
                        <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>تلفن: {toPersianDigits(settings.phone)}</span>
                      </span>
                    )}
                    {settings.address && (
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>{settings.address}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Slip Badge Title & Serial */}
                <div 
                  className="exit-slip-badge-box text-right shrink-0 bg-slate-50 border border-slate-200 rounded-xl p-2 sm:p-2.5 print:bg-white print:border-slate-800 flex flex-col justify-between"
                  style={{ width: '200px' }}
                >
                  <div className="flex items-center justify-start sm:justify-end gap-2 mb-1">
                    <div className="exit-slip-badge inline-block border-2 border-slate-900 bg-slate-900 text-white px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-lg text-xs sm:text-sm font-black text-center w-full">
                      حواله تحویل کالا
                    </div>
                  </div>
                  <div className="exit-slip-meta-grid grid grid-cols-2 gap-x-2 text-[11px] font-['Vazirmatn'] text-slate-700 pt-1.5 border-t border-slate-200">
                    <div className="text-right">
                      <span className="text-slate-400 text-[10px] block leading-tight">شماره حواله:</span>
                      <strong className="text-slate-900 font-bold block pt-0.5" style={{ fontSize: '13px' }}>{toPersianDigits(slipNumber)}</strong>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-400 text-[10px] block leading-tight">تاریخ صدور:</span>
                      <strong className="text-slate-900 text-xs font-bold block pt-0.5">{toPersianDigits(invoice.date)}</strong>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Consolidated 2-Column Info Deck */}
            <div className="exit-slip-info-deck grid grid-cols-2 gap-3 mb-3 sm:mb-4 text-xs">
              
              {/* Card 1: Origin Warehouse (مشخصات انبار مبدأ و بارگیری) */}
              <div className="exit-slip-card bg-slate-50/90 border border-slate-200/90 rounded-xl p-3 flex flex-col justify-between print:bg-white">
                <div>
                  <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-slate-200">
                    <div className="flex items-center gap-1.5 font-bold text-slate-800">
                      <Warehouse className="w-3.5 h-3.5 text-amber-600" />
                      <span>انبار مبدأ بارگیری و خروج:</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                        {originWarehouseName}
                      </span>
                      {settings.originWarehouseCode && (
                        <span className="text-[10px] font-mono text-slate-500">
                          ({toPersianDigits(settings.originWarehouseCode)})
                        </span>
                      )}
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setOriginWarehouseFormData({
                              originWarehouseName: settings.originWarehouseName || 'انبار مرکزی سپهر',
                              originWarehouseCode: settings.originWarehouseCode || 'WH-01',
                              originWarehouseAddress: settings.originWarehouseAddress || '',
                              originWarehousePhone: settings.originWarehousePhone || '',
                              originWarehouseManager: settings.originWarehouseManager || '',
                            });
                            setShowWarehouseConfigModal(true);
                          }}
                          data-html2canvas-ignore="true"
                          className="no-print no-pdf print:hidden text-[10px] text-blue-600 hover:text-blue-800 underline mr-1 cursor-pointer"
                          title="ویرایش مشخصات انبار مبدأ"
                        >
                          ویرایش
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500">متصدی / انباردار: </span>
                      <strong className="text-slate-800">{settings.originWarehouseManager || currentUser?.fullName || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">تلفن انبار: </span>
                      <span className="font-['Vazirmatn'] font-semibold text-slate-800">
                        {settings.originWarehousePhone ? toPersianDigits(settings.originWarehousePhone) : (settings.phone ? toPersianDigits(settings.phone) : '—')}
                      </span>
                    </div>
                    <div className="col-span-2 pt-1 border-t border-slate-200/60">
                      <span className="text-slate-500">نشانی محل بارگیری: </span>
                      <span className="text-slate-800 font-medium">
                        {settings.originWarehouseAddress || settings.address || 'آدرس انبار مرکزی'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-2 pt-1.5 border-t border-slate-200/60 flex items-center justify-between text-[10px] text-slate-500">
                  <span>وضعیت چاپ سند:</span>
                  <span className="font-['Vazirmatn'] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {slipLog.printCount > 0 ? `چاپ نوبت ${toPersianDigits(slipLog.printCount + 1)}` : 'نسخه اول (اصل سند)'}
                  </span>
                </div>
              </div>

              {/* Card 2: Destination, Customer & Transport Fleet (مشخصات تحویل‌گیرنده و ناوگان حمل) */}
              <div className="exit-slip-card bg-slate-50/90 border border-slate-200/90 rounded-xl p-3 flex flex-col justify-between print:bg-white">
                <div>
                  <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-slate-200">
                    <div className="flex items-center gap-1.5 font-bold text-slate-800">
                      <Truck className="w-3.5 h-3.5 text-blue-600" />
                      <span>تحویل‌گیرنده و ناوگان حمل:</span>
                    </div>
                    <div>
                      {activeBatch ? (
                        <span className="inline-flex items-center gap-1 bg-sky-100 text-sky-800 px-2 py-0.5 rounded-full text-[10px] font-bold border border-sky-300">
                          <Check className="w-3 h-3 text-sky-600" />
                          <span>تحویل مرحله {toPersianDigits(activeBatch.batchNumber)}</span>
                        </span>
                      ) : progress.status === 'delivered' ? (
                        <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full text-[10px] font-bold border border-emerald-300">
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>بار تحویل کامل شد</span>
                        </span>
                      ) : progress.status === 'partial' ? (
                        <span className="inline-flex items-center gap-1 bg-sky-100 text-sky-800 px-2 py-0.5 rounded-full text-[10px] font-bold border border-sky-300">
                          <Clock className="w-3 h-3 text-sky-600" />
                          <span>تحویل جزئی ({toPersianDigits(progress.totalDelivered)} از {toPersianDigits(progress.totalOrdered)})</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full text-[10px] font-bold border border-amber-300">
                          <Clock className="w-3 h-3 text-amber-600" />
                          <span>در انتظار بارگیری</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-slate-500">خریدار / کارفرما: </span>
                        <strong className="text-slate-900">{invoice.customerName}</strong>
                      </div>
                      {invoice.customerPhone && (
                        <div className="font-['Vazirmatn'] text-slate-700">
                          {toPersianDigits(invoice.customerPhone)}
                        </div>
                      )}
                    </div>

                    {invoice.customerNationalId && (
                      <div className="pt-0.5 text-[10.5px]">
                        <span className="text-slate-500">شناسه / کد ملی مشتری: </span>
                        <span className="font-mono text-slate-800 font-semibold">{toPersianDigits(invoice.customerNationalId)}</span>
                      </div>
                    )}

                    {invoice.customerAddress && (
                      <div className="pt-1 border-t border-slate-200/60 text-slate-700">
                        <span className="text-slate-500">نشانی تحویل بار: </span>
                        <span className="font-medium text-slate-900">{invoice.customerAddress}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200/60">
                      <div>
                        <span className="text-slate-500">تحویل‌گیرنده / راننده: </span>
                        <strong className="text-slate-800 font-['Vazirmatn']">
                          {effectiveReceiverName || invoice.customerName || '—'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500">تماس راننده: </span>
                        <span className="font-['Vazirmatn'] font-semibold text-slate-800">
                          {effectiveReceiverPhone ? toPersianDigits(effectiveReceiverPhone) : (invoice.customerPhone ? toPersianDigits(invoice.customerPhone) : '—')}
                        </span>
                      </div>
                    </div>

                    {/* Vehicle & Iranian License Plate */}
                    <div className="pt-1 border-t border-slate-200/60 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-slate-500">مشخصات خودرو و پلاک: </span>
                        {effectiveVehicleInfo ? (
                          <MiniIranPlate plateInfo={effectiveVehicleInfo} />
                        ) : (
                          <span className="text-slate-400 italic">ثبت نشده</span>
                        )}
                      </div>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => setShowDeliveryModal(true)}
                          data-html2canvas-ignore="true"
                          className="no-print no-pdf print:hidden text-[10px] text-blue-600 hover:text-blue-800 underline cursor-pointer"
                        >
                          {effectiveVehicleInfo ? 'ویرایش' : 'ثبت خودرو'}
                        </button>
                      )}
                    </div>

                    {effectiveDeliveryNotes && (
                      <div className="pt-1 text-slate-600">
                        <span className="text-slate-400">یادداشت خروج / بارنامه: </span>
                        <span className="font-medium text-slate-800">{effectiveDeliveryNotes}</span>
                      </div>
                    )}
                  </div>
                </div>

                {effectiveDeliveredAt && (
                  <div className="mt-2 pt-1.5 border-t border-slate-200/60 flex items-center justify-between text-[10px] text-slate-500 font-['Vazirmatn']">
                    <span>زمان تایید خروج: {toPersianDigits(effectiveDeliveredAt)}</span>
                    {effectiveDeliveredBy && <span>توسط: {effectiveDeliveredBy}</span>}
                  </div>
                )}
              </div>

            </div>

            {/* Items Physical Inventory Table (NO FINANCIAL / PRICE DATA) */}
            <div className="exit-slip-table-box mb-4 overflow-hidden border border-slate-300 rounded-xl bg-white">
              <div className="exit-slip-table-header bg-slate-100/90 px-3.5 py-2 text-xs font-bold text-slate-800 border-b border-slate-300 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <PackageCheck className="w-4 h-4 text-emerald-600" />
                  <span>لیست اقلام تحویلی از انبار (کنترل فیزیکی اقلام)</span>
                </span>
                <span className="text-[10px] sm:text-[11px] text-slate-500 font-normal">
                  (سند انبارداری - فاقد هرگونه قیمت و گردش مالی)
                </span>
              </div>

              <div className="overflow-x-visible sm:overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs border border-slate-300">
                  <thead>
                    <tr 
                      className="bg-slate-100 text-slate-900 font-bold"
                      style={{ height: `${liveHeaderH}px` }}
                    >
                      <th 
                        className="border-l border-slate-300 text-center align-middle" 
                        style={{ 
                          width: `${currentPrintLayout.colWidthIndex ? Math.round(currentPrintLayout.colWidthIndex * scaleRatio) : 38}px`,
                          minWidth: `${currentPrintLayout.colWidthIndex ? Math.round(currentPrintLayout.colWidthIndex * scaleRatio) : 38}px`,
                          height: `${liveHeaderH}px`,
                          paddingTop: `${liveRowPy}px`,
                          paddingBottom: `${liveRowPy}px`,
                          paddingLeft: `${liveCellPx}px`,
                          paddingRight: `${liveCellPx}px`,
                          fontSize: `${liveTableHeaderFontSize - 1.5}px`
                        }}
                      >
                        ردیف
                      </th>
                      <th 
                        className="border-l border-slate-300 text-center align-middle" 
                        style={{ 
                          width: `${currentPrintLayout.colWidthCode ? Math.round(currentPrintLayout.colWidthCode * scaleRatio) : 75}px`,
                          minWidth: `${currentPrintLayout.colWidthCode ? Math.round(currentPrintLayout.colWidthCode * scaleRatio) : 75}px`,
                          height: `${liveHeaderH}px`,
                          paddingTop: `${liveRowPy}px`,
                          paddingBottom: `${liveRowPy}px`,
                          paddingLeft: `${liveCellPx}px`,
                          paddingRight: `${liveCellPx}px`,
                          fontSize: `${liveTableHeaderFontSize}px`
                        }}
                      >
                        کد کالا
                      </th>
                      <th 
                        className="border-l border-slate-300 align-middle" 
                        style={{ 
                          height: `${liveHeaderH}px`,
                          paddingTop: `${liveRowPy}px`,
                          paddingBottom: `${liveRowPy}px`,
                          paddingLeft: `${liveCellPx}px`,
                          paddingRight: `${liveCellPx}px`,
                          fontSize: `${liveTableHeaderFontSize}px`
                        }}
                      >
                        شرح کالا و مشخصات فنی
                      </th>
                      <th 
                        className="border-l border-slate-300 text-center align-middle" 
                        style={{ 
                          width: `${currentPrintLayout.colWidthUnit ? Math.round(currentPrintLayout.colWidthUnit * scaleRatio) : 55}px`,
                          minWidth: `${currentPrintLayout.colWidthUnit ? Math.round(currentPrintLayout.colWidthUnit * scaleRatio) : 55}px`,
                          height: `${liveHeaderH}px`,
                          paddingTop: `${liveRowPy}px`,
                          paddingBottom: `${liveRowPy}px`,
                          paddingLeft: `${liveCellPx}px`,
                          paddingRight: `${liveCellPx}px`,
                          fontSize: `${liveTableHeaderFontSize}px`
                        }}
                      >
                        واحد
                      </th>
                      <th 
                        className="border-l border-slate-300 text-center align-middle bg-slate-200/80 font-black" 
                        style={{ 
                          width: `${currentPrintLayout.colWidthQty ? Math.round(currentPrintLayout.colWidthQty * scaleRatio) : 75}px`,
                          minWidth: `${currentPrintLayout.colWidthQty ? Math.round(currentPrintLayout.colWidthQty * scaleRatio) : 75}px`,
                          height: `${liveHeaderH}px`,
                          paddingTop: `${liveRowPy}px`,
                          paddingBottom: `${liveRowPy}px`,
                          paddingLeft: `${liveCellPx}px`,
                          paddingRight: `${liveCellPx}px`,
                          fontSize: `${liveTableHeaderFontSize}px`
                        }}
                      >
                        تعداد حواله
                      </th>
                      <th 
                        className="border-l border-slate-300 text-center align-middle font-bold" 
                        style={{ 
                          width: `${currentPrintLayout.colWidthQty ? Math.round(currentPrintLayout.colWidthQty * scaleRatio) : 75}px`,
                          minWidth: `${currentPrintLayout.colWidthQty ? Math.round(currentPrintLayout.colWidthQty * scaleRatio) : 75}px`,
                          height: `${liveHeaderH}px`,
                          paddingTop: `${liveRowPy}px`,
                          paddingBottom: `${liveRowPy}px`,
                          paddingLeft: `${liveCellPx}px`,
                          paddingRight: `${liveCellPx}px`,
                          fontSize: `${liveTableHeaderFontSize}px`
                        }}
                      >
                        {activeBatch ? 'تحویل این نوبت' : 'تعداد تحویلی'}
                      </th>
                      <th 
                        className="text-center align-middle" 
                        style={{ 
                          width: '72px',
                          minWidth: '72px',
                          height: `${liveHeaderH}px`,
                          paddingTop: `${liveRowPy}px`,
                          paddingBottom: `${liveRowPy}px`,
                          paddingLeft: `${liveCellPx}px`,
                          paddingRight: `${liveCellPx}px`,
                          fontSize: `${liveTableHeaderFontSize - 0.5}px`
                        }}
                      >
                        {progress.hasPartialHistory ? 'باقیمانده' : 'کنترل سلامت'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {standardDisplayRows.map((row, index) => {
                      const item = row.item;
                      return (
                      <tr
                        key={row.itemKey || index}
                        className={`border-b border-slate-200 ${
                          index % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'
                        } hover:bg-slate-100/60 transition-colors`}
                        style={{ height: `${liveRowMinH}px` }}
                      >
                        <td 
                          className="border-l border-slate-200 text-center align-middle font-['Vazirmatn'] text-slate-500 font-bold" 
                          style={{ 
                            height: `${liveRowMinH}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            fontSize: `${liveTableBodyFontSize}px`
                          }}
                        >
                          {toPersianDigits(index + 1)}
                        </td>
                        <td 
                          className="border-l border-slate-200 text-center align-middle font-['Vazirmatn'] text-slate-700 font-mono" 
                          style={{ 
                            height: `${liveRowMinH}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            fontSize: `${liveTableBodyFontSize}px`
                          }}
                        >
                          {toPersianDigits(item.productCode || (item.productId ? item.productId.replace('prod-', '') : '—'))}
                        </td>
                        <td 
                          className="border-l border-slate-200 font-bold text-slate-900 align-middle"
                          style={{
                            height: `${liveRowMinH}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            fontSize: `${liveTableBodyFontSize}px`
                          }}
                        >
                          <span>{item.productName}</span>
                          {item.variantName && (
                            <span 
                              className="text-slate-500 font-normal mr-1.5" 
                              style={{ fontSize: `${Math.max(7.5, liveTableBodyFontSize - 1)}px` }}
                            >
                              ({item.variantName})
                            </span>
                          )}
                        </td>
                        <td 
                          className="border-l border-slate-200 text-center align-middle text-slate-600" 
                          style={{ 
                            height: `${liveRowMinH}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            fontSize: `${liveTableBodyFontSize}px`
                          }}
                        >
                          {item.unit || 'عدد'}
                        </td>
                        <td 
                          className="border-l border-slate-200 text-center align-middle font-['Vazirmatn'] font-black text-slate-900 bg-slate-50/60" 
                          style={{ 
                            height: `${liveRowMinH}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            fontSize: `${liveTableBodyFontSize}px`
                          }}
                        >
                          {toPersianDigits(row.orderedQty)}
                        </td>
                        <td 
                          className="border-l border-slate-200 text-center align-middle"
                          style={{ 
                            height: `${liveRowMinH}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            fontSize: `${liveTableBodyFontSize + 0.5}px`
                          }}
                        >
                          <span className="font-['Vazirmatn'] font-bold text-slate-800">
                            {toPersianDigits(row.batchQty)}
                          </span>
                        </td>
                        <td 
                          className="text-center align-middle"
                          style={{ 
                            height: `${liveRowMinH}px`,
                            paddingTop: `${liveRowPy}px`,
                            paddingBottom: `${liveRowPy}px`,
                            paddingLeft: `${liveCellPx}px`,
                            paddingRight: `${liveCellPx}px`,
                            fontSize: `${Math.max(8, liveTableBodyFontSize - 0.5)}px`
                          }}
                        >
                          {progress.hasPartialHistory ? (
                            row.remainingQty > 0 ? (
                              <span className="font-bold text-amber-700 font-['Vazirmatn']">
                                {toPersianDigits(row.remainingQty)}
                              </span>
                            ) : (
                              <span className="font-bold text-emerald-700">✓ کامل</span>
                            )
                          ) : (
                            <div className="w-4 h-4 border border-slate-400 rounded-xs mx-auto flex items-center justify-center text-[10px] text-emerald-600 font-bold">
                              ✓
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-bold border-t-2 border-slate-300 text-slate-900 text-xs">
                      <td 
                        colSpan={4} 
                        className="py-2 px-2.5 text-left border-l border-slate-300 align-middle" 
                        style={{ 
                          height: `${Math.round(liveRowMinH * 0.9)}px`,
                          fontSize: `${liveTableBodyFontSize + 0.5}px`
                        }}
                      >
                        {activeBatch ? `مجموع تحویلی مرحله ${toPersianDigits(activeBatch.batchNumber)}:` : 'مجموع کل اقلام فیزیکی تحویل شده:'}
                      </td>
                      <td 
                        className="py-2 px-1.5 text-center font-['Vazirmatn'] font-black text-emerald-800 bg-emerald-50 border-l border-slate-300 align-middle" 
                        style={{ 
                          fontSize: `${liveTableBodyFontSize + 2}px` 
                        }}
                      >
                        {toPersianDigits(standardDisplayTotalDelivered)}
                      </td>
                      <td 
                        colSpan={2} 
                        className="py-2 px-2.5 text-slate-600 align-middle" 
                        style={{ 
                          fontSize: `${liveTableBodyFontSize}px` 
                        }}
                      >
                        {progress.totalRemaining > 0
                          ? `(${toPersianDigits(standardDisplayRows.length)} ردیف • باقیمانده کل: ${toPersianDigits(progress.totalRemaining)} از ${toPersianDigits(standardDisplayTotalOrdered)})`
                          : `(${toPersianDigits(standardDisplayRows.length)} ردیف کالایی)`}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Delivery Terms & Notes */}
            <div className="exit-slip-terms bg-slate-50 border border-slate-200 rounded-xl p-2.5 sm:p-3 mb-3 sm:mb-4 text-xs text-slate-600 space-y-1">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>ضوابط و شرایط ترخیص و خروج از انبار:</span>
              </div>
              <div className="exit-slip-terms-grid grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] leading-relaxed pt-0.5">
                <p>
                  ۱. کلیه اقلام فوق از لحاظ تعداد فیزیکی، بسته‌بندی و سلامت ظاهری به رویت و تایید کامل رسید.
                </p>
                <p>
                  ۲. خروج هرگونه بار از محوطه انبار منوط به امضای متصدی انبار و تایید سلامت بارگیری خودرو می‌باشد.
                </p>
              </div>
              {invoice.notes && (
                <div className="pt-1.5 mt-1 border-t border-slate-200 text-slate-700 text-[11px]">
                  <span className="font-bold">یادداشت فاکتور / حواله: </span>
                  <span>{invoice.notes}</span>
                </div>
              )}
            </div>

            {/* Signatures Grid */}
            <div className="exit-slip-signatures grid grid-cols-3 gap-2 sm:gap-3.5 pt-2 border-t border-slate-300 text-center text-xs">
              
              {/* انباردار */}
              <div className="signature-box bg-slate-50/80 border border-slate-300 rounded-xl p-2.5 flex flex-col justify-between min-h-[96px]">
                <div>
                  <div className="font-bold text-slate-900">
                    <span style={{ fontSize: '10px' }}>انباردار: </span>
                    <span className="font-semibold text-slate-800" style={{ fontSize: '12px' }}>
                      {settings.originWarehouseManager || currentUser?.fullName || 'متصدی انبار'}
                    </span>
                  </div>
                </div>
                <div className="signature-box-line border-t border-dashed border-slate-400 pt-1 text-[9.5px] text-slate-500 font-medium">
                  امضا، مهر و تایید خروج فیزیکی کالا
                </div>
              </div>

              {/* خودرو / راننده */}
              <div className="signature-box bg-slate-50/80 border border-slate-300 rounded-xl p-2.5 flex flex-col justify-between min-h-[96px]">
                <div>
                  <div className="font-bold text-slate-900">
                    <span style={{ fontSize: '10px' }}>خودرو / راننده: </span>
                    <span className="font-semibold text-slate-800" style={{ fontSize: '12px' }}>
                      {effectiveReceiverName || 'متصدی خودرو'}
                    </span>
                  </div>
                  {effectiveVehicleInfo && (
                    <span className="signature-box-subtitle text-[10px] text-slate-700 block mt-0.5 font-medium">
                      {effectiveVehicleInfo}
                    </span>
                  )}
                </div>
                <div className="signature-box-line border-t border-dashed border-slate-400 pt-1 text-[9.5px] text-slate-500 font-medium">
                  امضا، تایید سلامت بارگیری و تحویل به ماشین
                </div>
              </div>

              {/* تحویل‌گیرنده / خریدار */}
              <div className="signature-box bg-slate-50/80 border border-slate-300 rounded-xl p-2.5 flex flex-col justify-between min-h-[96px]">
                <div>
                  <div className="font-bold text-slate-900">
                    <span style={{ fontSize: '10px' }}>تحویل‌گیرنده / خریدار: </span>
                    <span className="font-semibold text-slate-800" style={{ fontSize: '12px' }}>
                      {invoice.customerName || 'کارفرما / مشتری محترم'}
                    </span>
                  </div>
                  {invoice.customerPhone && (
                    <span className="signature-box-subtitle text-[10px] text-slate-700 block mt-0.5 font-['Vazirmatn']">
                      تلفن: {toPersianDigits(invoice.customerPhone)}
                    </span>
                  )}
                </div>
                <div className="signature-box-line border-t border-dashed border-slate-400 pt-1 text-[9.5px] text-slate-500 font-medium">
                  امضا، تایید نهایی و دریافت قطعی اجناس
                </div>
              </div>

            </div>
            </div>
          )}

          </div>
        </div>

        {/* MODAL FOOTER (No Print) */}
        <div className="no-print bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 px-4 sm:px-6 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-900/80 sm:bg-transparent px-3 py-1.5 sm:p-0 rounded-xl border border-slate-200/80 dark:border-slate-700/80 sm:border-none w-full sm:w-auto">
            <span className="p-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70 shrink-0">
              <CheckSquare className="w-3.5 h-3.5" />
            </span>
            <span className="leading-relaxed font-medium">
              ثبت خودکار سوابق چاپ و صدور در سامانه انبار
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto">
            {/* Close Button */}
            <button
              id="exit-slip-footer-close-btn"
              type="button"
              onClick={onClose}
              className="order-last sm:order-first px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white active:scale-95 transition-all cursor-pointer shadow-2xs"
            >
              بستن
            </button>

            {/* Social Share Button */}
            <button
              id="exit-slip-footer-social-btn"
              type="button"
              onClick={() => setShowSocialModal(true)}
              className="flex items-center justify-center gap-1.5 bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 hover:bg-sky-600 hover:text-white border border-sky-200 dark:border-sky-800/70 hover:border-sky-600 active:scale-95 px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
              title="ارسال به شبکه‌های اجتماعی"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>اشتراک‌گذاری</span>
            </button>

            {/* PDF Export Button */}
            <button
              id="exit-slip-footer-pdf-btn"
              type="button"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="flex items-center justify-center gap-1.5 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white border border-rose-200 dark:border-rose-800/70 hover:border-rose-600 active:scale-95 disabled:opacity-60 px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
              title="تبدیل به PDF استاندارد و کم‌حجم"
            >
              {isExportingPdf ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600 dark:text-rose-400" />
                  <span>در حال ساخت...</span>
                </>
              ) : (
                <>
                  <FileDown className="w-3.5 h-3.5" />
                  <span>دانلود PDF</span>
                </>
              )}
            </button>

            {/* Main Print Button */}
            <button
              id="exit-slip-footer-print-btn"
              type="button"
              onClick={() => handlePrint('new-window')}
              className="flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white px-5 py-2 rounded-xl text-xs font-black transition-all shadow-sm shadow-emerald-600/20 cursor-pointer"
              title="باز کردن پنجره پرینتر جهت چاپ مستقیم حواله تحویل"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ حواله تحویل</span>
            </button>
          </div>
        </div>

      </div>

      {/* MODAL: SOCIAL MEDIA SHARE & MANAGER ADDRESS CONFIGURATION */}
      {showSocialModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-lg overflow-hidden animate-fadeIn">
            
            {/* Social Modal Header */}
            <div className="bg-slate-900 dark:bg-slate-800 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-sky-400" />
                <h3 className="font-bold text-sm">ارسال برگه خروج به شبکه‌های اجتماعی</h3>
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
              {/* PRIMARY: DIRECT PDF SHARE & DOWNLOAD (REMAINS EXACTLY AS PDF) */}
              <div className="bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/70 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileDown className="w-4 h-4 text-sky-700 dark:text-sky-300 shrink-0" />
                    <span className="text-xs font-bold text-sky-950 dark:text-sky-200">
                      ارسال برگه خروج به صورت فایل PDF
                    </span>
                  </div>
                  <span className="text-[10px] bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 font-bold px-2 py-0.5 rounded">
                    سند رسمی انبارداری
                  </span>
                </div>
                <p className="text-[11px] text-sky-800 dark:text-sky-300 leading-relaxed">
                  فایل PDF کم‌حجم تولید شده و از طریق منوی اشتراک‌گذاری سیستم یا پیام‌رسان‌ها به عنوان سند رسمی ارسال می‌گردد:
                </p>

                {/* Template Selector inside Social/PDF Modal */}
                <div className="flex items-center justify-between bg-white/90 dark:bg-slate-900/90 p-2 rounded-xl border border-sky-200 dark:border-sky-800/70 text-xs">
                  <span className="text-[11px] font-bold text-sky-950 dark:text-sky-200">طرح و قالب خروجی PDF:</span>
                  <div className="inline-flex rounded-lg p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80">
                    <button
                      type="button"
                      id="exit-slip-social-tpl-simple-btn"
                      onClick={() => setTemplate('simple')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                        template === 'simple'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      ساده و خوانا (جدید)
                    </button>
                    <button
                      type="button"
                      id="exit-slip-social-tpl-standard-btn"
                      onClick={() => setTemplate('standard')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                        template === 'standard'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      استاندارد
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    id="exit-slip-share-pdf-direct-btn"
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
                    id="exit-slip-modal-download-pdf-btn"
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
                    id="exit-slip-send-telegram-pdf-btn"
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

              {/* SECTION 3: COPY COMPLETE TEXT */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400">کپی متن خلاصه حواله در حافظه:</span>
                <button
                  type="button"
                  onClick={handleCopyText}
                  className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'کپی شد!' : 'کپی متن حواله'}</span>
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

      {/* Exit Slip Delivery Modal (for quick confirmation from inside print view) */}
      {!isReadOnly && showDeliveryModal && (
        <ExitSlipDeliveryModal
          isOpen={showDeliveryModal}
          invoice={invoice}
          slipLog={slipLog}
          settings={settings}
          currentUser={currentUser}
          onClose={() => setShowDeliveryModal(false)}
          onSave={(deliveryData) => {
            if (onUpdateDelivery) {
              onUpdateDelivery(deliveryData);
            }
            showNotification(
              deliveryData.isDelivered 
                ? 'وضعیت تحویل بار و مشخصات وسیله نقلیه با موفقیت ثبت شد.' 
                : 'مشخصات راننده و خودرو ذخیره شد.'
            );
          }}
        />
      )}

      {/* Origin Warehouse Settings Modal (Quick Edit by Management) */}
      {!isReadOnly && showWarehouseConfigModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs font-['Vazirmatn']">
          <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-700/80 animate-scaleUp">
            <div className="bg-slate-900 dark:bg-slate-800 text-white px-5 py-3.5 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Warehouse className="w-5 h-5 text-amber-400" />
                <div>
                  <h4 className="font-bold text-sm text-white">تنظیم مشخصات انبار مبدأ (حواله خروج)</h4>
                  <p className="text-[11px] text-slate-400">تغییر نام، آدرس، تلفن و متصدی انبار مبدأ جهت درج در برگه خروج</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowWarehouseConfigModal(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveOriginWarehouse} className="p-4 sm:p-5 space-y-4 text-xs">
              {/* Warehouse selector if warehouses exist */}
              {settings.warehouses && settings.warehouses.length > 0 && (
                <div className="bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80">
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    انتخاب از انبارهای تعریف‌شده:
                  </label>
                  <select
                    value=""
                    onChange={(e) => {
                      const selId = e.target.value;
                      const wh = settings.warehouses?.find(w => w.id === selId);
                      if (wh) {
                        setOriginWarehouseFormData({
                          originWarehouseName: wh.name,
                          originWarehouseCode: wh.code || '',
                          originWarehouseAddress: wh.address || '',
                          originWarehousePhone: wh.phone || '',
                          originWarehouseManager: wh.managerName || '',
                        });
                      }
                    }}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 font-bold cursor-pointer"
                  >
                    <option value="">-- انتخاب انبار جهت جایگذاری مشخصات --</option>
                    {settings.warehouses.map((wh) => (
                      <option key={wh.id} value={wh.id}>
                        {wh.name} {wh.isDefault ? '(پیش‌فرض)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    نام انبار مبدأ <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={originWarehouseFormData.originWarehouseName}
                    onChange={(e) => setOriginWarehouseFormData({ ...originWarehouseFormData, originWarehouseName: e.target.value })}
                    placeholder="مثال: انبار مرکزی سپهر"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    کد / شناسه انبار مبدأ
                  </label>
                  <input
                    type="text"
                    value={originWarehouseFormData.originWarehouseCode}
                    onChange={(e) => setOriginWarehouseFormData({ ...originWarehouseFormData, originWarehouseCode: e.target.value })}
                    placeholder="مثال: WH-01"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    شماره تماس انبار مبدأ
                  </label>
                  <input
                    type="text"
                    value={originWarehouseFormData.originWarehousePhone}
                    onChange={(e) => setOriginWarehouseFormData({ ...originWarehouseFormData, originWarehousePhone: e.target.value })}
                    placeholder="مثال: ۰۲۱-۵۵۶۶۷۷۸۸"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs dir-ltr text-right focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    نام مسئول / سرپرست انبار
                  </label>
                  <input
                    type="text"
                    value={originWarehouseFormData.originWarehouseManager}
                    onChange={(e) => setOriginWarehouseFormData({ ...originWarehouseFormData, originWarehouseManager: e.target.value })}
                    placeholder="مثال: مرتضی اکبری"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    نشانی و آدرس دقیق محل بارگیری
                  </label>
                  <textarea
                    rows={2}
                    value={originWarehouseFormData.originWarehouseAddress}
                    onChange={(e) => setOriginWarehouseFormData({ ...originWarehouseFormData, originWarehouseAddress: e.target.value })}
                    placeholder="آدرس دقیق و راهنمای بارگیری رانندگان..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowWarehouseConfigModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-xl shadow-md cursor-pointer transition-all"
                >
                  ذخیره تنظیمات انبار
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Telegram Send PDF Modal */}
      {isTelegramModalOpen && (
        <TelegramSendPdfModal
          isOpen={isTelegramModalOpen}
          onClose={() => setIsTelegramModalOpen(false)}
          settings={settings}
          documentTitle={`حواله خروج انبار شماره ${invoice.invoiceNumber}`}
          defaultFilename={`برگه_خروج_انبار_فاکتور_${invoice.invoiceNumber}_${pageSize}.pdf`}
          defaultCaption={formatExitSlipTelegramCaption(invoice, slipLog, settings)}
          customerName={slipLog.receiverName || invoice.customerName}
          pdfBlobGenerator={async () => {
            const filename = `برگه_خروج_انبار_فاکتور_${invoice.invoiceNumber}_${pageSize}.pdf`;
            const exitSlipQualityPreset = (settings?.pdfExitSlipQuality as any) || 'high';
            return await generatePdfBlob('printable-exit-slip', filename, {
              pageSize,
              orientation,
              documentType: 'exit_slip',
              quality: exitSlipQualityPreset,
              marginMm: currentPrintLayout.pageMarginMm,
              printLayout: currentPrintLayout,
            });
          }}
        />
      )}

    </div>
  );
};
