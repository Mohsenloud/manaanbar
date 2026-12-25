import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Invoice, ExitSlipData, AppUser, StoreSettings, SavedVehicle } from '../types';
import { getCurrentJalaliDate, getCurrentJalaliTime, toEnglishDigits, toPersianDigits } from '../utils/jalali';
import { StorageService } from '../utils/storage';
import { apiFetch } from '../utils/authClient';
import { confirmAction } from '../utils/confirmDialog';
import {
  Truck,
  X,
  CheckCircle2,
  Clock,
  User,
  Phone,
  UserCheck,
  FileText,
  AlertCircle,
  PackageCheck,
  Printer,
  BookmarkPlus,
  Trash2,
  Search,
  ChevronDown,
  ChevronUp,
  Send,
  Camera,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Plus,
  Minus,
  Layers,
} from 'lucide-react';
import { IranPlatePicker, parseVehicleInfo } from './IranPlatePicker';
import { VehicleFleetModal } from './VehicleFleetModal';
import { DeliveryDateTimePicker } from './DeliveryDateTimePicker';
import { getExitSlipItemProgress, roundExitQty } from '../utils/exitSlipHelper';

export interface ExitSlipDeliverySavePayload {
  isDelivered: boolean;
  deliveredAt: string;
  deliveredBy: string;
  receiverName: string;
  receiverPhone: string;
  vehicleInfo: string;
  deliveryNotes: string;
  deliveryMode?: 'full_remaining' | 'partial' | 'update_info' | 'reset';
  batchItems?: Array<{ itemKey: string; quantity: number }>;
}

interface ExitSlipDeliveryModalProps {
  isOpen: boolean;
  invoice: Invoice | null;
  slipLog: ExitSlipData;
  settings?: StoreSettings;
  currentUser?: AppUser;
  onClose: () => void;
  onSave: (deliveryData: ExitSlipDeliverySavePayload) => void;
  onSaveAndPrint?: (deliveryData: ExitSlipDeliverySavePayload) => void;
}

/**
 * Compresses a selected/captured image inside the browser so plate OCR
 * uploads quickly on mobile networks. Never persisted to disk or DB.
 */
function compressImageForOcr(file: File, maxDimension = 1280, quality = 0.78): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خواندن فایل تصویر ناموفق بود.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('فرمت تصویر قابل خواندن نیست.'));
      img.onload = () => {
        const { naturalWidth, naturalHeight } = img;
        let targetW = naturalWidth;
        let targetH = naturalHeight;
        if (naturalWidth > maxDimension || naturalHeight > maxDimension) {
          if (naturalWidth >= naturalHeight) {
            targetW = maxDimension;
            targetH = Math.round((naturalHeight * maxDimension) / naturalWidth);
          } else {
            targetH = maxDimension;
            targetW = Math.round((naturalWidth * maxDimension) / naturalHeight);
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, targetW);
        canvas.height = Math.max(1, targetH);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('مرورگر امکان فشرده‌سازی تصویر را ندارد.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const mimeType = 'image/jpeg';
        const dataUrl = canvas.toDataURL(mimeType, quality);
        const base64 = dataUrl.split(',')[1] || '';
        resolve({ dataUrl, base64, mimeType });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function normalizeLetterForMatch(raw?: string): string {
  const s = String(raw || '').trim();
  if (s === 'ه' || s === 'ھ' || s === 'هـ') return 'هـ';
  if (s === 'ا' || s === 'آ' || s === 'الف') return 'الف';
  if (s === 'ي') return 'ی';
  if (s === 'ك') return 'ک';
  return s;
}

function getNowJalaliStamp(): string {
  return `${getCurrentJalaliDate()} - ساعت ${getCurrentJalaliTime()}`;
}

export const ExitSlipDeliveryModal: React.FC<ExitSlipDeliveryModalProps> = ({
  isOpen,
  invoice,
  slipLog,
  settings,
  currentUser,
  onClose,
  onSave,
  onSaveAndPrint,
}) => {
  const isPlateOcrEnabled = settings?.aiPlateOcrEnabled !== false;

  const [isDelivered, setIsDelivered] = useState<boolean>(slipLog.isDelivered ?? true);
  const [receiverName, setReceiverName] = useState<string>(slipLog.receiverName || '');
  const [receiverPhone, setReceiverPhone] = useState<string>(slipLog.receiverPhone || '');
  const [vehicleInfo, setVehicleInfo] = useState<string>(slipLog.vehicleInfo || '');
  const [deliveredAt, setDeliveredAt] = useState<string>(slipLog.deliveredAt || getNowJalaliStamp());
  const [deliveredBy, setDeliveredBy] = useState<string>(
    slipLog.deliveredBy || currentUser?.fullName || 'انباردار'
  );
  const [deliveryNotes, setDeliveryNotes] = useState<string>(slipLog.deliveryNotes || '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Temporary plate camera preview (NEVER saved to ExitSlipData or storage)
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [tempPreviewUrl, setTempPreviewUrl] = useState<string | null>(null);
  const [isScanningPlate, setIsScanningPlate] = useState<boolean>(false);
  const [scanFeedback, setScanFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Advanced / secondary options accordion (closed by default for simplicity)
  const [showMoreOptions, setShowMoreOptions] = useState<boolean>(false);

  // Partial vs full-remaining delivery state
  const [deliveryScope, setDeliveryScope] = useState<'full_remaining' | 'partial'>('full_remaining');
  const [partialQtys, setPartialQtys] = useState<Record<string, number>>({});

  // Fleet helpers (kept inside «گزینه‌های بیشتر» plus quick driver chips)
  const [savedVehicles, setSavedVehicles] = useState<Array<SavedVehicle & { sourceLabel?: string }>>(() =>
    StorageService.getExitSlipVehicles()
  );
  const [showSavedFleet, setShowSavedFleet] = useState<boolean>(false);
  const [isFleetModalOpen, setIsFleetModalOpen] = useState<boolean>(false);
  const [fleetSearchQuery, setFleetSearchQuery] = useState<string>('');
  const [vehicleFeedback, setVehicleFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [autoSaveToFleet, setAutoSaveToFleet] = useState<boolean>(true);
  const formScrollRef = useRef<HTMLFormElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const isSubmittingRef = useRef<boolean>(false);

  const showVehicleFeedback = useCallback((type: 'success' | 'error', message: string, durationMs = 3500) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setVehicleFeedback({ type, message });
    if (durationMs > 0) {
      feedbackTimerRef.current = window.setTimeout(() => {
        setVehicleFeedback(null);
        feedbackTimerRef.current = null;
      }, durationMs);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const unsub = StorageService.subscribe(() => {
      setSavedVehicles(StorageService.getExitSlipVehicles());
    });
    return () => unsub();
  }, []);

  const loadedInvoiceIdRef = useRef<string | null>(null);
  const progress = invoice ? getExitSlipItemProgress(invoice, slipLog) : null;
  const remainingRows = progress ? progress.items.filter((r) => r.remainingQty > 0) : [];
  const hasRemaining = Boolean(progress && progress.totalRemaining > 0.0001);
  const isAddingNextBatch = Boolean(progress && progress.status === 'partial' && hasRemaining);
  const isEditingCompleted = Boolean(progress && !hasRemaining);

  useEffect(() => {
    if (isOpen && invoice) {
      if (loadedInvoiceIdRef.current !== invoice.id) {
        loadedInvoiceIdRef.current = invoice.id;
        const initProgress = getExitSlipItemProgress(invoice, slipLog);
        const addingNext = initProgress.status === 'partial' && initProgress.totalRemaining > 0.0001;

        setIsDelivered(true);
        setDeliveryScope('full_remaining');
        const initialPartials: Record<string, number> = {};
        initProgress.items.forEach((r) => {
          initialPartials[r.itemKey] = 0;
        });
        setPartialQtys(initialPartials);

        if (addingNext) {
          // Fresh fields for the next pickup trip so a previous truck/driver is not reused by mistake
          setReceiverName('');
          setReceiverPhone('');
          setVehicleInfo('');
          setDeliveredAt(getNowJalaliStamp());
          setDeliveredBy(currentUser?.fullName || 'انباردار');
          setDeliveryNotes('');
        } else {
          setReceiverName(slipLog.receiverName || invoice.customerName || '');
          setReceiverPhone(slipLog.receiverPhone || invoice.customerPhone || '');
          setVehicleInfo(slipLog.vehicleInfo || '');
          setDeliveredAt(slipLog.deliveredAt || getNowJalaliStamp());
          setDeliveredBy(slipLog.deliveredBy || currentUser?.fullName || 'انباردار');
          setDeliveryNotes(slipLog.deliveryNotes || '');
        }
        setErrorMsg(null);
        setVehicleFeedback(null);
        setScanFeedback(null);
        setTempPreviewUrl(null);
      setShowSavedFleet(false);
      setShowMoreOptions(false);
      isSubmittingRef.current = false;
      }
    } else if (!isOpen) {
      loadedInvoiceIdRef.current = null;
      setTempPreviewUrl(null);
      setScanFeedback(null);
      setIsScanningPlate(false);
      isSubmittingRef.current = false;
    }
  }, [isOpen, invoice?.id]);

  // Close on Escape key when fleet sub-modal is not open and OCR scan is idle
  useEffect(() => {
    if (!isOpen || isFleetModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isScanningPlate) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isFleetModalOpen, isScanningPlate, onClose]);

  const filteredSavedVehicles = useMemo(() => {
    if (!fleetSearchQuery.trim()) return savedVehicles;
    const q = fleetSearchQuery.toLowerCase();
    return savedVehicles.filter(
      (v) =>
        (v.vehicleInfo || '').toLowerCase().includes(q) ||
        (v.vehicleType || '').toLowerCase().includes(q) ||
        (v.driverName || '').toLowerCase().includes(q) ||
        (v.driverPhone || '').includes(q) ||
        (v.plateNumber || '').includes(q)
    );
  }, [savedVehicles, fleetSearchQuery]);

  // Up to 6 most-recently used drivers for fast one-tap selection
  const quickDriverChips = useMemo(
    () =>
      savedVehicles
        .filter((v) => Boolean((v.driverName && v.driverName.trim()) || (v.vehicleInfo && v.vehicleInfo.trim())))
        .slice(0, 6),
    [savedVehicles]
  );

  if (!isOpen || !invoice || !progress) return null;

  const totalUnits = progress.totalOrdered;
  const totalSelectedPartial = roundExitQty(
    remainingRows.reduce((sum, r) => sum + Math.min(r.remainingQty, Math.max(0, Number(partialQtys[r.itemKey]) || 0)), 0)
  );

  const handleRefreshTimestamp = () => {
    setDeliveredAt(getNowJalaliStamp());
  };

  const findSavedVehicleByPlate = (part1: string, letter: string, part2: string, iranCode: string) => {
    const p1 = toEnglishDigits(part1).replace(/\D/g, '');
    const p2 = toEnglishDigits(part2).replace(/\D/g, '');
    const ic = toEnglishDigits(iranCode).replace(/\D/g, '');
    const lt = normalizeLetterForMatch(letter);
    if (p1.length !== 2 || p2.length !== 3 || !lt) return null;

    return (
      savedVehicles.find((v) => {
        const parsed = parseVehicleInfo(v.vehicleInfo || v.plateNumber || '');
        if (!parsed || parsed.isFreeText) return false;
        const vp1 = toEnglishDigits(parsed.part1 || '').replace(/\D/g, '');
        const vp2 = toEnglishDigits(parsed.part2 || '').replace(/\D/g, '');
        const vic = toEnglishDigits(parsed.iranCode || '').replace(/\D/g, '');
        const vlt = normalizeLetterForMatch(parsed.letter);
        const coreMatches = vp1 === p1 && vp2 === p2 && vlt === lt;
        if (!coreMatches) return false;
        return !ic || !vic || vic === ic;
      }) || null
    );
  };

  const handlePlateFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input value so the user can retake immediately with the same camera button
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setScanFeedback(null);
    setIsScanningPlate(true);

    try {
      const compressed = await compressImageForOcr(file, 1280, 0.78);
      setTempPreviewUrl(compressed.dataUrl);

      const response = await apiFetch('/api/ai/scan-plate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: compressed.base64,
          mimeType: compressed.mimeType,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.success || !payload?.plate) {
        setScanFeedback({
          type: 'error',
          message:
            payload?.message ||
            'پلاک واضح خوانده نشد. نزدیک‌تر و با نور بهتر دوباره عکس بگیرید یا دستی وارد کنید.',
        });
        return;
      }

      const detected = payload.plate;
      const formattedVehicle = String(detected.formattedVehicleInfo || '').trim();
      if (formattedVehicle) {
        setVehicleInfo(formattedVehicle);
      }

      // Auto-mark as delivered and capture current timestamp upon successful plate scan
      setIsDelivered(true);
      setDeliveredAt(getNowJalaliStamp());

      const matched = findSavedVehicleByPlate(
        detected.part1,
        detected.letter,
        detected.part2,
        detected.iranCode
      );

      if (matched) {
        if (matched.driverName) setReceiverName(matched.driverName);
        if (matched.driverPhone) setReceiverPhone(matched.driverPhone);
        setScanFeedback({
          type: 'success',
          message: matched.driverName
            ? `پلاک خوانده شد و نام راننده (${matched.driverName}) پر شد. لطفاً چک کنید.`
            : 'پلاک خوانده شد و زمان تحویل ثبت شد. لطفاً چک کنید.',
        });
      } else {
        setScanFeedback({
          type: 'success',
          message:
            detected.confidence === 'low'
              ? 'پلاک خوانده شد ولی کمی نامشخص بود. لطفاً عددها را چک کنید.'
              : 'پلاک با موفقیت خوانده شد و زمان الان ثبت شد.',
        });
      }
    } catch (err: any) {
      setScanFeedback({
        type: 'error',
        message: err?.message || 'خطا در ارسال عکس. لطفاً دوباره امتحان کنید یا دستی وارد نمایید.',
      });
    } finally {
      setIsScanningPlate(false);
    }
  };

  const handleClearTempPreview = () => {
    setTempPreviewUrl(null);
    setScanFeedback(null);
  };

  const persistCurrentDriverRecord = (showFeedback: boolean) => {
    const cleanInfo = vehicleInfo.trim();
    const cleanDriver = receiverName.trim();
    const cleanPhone = receiverPhone.trim();
    if (!cleanInfo && !cleanDriver) {
      if (showFeedback) {
        setVehicleFeedback({
          type: 'error',
          message: 'ابتدا نام راننده یا شماره پلاک را وارد کنید.',
        });
      }
      return null;
    }

    const parsed = cleanInfo ? parseVehicleInfo(cleanInfo) : null;
    const vehicleType = parsed?.vehicleType || (cleanInfo ? 'وانت نیسان' : 'راننده / تحویل‌گیرنده');
    const plateNumber =
      parsed && !parsed.isFreeText && parsed.part1 && parsed.part2
        ? `${parsed.part1} ${parsed.letter} ${parsed.part2} ایران ${parsed.iranCode}`
        : '';

    const saved = StorageService.addOrUpdateSavedVehicle({
      vehicleType,
      vehicleInfo: cleanInfo,
      driverName: cleanDriver,
      driverPhone: cleanPhone,
      plateNumber,
      colorDesc: parsed?.colorDesc || '',
    });

    setSavedVehicles(StorageService.getExitSlipVehicles());
    if (showFeedback) {
      showVehicleFeedback('success', `مشخصات «${saved.driverName || saved.vehicleType}» ذخیره شد.`, 4000);
    }
    return saved;
  };

  const handleRegisterVehicle = () => {
    persistCurrentDriverRecord(true);
  };

  const handleSelectSavedVehicle = (veh: SavedVehicle) => {
    if (veh.vehicleInfo && veh.vehicleInfo.trim()) {
      setVehicleInfo(veh.vehicleInfo);
    }
    if (veh.driverName) setReceiverName(veh.driverName);
    if (veh.driverPhone) setReceiverPhone(veh.driverPhone);
    setShowSavedFleet(false);
    setErrorMsg(null);
    showVehicleFeedback('success', `مشخصات «${veh.driverName || veh.vehicleType}» جای‌گذاری شد.`, 3000);
  };

  const handleDeleteSavedVehicle = async (id: string, vehInfo?: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const confirmed = await confirmAction('آیا از حذف این خودرو از لیست اطمینان دارید؟', {
      title: 'حذف خودرو',
      confirmLabel: 'بله، حذف شود',
      variant: 'danger',
    });
    if (confirmed) {
      StorageService.deleteSavedVehicle(id, vehInfo);
      setSavedVehicles(StorageService.getExitSlipVehicles());
      showVehicleFeedback('success', 'خودرو حذف شد.', 3000);
    }
  };

  const buildPayload = (): ExitSlipDeliverySavePayload => {
    const deliveryMode: ExitSlipDeliverySavePayload['deliveryMode'] = !isDelivered
      ? 'update_info'
      : isEditingCompleted
        ? 'update_info'
        : deliveryScope === 'partial'
          ? 'partial'
          : 'full_remaining';

    const batchItems =
      deliveryMode === 'partial'
        ? remainingRows
            .map((r) => ({
              itemKey: r.itemKey,
              quantity: Math.min(r.remainingQty, Math.max(0, roundExitQty(Number(partialQtys[r.itemKey]) || 0))),
            }))
            .filter((bi) => bi.quantity > 0)
        : undefined;

    return {
      isDelivered,
      deliveredAt: isDelivered ? deliveredAt || getNowJalaliStamp() : '',
      deliveredBy: isDelivered ? deliveredBy.trim() || 'انباردار' : '',
      receiverName: receiverName.trim(),
      receiverPhone: receiverPhone.trim(),
      vehicleInfo: vehicleInfo.trim(),
      deliveryNotes: deliveryNotes.trim(),
      deliveryMode,
      batchItems,
    };
  };

  const showValidationError = (msg: string) => {
    setErrorMsg(msg);
    formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const validateAndPersistFleet = (): boolean => {
    if (isScanningPlate || isSubmittingRef.current) return false;
    if (isDelivered && !receiverName.trim()) {
      showValidationError('لطفاً نام راننده یا تحویل‌گیرنده را بنویسید.');
      return false;
    }
    if (isDelivered && hasRemaining && deliveryScope === 'partial' && totalSelectedPartial <= 0) {
      showValidationError('لطفاً تعداد حداقل یک کالا را برای تحویل در این نوبت وارد کنید.');
      return false;
    }
    if (autoSaveToFleet && (receiverName.trim() || vehicleInfo.trim())) {
      persistCurrentDriverRecord(false);
    }
    return true;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateAndPersistFleet()) return;
    isSubmittingRef.current = true;
    // Temporary photo preview is explicitly discarded and never passed to onSave
    setTempPreviewUrl(null);
    onSave(buildPayload());
    onClose();
  };

  const handleSavePrintClick = () => {
    if (!onSaveAndPrint) return;
    if (!validateAndPersistFleet()) return;
    isSubmittingRef.current = true;
    setTempPreviewUrl(null);
    onSaveAndPrint(buildPayload());
  };

  const handleSelectAllPartial = () => {
    const next: Record<string, number> = {};
    remainingRows.forEach((r) => {
      next[r.itemKey] = r.remainingQty;
    });
    setPartialQtys(next);
    if (errorMsg) setErrorMsg(null);
  };

  const handleClearAllPartial = () => {
    const next: Record<string, number> = {};
    remainingRows.forEach((r) => {
      next[r.itemKey] = 0;
    });
    setPartialQtys(next);
  };

  const isPartialMissingQty = isDelivered && hasRemaining && deliveryScope === 'partial' && totalSelectedPartial <= 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exit-slip-delivery-title"
      onClick={() => {
        if (!isScanningPlate) onClose();
      }}
    >
      <div
        id="exit-slip-delivery-modal"
        className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-700/80 animate-scaleUp flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimal Header */}
        <div className="bg-slate-900 dark:bg-slate-800 text-white px-4 sm:px-5 py-3.5 flex items-center justify-between shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="exit-slip-delivery-title" className="font-bold text-base leading-tight">
                {isAddingNextBatch
                  ? `ثبت تحویل مرحله ${toPersianDigits(progress.batches.length + 1)}`
                  : isEditingCompleted
                    ? 'ویرایش مشخصات راننده و تحویل'
                    : 'ثبت تحویل بار'}
              </h3>
              <p className="text-xs text-slate-300 mt-0.5 truncate">
                حواله <strong className="text-white">{toPersianDigits(slipLog.slipNumber || invoice.invoiceNumber)}</strong>
                {' • '}
                <span>{invoice.customerName}</span>
                {' • '}
                {hasRemaining ? (
                  <span className="text-emerald-300">
                    باقیمانده: {toPersianDigits(progress.totalRemaining)} از {toPersianDigits(totalUnits)}
                  </span>
                ) : (
                  <span className="text-emerald-300">تحویل کامل ({toPersianDigits(totalUnits)})</span>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer shrink-0"
            title="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form
          id="exit-slip-delivery-form"
          ref={formScrollRef}
          onSubmit={handleSubmit}
          className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4"
        >
          {/* Error Banner */}
          {errorMsg && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200 rounded-xl flex items-center gap-2 text-sm font-medium">
              <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 0. Delivery Scope Selector (Full Remaining vs Partial Batch) */}
          {hasRemaining && isDelivered && remainingRows.length > 0 && (
            <div className="bg-slate-50 dark:bg-slate-800/60 p-2 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-2.5">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  id="delivery-scope-full-btn"
                  onClick={() => {
                    setDeliveryScope('full_remaining');
                    if (errorMsg) setErrorMsg(null);
                  }}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    deliveryScope === 'full_remaining'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <PackageCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {isAddingNextBatch
                      ? `کل مابقی (${toPersianDigits(progress.totalRemaining)})`
                      : `تحویل کامل (${toPersianDigits(progress.totalRemaining)})`}
                  </span>
                </button>

                <button
                  type="button"
                  id="delivery-scope-partial-btn"
                  onClick={() => {
                    setDeliveryScope('partial');
                    if (errorMsg) setErrorMsg(null);
                  }}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    deliveryScope === 'partial'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Layers className="w-4 h-4 shrink-0" />
                  <span>تحویل بخشی از بار</span>
                </button>
              </div>

              {deliveryScope === 'partial' && (
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-blue-200 dark:border-blue-800/70 p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300 px-1">
                    <span>انتخاب‌شده: <strong className="text-blue-700 dark:text-blue-300 font-mono">{toPersianDigits(totalSelectedPartial)}</strong> از {toPersianDigits(progress.totalRemaining)}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleSelectAllPartial}
                        className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70 hover:bg-blue-100 cursor-pointer"
                      >
                        انتخاب همه
                      </button>
                      {totalSelectedPartial > 0 && (
                        <button
                          type="button"
                          onClick={handleClearAllPartial}
                          className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          پاک کردن
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
                    {remainingRows.map((row) => {
                      const val = Math.min(row.remainingQty, Math.max(0, Number(partialQtys[row.itemKey]) || 0));
                      const step = row.remainingQty >= 1 ? 1 : 0.5;
                      const updateRowQty = (next: number) => {
                        const clamped = Math.max(0, Math.min(row.remainingQty, roundExitQty(next)));
                        setPartialQtys((prev) => ({ ...prev, [row.itemKey]: clamped }));
                        if (errorMsg) setErrorMsg(null);
                      };

                      return (
                        <div key={row.itemKey} className="py-2 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              {row.item.productName || row.item.name || 'کالا'}
                              {row.item.variantName && (
                                <span className="text-[11px] font-normal text-slate-500 mr-1">
                                  ({row.item.variantName})
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              باقیمانده: <strong className="text-amber-700 dark:text-amber-300 font-mono">{toPersianDigits(row.remainingQty)}</strong> {row.item.unit || 'عدد'}
                              {row.deliveredQty > 0 && (
                                <span className="mr-2 text-emerald-600 dark:text-emerald-400">
                                  (تحویل قبلی: {toPersianDigits(row.deliveredQty)})
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateRowQty(val - step)}
                              disabled={val <= 0}
                              className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center text-slate-800 dark:text-slate-100 cursor-pointer"
                              title="کم کردن"
                            >
                              <Minus className="w-4 h-4" />
                            </button>

                            <input
                              type="number"
                              min={0}
                              max={row.remainingQty}
                              step="any"
                              value={val === 0 ? '' : val}
                              placeholder="۰"
                              onChange={(e) => {
                                const parsed = parseFloat(toEnglishDigits(e.target.value));
                                updateRowQty(Number.isFinite(parsed) ? parsed : 0);
                              }}
                              className="w-16 h-8 text-center font-mono font-bold text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                            />

                            <button
                              type="button"
                              onClick={() => updateRowQty(val + step)}
                              disabled={val >= row.remainingQty}
                              className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center text-slate-800 dark:text-slate-100 cursor-pointer"
                              title="اضافه کردن"
                            >
                              <Plus className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => updateRowQty(val >= row.remainingQty ? 0 : row.remainingQty)}
                              className={`px-2 h-8 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                val >= row.remainingQty
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/70 hover:bg-blue-100'
                              }`}
                            >
                              همه
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 1. Primary Camera Button: Scan License Plate */}
          {isPlateOcrEnabled && (
            <div className="space-y-2.5">
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePlateFileSelected}
                className="hidden"
                aria-label="عکس از پلاک ماشین"
              />

              <button
                type="button"
                id="scan-plate-camera-btn"
                disabled={isScanningPlate}
                onClick={() => cameraInputRef.current?.click()}
                className="w-full py-4 px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white font-bold text-base shadow-md transition-all cursor-pointer flex items-center justify-center gap-3 disabled:opacity-75 disabled:cursor-wait"
              >
                {isScanningPlate ? (
                  <>
                    <Loader2 className="w-6 h-6 animate-spin shrink-0" />
                    <span>در حال خواندن شماره پلاک...</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-6 h-6 shrink-0" />
                    <span>{tempPreviewUrl ? 'عکس دوباره از پلاک' : 'عکس از پلاک ماشین'}</span>
                  </>
                )}
              </button>

              {/* Temporary preview only while modal is open — never persisted */}
              {(tempPreviewUrl || scanFeedback) && (
                <div
                  className={`p-2.5 rounded-xl border flex items-center gap-3 ${
                    scanFeedback?.type === 'success'
                      ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70'
                      : scanFeedback?.type === 'error'
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {tempPreviewUrl && (
                    <div className="relative w-20 h-14 rounded-lg overflow-hidden border border-slate-300 dark:border-slate-600 shrink-0 bg-slate-200">
                      <img
                        src={tempPreviewUrl}
                        alt="پیش‌نمایش موقت پلاک"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={handleClearTempPreview}
                        className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-rose-600 cursor-pointer"
                        title="حذف پیش‌نمایش"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <div className="min-w-0 flex-1 text-xs leading-relaxed">
                    {scanFeedback ? (
                      <p
                        className={`font-bold ${
                          scanFeedback.type === 'success'
                            ? 'text-emerald-800 dark:text-emerald-200'
                            : 'text-amber-800 dark:text-amber-200'
                        }`}
                      >
                        {scanFeedback.message}
                      </p>
                    ) : (
                      <p className="font-medium text-slate-600 dark:text-slate-300">
                        در حال بررسی تصویر...
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      عکس فقط برای خواندن پلاک است و در حواله ذخیره نمی‌شود.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. Iranian Plate Display / Manual Correction */}
          <div className="bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>پلاک ماشین</span>
              </span>

              <button
                type="button"
                onClick={handleRefreshTimestamp}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="بروزرسانی زمان به همین لحظه"
              >
                <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="font-['Vazirmatn']">{toPersianDigits(deliveredAt)}</span>
                <RotateCcw className="w-3 h-3 text-slate-400" />
              </button>
            </div>

            <IranPlatePicker
              value={vehicleInfo}
              onChange={(formatted) => setVehicleInfo(formatted)}
              customerName={invoice.customerName}
            />
          </div>

          {/* 3. Simple Big Fields: Driver Name & Phone */}
          <div className="space-y-3.5">
            {/* Driver Name */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="receiver-name-input"
                  className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"
                >
                  <User className="w-4 h-4 text-slate-500" />
                  <span>نام راننده / تحویل‌گیرنده</span>
                  <span className="text-rose-500">*</span>
                </label>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    id="quick-save-driver-btn"
                    onClick={handleRegisterVehicle}
                    className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 dark:text-amber-300 hover:text-amber-800 cursor-pointer"
                    title="ذخیره مشخصات فعلی راننده و خودرو برای استفاده‌های بعدی"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    <span>ذخیره راننده</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReceiverName(invoice.customerName);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    نام خریدار
                  </button>
                </div>
              </div>

              <input
                type="text"
                id="receiver-name-input"
                placeholder="مثال: آقای رضایی"
                value={receiverName}
                onChange={(e) => {
                  setReceiverName(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl focus:bg-white dark:focus:bg-slate-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 text-sm font-bold text-slate-900 dark:text-slate-100"
              />

              {/* Quick-tap saved drivers with details preview */}
              {quickDriverChips.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-bold">رانندگان ذخیره‌شده (انتخاب سریع):</span>
                    {savedVehicles.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setIsFleetModalOpen(true)}
                        className="font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        مشاهده همه ({toPersianDigits(savedVehicles.length)})
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {quickDriverChips.map((veh) => (
                      <button
                        key={veh.id}
                        type="button"
                        onClick={() => handleSelectSavedVehicle(veh)}
                        className="px-2.5 py-1.5 rounded-lg text-right bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-slate-800 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-300 border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
                      >
                        <span className="text-xs font-bold block leading-tight">
                          {veh.driverName || veh.vehicleType}
                        </span>
                        {(veh.plateNumber || veh.driverPhone) && (
                          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 block mt-0.5 leading-tight">
                            {veh.plateNumber
                              ? toPersianDigits(veh.plateNumber)
                              : toPersianDigits(veh.driverPhone || '')}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {vehicleFeedback && (
                <div
                  className={`p-2 rounded-lg text-[11px] font-medium flex items-center justify-between ${
                    vehicleFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70'
                      : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70'
                  }`}
                >
                  <span>{vehicleFeedback.message}</span>
                  <button
                    type="button"
                    onClick={() => setVehicleFeedback(null)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Driver Phone */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="receiver-phone-input"
                  className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"
                >
                  <Phone className="w-4 h-4 text-slate-500" />
                  <span>شماره موبایل راننده</span>
                </label>

                {invoice.customerPhone && (
                  <button
                    type="button"
                    onClick={() => setReceiverPhone(invoice.customerPhone || '')}
                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    شماره خریدار
                  </button>
                )}
              </div>

              <input
                type="tel"
                inputMode="tel"
                id="receiver-phone-input"
                dir="ltr"
                placeholder="09123456789"
                value={receiverPhone}
                onChange={(e) => setReceiverPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl focus:bg-white dark:focus:bg-slate-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 text-sm font-bold font-['Vazirmatn'] text-left text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Auto-save driver checkbox visible right below driver fields */}
            <label className="flex items-center gap-2 cursor-pointer select-none pt-0.5">
              <input
                type="checkbox"
                checked={autoSaveToFleet}
                onChange={(e) => setAutoSaveToFleet(e.target.checked)}
                className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300"
              />
              <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                ذخیره خودکار مشخصات راننده و خودرو برای دفعات بعد
              </span>
            </label>
          </div>

          {/* 4. Closed-by-default Advanced Options Accordion */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <button
              type="button"
              id="toggle-more-delivery-options-btn"
              onClick={() => setShowMoreOptions((prev) => !prev)}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-slate-500" />
                <span>گزینه‌های بیشتر (زمان، انباردار، بارنامه، ناوگان)</span>
              </span>
              {showMoreOptions ? (
                <ChevronUp className="w-4 h-4 text-slate-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" />
              )}
            </button>

            {showMoreOptions && (
              <div className="p-3.5 space-y-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700/80 text-xs">
                {/* Status Switch */}
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <span className="font-bold text-slate-700 dark:text-slate-200">وضعیت تحویل:</span>
                  <button
                    type="button"
                    id="toggle-delivery-status-btn"
                    onClick={() => {
                      const next = !isDelivered;
                      setIsDelivered(next);
                      if (next && !deliveredAt) {
                        setDeliveredAt(getNowJalaliStamp());
                      }
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors flex items-center gap-1.5 ${
                      isDelivered
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isDelivered ? 'تحویل قطعی شده' : 'در انتظار تحویل'}</span>
                  </button>
                </div>

                {/* Manual Date/Time & Warehouse Keeper */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                  <DeliveryDateTimePicker
                    value={deliveredAt}
                    onChange={(val) => setDeliveredAt(val)}
                  />

                  <div>
                    <label
                      htmlFor="delivered-by-input"
                      className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 mb-1 text-xs"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                      <span>انباردار تاییدکننده</span>
                    </label>
                    <input
                      type="text"
                      id="delivered-by-input"
                      placeholder="نام انباردار"
                      value={deliveredBy}
                      onChange={(e) => setDeliveredBy(e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-lg focus:bg-white dark:focus:bg-slate-900 focus:outline-hidden focus:ring-1 focus:ring-blue-500 text-slate-800 dark:text-slate-100 text-xs font-medium"
                    />
                  </div>
                </div>

                {/* Delivery Notes / Waybill */}
                <div>
                  <label
                    htmlFor="delivery-notes-input"
                    className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 mb-1 text-xs"
                  >
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    <span>شماره بارنامه یا توضیحات</span>
                  </label>
                  <input
                    type="text"
                    id="delivery-notes-input"
                    placeholder="شماره بارنامه، بیجک یا یادداشت..."
                    value={deliveryNotes}
                    onChange={(e) => setDeliveryNotes(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-lg focus:bg-white dark:focus:bg-slate-900 focus:outline-hidden focus:ring-1 focus:ring-blue-500 text-slate-800 dark:text-slate-100 text-xs"
                  />
                </div>

                {/* Fleet Management Tools */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      id="toggle-saved-fleet-btn"
                      onClick={() => setShowSavedFleet((prev) => !prev)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        showSavedFleet
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      <Search className="w-3 h-3" />
                      <span>جستجوی ناوگان ({toPersianDigits(savedVehicles.length)})</span>
                    </button>

                    <button
                      type="button"
                      id="exit-slip-manage-fleet-btn"
                      onClick={() => setIsFleetModalOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:text-rose-700 border border-slate-300 dark:border-slate-600 hover:border-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3 text-rose-500" />
                      <span>مدیریت ناوگان</span>
                    </button>
                  </div>

                  {showSavedFleet && (
                    <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 space-y-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2" />
                        <input
                          type="text"
                          placeholder="جستجوی پلاک یا نام راننده..."
                          value={fleetSearchQuery}
                          onChange={(e) => setFleetSearchQuery(e.target.value)}
                          className="w-full pr-8 pl-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                        />
                      </div>

                      {filteredSavedVehicles.length === 0 ? (
                        <div className="text-center py-2 text-[11px] text-slate-400">
                          {fleetSearchQuery ? 'موردی یافت نشد.' : 'هنوز خودرویی ثبت نشده است.'}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
                          {filteredSavedVehicles.map((veh) => (
                            <div
                              key={veh.id}
                              onClick={() => handleSelectSavedVehicle(veh)}
                              className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-400 cursor-pointer flex items-center justify-between gap-1 text-[11px]"
                            >
                              <div className="truncate">
                                <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                  {veh.driverName || veh.vehicleType}
                                </div>
                                {veh.plateNumber && (
                                  <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                    {toPersianDigits(veh.plateNumber)}
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={(e) => handleDeleteSavedVehicle(veh.id, veh.vehicleInfo, e)}
                                className="text-slate-300 hover:text-rose-600 p-1 shrink-0 cursor-pointer"
                                title="حذف"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                </div>

                {/* Telegram Indicator (subtle inside details) */}
                {isDelivered &&
                  settings?.telegramBotEnabled &&
                  (settings?.telegramAutoSendExitSlipConfirm ?? Boolean(settings?.telegramAutoSendExitSlip)) && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/70 text-[#1C8AC2] text-[11px] font-bold">
                      <Send className="w-3.5 h-3.5 text-[#229ED9]" />
                      <span>ارسال خودکار حواله به تلگرام ({settings.telegramChatId || 'کانال'})</span>
                    </div>
                  )}
              </div>
            )}
          </div>

        </form>

        {/* 5. Sticky Footer Actions (always visible on mobile & desktop) */}
        <div className="shrink-0 p-3.5 sm:px-5 sm:py-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700/80 space-y-2 shadow-[0_-4px_12px_rgba(0,0,0,0.04)]">
          <button
            type="submit"
            form="exit-slip-delivery-form"
            id="save-delivery-details-btn"
            disabled={isScanningPlate}
            className={`w-full py-3 px-5 rounded-xl active:scale-[0.99] text-white font-bold text-sm sm:text-base transition-all shadow-md cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed ${
              isPartialMissingQty
                ? 'bg-blue-500/80 hover:bg-blue-600'
                : isDelivered && hasRemaining && deliveryScope === 'partial'
                  ? 'bg-blue-600 hover:bg-blue-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {isScanningPlate ? (
              <Loader2 className="w-5 h-5 animate-spin shrink-0" />
            ) : isDelivered ? (
              <PackageCheck className="w-5 h-5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-5 h-5 shrink-0" />
            )}
            <span>
              {isScanningPlate
                ? 'در حال خواندن پلاک...'
                : !isDelivered
                  ? 'ذخیره مشخصات (در انتظار)'
                  : isEditingCompleted
                    ? 'ذخیره تغییرات راننده و خودرو'
                    : deliveryScope === 'partial'
                      ? totalSelectedPartial > 0
                        ? `ثبت تحویل مرحله‌ای (${toPersianDigits(totalSelectedPartial)} عدد)`
                        : 'حداقل یک کالا را انتخاب کنید'
                      : isAddingNextBatch
                        ? `تایید تحویل مابقی بار (${toPersianDigits(progress.totalRemaining)} عدد)`
                        : 'ثبت تحویل بار'}
            </span>
          </button>

          <div className="flex items-center gap-2">
            {onSaveAndPrint && (
              <button
                type="button"
                id="save-and-print-delivery-btn"
                disabled={isScanningPlate}
                onClick={handleSavePrintClick}
                className="flex-1 py-2.5 px-3 rounded-xl bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70 font-bold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">ذخیره و چاپ حواله</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              disabled={isScanningPlate}
              className={`${onSaveAndPrint ? 'px-5' : 'w-full'} py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold text-xs transition-all cursor-pointer disabled:opacity-50`}
            >
              انصراف
            </button>
          </div>
        </div>
      </div>

      <VehicleFleetModal
        isOpen={isFleetModalOpen}
        onClose={() => setIsFleetModalOpen(false)}
        onSelectVehicle={(veh) => handleSelectSavedVehicle(veh)}
      />
    </div>
  );
};
