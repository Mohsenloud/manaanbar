import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  InboundReceipt,
  InboundReceiptItem,
  InboundReceiptVerificationUpdates,
  AppUser,
} from '../types';
import { toPersianDigits, getCurrentJalaliDate } from '../utils/jalali';
import {
  StorageService,
  canUserViewBuyPrices,
  normalizeCategoryName,
  categoryKey,
} from '../utils/storage';
import { isReadOnlyUser } from '../utils/permissions';
import { NumericInput } from './NumericInput';
import {
  CheckCircle2,
  AlertTriangle,
  X,
  Package,
  Check,
  Printer,
  Send,
  ChevronDown,
  ChevronUp,
  UserCheck,
  FileText,
  Link2,
  Tag,
  Plus,
  Trash2,
  User,
  Calendar,
  Hash,
  Sparkles,
  ShoppingBag,
} from 'lucide-react';

interface InboundReceiptVerificationModalProps {
  receipt: InboundReceipt;
  currentUser?: AppUser;
  canCreatePurchase?: boolean;
  hasLinkedPurchaseInvoice?: boolean;
  canDelete?: boolean;
  onClose: () => void;
  onConfirm: (
    receiptId: string,
    verifiedItems: InboundReceiptItem[],
    warehouseNotes: string,
    verifiedBy: string,
    receiptUpdates?: InboundReceiptVerificationUpdates
  ) => void;
  onCreatePurchaseFromReceipt?: (receipt: InboundReceipt) => void;
  onDelete?: (receipt: InboundReceipt) => void;
  onPrint?: (receipt: InboundReceipt) => void;
}

const COMMON_UNITS = [
  'عدد',
  'بسته',
  'کارتن',
  'کیلوگرم',
  'گرم',
  'متر',
  'متر مربع',
  'دستگاه',
  'جفت',
  'بشکه',
  'لیتر',
  'رول',
  'شاخه',
  'تن',
  'کیسه',
  'پاکت',
];

export const InboundReceiptVerificationModal: React.FC<InboundReceiptVerificationModalProps> = ({
  receipt,
  currentUser,
  canCreatePurchase = false,
  hasLinkedPurchaseInvoice = false,
  canDelete = false,
  onClose,
  onConfirm,
  onCreatePurchaseFromReceipt,
  onDelete,
  onPrint,
}) => {
  const isReadOnly = isReadOnlyUser(currentUser);
  const canViewBuyPrices = !currentUser || canUserViewBuyPrices(currentUser);
  const wasAlreadyVerified = receipt.status !== 'pending_verification';
  const isReceiptLinkedToPurchase = Boolean(
    hasLinkedPurchaseInvoice || (receipt.purchaseInvoiceId && receipt.purchaseInvoiceId.trim())
  );
  const canShowCreatePurchase = !isReadOnly && canCreatePurchase && !isReceiptLinkedToPurchase;
  const submittingRef = useRef(false);
  const [openPurchaseAfterConfirm, setOpenPurchaseAfterConfirm] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const [catalogProducts, setCatalogProducts] = useState(() => StorageService.getProducts());
  useEffect(() => {
    setCatalogProducts(StorageService.getProducts());
    return StorageService.subscribe(() => {
      setCatalogProducts(StorageService.getProducts());
    });
  }, [receipt.id]);
  const customerNames = useMemo(() => {
    const names = StorageService.getCustomers()
      .map((c) => String(c.name || '').trim())
      .filter(Boolean);
    return Array.from(new Set(names));
  }, []);

  const [categories, setCategories] = useState<string[]>(() => StorageService.getCategories());
  const [creatingCatForIdx, setCreatingCatForIdx] = useState<number | null>(null);
  const [newCategoryInputs, setNewCategoryInputs] = useState<Record<number, string>>({});

  const [supplierName, setSupplierName] = useState<string>(receipt.supplierName || '');
  const [purchaseInvoiceNumber, setPurchaseInvoiceNumber] = useState<string>(
    receipt.purchaseInvoiceNumber || ''
  );
  const [receiptDate, setReceiptDate] = useState<string>(
    receipt.date || getCurrentJalaliDate()
  );

  const [items, setItems] = useState<InboundReceiptItem[]>(() => {
    const initialCats = StorageService.getCategories();
    const defaultCat = initialCats[0] || 'عمومی';
    return receipt.items.map((item) => {
      const matchedCatalog = catalogProducts.find((p) => p.id === item.productId);
      const initialReceived = wasAlreadyVerified
        ? Math.max(0, Number(item.receivedQuantity) || 0)
        : item.receivedQuantity > 0
        ? item.receivedQuantity
        : item.expectedQuantity;
      const expected = Math.max(0, Number(item.expectedQuantity) || 0);
      return {
        ...item,
        category: item.category || matchedCatalog?.category || defaultCat,
        expectedQuantity: expected,
        receivedQuantity: initialReceived,
        discrepancy: initialReceived - expected,
        discrepancyReason: item.discrepancyReason || '',
        buyPrice: Number(item.buyPrice) || Number(matchedCatalog?.buyPrice || matchedCatalog?.purchasePrice || 0) || 0,
        sellPrice:
          item.sellPrice !== undefined
            ? Number(item.sellPrice) || 0
            : Number(matchedCatalog?.sellPrice || 0) || 0,
      };
    });
  });

  const [warehouseNotes, setWarehouseNotes] = useState(receipt.warehouseNotes || '');
  const [verifiedByName, setVerifiedByName] = useState(
    receipt.verifiedBy || currentUser?.fullName || 'مسئول انبار'
  );
  const [showOptionalNotes, setShowOptionalNotes] = useState<boolean>(() =>
    Boolean(receipt.warehouseNotes)
  );
  const isTelegramAiSource = receipt.source === 'telegram_voice' || receipt.source === 'telegram_photo';
  const [showVoiceTranscript, setShowVoiceTranscript] = useState<boolean>(() => isTelegramAiSource);

  const isCatalogLinked = (item: InboundReceiptItem) =>
    Boolean(item.productId) &&
    !item.productId.startsWith('voice-prod-') &&
    !item.productId.startsWith('photo-prod-') &&
    !item.productId.startsWith('manual-prod-') &&
    catalogProducts.some((p) => p.id === item.productId);

  const updateItemAt = (index: number, patch: Partial<InboundReceiptItem>) => {
    setItems((prev) => {
      const copy = [...prev];
      if (!copy[index]) return prev;
      copy[index] = { ...copy[index], ...patch };
      return copy;
    });
  };

  const handleLinkCatalogProduct = (index: number, selectedValue: string) => {
    if (selectedValue === '__NEW__') {
      setItems((prev) => {
        const copy = [...prev];
        const curr = copy[index];
        if (!curr) return prev;
        const freshTempId = `manual-prod-${Date.now()}-${index}`;
        const cleanCode =
          curr.productCode && !catalogProducts.some((p) => p.id === curr.productId && p.code === curr.productCode)
            ? curr.productCode
            : '';
        copy[index] = {
          ...curr,
          productId: freshTempId,
          productCode: cleanCode,
          variantId: undefined,
          variantName: undefined,
          matchConfidence: 'unmatched',
        };
        return copy;
      });
      return;
    }

    setValidationError(null);
    const found = catalogProducts.find((p) => p.id === selectedValue);
    if (!found) return;
    const defaultVariant =
      found.hasVariants && Array.isArray(found.variants) && found.variants.length > 0
        ? found.variants[0]
        : undefined;
    setItems((prev) => {
      const copy = [...prev];
      const curr = copy[index];
      if (!curr) return prev;
      copy[index] = {
        ...curr,
        productId: found.id,
        productName: found.name,
        productCode: defaultVariant?.code || found.code || curr.productCode,
        category: found.category || curr.category || 'عمومی',
        variantId: defaultVariant?.id,
        variantName: defaultVariant?.name,
        unit: curr.unit || found.unit || 'عدد',
        buyPrice:
          (defaultVariant?.buyPrice && defaultVariant.buyPrice > 0
            ? defaultVariant.buyPrice
            : found.buyPrice) ||
          curr.buyPrice ||
          0,
        sellPrice:
          (defaultVariant?.sellPrice && defaultVariant.sellPrice > 0
            ? defaultVariant.sellPrice
            : found.sellPrice) ||
          curr.sellPrice ||
          0,
        matchConfidence: 'exact',
      };
      return copy;
    });
  };

  const handleSelectItemVariant = (index: number, variantId: string) => {
    setValidationError(null);
    setItems((prev) => {
      const copy = [...prev];
      const current = copy[index];
      if (!current) return prev;
      const catalogProd = catalogProducts.find((p) => p.id === current.productId);
      const variant = catalogProd?.variants?.find((v) => v.id === variantId);
      copy[index] = {
        ...current,
        variantId: variant?.id,
        variantName: variant?.name,
        productCode: variant?.code || catalogProd?.code || current.productCode,
        buyPrice:
          (variant?.buyPrice && variant.buyPrice > 0 ? variant.buyPrice : catalogProd?.buyPrice) ||
          current.buyPrice,
        sellPrice:
          (variant?.sellPrice && variant.sellPrice > 0 ? variant.sellPrice : catalogProd?.sellPrice) ||
          current.sellPrice,
      };
      return copy;
    });
  };

  const handleExpectedQuantityChange = (index: number, newExpected: number) => {
    const validExpected = Math.max(0, isNaN(newExpected) ? 0 : newExpected);
    setItems((prev) => {
      const copy = [...prev];
      const itm = copy[index];
      if (!itm) return prev;
      const diff = itm.receivedQuantity - validExpected;
      copy[index] = {
        ...itm,
        expectedQuantity: validExpected,
        discrepancy: diff,
        discrepancyReason: diff === 0 ? '' : itm.discrepancyReason,
      };
      return copy;
    });
  };

  const handleQuantityChange = (index: number, newQty: number) => {
    const validQty = Math.max(0, isNaN(newQty) ? 0 : newQty);
    setItems((prev) => {
      const copy = [...prev];
      const itm = copy[index];
      if (!itm) return prev;
      const diff = validQty - itm.expectedQuantity;
      copy[index] = {
        ...itm,
        receivedQuantity: validQty,
        discrepancy: diff,
        discrepancyReason: diff === 0 ? '' : itm.discrepancyReason,
      };
      return copy;
    });
  };

  const handleReasonChange = (index: number, reason: string) => {
    updateItemAt(index, { discrepancyReason: reason });
  };

  const handleAutoMatchAll = () => {
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        receivedQuantity: item.expectedQuantity,
        discrepancy: 0,
        discrepancyReason: '',
      }))
    );
  };

  const handleCommitNewCategory = (index: number) => {
    const raw = String(newCategoryInputs[index] || '').trim();
    const clean = normalizeCategoryName(raw);
    if (!clean) {
      setCreatingCatForIdx(null);
      return;
    }
    StorageService.addCategory(clean);
    const updatedCats = StorageService.getCategories();
    const canonical =
      updatedCats.find((c) => categoryKey(c) === categoryKey(clean)) || clean;
    setCategories(updatedCats);
    updateItemAt(index, { category: canonical });
    setNewCategoryInputs((prev) => {
      const next = { ...prev };
      delete next[index];
      return next;
    });
    setCreatingCatForIdx(null);
  };

  const handleAddItemRow = () => {
    const defaultCat = categories[0] || 'عمومی';
    const newItem: InboundReceiptItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      productId: `manual-prod-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      productName: '',
      productCode: '',
      category: defaultCat,
      unit: 'عدد',
      expectedQuantity: 1,
      receivedQuantity: 1,
      discrepancy: 0,
      discrepancyReason: '',
      buyPrice: 0,
      sellPrice: 0,
      matchConfidence: 'unmatched',
    };
    setItems((prev) => [...prev, newItem]);
  };

  const handleRemoveItemRow = (index: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== index));
    if (creatingCatForIdx === index) setCreatingCatForIdx(null);
  };

  const totalExpected = items.reduce((sum, i) => sum + (Number(i.expectedQuantity) || 0), 0);
  const totalReceived = items.reduce((sum, i) => sum + (Number(i.receivedQuantity) || 0), 0);
  const hasDiscrepancy = items.some((i) => i.discrepancy !== 0);
  const discrepancyItemsCount = items.filter((i) => i.discrepancy !== 0).length;
  const newProductsCount = items.filter((i) => !isCatalogLinked(i)).length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || submittingRef.current) return;

    // Commit any typed new category that wasn't explicitly clicked with ✓ yet
    let nextCategories = [...categories];
    const finalizedItems = items.map((item, idx) => {
      const pendingCatRaw = String(newCategoryInputs[idx] || '').trim();
      let resolvedCat = normalizeCategoryName(item.category || '') || 'عمومی';
      if (creatingCatForIdx === idx && pendingCatRaw) {
        const cleanNew = normalizeCategoryName(pendingCatRaw);
        if (cleanNew) {
          StorageService.addCategory(cleanNew);
          nextCategories = StorageService.getCategories();
          resolvedCat =
            nextCategories.find((c) => categoryKey(c) === categoryKey(cleanNew)) || cleanNew;
        }
      } else if (resolvedCat) {
        const matched = nextCategories.find((c) => categoryKey(c) === categoryKey(resolvedCat));
        if (!matched) {
          StorageService.addCategory(resolvedCat);
          nextCategories = StorageService.getCategories();
        } else {
          resolvedCat = matched;
        }
      }

      const expectedQty = Math.max(0, Number(item.expectedQuantity) || 0);
      const receivedQty = Math.max(0, Number(item.receivedQuantity) || 0);
      const linkedProd = catalogProducts.find((p) => p.id === item.productId);
      let resolvedVariantId = item.variantId;
      let resolvedVariantName = item.variantName;
      if (linkedProd?.hasVariants && Array.isArray(linkedProd.variants) && linkedProd.variants.length > 0) {
        const matchedById = resolvedVariantId
          ? linkedProd.variants.find((v) => v.id === resolvedVariantId)
          : undefined;
        const matchedByName = !matchedById && resolvedVariantName
          ? linkedProd.variants.find(
              (v) => v.name.trim().toLowerCase() === String(resolvedVariantName).trim().toLowerCase()
            )
          : undefined;
        const chosenVariant = matchedById || matchedByName || (linkedProd.variants.length === 1 ? linkedProd.variants[0] : undefined);
        if (chosenVariant) {
          resolvedVariantId = chosenVariant.id;
          resolvedVariantName = chosenVariant.name;
        }
      }
      return {
        ...item,
        productName: String(item.productName || '').trim(),
        productCode: String(item.productCode || '').trim(),
        category: resolvedCat,
        unit: String(item.unit || 'عدد').trim() || 'عدد',
        variantId: resolvedVariantId,
        variantName: resolvedVariantName,
        expectedQuantity: expectedQty,
        receivedQuantity: receivedQty,
        discrepancy: receivedQty - expectedQty,
      };
    });

    if (finalizedItems.some((it) => !it.productName)) {
      setValidationError('لطفاً نام تمام اقلام حواله را وارد نمایید.');
      return;
    }

    const missingVariantItem = finalizedItems.find((it) => {
      if ((Number(it.receivedQuantity) || 0) <= 0) return false;
      const linkedProd = catalogProducts.find((p) => p.id === it.productId);
      return Boolean(
        linkedProd?.hasVariants &&
          Array.isArray(linkedProd.variants) &&
          linkedProd.variants.length > 1 &&
          !it.variantId
      );
    });
    if (missingVariantItem) {
      setValidationError(
        `لطفاً برای کالای «${missingVariantItem.productName}» تنوع کالا را انتخاب کنید تا موجودی انبار به‌درستی ثبت شود.`
      );
      return;
    }

    setValidationError(null);
    submittingRef.current = true;
    onConfirm(receipt.id, finalizedItems, warehouseNotes, verifiedByName, {
      supplierName: supplierName.trim() || receipt.supplierName,
      purchaseInvoiceNumber: purchaseInvoiceNumber.trim(),
      date: receiptDate.trim() || receipt.date,
      openPurchaseInvoiceAfterConfirm:
        canShowCreatePurchase && !wasAlreadyVerified && openPurchaseAfterConfirm,
    });
  };

  const buildPreviewReceiptForPrint = (): InboundReceipt => ({
    ...receipt,
    supplierName: supplierName.trim() || receipt.supplierName,
    purchaseInvoiceNumber: purchaseInvoiceNumber.trim(),
    date: receiptDate.trim() || receipt.date,
    items,
    totalExpectedQuantity: totalExpected,
    totalReceivedQuantity: totalReceived,
    totalDiscrepancy: totalReceived - totalExpected,
    warehouseNotes,
    verifiedBy: verifiedByName,
  });

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] border border-slate-200 dark:border-slate-700/80 animate-in fade-in zoom-in-95 duration-150">
        {/* Compact Header */}
        <div className="bg-slate-900 dark:bg-slate-800 text-white px-4 py-3 flex items-center justify-between shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Package className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-white">
                  <span>{isReadOnly ? 'مشاهده جزئیات حواله ورود کالا' : 'شمارش، ویرایش و تایید ورود کالا به انبار'}</span>
                </h2>
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-800 text-emerald-300 border border-slate-700">
                  #{toPersianDigits(receipt.receiptNumber)}
                </span>
                {receipt.source === 'telegram_voice' && (
                  <span className="bg-sky-500/20 text-sky-300 border border-sky-400/30 text-[10px] font-bold px-2 py-0.5 rounded-full">
                    {receipt.purchaseInvoiceNumber === 'متنی-تلگرام' ? '✍️ ثبت متنی' : '🎙️ ثبت صوتی'}
                  </span>
                )}
                {receipt.source === 'telegram_photo' && (
                  <span className="bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 text-[10px] font-bold px-2 py-0.5 rounded-full">
                    📸 عکس فاکتور
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
                <span>
                  مرجع/فاکتور: <strong className="text-slate-200 font-mono">{toPersianDigits(purchaseInvoiceNumber || '—')}</strong>
                </span>
                {receipt.voiceSender?.firstName && (
                  <>
                    <span>•</span>
                    <span>فرستنده تلگرام: <strong className="text-slate-200">{receipt.voiceSender.firstName}</strong></span>
                  </>
                )}
                <span>•</span>
                <span className="truncate">طرف‌حساب: <strong className="text-slate-200">{supplierName || '—'}</strong></span>
                <span>•</span>
                <span className="font-mono">{toPersianDigits(receiptDate)}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
          {/* Collapsible Voice Transcription / OCR Summary Box */}
          {(receipt.voiceTranscription || receipt.ocrSummary) && (
            <div
              className={`${
                receipt.source === 'telegram_photo'
                  ? 'bg-indigo-50/80 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800/70'
                  : 'bg-sky-50/80 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800/70'
              } border rounded-xl p-2.5 text-xs`}
            >
              <div className="flex items-center justify-between gap-2">
                <div
                  className={`flex items-center gap-1.5 font-bold ${
                    receipt.source === 'telegram_photo'
                      ? 'text-indigo-900 dark:text-indigo-200'
                      : 'text-sky-900 dark:text-sky-200'
                  } truncate`}
                >
                  <span>{receipt.source === 'telegram_photo' ? '📸' : '🎙️'}</span>
                  <span className="truncate">
                    {receipt.source === 'telegram_photo'
                      ? `خلاصه عکس فاکتور تلگرام: ${receipt.ocrSummary}`
                      : `متن ویس تلگرام: «${receipt.voiceTranscription}»`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowVoiceTranscript(!showVoiceTranscript)}
                  className={`text-[11px] ${
                    receipt.source === 'telegram_photo'
                      ? 'text-indigo-700 dark:text-indigo-300 hover:text-indigo-900 dark:hover:text-indigo-200'
                      : 'text-sky-700 dark:text-sky-300 hover:text-sky-900 dark:hover:text-sky-200'
                  } font-bold shrink-0 flex items-center gap-0.5 cursor-pointer`}
                >
                  <span>{showVoiceTranscript ? 'بستن' : 'مشاهده کامل'}</span>
                  {showVoiceTranscript ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              {showVoiceTranscript && (
                <p
                  className={`mt-2 text-xs ${
                    receipt.source === 'telegram_photo'
                      ? 'text-indigo-950 dark:text-indigo-200 border-indigo-100 dark:border-indigo-900/50'
                      : 'text-sky-950 dark:text-sky-200 border-sky-100 dark:border-sky-900/50'
                  } bg-white dark:bg-slate-900 p-2.5 rounded-lg border leading-relaxed`}
                >
                  {receipt.source === 'telegram_photo'
                    ? receipt.notes || receipt.ocrSummary
                    : `«${receipt.voiceTranscription}»`}
                </p>
              )}
            </div>
          )}

          {/* Editable Receipt Metadata (Supplier / Counterparty, Invoice Number, Date) */}
          <div className="bg-slate-50/90 dark:bg-slate-800/70 rounded-xl border border-slate-200/90 dark:border-slate-700/80 p-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 mb-1">
                  <User className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>نام طرف‌حساب / تامین‌کننده</span>
                </label>
                <input
                  type="text"
                  required
                  disabled={isReadOnly}
                  readOnly={isReadOnly}
                  list="inbound-supplier-suggestions"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="نام تامین‌کننده یا فروشنده..."
                  className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-800"
                />
                <datalist id="inbound-supplier-suggestions">
                  {customerNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 mb-1">
                  <Hash className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>شماره فاکتور خرید / مرجع</span>
                </label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  readOnly={isReadOnly}
                  value={purchaseInvoiceNumber}
                  onChange={(e) => setPurchaseInvoiceNumber(e.target.value)}
                  placeholder="مثلاً ۱۴۰۳-۱۲۵ یا عکس-تلگرام"
                  className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-800"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 mb-1">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>تاریخ حواله ورود</span>
                </label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  readOnly={isReadOnly}
                  value={receiptDate}
                  onChange={(e) => setReceiptDate(e.target.value)}
                  placeholder="۱۴۰۳/۰۱/۰۱"
                  className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-800"
                />
              </div>
            </div>
          </div>

          {/* Top Bar: Summary & One-Click Match All */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200/90 dark:border-slate-700/80 text-xs">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="font-bold text-slate-700 dark:text-slate-200">
                اقلام حواله: <strong className="font-mono text-slate-900 dark:text-slate-100">{toPersianDigits(items.length)}</strong> ردیف
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-600 dark:text-slate-300">
                جمع فاکتور: <strong className="font-mono text-slate-900 dark:text-slate-100">{toPersianDigits(totalExpected)}</strong>
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-600 dark:text-slate-300">
                شمارش انبار:{' '}
                <strong
                  className={`font-mono font-black ${
                    hasDiscrepancy
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {toPersianDigits(totalReceived)}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {hasDiscrepancy && !isReadOnly && (
                <button
                  type="button"
                  onClick={handleAutoMatchAll}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/60 active:scale-95 transition-all cursor-pointer text-[11px]"
                >
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>تطبیق همه با فاکتور</span>
                </button>
              )}
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={handleAddItemRow}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 text-blue-800 dark:text-blue-300 font-bold hover:bg-blue-100 dark:hover:bg-blue-900/60 active:scale-95 transition-all cursor-pointer text-[11px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>افزودن ردیف کالا</span>
                </button>
              )}
            </div>
          </div>

          <datalist id="inbound-unit-suggestions">
            {COMMON_UNITS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>

          {/* Editable Items List */}
          <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden bg-white dark:bg-slate-900 divide-y divide-slate-200/80 dark:divide-slate-800">
            {items.map((item, idx) => {
              const diff = item.discrepancy;
              const hasDiff = diff !== 0;
              const linked = isCatalogLinked(item);
              const linkedProd = linked
                ? catalogProducts.find((p) => p.id === item.productId)
                : undefined;

              return (
                <div
                  key={item.id || idx}
                  className={`p-3 space-y-2.5 transition-colors ${
                    hasDiff
                      ? diff < 0
                        ? 'bg-rose-50/40 dark:bg-rose-950/30'
                        : 'bg-blue-50/40 dark:bg-blue-950/30'
                      : idx % 2 === 1
                      ? 'bg-slate-50/40 dark:bg-slate-800/40'
                      : 'bg-white dark:bg-slate-900'
                  }`}
                >
                  {/* Item Row Header: Index + Editable Product Name + Status + Delete */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                      <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono text-[11px] font-black flex items-center justify-center shrink-0">
                        {toPersianDigits(idx + 1)}
                      </span>
                      <div className="flex-1 min-w-0">
                        <input
                          type="text"
                          required
                          disabled={isReadOnly}
                          readOnly={isReadOnly}
                          value={item.productName}
                          onChange={(e) => updateItemAt(idx, { productName: e.target.value })}
                          placeholder="نام دقیق کالا را وارد یا اصلاح کنید..."
                          className="w-full text-xs sm:text-[13px] font-black px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-800"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {!linked ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 text-[10px] font-bold">
                          <Sparkles className="w-3 h-3 shrink-0" />
                          <span>کالای جدید (تعریف خودکار در انبار)</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 text-[10px] font-bold">
                          <span>متصل به انبار</span>
                        </span>
                      )}

                      {diff === 0 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70 text-[11px] font-bold">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          <span>مطابق</span>
                        </span>
                      ) : diff < 0 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 text-[11px] font-bold font-mono">
                          <AlertTriangle className="w-3 h-3 text-rose-600 dark:text-rose-400 shrink-0" />
                          <span>{toPersianDigits(Math.abs(diff))} کسری</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 text-[11px] font-bold font-mono">
                          <span>+{toPersianDigits(diff)} مازاد</span>
                        </span>
                      )}

                      {!isReadOnly && items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItemRow(idx)}
                          className="p-1 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                          title="حذف ردیف"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Row Attributes Grid: Catalog link, Category (+create), Code, Unit */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {/* Link to Catalog Product or Define New */}
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 mb-0.5">
                        <Link2 className="w-3 h-3" />
                        <span>وضعیت در انبار</span>
                      </label>
                      <select
                        disabled={isReadOnly}
                        value={linked ? item.productId : '__NEW__'}
                        onChange={(e) => handleLinkCatalogProduct(idx, e.target.value)}
                        className="w-full text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-1.5 text-slate-800 dark:text-slate-100 font-bold outline-none focus:border-emerald-500 disabled:opacity-60"
                      >
                        <option value="__NEW__">🆕 تعریف به‌عنوان کالای جدید در انبار</option>
                        {catalogProducts.map((prod) => (
                          <option key={prod.id} value={prod.id}>
                            {prod.name} ({prod.code || 'بدون کد'}) — {prod.category || 'عمومی'}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Category Selector + Define New Category */}
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 mb-0.5">
                        <Tag className="w-3 h-3" />
                        <span>دسته‌بندی کالا</span>
                      </label>
                      {creatingCatForIdx === idx && !isReadOnly ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            autoFocus
                            value={newCategoryInputs[idx] || ''}
                            onChange={(e) =>
                              setNewCategoryInputs((prev) => ({ ...prev, [idx]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleCommitNewCategory(idx);
                              } else if (e.key === 'Escape') {
                                setCreatingCatForIdx(null);
                              }
                            }}
                            placeholder="نام دسته‌بندی جدید..."
                            className="flex-1 min-w-0 text-[11px] px-2 py-1 rounded-lg border border-emerald-400 dark:border-emerald-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold outline-none focus:ring-1 focus:ring-emerald-500"
                          />
                          <button
                            type="button"
                            onClick={() => handleCommitNewCategory(idx)}
                            className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
                            title="ثبت دسته‌بندی جدید"
                          >
                            ثبت
                          </button>
                          <button
                            type="button"
                            onClick={() => setCreatingCatForIdx(null)}
                            className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                            title="انصراف"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          <select
                            disabled={isReadOnly}
                            value={item.category || categories[0] || 'عمومی'}
                            onChange={(e) => {
                              if (e.target.value === '__CREATE_NEW_CATEGORY__') {
                                setCreatingCatForIdx(idx);
                                setNewCategoryInputs((prev) => ({ ...prev, [idx]: '' }));
                              } else {
                                updateItemAt(idx, { category: e.target.value });
                              }
                            }}
                            className="flex-1 min-w-0 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-1.5 text-slate-800 dark:text-slate-100 font-bold outline-none focus:border-emerald-500 disabled:opacity-60"
                          >
                            {categories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                            {item.category &&
                              !categories.some(
                                (c) => categoryKey(c) === categoryKey(item.category)
                              ) && (
                                <option value={item.category}>{item.category}</option>
                              )}
                            {!isReadOnly && (
                              <option value="__CREATE_NEW_CATEGORY__">+ تعریف دسته‌بندی جدید...</option>
                            )}
                          </select>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() => {
                                setCreatingCatForIdx(idx);
                                setNewCategoryInputs((prev) => ({ ...prev, [idx]: '' }));
                              }}
                              className="px-2 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-[11px] font-bold flex items-center gap-0.5 shrink-0 cursor-pointer"
                              title="تعریف دسته‌بندی جدید"
                            >
                              <Plus className="w-3 h-3" />
                              <span className="hidden sm:inline">جدید</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Product Code */}
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">
                        کد کالا
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        readOnly={isReadOnly}
                        value={
                          item.productCode && !/^NEW-(PHOTO|VOICE|MANUAL)$/i.test(item.productCode)
                            ? item.productCode
                            : ''
                        }
                        onChange={(e) => updateItemAt(idx, { productCode: e.target.value })}
                        placeholder={!linked ? 'خالی = تولید کد خودکار' : 'کد کالا'}
                        className="w-full text-[11px] font-mono px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-800"
                      />
                    </div>

                    {/* Unit */}
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">
                        واحد شمارش
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        readOnly={isReadOnly}
                        list="inbound-unit-suggestions"
                        value={item.unit || 'عدد'}
                        onChange={(e) => updateItemAt(idx, { unit: e.target.value })}
                        placeholder="عدد، بسته، کارتن..."
                        className="w-full text-[11px] font-bold px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-800"
                      />
                    </div>
                  </div>

                  {/* Variant Picker if Linked Product Has Variants */}
                  {linkedProd &&
                    linkedProd.hasVariants &&
                    Array.isArray(linkedProd.variants) &&
                    linkedProd.variants.length > 0 && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-purple-700 dark:text-purple-300 shrink-0">
                          تنوع کالا:
                        </span>
                        <select
                          disabled={isReadOnly}
                          value={item.variantId || ''}
                          onChange={(e) => handleSelectItemVariant(idx, e.target.value)}
                          className="w-full max-w-xs text-[11px] bg-purple-50 dark:bg-purple-950/50 border border-purple-300 dark:border-purple-700/80 rounded-lg px-2 py-1 text-purple-900 dark:text-purple-200 font-bold outline-none focus:border-purple-500 disabled:opacity-60"
                        >
                          <option value="">-- انتخاب تنوع کالا --</option>
                          {linkedProd.variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} (موجودی فعلی: {toPersianDigits(v.stock)})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                  {/* Quantities & Prices Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end pt-0.5">
                    {/* Expected Qty */}
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">
                        تعداد در فاکتور
                      </label>
                      <NumericInput
                        min={0}
                        disabled={isReadOnly}
                        readOnly={isReadOnly}
                        value={item.expectedQuantity}
                        onChange={(num) => handleExpectedQuantityChange(idx, num)}
                        textAlign="center"
                        className="w-full text-center py-1 px-2 font-mono font-bold text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    {/* Received Qty Counter */}
                    <div>
                      <label className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 block mb-0.5">
                        تعداد شمارش شده (انبار)
                      </label>
                      <div className="flex items-center bg-white dark:bg-slate-900 rounded-lg border border-emerald-300 dark:border-emerald-700 overflow-hidden shadow-2xs">
                        {!isReadOnly && (
                          <button
                            type="button"
                            onClick={() => handleQuantityChange(idx, item.receivedQuantity - 1)}
                            className="w-7 h-7 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 text-slate-700 dark:text-slate-200 font-bold border-l border-slate-200 dark:border-slate-700/80 flex items-center justify-center cursor-pointer shrink-0"
                          >
                            -
                          </button>
                        )}
                        <div className="flex-1 min-w-0">
                          <NumericInput
                            min={0}
                            disabled={isReadOnly}
                            readOnly={isReadOnly}
                            value={item.receivedQuantity}
                            onChange={(num) => handleQuantityChange(idx, num)}
                            textAlign="center"
                            className="w-full text-center py-1 font-mono font-black text-xs text-slate-900 dark:text-slate-100 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-slate-800"
                          />
                        </div>
                        {!isReadOnly && (
                          <button
                            type="button"
                            onClick={() => handleQuantityChange(idx, item.receivedQuantity + 1)}
                            className="w-7 h-7 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 text-slate-700 dark:text-slate-200 font-bold border-r border-slate-200 dark:border-slate-700/80 flex items-center justify-center cursor-pointer shrink-0"
                          >
                            +
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Buy Price (if permitted) */}
                    {canViewBuyPrices && (
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">
                          قیمت خرید واحد
                        </label>
                        <NumericInput
                          min={0}
                          disabled={isReadOnly}
                          readOnly={isReadOnly}
                          value={item.buyPrice || 0}
                          onChange={(num) => updateItemAt(idx, { buyPrice: Math.max(0, num) })}
                          textAlign="center"
                          className="w-full text-center py-1 px-2 font-mono font-bold text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                    )}

                    {/* Sell Price (for new or updated catalog item) */}
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">
                        قیمت فروش واحد (اختیاری)
                      </label>
                      <NumericInput
                        min={0}
                        disabled={isReadOnly}
                        readOnly={isReadOnly}
                        value={item.sellPrice || 0}
                        onChange={(num) => updateItemAt(idx, { sellPrice: Math.max(0, num) })}
                        textAlign="center"
                        className="w-full text-center py-1 px-2 font-mono font-bold text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Inline Discrepancy Reason Input (only when diff !== 0) */}
                  {hasDiff && (
                    <div className="pt-2 border-t border-rose-200/60 flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                      <label className="text-[11px] font-bold text-rose-700 dark:text-rose-300 shrink-0 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        <span>علت مغایرت:</span>
                      </label>
                      <input
                        type="text"
                        required
                        disabled={isReadOnly}
                        readOnly={isReadOnly}
                        value={item.discrepancyReason || ''}
                        onChange={(e) => handleReasonChange(idx, e.target.value)}
                        placeholder="علت کسری یا مازاد را بنویسید (الزامی)..."
                        className="flex-1 text-xs px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-700/80 bg-white dark:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-rose-500 text-slate-800 dark:text-slate-100 disabled:bg-slate-50"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Compact Verifier & Optional Notes Row */}
          <div className="bg-slate-50/90 dark:bg-slate-800/70 rounded-xl border border-slate-200/80 dark:border-slate-700/80 p-3 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 flex-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0 flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>تحویل‌گیرنده (انباردار):</span>
                </label>
                <input
                  type="text"
                  required
                  disabled={isReadOnly}
                  readOnly={isReadOnly}
                  value={verifiedByName}
                  onChange={(e) => setVerifiedByName(e.target.value)}
                  placeholder="نام و نام خانوادگی انباردار"
                  className="flex-1 max-w-xs text-xs px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 font-bold text-slate-800 dark:text-slate-100 disabled:bg-slate-100"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowOptionalNotes(!showOptionalNotes)}
                className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer self-start sm:self-auto"
              >
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  {showOptionalNotes
                    ? 'بستن توضیحات تکمیلی'
                    : isReadOnly
                    ? 'مشاهده توضیحات تکمیلی'
                    : '+ افزودن یادداشت یا شماره بارنامه'}
                </span>
                {showOptionalNotes ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {showOptionalNotes && (
              <div className="pt-1 animate-in fade-in duration-100">
                <input
                  type="text"
                  disabled={isReadOnly}
                  readOnly={isReadOnly}
                  value={warehouseNotes}
                  onChange={(e) => setWarehouseNotes(e.target.value)}
                  placeholder={
                    isReadOnly
                      ? 'بدون توضیحات'
                      : 'توضیحات انباردار (شماره بارنامه، نام راننده، وضعیت بسته‌بندی و...)'
                  }
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-slate-800 dark:text-slate-100 disabled:bg-slate-100"
                />
              </div>
            )}
          </div>

          {/* Slim New Products Creation Hint */}
          {newProductsCount > 0 && (
            <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <strong>{toPersianDigits(newProductsCount)} قلم به کالای موجود متصل نشده است:</strong> هنگام تایید نهایی، این اقلام با نام، دسته‌بندی و واحد انتخاب‌شده به‌صورت خودکار در فهرست کالاهای انبار تعریف شده و موجودی آن‌ها ثبت می‌گردد (یا می‌توانید از بخش «وضعیت در انبار» به کالای موجود متصل کنید).
              </span>
            </div>
          )}

          {/* Slim Discrepancy Alert */}
          {hasDiscrepancy && (
            <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <strong>ثبت با مغایرت ({toPersianDigits(discrepancyItemsCount)} ردیف):</strong> موجودی انبار معادل شمارش واقعی ({toPersianDigits(totalReceived)} واحد) افزایش یافته و فاکتور خرید جهت پیگیری علامت‌گذاری می‌شود.
              </span>
            </div>
          )}

          {/* Optional checkbox to open Purchase Invoice immediately after verifying */}
          {canShowCreatePurchase && !wasAlreadyVerified && (
            <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/60 text-xs font-bold text-sky-900 dark:text-sky-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={openPurchaseAfterConfirm}
                onChange={(e) => setOpenPurchaseAfterConfirm(e.target.checked)}
                className="w-4 h-4 rounded accent-sky-600 cursor-pointer"
              />
              <ShoppingBag className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>پس از تایید حواله، فرم ثبت فاکتور خرید هم باز شود</span>
            </label>
          )}

          {validationError && (
            <div className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200 text-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Actions Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-700/80">
            <div className="flex items-center gap-2 flex-wrap">
              {onPrint && (
                <button
                  type="button"
                  onClick={() => onPrint(buildPreviewReceiptForPrint())}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>چاپ حواله</span>
                </button>
              )}

              {!isReadOnly && canDelete && onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(receipt)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold text-xs hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors cursor-pointer"
                  title="حذف حواله ورود"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف حواله</span>
                </button>
              )}

              {(() => {
                const live = StorageService.getSettings();
                const autoConfirmEnabled =
                  live?.telegramAutoSendInboundReceiptConfirm ??
                  Boolean(live?.telegramAutoSendInboundReceipt);
                return live?.telegramBotEnabled && autoConfirmEnabled;
              })() && (
                <span
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/70 text-sky-800 dark:text-sky-300 text-[11px] font-bold"
                  title="ارسال خودکار گزارش به تلگرام پس از تایید"
                >
                  <Send className="w-3 h-3 text-[#229ED9]" />
                  <span>ارسال خودکار تلگرام</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold text-xs transition-colors cursor-pointer"
              >
                {isReadOnly ? 'بستن' : 'انصراف'}
              </button>
              {canShowCreatePurchase && wasAlreadyVerified && onCreatePurchaseFromReceipt && (
                <button
                  type="button"
                  onClick={() => onCreatePurchaseFromReceipt(receipt)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs shadow-sm transition-all active:scale-95 cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>ثبت فاکتور خرید</span>
                </button>
              )}
              {!isReadOnly && (
                <button
                  type="submit"
                  className={`flex items-center gap-1.5 px-5 py-2 rounded-xl font-black text-xs sm:text-sm text-white shadow-sm transition-all active:scale-95 cursor-pointer ${
                    hasDiscrepancy
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {hasDiscrepancy
                      ? 'تأیید شمارش (با مغایرت) و ورود به انبار'
                      : 'تأیید نهایی و ثبت / افزایش موجودی انبار'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
