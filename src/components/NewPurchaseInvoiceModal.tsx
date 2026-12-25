import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { 
  Product, 
  Customer,
  PurchaseInvoice, 
  PurchaseInvoiceItem, 
  InboundReceipt, 
  PaymentMethod, 
  PaymentStatus, 
  StoreSettings, 
  AppUser 
} from '../types';
import { 
  toPersianDigits, 
  toEnglishDigits,
  formatPrice, 
  getCurrentJalaliDate,
  addDaysToJalali,
  JALALI_MONTH_NAMES,
  getJalaliMonthDays,
  getJalaliMonthStartWeekday
} from '../utils/jalali';
import { NumericInput } from './NumericInput';
import { JalaliDatePicker } from './JalaliDatePicker';
import { StorageService, canUserViewBuyPrices } from '../utils/storage';
import { generateNextProductCode } from '../utils/codeGenerator';
import { 
  Plus, 
  Trash2, 
  ShoppingBag, 
  PackagePlus, 
  Building2, 
  CreditCard, 
  X, 
  Check, 
  AlertCircle,
  PlusCircle,
  Hash,
  FileText,
  Search,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ChevronLeft,
  Calendar,
  UserCheck,
  Send,
  Wrench,
  Tag,
  RotateCcw,
  Edit3
} from 'lucide-react';
import { ProductModal } from './ProductModal';
import { isServiceItem } from '../utils/serviceHelper';
import {
  getProductEffectiveStock,
  getProductEffectiveBuyPrice,
  hasActiveVariants,
} from '../utils/productVariants';

interface NewPurchaseInvoiceModalProps {
  products: Product[];
  settings: StoreSettings;
  currentUser?: AppUser;
  lastInvoiceNumber?: string;
  previousSuppliers?: string[];
  editingInvoice?: PurchaseInvoice | null;
  sourceInboundReceipt?: InboundReceipt | null;
  initialMode?: 'product' | 'service';
  onClose: () => void;
  onSavePurchase: (
    purchaseInvoice: PurchaseInvoice,
    inboundReceipt: InboundReceipt | null,
    newProductsCreated: Product[],
    updatedProducts?: Product[]
  ) => void;
}

export const NewPurchaseInvoiceModal: React.FC<NewPurchaseInvoiceModalProps> = ({
  products,
  settings,
  currentUser,
  editingInvoice,
  sourceInboundReceipt = null,
  previousSuppliers = [],
  initialMode = 'product',
  onClose,
  onSavePurchase,
}) => {
  const isEditing = !!editingInvoice;
  const isConvertingFromReceipt = Boolean(sourceInboundReceipt && !editingInvoice);
  const canViewBuyPrices = !currentUser || canUserViewBuyPrices(currentUser);
  const currencyLabel = settings?.currency || 'تومان';

  const initialReceiptSupplierMatch = useMemo(() => {
    if (!sourceInboundReceipt || editingInvoice) return null;
    const rawName = String(sourceInboundReceipt.supplierName || '').trim();
    const cleanedName = rawName.replace(/\s*\(تلگرام\)\s*$/i, '').trim();
    if (!cleanedName) return null;
    try {
      const registered = StorageService.getCustomers();
      const matched = registered.find((c) => {
        const cName = String(c.name || '').trim().toLowerCase();
        return cName === cleanedName.toLowerCase() || cName === rawName.toLowerCase();
      });
      if (matched) {
        return {
          name: matched.name.trim(),
          phone: matched.phone || '',
          address: matched.address || '',
          nationalId: matched.nationalId || '',
        };
      }
    } catch {
      // ignore
    }
    return {
      name: cleanedName,
      phone: '',
      address: '',
      nationalId: '',
    };
  }, [sourceInboundReceipt, editingInvoice]);

  const [invoiceNumber, setInvoiceNumber] = useState(() => {
    if (editingInvoice?.invoiceNumber) return editingInvoice.invoiceNumber;
    if (sourceInboundReceipt) {
      const ref = String(sourceInboundReceipt.purchaseInvoiceNumber || '').trim();
      if (ref && !['عکس-تلگرام', 'صوتی-تلگرام', 'متنی-تلگرام'].includes(ref)) {
        return ref;
      }
    }
    return StorageService.getNextPurchaseInvoiceNumber();
  });
  const [date, setDate] = useState(
    () => editingInvoice?.date || sourceInboundReceipt?.date || getCurrentJalaliDate()
  );
  const [dueDate, setDueDate] = useState(() => editingInvoice?.dueDate || '');

  // Supplier state
  const [supplierName, setSupplierName] = useState(
    () => editingInvoice?.supplierName || initialReceiptSupplierMatch?.name || ''
  );
  const [supplierPhone, setSupplierPhone] = useState(
    () => editingInvoice?.supplierPhone || initialReceiptSupplierMatch?.phone || ''
  );
  const [supplierAddress, setSupplierAddress] = useState(
    () => editingInvoice?.supplierAddress || initialReceiptSupplierMatch?.address || ''
  );
  const [supplierEconomicCode, setSupplierEconomicCode] = useState(
    () => editingInvoice?.supplierEconomicCode || initialReceiptSupplierMatch?.nationalId || ''
  );

  // Validation error message (replacing blocking browser alert)
  const [validationError, setValidationError] = useState<string | null>(null);
  const formScrollRef = useRef<HTMLDivElement>(null);
  const isSubmittingRef = useRef(false);

  const showValidationError = useCallback((message: string) => {
    setValidationError(message);
    if (formScrollRef.current) {
      formScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Supplier dropdown search & details UI states
  const [isSupplierDropdownOpen, setIsSupplierDropdownOpen] = useState(false);
  const [supplierSearchInput, setSupplierSearchInput] = useState('');
  const [showOptionalDetails, setShowOptionalDetails] = useState(() =>
    Boolean(
      (editingInvoice &&
        (editingInvoice.supplierPhone ||
          editingInvoice.supplierAddress ||
          editingInvoice.supplierEconomicCode ||
          editingInvoice.dueDate)) ||
        (initialReceiptSupplierMatch &&
          (initialReceiptSupplierMatch.phone ||
            initialReceiptSupplierMatch.address ||
            initialReceiptSupplierMatch.nationalId))
    )
  );
  const supplierDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (supplierDropdownRef.current && !supplierDropdownRef.current.contains(e.target as Node)) {
        setIsSupplierDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Aggregate suppliers from database counterparties and previous purchases
  const availableSuppliers = useMemo(() => {
    const list: { name: string; phone?: string; address?: string; nationalId?: string }[] = [];
    const seen = new Set<string>();

    try {
      const registered = StorageService.getCustomers();
      registered.forEach((c) => {
        const trimmed = c.name?.trim();
        if (trimmed && !seen.has(trimmed.toLowerCase())) {
          seen.add(trimmed.toLowerCase());
          list.push({
            name: trimmed,
            phone: c.phone,
            address: c.address,
            nationalId: c.nationalId,
          });
        }
      });
    } catch (err) {
      console.error(err);
    }

    try {
      const purchases = StorageService.getPurchaseInvoices();
      const fromPurchases = purchases.map((p) => p.supplierName).filter(Boolean);
      [...previousSuppliers, ...fromPurchases].forEach((s) => {
        const trimmed = s?.trim();
        if (trimmed && !seen.has(trimmed.toLowerCase())) {
          seen.add(trimmed.toLowerCase());
          list.push({ name: trimmed });
        }
      });
    } catch (err) {
      console.error(err);
    }

    return list;
  }, [previousSuppliers]);

  const filteredSuppliers = useMemo(() => {
    if (!supplierSearchInput.trim()) return availableSuppliers;
    const query = supplierSearchInput.trim().toLowerCase();
    return availableSuppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(query) ||
        (s.phone && s.phone.includes(query)) ||
        (s.nationalId && s.nationalId.includes(query))
    );
  }, [availableSuppliers, supplierSearchInput]);

  const handleSelectSupplier = (s: { name: string; phone?: string; address?: string; nationalId?: string }) => {
    setSupplierName(s.name);
    if (s.phone) setSupplierPhone(s.phone);
    if (s.address) setSupplierAddress(s.address);
    if (s.nationalId) setSupplierEconomicCode(s.nationalId);
    setIsSupplierDropdownOpen(false);
    setSupplierSearchInput('');
    setValidationError(null);
  };

  const handleClearSupplier = () => {
    setSupplierName('');
    setSupplierPhone('');
    setSupplierAddress('');
    setSupplierEconomicCode('');
    setSupplierSearchInput('');
  };

  // Quick product creation & inline full ProductModal edits inside purchase
  const [createdNewProducts, setCreatedNewProducts] = useState<Product[]>([]);
  const [editedProductsById, setEditedProductsById] = useState<Record<string, Product>>({});
  const [editingProductModalState, setEditingProductModalState] = useState<{
    rowIndex: number;
    product: Product;
    isNewProduct: boolean;
  } | null>(null);

  const allAvailableProducts = useMemo(() => {
    const mergedExisting = products.map((p) => editedProductsById[p.id] || p);
    return [...mergedExisting, ...createdNewProducts];
  }, [products, editedProductsById, createdNewProducts]);

  // Inline category options & custom category creator
  const DEFAULT_SERVICE_CATEGORIES = ['خدمات فنی', 'تعمیر و نگهداری', 'حمل و نقل', 'اجاره و قبوض', 'مشاوره', 'عمومی'];
  const [customAddedCategories, setCustomAddedCategories] = useState<string[]>([]);
  const [customCategoryRowKey, setCustomCategoryRowKey] = useState<string | null>(null);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  // Row IDs where the user explicitly opted NOT to push edited name/category back to inventory
  const [skipInventorySyncIds, setSkipInventorySyncIds] = useState<Record<string, boolean>>({});

  const availableProductCategories = useMemo(() => {
    const set = new Set<string>();
    try {
      StorageService.getCategories().forEach((c) => {
        if (c && c.trim()) set.add(c.trim());
      });
    } catch {
      // ignore
    }
    allAvailableProducts.forEach((p) => {
      if (p.category && p.category.trim()) set.add(p.category.trim());
    });
    customAddedCategories.forEach((c) => {
      if (c && c.trim()) set.add(c.trim());
    });
    if (set.size === 0) set.add('عمومی');
    return Array.from(set);
  }, [allAvailableProducts, customAddedCategories]);

  const availableServiceCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_SERVICE_CATEGORIES);
    availableProductCategories.forEach((c) => set.add(c));
    return Array.from(set);
  }, [availableProductCategories]);

  // Live product search state (toolbar quick-add + per-row combobox)
  const [quickItemSearch, setQuickItemSearch] = useState('');
  const [isQuickItemDropdownOpen, setIsQuickItemDropdownOpen] = useState(false);
  const [activeRowDropdownIndex, setActiveRowDropdownIndex] = useState<number | null>(null);
  const [rowSearchQuery, setRowSearchQuery] = useState('');
  const quickItemSearchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideProductClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (quickItemSearchRef.current && target && !quickItemSearchRef.current.contains(target)) {
        setIsQuickItemDropdownOpen(false);
      }
      if (target && !target.closest('[data-row-dropdown="true"]')) {
        setActiveRowDropdownIndex(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideProductClick);
    return () => document.removeEventListener('mousedown', handleOutsideProductClick);
  }, []);

  const filteredQuickProducts = useMemo(() => {
    const q = toEnglishDigits(quickItemSearch.trim()).toLowerCase();
    if (!q) return allAvailableProducts.slice(0, 30);
    return allAvailableProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        toEnglishDigits(p.code || '').toLowerCase().includes(q) ||
        (p.category && p.category.toLowerCase().includes(q))
    );
  }, [allAvailableProducts, quickItemSearch]);

  const filteredRowProducts = useMemo(() => {
    const q = toEnglishDigits(rowSearchQuery.trim()).toLowerCase();
    if (!q) return allAvailableProducts;
    return allAvailableProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        toEnglishDigits(p.code || '').toLowerCase().includes(q) ||
        (p.category && p.category.toLowerCase().includes(q))
    );
  }, [allAvailableProducts, rowSearchQuery]);

  // Items in purchase invoice
  const [items, setItems] = useState<PurchaseInvoiceItem[]>(() => {
    if (editingInvoice && editingInvoice.items && editingInvoice.items.length > 0) {
      return editingInvoice.items.map((it) => {
        const srv = isServiceItem(it, products);
        const matchedProd = !srv ? products.find((p) => p.id === it.productId) : undefined;
        return {
          ...it,
          category: it.category || matchedProd?.category || (srv ? '' : 'عمومی'),
          isService: srv,
          itemType: srv ? 'service' : 'product',
        };
      });
    }
    if (sourceInboundReceipt && sourceInboundReceipt.items && sourceInboundReceipt.items.length > 0) {
      return sourceInboundReceipt.items.map((ri, idx) => {
        const matchedProd =
          products.find((p) => p.id === ri.productId) ||
          products.find(
            (p) => p.name.trim().toLowerCase() === String(ri.productName || '').trim().toLowerCase()
          );
        const qty = Math.max(
          0,
          Number(ri.receivedQuantity) > 0
            ? Number(ri.receivedQuantity)
            : Number(ri.expectedQuantity) || 1
        );
        const buyPrice = Math.max(
          0,
          Number(ri.buyPrice) || Number(matchedProd?.buyPrice || matchedProd?.purchasePrice || 0) || 0
        );
        const sellPrice =
          ri.sellPrice !== undefined && Number(ri.sellPrice) > 0
            ? Number(ri.sellPrice)
            : matchedProd?.sellPrice;
        return {
          id: `item-${Date.now()}-${idx}`,
          productId: matchedProd?.id || ri.productId || '',
          productName: matchedProd?.name || ri.productName || '',
          productCode: matchedProd?.code || ri.productCode || '',
          unit: matchedProd?.unit || ri.unit || 'عدد',
          category: ri.category || matchedProd?.category || 'عمومی',
          variantId: ri.variantId,
          variantName: ri.variantName,
          quantity: qty,
          buyPrice,
          sellPrice,
          discount: 0,
          total: qty * buyPrice,
          isService: false,
          itemType: 'product',
        };
      });
    }
    if (initialMode === 'service') {
      return [
        {
          id: `pur-srv-${Date.now()}-1`,
          productId: `service-${Date.now()}-1`,
          productName: '',
          productCode: 'SRV-101',
          unit: 'سرویس',
          quantity: 1,
          buyPrice: 0,
          discount: 0,
          total: 0,
          isService: true,
          itemType: 'service',
        },
      ];
    }
    const firstProd = products[0];
    return [
      {
        id: `item-${Date.now()}-1`,
        productId: firstProd?.id || '',
        productName: firstProd?.name || '',
        productCode: firstProd?.code || '',
        unit: firstProd?.unit || 'عدد',
        category: firstProd?.category || 'عمومی',
        quantity: 1,
        buyPrice: firstProd?.purchasePrice || firstProd?.buyPrice || 0,
        discount: 0,
        total: firstProd?.purchasePrice || firstProd?.buyPrice || 0,
        isService: false,
        itemType: 'product',
      },
    ];
  });

  // Check if current items have services or are pure services
  const serviceItemsCount = useMemo(
    () => items.filter((it) => Boolean(it.isService || it.itemType === 'service' || isServiceItem(it, allAvailableProducts))).length,
    [items, allAvailableProducts]
  );
  const physicalItemsCount = items.length - serviceItemsCount;
  const isCurrentlyPureService = items.length > 0 && physicalItemsCount === 0;

  // Financials
  const DEFAULT_PURCHASE_TAX_RATE = 10;
  const [taxEnabled, setTaxEnabled] = useState<boolean>(() =>
    Boolean((editingInvoice?.taxRate || 0) > 0 || (editingInvoice?.taxAmount || 0) > 0)
  );
  const [taxRate, setTaxRate] = useState<number>(() =>
    editingInvoice?.taxRate && editingInvoice.taxRate > 0
      ? editingInvoice.taxRate
      : DEFAULT_PURCHASE_TAX_RATE
  );
  const [shippingCost, setShippingCost] = useState<number>(() => editingInvoice?.shippingCost || 0);
  const [overallDiscount, setOverallDiscount] = useState<number>(() => {
    if (!editingInvoice) return 0;
    const itemsDisc = editingInvoice.items?.reduce((s, it) => s + (it.discount || 0), 0) || 0;
    return Math.max(0, (editingInvoice.totalDiscount || 0) - itemsDisc);
  });
  const [showExtraFinancials, setShowExtraFinancials] = useState<boolean>(() =>
    Boolean(editingInvoice && ((editingInvoice.totalDiscount || 0) > 0 || (editingInvoice.shippingCost || 0) > 0))
  );

  // Payment configuration
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(() => editingInvoice?.paymentStatus || 'paid');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() => editingInvoice?.paymentMethod || 'transfer');
  const [paidAmount, setPaidAmount] = useState<number>(() => editingInvoice?.paidAmount || 0);
  const [chequeNumber, setChequeNumber] = useState(() => editingInvoice?.chequeNumber || '');
  const [chequeDueDate, setChequeDueDate] = useState(() => editingInvoice?.chequeDueDate || '');
  const [isChequeDateModalOpen, setIsChequeDateModalOpen] = useState(false);

  const parsedInitialChequeDate = useMemo(() => {
    const baseDate = toEnglishDigits(chequeDueDate || getCurrentJalaliDate());
    const parts = baseDate.split('/').map(Number);
    return {
      year: parts[0] || 1404,
      month: parts[1] || 1,
    };
  }, [chequeDueDate]);

  const [chequeCalYear, setChequeCalYear] = useState(parsedInitialChequeDate.year);
  const [chequeCalMonth, setChequeCalMonth] = useState(parsedInitialChequeDate.month);

  const openChequeDateModal = () => {
    const baseDate = toEnglishDigits(chequeDueDate || date || getCurrentJalaliDate());
    const parts = baseDate.split('/').map(Number);
    if (parts[0] && parts[1]) {
      setChequeCalYear(parts[0]);
      setChequeCalMonth(parts[1]);
    }
    setIsChequeDateModalOpen(true);
  };

  const [chequeName, setChequeName] = useState(() => editingInvoice?.chequeName || '');
  const [transferDescription, setTransferDescription] = useState(() => editingInvoice?.transferDescription || '');
  const [notes, setNotes] = useState(
    () =>
      editingInvoice?.notes ||
      sourceInboundReceipt?.warehouseNotes ||
      (sourceInboundReceipt?.receiptNumber
        ? `ثبت‌شده بر اساس حواله ورود ${sourceInboundReceipt.receiptNumber}`
        : '')
  );
  const [showNotesField, setShowNotesField] = useState<boolean>(() =>
    Boolean(editingInvoice?.notes || sourceInboundReceipt?.warehouseNotes || sourceInboundReceipt)
  );

  // Quick product creation modal inside purchase
  const [isQuickProductModalOpen, setIsQuickProductModalOpen] = useState(false);
  const [newProductName, setNewProductName] = useState('');
  const [newProductCategory, setNewProductCategory] = useState('عمومی');
  const [newProductUnit, setNewProductUnit] = useState('عدد');
  const [newProductBuyPrice, setNewProductBuyPrice] = useState<number>(0);
  const [newProductSellPrice, setNewProductSellPrice] = useState<number>(0);

  // Customizable Service Units (persisted in localStorage)
  const DEFAULT_SERVICE_UNITS = ['سرویس', 'مورد', 'ساعت', 'روز', 'پروژه', 'دستگاه', 'دوره', 'عدد'];
  const [serviceUnits, setServiceUnits] = useState<string[]>(() => {
    const savedSet = new Set<string>(DEFAULT_SERVICE_UNITS);
    try {
      const raw = localStorage.getItem('custom_service_units');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((u) => {
            if (typeof u === 'string' && u.trim()) savedSet.add(u.trim());
          });
        }
      }
    } catch (e) {
      console.error(e);
    }
    if (editingInvoice?.items) {
      editingInvoice.items.forEach((it) => {
        if (it.unit && it.unit.trim()) savedSet.add(it.unit.trim());
      });
    }
    return Array.from(savedSet);
  });

  const [isServiceUnitCreatorOpen, setIsServiceUnitCreatorOpen] = useState(false);
  const [newServiceUnitName, setNewServiceUnitName] = useState('');
  const [targetRowForNewUnit, setTargetRowForNewUnit] = useState<number | null>(null);

  const handleAddCustomServiceUnit = () => {
    const trimmed = newServiceUnitName.trim();
    if (!trimmed) return;

    const updatedUnits = serviceUnits.includes(trimmed) ? serviceUnits : [...serviceUnits, trimmed];
    setServiceUnits(updatedUnits);
    try {
      const customOnly = updatedUnits.filter((u) => !DEFAULT_SERVICE_UNITS.includes(u));
      localStorage.setItem('custom_service_units', JSON.stringify(customOnly));
    } catch (e) {
      console.error(e);
    }

    // Apply the newly defined unit to the target service row (or the last service row)
    setItems((prev) => {
      const next = [...prev];
      if (targetRowForNewUnit !== null && next[targetRowForNewUnit]) {
        next[targetRowForNewUnit] = { ...next[targetRowForNewUnit], unit: trimmed };
        return next;
      }
      // Otherwise apply to the last service row if one exists
      for (let i = next.length - 1; i >= 0; i--) {
        if (next[i].isService || next[i].itemType === 'service') {
          next[i] = { ...next[i], unit: trimmed };
          break;
        }
      }
      return next;
    });

    setNewServiceUnitName('');
    setTargetRowForNewUnit(null);
    setIsServiceUnitCreatorOpen(false);
  };

  const handleRemoveCustomServiceUnit = (unitToRemove: string) => {
    if (DEFAULT_SERVICE_UNITS.includes(unitToRemove)) return;
    const updatedUnits = serviceUnits.filter((u) => u !== unitToRemove);
    setServiceUnits(updatedUnits);
    try {
      const customOnly = updatedUnits.filter((u) => !DEFAULT_SERVICE_UNITS.includes(u));
      localStorage.setItem('custom_service_units', JSON.stringify(customOnly));
    } catch (e) {
      console.error(e);
    }
  };

  // Memoized in-invoice quantities keyed by productId (sums across variants)
  const inInvoiceQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of items) {
      if (!it.isService && it.productId) {
        map.set(it.productId, (map.get(it.productId) || 0) + (Number(it.quantity) || 0));
      }
    }
    return map;
  }, [items]);

  // Memoized calculations: subtotal is gross sum (quantity * buyPrice), and totalDiscount includes row discounts + overallDiscount
  const {
    subtotal,
    totalDiscount,
    effectiveTaxRate,
    taxAmount,
    finalTotal,
  } = useMemo(() => {
    const sub = items.reduce(
      (sum, item) => sum + Math.max(0, (Number(item.quantity) || 0) * (Number(item.buyPrice) || 0)),
      0
    );
    const net = items.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
    const itemsDisc = items.reduce((sum, item) => sum + (Number(item.discount) || 0), 0);
    const disc = overallDiscount + itemsDisc;
    const rate = taxEnabled ? Math.min(100, Math.max(0, Number(taxRate) || 0)) : 0;
    const taxable = Math.max(0, net - overallDiscount);
    const tax = taxEnabled ? Math.round((taxable * rate) / 100) : 0;
    const total = Math.max(0, taxable + tax + (shippingCost || 0));
    return {
      subtotal: sub,
      totalDiscount: disc,
      effectiveTaxRate: rate,
      taxAmount: tax,
      finalTotal: total,
    };
  }, [items, overallDiscount, taxEnabled, taxRate, shippingCost]);

  // Escape key closes topmost open sub-modal or dropdown before closing the main modal; Ctrl/Cmd+Enter submits
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (
          editingProductModalState ||
          isChequeDateModalOpen ||
          isQuickProductModalOpen ||
          isServiceUnitCreatorOpen
        ) {
          return;
        }
        e.preventDefault();
        const btn = document.getElementById('submit-purchase-invoice-btn') as HTMLButtonElement | null;
        btn?.click();
        return;
      }
      if (e.key !== 'Escape') return;
      if (editingProductModalState) {
        return;
      }
      if (isChequeDateModalOpen) {
        setIsChequeDateModalOpen(false);
        return;
      }
      if (isQuickProductModalOpen) {
        setIsQuickProductModalOpen(false);
        return;
      }
      if (isServiceUnitCreatorOpen) {
        setIsServiceUnitCreatorOpen(false);
        return;
      }
      if (customCategoryRowKey !== null) {
        setCustomCategoryRowKey(null);
        setCustomCategoryInput('');
        return;
      }
      if (isQuickItemDropdownOpen) {
        setIsQuickItemDropdownOpen(false);
        return;
      }
      if (isSupplierDropdownOpen) {
        setIsSupplierDropdownOpen(false);
        return;
      }
      if (activeRowDropdownIndex !== null) {
        setActiveRowDropdownIndex(null);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    editingProductModalState,
    isChequeDateModalOpen,
    isQuickProductModalOpen,
    isServiceUnitCreatorOpen,
    customCategoryRowKey,
    isQuickItemDropdownOpen,
    isSupplierDropdownOpen,
    activeRowDropdownIndex,
    onClose,
  ]);

  const handlePaymentStatusChange = (status: PaymentStatus) => {
    setPaymentStatus(status);
    if (status === 'paid') {
      setPaidAmount(finalTotal);
    } else if (status === 'unpaid') {
      setPaidAmount(0);
    } else if (status === 'partial') {
      if (paidAmount <= 0 || paidAmount >= finalTotal) {
        setPaidAmount(Math.round(finalTotal / 2));
      }
    }
    setValidationError(null);
  };

  // Switch between Product Mode and Service/Expense Mode cleanly from top header bar
  const handleSwitchHeaderMode = (targetMode: 'product' | 'service') => {
    setValidationError(null);
    if (targetMode === 'service') {
      if (isCurrentlyPureService) return;
      if (items.length === 1) {
        handleToggleRowType(0, 'service');
        return;
      }
      const hasUntouchedProductRow = items.some(
        (it) => !it.isService && !it.productId && !it.productName.trim() && it.buyPrice === 0
      );
      if (hasUntouchedProductRow) {
        setItems(
          items.map((it, idx) => {
            if (!it.isService && !it.productId && !it.productName.trim() && it.buyPrice === 0) {
              return {
                ...it,
                id: `pur-srv-${Date.now()}-${idx}`,
                productId: `service-${Date.now()}-${idx}`,
                productName: it.productName,
                productCode: `SRV-${101 + idx}`,
                unit: 'سرویس',
                buyPrice: 0,
                total: 0,
                isService: true,
                itemType: 'service',
              };
            }
            return it;
          })
        );
      } else {
        handleAddServiceItem();
      }
    } else {
      if (!isCurrentlyPureService && serviceItemsCount === 0) return;
      if (items.length === 1) {
        handleToggleRowType(0, 'product');
        return;
      }
      const hasEmptyServiceRow = items.some(
        (it) => (it.isService || it.itemType === 'service') && !it.productName.trim() && !it.buyPrice
      );
      if (hasEmptyServiceRow) {
        const firstProd = allAvailableProducts[0];
        const buyPrice = firstProd?.purchasePrice || firstProd?.buyPrice || 0;
        setItems(
          items.map((it, idx) => {
            if ((it.isService || it.itemType === 'service') && !it.productName.trim() && !it.buyPrice) {
              return {
                ...it,
                id: `item-${Date.now()}-${idx}`,
                productId: firstProd?.id || '',
                productName: firstProd?.name || '',
                productCode: firstProd?.code || '',
                unit: firstProd?.unit || 'عدد',
                category: firstProd?.category || 'عمومی',
                buyPrice,
                total: Math.max(0, (it.quantity || 1) * buyPrice - (it.discount || 0)),
                isService: false,
                itemType: 'product',
              };
            }
            return it;
          })
        );
      } else {
        handleAddItem();
      }
    }
  };

  const handleAddItem = () => {
    const firstProd = allAvailableProducts[0];
    const newItem: PurchaseInvoiceItem = {
      id: `item-${Date.now()}-${items.length + 1}`,
      productId: firstProd?.id || '',
      productName: firstProd?.name || '',
      productCode: firstProd?.code || '',
      unit: firstProd?.unit || 'عدد',
      category: firstProd?.category || 'عمومی',
      quantity: 1,
      buyPrice: firstProd?.purchasePrice || firstProd?.buyPrice || 0,
      discount: 0,
      total: firstProd?.purchasePrice || firstProd?.buyPrice || 0,
      isService: false,
      itemType: 'product',
    };
    setItems([...items, newItem]);
    setValidationError(null);
  };

  const handleAddServiceItem = (presetTitle = '', presetUnit = 'سرویس') => {
    setValidationError(null);

    if (presetTitle) {
      const emptySrvIdx = items.findIndex(
        (it) => Boolean(it.isService || it.itemType === 'service' || isServiceItem(it, allAvailableProducts)) && !it.productName.trim()
      );
      if (emptySrvIdx !== -1) {
        const updated = [...items];
        updated[emptySrvIdx] = {
          ...updated[emptySrvIdx],
          productName: presetTitle,
          unit: presetUnit || updated[emptySrvIdx].unit || 'سرویس',
          isService: true,
          itemType: 'service',
        };
        setItems(updated);
        return;
      }
    }

    const nextSrvIndex = items.filter((i) => i.isService || i.itemType === 'service').length + 1;
    const srvCode = `SRV-${100 + nextSrvIndex}`;
    const newSrvItem: PurchaseInvoiceItem = {
      id: `pur-srv-${Date.now()}-${items.length + 1}`,
      productId: `service-${Date.now()}-${items.length + 1}`,
      productName: presetTitle,
      productCode: srvCode,
      unit: presetUnit,
      quantity: 1,
      buyPrice: 0,
      discount: 0,
      total: 0,
      isService: true,
      itemType: 'service',
    };

    setItems([...items, newSrvItem]);
  };

  const handleToggleRowType = (index: number, targetType: 'product' | 'service') => {
    const next = [...items];
    const current = next[index];
    if (!current) return;
    const currentlyService = Boolean(
      current.isService || current.itemType === 'service' || isServiceItem(current, allAvailableProducts)
    );
    if ((targetType === 'service' && currentlyService) || (targetType === 'product' && !currentlyService)) {
      return;
    }

    if (targetType === 'service') {
      const srvIdx = next.filter((i) => i.isService || i.itemType === 'service').length + 1;
      next[index] = {
        ...current,
        id: current.id.startsWith('pur-srv-') ? current.id : `pur-srv-${Date.now()}-${index}`,
        productId: `service-${Date.now()}-${index}`,
        productName: current.productName,
        productCode: `SRV-${100 + srvIdx}`,
        unit: current.unit && current.unit !== 'عدد' ? current.unit : 'سرویس',
        category: current.category || '',
        buyPrice: current.buyPrice || 0,
        total: Math.max(0, (current.quantity || 1) * (current.buyPrice || 0) - (current.discount || 0)),
        isService: true,
        itemType: 'service',
      };
    } else {
      const trimmedName = (current.productName || '').trim().toLowerCase();
      const matchedProd = trimmedName
        ? allAvailableProducts.find((p) => p.name.trim().toLowerCase() === trimmedName)
        : undefined;
      const buyPrice =
        current.buyPrice > 0
          ? current.buyPrice
          : matchedProd?.purchasePrice || matchedProd?.buyPrice || 0;
      next[index] = {
        ...current,
        id: `item-${Date.now()}-${index}`,
        productId: matchedProd?.id || '',
        productName: current.productName,
        productCode: matchedProd?.code || '',
        unit: matchedProd?.unit || (current.unit === 'سرویس' ? 'عدد' : current.unit || 'عدد'),
        category: current.category || matchedProd?.category || 'عمومی',
        buyPrice,
        total: Math.max(0, (current.quantity || 1) * buyPrice - (current.discount || 0)),
        isService: false,
        itemType: 'product',
      };
    }
    setItems(next);
    setValidationError(null);
  };

  const handleRemoveItem = (index: number) => {
    setValidationError(null);
    if (items.length <= 1) {
      const current = items[0];
      const rowIsService = Boolean(current.isService || current.itemType === 'service' || isServiceItem(current, allAvailableProducts));
      if (rowIsService) {
        setItems([
          {
            ...current,
            productName: '',
            unit: 'سرویس',
            quantity: 1,
            buyPrice: 0,
            discount: 0,
            total: 0,
          },
        ]);
      } else {
        setItems([
          {
            ...current,
            productId: '',
            productName: '',
            productCode: '',
            unit: 'عدد',
            quantity: 1,
            buyPrice: 0,
            discount: 0,
            total: 0,
          },
        ]);
      }
      return;
    }
    const removedId = items[index]?.id;
    if (removedId && skipInventorySyncIds[removedId]) {
      setSkipInventorySyncIds((prev) => {
        const next = { ...prev };
        delete next[removedId];
        return next;
      });
    }
    setItems(items.filter((_, i) => i !== index));
  };

  const handleOpenProductEditModal = (index: number) => {
    const row = items[index];
    if (!row) return;
    const rowIsSrv = Boolean(
      row.isService || row.itemType === 'service' || isServiceItem(row, allAvailableProducts)
    );
    const matchedById = !rowIsSrv && row.productId
      ? allAvailableProducts.find((p) => p.id === row.productId)
      : undefined;
    const trimmedName = (row.productName || '').trim().toLowerCase();
    const matchedByName = !matchedById && trimmedName
      ? allAvailableProducts.find((p) => p.name.trim().toLowerCase() === trimmedName)
      : undefined;
    const existingProd = matchedById || matchedByName;

    if (existingProd) {
      setEditingProductModalState({
        rowIndex: index,
        product: {
          ...existingProd,
          name: row.productName.trim() || existingProd.name,
          category: row.category?.trim() || existingProd.category || 'عمومی',
          buyPrice: row.buyPrice > 0 ? row.buyPrice : existingProd.buyPrice,
          purchasePrice: row.buyPrice > 0 ? row.buyPrice : existingProd.purchasePrice,
        },
        isNewProduct: false,
      });
    } else {
      const targetCat = row.category?.trim() || 'عمومی';
      const draftCode = generateNextProductCode(allAvailableProducts, targetCat, availableProductCategories);
      const draftBuyPrice = row.buyPrice || 0;
      setEditingProductModalState({
        rowIndex: index,
        product: {
          id: '',
          code: draftCode,
          name: row.productName || '',
          category: targetCat,
          unit: row.unit || (rowIsSrv ? 'سرویس' : 'عدد'),
          buyPrice: draftBuyPrice,
          purchasePrice: draftBuyPrice,
          sellPrice: row.sellPrice || draftBuyPrice,
          stock: 0,
          minStockAlert: 5,
          description: row.description || '',
          updatedAt: getCurrentJalaliDate(),
        },
        isNewProduct: true,
      });
    }
    setActiveRowDropdownIndex(null);
  };

  const handleSaveProductEditModal = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!editingProductModalState) return;
    const { rowIndex, product: draft, isNewProduct } = editingProductModalState;
    const cleanName = draft.name.trim();
    if (!cleanName) return;
    const cleanCategory = draft.category.trim() || 'عمومی';
    const cleanUnit = draft.unit.trim() || 'عدد';
    const cleanBuyPrice = Math.max(0, Number(draft.buyPrice) || 0);

    if (cleanCategory && !customAddedCategories.includes(cleanCategory)) {
      setCustomAddedCategories((prev) => [...prev, cleanCategory]);
    }

    const savedProd: Product = {
      ...draft,
      id: isNewProduct || !draft.id ? `prod-${Date.now()}` : draft.id,
      name: cleanName,
      category: cleanCategory,
      unit: cleanUnit,
      code: draft.code.trim() || generateNextProductCode(allAvailableProducts, cleanCategory, availableProductCategories),
      buyPrice: cleanBuyPrice,
      purchasePrice: cleanBuyPrice,
      sellPrice: Math.max(0, Number(draft.sellPrice) || 0),
      updatedAt: getCurrentJalaliDate(),
    };

    if (isNewProduct || createdNewProducts.some((p) => p.id === savedProd.id)) {
      setCreatedNewProducts((prev) => {
        const idx = prev.findIndex((p) => p.id === savedProd.id);
        if (idx >= 0) {
          return prev.map((p, i) => (i === idx ? savedProd : p));
        }
        return [...prev, savedProd];
      });
    } else {
      setEditedProductsById((prev) => ({
        ...prev,
        [savedProd.id]: savedProd,
      }));
    }

    setItems((prev) => {
      const next = [...prev];
      const current = next[rowIndex];
      if (!current) return prev;
      const nextPrice = cleanBuyPrice > 0 ? cleanBuyPrice : current.buyPrice;
      const qty = current.quantity || 1;
      const disc = current.discount || 0;
      next[rowIndex] = {
        ...current,
        productId: savedProd.id,
        productName: savedProd.name,
        productCode: savedProd.code,
        category: savedProd.category,
        unit: savedProd.unit,
        buyPrice: nextPrice,
        sellPrice: savedProd.sellPrice || current.sellPrice,
        description: savedProd.description ?? current.description,
        total: Math.max(0, qty * nextPrice - disc),
        isService: false,
        itemType: 'product',
      };
      return next;
    });

    setEditingProductModalState(null);
    setValidationError(null);
  };

  const handleItemChange = (index: number, field: keyof PurchaseInvoiceItem, val: any) => {
    const next = [...items];
    const item = { ...next[index], [field]: val };

    if (field === 'quantity' || field === 'buyPrice' || field === 'discount') {
      const q = field === 'quantity' ? Number(val) : item.quantity;
      const price = field === 'buyPrice' ? Number(val) : item.buyPrice;
      const disc = field === 'discount' ? Number(val) : item.discount;
      item.total = Math.max(0, q * price - disc);
    }

    next[index] = item;
    setItems(next);
  };

  const handleRowProductNameChange = (index: number, newName: string) => {
    const target = items[index];
    if (!target) return;
    handleItemChange(index, 'productName', newName);
    if (!target.isService && target.productId && createdNewProducts.some((p) => p.id === target.productId)) {
      setCreatedNewProducts((prev) =>
        prev.map((p) => (p.id === target.productId ? { ...p, name: newName } : p))
      );
    }
    setValidationError(null);
  };

  const handleRowCategoryChange = (index: number, newCategory: string) => {
    const target = items[index];
    if (!target) return;
    handleItemChange(index, 'category', newCategory);
    if (!target.isService && target.productId && createdNewProducts.some((p) => p.id === target.productId)) {
      setCreatedNewProducts((prev) =>
        prev.map((p) => (p.id === target.productId ? { ...p, category: newCategory || 'عمومی' } : p))
      );
    }
  };

  const handleConfirmCustomCategory = (index: number) => {
    const trimmed = customCategoryInput.trim();
    if (!trimmed) {
      setCustomCategoryRowKey(null);
      setCustomCategoryInput('');
      return;
    }
    setCustomAddedCategories((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    handleRowCategoryChange(index, trimmed);
    setCustomCategoryRowKey(null);
    setCustomCategoryInput('');
  };

  const handleRevertRowProductMeta = (index: number, prod: Product) => {
    const next = [...items];
    next[index] = {
      ...next[index],
      productName: prod.name,
      category: prod.category || 'عمومی',
    };
    setItems(next);
    setValidationError(null);
  };

  const handleToggleRowInventorySync = (rowId: string, shouldSync: boolean) => {
    setSkipInventorySyncIds((prev) => ({
      ...prev,
      [rowId]: !shouldSync,
    }));
  };

  const handleProductSelect = (index: number, productId: string) => {
    const prod = allAvailableProducts.find((p) => p.id === productId);
    if (!prod) return;

    const defaultVariant = hasActiveVariants(prod) ? prod.variants![0] : undefined;
    const next = [...items];
    const item = { ...next[index] };
    item.productId = prod.id;
    item.productName = prod.name;
    item.productCode = defaultVariant?.code || prod.code;
    item.unit = prod.unit;
    item.category = prod.category || 'عمومی';
    item.variantId = defaultVariant?.id;
    item.variantName = defaultVariant?.name;
    item.buyPrice = defaultVariant
      ? getProductEffectiveBuyPrice(prod, defaultVariant)
      : (prod.purchasePrice || prod.buyPrice || 0);
    item.total = Math.max(0, item.quantity * item.buyPrice - item.discount);
    item.isService = false;
    item.itemType = 'product';

    next[index] = item;
    setItems(next);
    setActiveRowDropdownIndex(null);
    setRowSearchQuery('');
    setValidationError(null);
  };

  const handleVariantSelect = (index: number, variantId: string) => {
    const current = items[index];
    if (!current) return;
    const prod = allAvailableProducts.find((p) => p.id === current.productId);
    if (!prod || !hasActiveVariants(prod)) return;
    const variant = prod.variants!.find((v) => v.id === variantId);
    if (!variant) return;

    const next = [...items];
    const newBuyPrice = getProductEffectiveBuyPrice(prod, variant);
    const updated = {
      ...current,
      variantId: variant.id,
      variantName: variant.name,
      productCode: variant.code || prod.code,
      buyPrice: newBuyPrice,
      total: Math.max(0, (Number(current.quantity) || 0) * newBuyPrice - (Number(current.discount) || 0)),
    };
    next[index] = updated;
    setItems(next);
  };

  const handleQuickAddProductFromSearch = (prod: Product) => {
    const defaultVariant = hasActiveVariants(prod) ? prod.variants![0] : undefined;
    const buyPrice = defaultVariant
      ? getProductEffectiveBuyPrice(prod, defaultVariant)
      : (prod.purchasePrice || prod.buyPrice || 0);
    setItems((prev) => {
      // Check if same product + variant already exists in rows
      const existingIdx = prev.findIndex(
        (it) =>
          !it.isService &&
          it.productId === prod.id &&
          (it.variantId || '') === (defaultVariant?.id || '')
      );
      if (existingIdx !== -1) {
        const updated = [...prev];
        const current = updated[existingIdx];
        const newQty = (current.quantity || 0) + 1;
        updated[existingIdx] = {
          ...current,
          quantity: newQty,
          total: Math.max(0, newQty * current.buyPrice - (current.discount || 0)),
        };
        return updated;
      }

      // If there's a single row without a selected product (and not a filled service), replace it
      if (prev.length === 1 && !prev[0].productId && !prev[0].productName.trim()) {
        return [
          {
            ...prev[0],
            productId: prod.id,
            productName: prod.name,
            productCode: defaultVariant?.code || prod.code,
            unit: prod.unit || 'عدد',
            category: prod.category || 'عمومی',
            variantId: defaultVariant?.id,
            variantName: defaultVariant?.name,
            quantity: 1,
            buyPrice,
            discount: 0,
            total: buyPrice,
            isService: false,
            itemType: 'product',
          },
        ];
      }

      return [
        ...prev,
        {
          id: `item-${Date.now()}-${prev.length + 1}`,
          productId: prod.id,
          productName: prod.name,
          productCode: defaultVariant?.code || prod.code,
          unit: prod.unit || 'عدد',
          category: prod.category || 'عمومی',
          variantId: defaultVariant?.id,
          variantName: defaultVariant?.name,
          quantity: 1,
          buyPrice,
          discount: 0,
          total: buyPrice,
          isService: false,
          itemType: 'product',
        },
      ];
    });
    setQuickItemSearch('');
    setIsQuickItemDropdownOpen(false);
    setValidationError(null);
  };

  const handleCreateQuickProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProductName.trim()) return;

    const targetCategory = newProductCategory.trim() || 'عمومی';
    const nextCode = generateNextProductCode(allAvailableProducts, targetCategory);
    const newProd: Product = {
      id: `prod-${Date.now()}`,
      code: nextCode,
      name: newProductName.trim(),
      category: targetCategory,
      unit: newProductUnit.trim() || 'عدد',
      buyPrice: newProductBuyPrice,
      sellPrice: newProductSellPrice || newProductBuyPrice,
      purchasePrice: newProductBuyPrice,
      stock: 0,
      minStockAlert: 5,
      updatedAt: getCurrentJalaliDate(),
    };

    setCreatedNewProducts([...createdNewProducts, newProd]);

    setItems((prev) => {
      const updated = [...prev];
      const lastIdx = updated.length - 1;
      if (updated[lastIdx] && !updated[lastIdx].productName && !updated[lastIdx].isService) {
        updated[lastIdx] = {
          ...updated[lastIdx],
          productId: newProd.id,
          productName: newProd.name,
          productCode: newProd.code,
          unit: newProd.unit,
          category: newProd.category,
          buyPrice: newProd.buyPrice,
          total: updated[lastIdx].quantity * newProd.buyPrice,
          isService: false,
          itemType: 'product',
        };
      } else {
        updated.push({
          id: `item-${Date.now()}`,
          productId: newProd.id,
          productName: newProd.name,
          productCode: newProd.code,
          unit: newProd.unit,
          category: newProd.category,
          quantity: 1,
          buyPrice: newProd.buyPrice,
          discount: 0,
          total: newProd.buyPrice,
          isService: false,
          itemType: 'product',
        });
      }
      return updated;
    });

    setNewProductName('');
    setNewProductBuyPrice(0);
    setNewProductSellPrice(0);
    setIsQuickProductModalOpen(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    setValidationError(null);

    const finalSupplierName = supplierName.trim() || supplierSearchInput.trim();
    if (!finalSupplierName) {
      showValidationError(
        isCurrentlyPureService
          ? 'لطفاً نام مجری خدمات / طرف حساب (دریافت‌کننده وجه) را وارد و یا از لیست انتخاب نمایید.'
          : 'لطفاً نام تامین‌کننده، فروشنده یا مجری خدمات را وارد و یا از لیست انتخاب نمایید.'
      );
      return;
    }

    if (!invoiceNumber.trim()) {
      showValidationError('لطفاً شماره فاکتور خرید را وارد نمایید.');
      return;
    }

    if (items.length === 0) {
      showValidationError('لطفاً حداقل یک ردیف کالا یا خدمات در فاکتور ثبت نمایید.');
      return;
    }

    // Validate each row according to its type (Product vs Service)
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      const rowIsService = Boolean(it.isService || it.itemType === 'service' || isServiceItem(it, allAvailableProducts));
      if (rowIsService) {
        if (!it.productName || !it.productName.trim()) {
          showValidationError(`لطفاً شرح خدمات / عنوان هزینه را در ردیف ${toPersianDigits(idx + 1)} وارد نمایید.`);
          return;
        }
        if (it.quantity <= 0) {
          showValidationError(`تعداد/مقدار خدمت در ردیف ${toPersianDigits(idx + 1)} باید بیشتر از صفر باشد.`);
          return;
        }
        if ((it.buyPrice || 0) <= 0) {
          showValidationError(`لطفاً مبلغ / هزینه خدمت «${it.productName.trim()}» را در ردیف ${toPersianDigits(idx + 1)} وارد نمایید.`);
          return;
        }
      } else {
        if (!it.productId) {
          showValidationError(`لطفاً کالای ردیف ${toPersianDigits(idx + 1)} را انتخاب کنید (یا نوع ردیف را به «خدمات» تغییر دهید).`);
          return;
        }
        if (!it.productName || !it.productName.trim()) {
          showValidationError(`لطفاً نام کالای ردیف ${toPersianDigits(idx + 1)} را وارد نمایید.`);
          return;
        }
        if (it.quantity <= 0) {
          showValidationError(`تعداد کالای ردیف ${toPersianDigits(idx + 1)} باید بیشتر از صفر باشد.`);
          return;
        }
        if ((it.buyPrice || 0) < 0) {
          showValidationError(`فی خرید کالای ردیف ${toPersianDigits(idx + 1)} نمی‌تواند منفی باشد.`);
          return;
        }
      }
    }

    if (paymentStatus === 'partial') {
      if (paidAmount <= 0) {
        showValidationError('در حالت «بیعانه / بخشی»، مبلغ پرداختی باید بیشتر از صفر باشد (در صورت عدم پرداخت، وضعیت را روی «نسیه» قرار دهید).');
        return;
      }
      if (paidAmount > finalTotal) {
        showValidationError(`مبلغ پرداختی (${toPersianDigits(formatPrice(paidAmount, ''))} ${currencyLabel}) نمی‌تواند بیشتر از مبلغ نهایی فاکتور (${toPersianDigits(formatPrice(finalTotal, ''))} ${currencyLabel}) باشد.`);
        return;
      }
    }

    isSubmittingRef.current = true;

    const normalizedItems: PurchaseInvoiceItem[] = items.map((it, idx) => {
      const rowIsService = Boolean(it.isService || it.itemType === 'service' || isServiceItem(it, allAvailableProducts));
      if (rowIsService) {
        return {
          ...it,
          id: it.id.startsWith('pur-srv-') ? it.id : `pur-srv-${Date.now()}-${idx}`,
          productId: it.productId && it.productId.startsWith('service-') ? it.productId : `service-${Date.now()}-${idx}`,
          productName: it.productName.trim(),
          productCode: it.productCode && it.productCode.startsWith('SRV') ? it.productCode : `SRV-${101 + idx}`,
          unit: it.unit?.trim() || 'سرویس',
          category: it.category?.trim() || undefined,
          isService: true,
          itemType: 'service',
        };
      }
      const matchedProd = allAvailableProducts.find((p) => p.id === it.productId);
      return {
        ...it,
        productName: it.productName.trim(),
        category: it.category?.trim() || matchedProd?.category || 'عمومی',
        isService: false,
        itemType: 'product',
      };
    });

    const physicalItems = normalizedItems.filter((it) => !it.isService);
    const isServiceOnlyInvoice = physicalItems.length === 0;

    const purchaseId = editingInvoice?.id || `pur-${Date.now()}`;
    const activeUser = currentUser || StorageService.getLoggedInUser();
    const activeUserName = activeUser ? (activeUser.fullName || activeUser.name || activeUser.username) : 'مدیر سیستم';
    const activeUserRole = activeUser ? (activeUser.roleTitle || activeUser.role) : 'مدیر کل سیستم';

    let inboundReceipt: InboundReceipt | undefined;
    let receiptId: string | undefined = undefined;

    if (!isServiceOnlyInvoice) {
      const linkedReceiptId = editingInvoice?.inboundReceiptId || sourceInboundReceipt?.id;
      receiptId = linkedReceiptId || `inb-${Date.now()}`;
      const receiptNumber = StorageService.getNextInboundReceiptNumber();

      let existingReceipt: InboundReceipt | undefined;
      if (linkedReceiptId) {
        try {
          existingReceipt = StorageService.getInboundReceipts().find((r) => r.id === linkedReceiptId);
        } catch (err) {
          console.error(err);
        }
      }
      if (!existingReceipt && sourceInboundReceipt) {
        existingReceipt = sourceInboundReceipt;
      }

      const usedReceiptItemIds = new Set<string>();
      const updatedReceiptItems = existingReceipt
        ? physicalItems.map((item, idx) => {
            const targetVarId = item.variantId || '';
            const existingItem = existingReceipt?.items.find(
              (ri) =>
                !usedReceiptItemIds.has(ri.id) &&
                ((ri.productId && ri.productId === item.productId && (ri.variantId || '') === targetVarId) ||
                  (ri.productName &&
                    ri.productName.trim() === item.productName.trim() &&
                    (ri.variantId || '') === targetVarId))
            );
            if (existingItem) {
              usedReceiptItemIds.add(existingItem.id);
            }
            // اگر رسید قبلاً توسط انبار شمارش و تایید شده باشد، تعداد تحویلی واقعی نباید بی‌سروصدا تغییر کند؛
            // بلکه همان شمارش قبلی حفظ می‌شود تا اختلاف جدید به صورت مغایرت ثبت و پیگیری گردد.
            const received =
              existingReceipt.status === 'pending_verification'
                ? 0
                : existingItem
                ? existingItem.receivedQuantity
                : 0;
            return {
              id: existingItem?.id || `rec-item-${Date.now()}-${idx}`,
              productId: item.productId,
              productName: item.productName,
              productCode: item.productCode,
              category: item.category || existingItem?.category,
              unit: item.unit,
              variantId: item.variantId,
              variantName: item.variantName,
              expectedQuantity: item.quantity,
              receivedQuantity: received,
              discrepancy: received - item.quantity,
              discrepancyReason:
                received - item.quantity !== 0 ? existingItem?.discrepancyReason : undefined,
              buyPrice: item.buyPrice,
              sellPrice: item.sellPrice,
            };
          })
        : [];
      const totalExpectedQty = physicalItems.reduce((sum, i) => sum + i.quantity, 0);
      const totalReceivedQty = updatedReceiptItems.reduce((sum, i) => sum + i.receivedQuantity, 0);
      const hasAnyDiscrepancy = updatedReceiptItems.some((ri) => ri.discrepancy !== 0);

      inboundReceipt = existingReceipt
        ? {
            ...existingReceipt,
            purchaseInvoiceId: purchaseId,
            purchaseInvoiceNumber: invoiceNumber.trim(),
            supplierName: finalSupplierName,
            date,
            createdById: existingReceipt.createdById || activeUser?.id,
            createdByName: existingReceipt.createdByName || activeUserName,
            createdByRole: existingReceipt.createdByRole || activeUserRole,
            items: updatedReceiptItems,
            totalExpectedQuantity: totalExpectedQty,
            totalReceivedQuantity: totalReceivedQty,
            totalDiscrepancy:
              existingReceipt.status === 'pending_verification'
                ? -totalExpectedQty
                : totalReceivedQty - totalExpectedQty,
            status:
              existingReceipt.status === 'pending_verification'
                ? 'pending_verification'
                : existingReceipt.status === 'rejected'
                ? 'rejected'
                : hasAnyDiscrepancy
                ? 'has_discrepancy'
                : 'confirmed',
            notes: notes.trim() || existingReceipt.notes || `رسید ورود انبار متناظر با فاکتور خرید ${invoiceNumber.trim()}`,
            updatedAt: new Date().toISOString(),
          }
        : {
            id: receiptId,
            receiptNumber,
            purchaseInvoiceId: purchaseId,
            purchaseInvoiceNumber: invoiceNumber.trim(),
            supplierName: finalSupplierName,
            date,
            createdById: activeUser?.id,
            createdByName: activeUserName,
            createdByRole: activeUserRole,
            status: 'pending_verification',
            items: physicalItems.map((item, idx) => ({
              id: `rec-item-${Date.now()}-${idx}`,
              productId: item.productId,
              productName: item.productName,
              productCode: item.productCode,
              category: item.category,
              unit: item.unit,
              variantId: item.variantId,
              variantName: item.variantName,
              expectedQuantity: item.quantity,
              receivedQuantity: 0,
              discrepancy: -item.quantity,
              buyPrice: item.buyPrice,
              sellPrice: item.sellPrice,
            })),
            totalExpectedQuantity: totalExpectedQty,
            totalReceivedQuantity: 0,
            totalDiscrepancy: -totalExpectedQty,
            notes: notes.trim() || `رسید ورود انبار متناظر با فاکتور خرید ${invoiceNumber.trim()}`,
            createdAt: new Date().toISOString(),
          };
    }

    const effectivePaidAmount =
      paymentStatus === 'paid'
        ? finalTotal
        : paymentStatus === 'unpaid'
        ? 0
        : Math.min(finalTotal, Math.max(0, paidAmount));
    const effectivePaymentStatus: PaymentStatus =
      paymentStatus === 'partial'
        ? effectivePaidAmount >= finalTotal && finalTotal > 0
          ? 'paid'
          : effectivePaidAmount <= 0
          ? 'unpaid'
          : 'partial'
        : paymentStatus;
    const effectivePaymentMethod: PaymentMethod =
      effectivePaymentStatus === 'unpaid'
        ? 'credit'
        : paymentMethod === 'credit'
        ? 'cash'
        : paymentMethod;

    const resolvedPurchaseStatus = isServiceOnlyInvoice
      ? 'completed'
      : inboundReceipt
      ? inboundReceipt.status === 'confirmed'
        ? 'completed'
        : inboundReceipt.status === 'has_discrepancy'
        ? 'has_discrepancy'
        : 'pending_receipt'
      : editingInvoice?.status || 'pending_receipt';

    const purchaseInvoice: PurchaseInvoice = {
      id: purchaseId,
      invoiceNumber: invoiceNumber.trim(),
      supplierName: finalSupplierName,
      supplierPhone: supplierPhone.trim() || undefined,
      supplierAddress: supplierAddress.trim() || undefined,
      supplierEconomicCode: supplierEconomicCode.trim() || undefined,
      date,
      dueDate: dueDate.trim() || undefined,
      items: normalizedItems,
      subtotal,
      totalDiscount,
      taxRate: effectiveTaxRate,
      taxAmount,
      shippingCost: shippingCost || undefined,
      finalTotal,
      paymentStatus: effectivePaymentStatus,
      paymentMethod: effectivePaymentMethod,
      paidAmount: effectivePaidAmount,
      chequeNumber: effectivePaymentStatus !== 'unpaid' && effectivePaymentMethod === 'cheque' ? chequeNumber.trim() || undefined : undefined,
      chequeDueDate: effectivePaymentStatus !== 'unpaid' && effectivePaymentMethod === 'cheque' ? chequeDueDate.trim() || undefined : undefined,
      chequeName: effectivePaymentStatus !== 'unpaid' && effectivePaymentMethod === 'cheque' ? chequeName.trim() || undefined : undefined,
      transferDescription: effectivePaymentStatus !== 'unpaid' && effectivePaymentMethod !== 'cheque' ? transferDescription.trim() || undefined : undefined,
      notes: notes.trim() || undefined,
      status: resolvedPurchaseStatus,
      inboundReceiptId: isServiceOnlyInvoice ? undefined : receiptId,
      isServiceOnly: isServiceOnlyInvoice,
      createdById: isEditing ? (editingInvoice?.createdById || activeUser?.id) : activeUser?.id,
      createdByName: isEditing ? (editingInvoice?.createdByName || activeUserName) : activeUserName,
      createdByRole: isEditing ? (editingInvoice?.createdByRole || activeUserRole) : activeUserRole,
      updatedById: isEditing ? activeUser?.id : undefined,
      updatedByName: isEditing ? activeUserName : undefined,
      createdAt: editingInvoice?.createdAt || new Date().toISOString(),
      updatedAt: isEditing ? new Date().toISOString() : undefined,
    };

    try {
      const customers = StorageService.getCustomers();
      const existingCustomer = customers.find(
        (c) => c.name.trim().toLowerCase() === finalSupplierName.toLowerCase()
      );
      if (!existingCustomer) {
        const newCustomer: Customer = {
          id: `cust-supp-${Date.now()}`,
          name: finalSupplierName,
          phone: supplierPhone.trim() || '',
          address: supplierAddress.trim() || undefined,
          nationalId: supplierEconomicCode.trim() || undefined,
          notes: isServiceOnlyInvoice
            ? 'مجری خدمات / طرف‌حساب خدماتی (ثبت خودکار از فاکتور خرید خدمات)'
            : 'تامین‌کننده / فروشنده کالا (ثبت خودکار از فاکتور خرید)',
          createdAt: new Date().toISOString(),
        };
        StorageService.saveCustomers([newCustomer, ...customers]);
      } else if (supplierPhone.trim() && !existingCustomer.phone) {
        const updated = customers.map((c) =>
          c.id === existingCustomer.id
            ? {
                ...c,
                phone: supplierPhone.trim(),
                address: c.address || supplierAddress.trim() || undefined,
              }
            : c
        );
        StorageService.saveCustomers(updated);
      }
    } catch (e) {
      console.error('Failed to sync supplier to customers list', e);
    }

    const updatedProductsMap = new Map<string, Product>();
    // Include any products edited in full ProductModal during this session
    Object.values(editedProductsById).forEach((ep) => {
      updatedProductsMap.set(ep.id, ep);
    });
    // Also merge inline row name/category edits (when inventory sync isn't disabled for that row)
    normalizedItems.forEach((it) => {
      if (it.isService || !it.productId || skipInventorySyncIds[it.id]) return;
      const baseProd = updatedProductsMap.get(it.productId) || products.find((p) => p.id === it.productId);
      if (!baseProd) return;
      const nextName = it.productName.trim() || baseProd.name;
      const nextCat = (it.category || baseProd.category || 'عمومی').trim();
      if (
        updatedProductsMap.has(baseProd.id) ||
        nextName !== baseProd.name.trim() ||
        nextCat !== (baseProd.category || 'عمومی').trim()
      ) {
        updatedProductsMap.set(baseProd.id, {
          ...baseProd,
          name: nextName,
          category: nextCat,
        });
      }
    });
    const finalNewProducts = createdNewProducts.map((np) => {
      const matchedRow = normalizedItems.find((it) => !it.isService && it.productId === np.id);
      if (!matchedRow) return np;
      return {
        ...np,
        name: matchedRow.productName.trim() || np.name,
        category: (matchedRow.category || np.category || 'عمومی').trim(),
      };
    });

    try {
      onSavePurchase(
        purchaseInvoice,
        inboundReceipt ?? null,
        finalNewProducts,
        Array.from(updatedProductsMap.values())
      );
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="purchase-invoice-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-none sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col h-[100dvh] sm:h-auto max-h-[100dvh] sm:max-h-[95vh] border-0 sm:border border-slate-200 dark:border-slate-700/80 animate-in fade-in zoom-in-95 duration-150">
        
        {/* Compact Header Bar (2 clean rows on mobile, 1 row on desktop) */}
        <div className="bg-slate-900 dark:bg-slate-800 text-white px-3.5 sm:px-4 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shrink-0 border-b border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                  isCurrentlyPureService
                    ? 'bg-violet-500/20 text-violet-300 border-violet-500/30'
                    : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                }`}
              >
                {isCurrentlyPureService ? <Wrench className="w-4 h-4" /> : <ShoppingBag className="w-4 h-4" />}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h2 id="purchase-invoice-modal-title" className="text-xs sm:text-base font-black text-white truncate">
                    {isEditing
                      ? isCurrentlyPureService
                        ? `ویرایش فاکتور خدمات ${toPersianDigits(invoiceNumber)}`
                        : `ویرایش فاکتور خرید ${toPersianDigits(invoiceNumber)}`
                      : isCurrentlyPureService
                      ? 'ثبت فاکتور خرید خدمات و هزینه'
                      : serviceItemsCount > 0
                      ? 'ثبت فاکتور خرید کالا و خدمات'
                      : 'ثبت فاکتور خرید کالا'}
                  </h2>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border hidden sm:inline-block ${
                      isCurrentlyPureService
                        ? 'bg-violet-500/20 text-violet-300 border-violet-500/30'
                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                    }`}
                  >
                    {isEditing
                      ? 'در حال ویرایش'
                      : isConvertingFromReceipt
                      ? `متصل به حواله ${toPersianDigits(sourceInboundReceipt?.receiptNumber || '')}`
                      : isCurrentlyPureService
                      ? 'ثبت آنی هزینه خدمات (بدون نیاز به انبار)'
                      : 'صدور حواله انبار'}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="sm:hidden w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="بستن پنجره"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {/* Quick Mode Switcher */}
            <div className="grid grid-cols-2 sm:flex sm:items-center w-full sm:w-auto bg-slate-800 p-0.5 rounded-xl border border-slate-700 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => handleSwitchHeaderMode('product')}
                className={`px-2.5 py-1.5 sm:py-1 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 ${
                  !isCurrentlyPureService
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <ShoppingBag className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                <span>خرید کالا</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchHeaderMode('service')}
                className={`px-2.5 py-1.5 sm:py-1 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 ${
                  isCurrentlyPureService
                    ? 'bg-violet-600 text-white shadow-2xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                <span>خرید خدمات / هزینه</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="hidden sm:flex w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white items-center justify-center transition-colors cursor-pointer shrink-0"
              title="بستن پنجره"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div ref={formScrollRef} className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
          {isConvertingFromReceipt && sourceInboundReceipt && (
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 text-xs flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                در حال ثبت فاکتور خرید برای <strong>حواله ورود تاییدشده {toPersianDigits(sourceInboundReceipt.receiptNumber)}</strong>. موجودی انبار قبلاً از طریق این حواله اعمال شده و با ثبت فاکتور خرید، حواله یا موجودی تکراری ایجاد نمی‌شود.
              </span>
            </div>
          )}

          {validationError && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300 text-xs font-bold flex items-center justify-between gap-2 animate-in fade-in">
              <div className="flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>{validationError}</span>
              </div>
              <button type="button" onClick={() => setValidationError(null)} className="text-rose-500 hover:text-rose-800 dark:hover:text-rose-200">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* SECTION 1: SUPPLIER / SERVICE PROVIDER & INVOICE DETAILS */}
          <div
            className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
              isCurrentlyPureService
                ? 'bg-violet-50/40 dark:bg-violet-950/30 border-violet-200/80 dark:border-violet-800/70'
                : 'bg-slate-50/90 dark:bg-slate-800/70 border-slate-200/90 dark:border-slate-700/80'
            }`}
          >
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
              
              {/* Counterparty Selection Column (6 cols) */}
              <div className="md:col-span-6" ref={supplierDropdownRef}>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                    {isCurrentlyPureService ? (
                      <Wrench className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                    ) : (
                      <Building2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    )}
                    <span>
                      {isCurrentlyPureService
                        ? 'مجری خدمات / طرف حساب (دریافت‌کننده وجه)'
                        : 'تامین‌کننده / فروشنده'}
                    </span>
                    <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowOptionalDetails(!showOptionalDetails)}
                    className={`text-[11px] font-bold flex items-center gap-0.5 cursor-pointer ${
                      isCurrentlyPureService
                        ? 'text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-violet-200'
                        : 'text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200'
                    }`}
                  >
                    <span>
                      {showOptionalDetails
                        ? 'بستن مشخصات تکمیلی'
                        : `+ مشخصات تکمیلی${supplierPhone || supplierAddress || supplierEconomicCode || dueDate ? ' (ثبت‌شده)' : ''}`}
                    </span>
                    {showOptionalDetails ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                </div>

                {supplierName ? (
                  <div
                    className={`h-9 bg-white dark:bg-slate-900 rounded-xl border px-2.5 flex items-center justify-between gap-2 ${
                      isCurrentlyPureService ? 'border-violet-400' : 'border-emerald-500/50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <UserCheck
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isCurrentlyPureService ? 'text-violet-600 dark:text-violet-400' : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      />
                      <span className="font-black text-slate-900 dark:text-slate-100 text-xs truncate">
                        {supplierName}
                      </span>
                      {supplierPhone && (
                        <span className="text-[10px] text-slate-400 font-mono hidden sm:inline">
                          ({toPersianDigits(supplierPhone)})
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={handleClearSupplier}
                      className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-[10px] font-bold transition-all shrink-0 cursor-pointer flex items-center gap-0.5"
                    >
                      <X className="w-3 h-3" />
                      <span>تغییر</span>
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      type="text"
                      value={supplierSearchInput}
                      onFocus={() => setIsSupplierDropdownOpen(true)}
                      onChange={(e) => {
                        setSupplierSearchInput(e.target.value);
                        setIsSupplierDropdownOpen(true);
                        setValidationError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const trimmed = supplierSearchInput.trim();
                          if (filteredSuppliers.length === 1 && trimmed) {
                            handleSelectSupplier(filteredSuppliers[0]);
                          } else if (trimmed) {
                            const exactMatch = filteredSuppliers.find(
                              (s) => s.name.trim().toLowerCase() === trimmed.toLowerCase()
                            );
                            if (exactMatch) {
                              handleSelectSupplier(exactMatch);
                            } else {
                              setSupplierName(trimmed);
                              setIsSupplierDropdownOpen(false);
                              setSupplierSearchInput('');
                              setValidationError(null);
                            }
                          }
                        }
                      }}
                      placeholder={
                        isCurrentlyPureService
                          ? 'جستجو یا تایپ نام مجری خدمات، تعمیرکار، باربری یا شرکت...'
                          : 'جستجو یا تایپ نام فروشنده...'
                      }
                      className={`w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl pr-8 pl-7 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 font-medium ${
                        isCurrentlyPureService
                          ? 'focus:ring-violet-500/20 focus:border-violet-500'
                          : 'focus:ring-emerald-500/20 focus:border-emerald-500'
                      }`}
                    />
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    {supplierSearchInput && (
                      <button
                        type="button"
                        onClick={() => setSupplierSearchInput('')}
                        className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}

                    {isSupplierDropdownOpen && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700/80 max-h-48 overflow-y-auto z-40 p-1 text-xs">
                        {supplierSearchInput.trim() && (
                          <div
                            onClick={() => {
                              setSupplierName(supplierSearchInput.trim());
                              setIsSupplierDropdownOpen(false);
                              setValidationError(null);
                            }}
                            className={`p-2 rounded-lg font-bold flex items-center justify-between cursor-pointer mb-1 border ${
                              isCurrentlyPureService
                                ? 'bg-violet-50 dark:bg-violet-950/50 hover:bg-violet-100 dark:hover:bg-violet-900/60 text-violet-900 dark:text-violet-200 border-violet-200 dark:border-violet-800/70'
                                : 'bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800/70'
                            }`}
                          >
                            <span className="flex items-center gap-1.5">
                              <PlusCircle
                                className={`w-3.5 h-3.5 ${
                                  isCurrentlyPureService ? 'text-violet-600 dark:text-violet-400' : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              />
                              <span>انتخاب نام جدید: «{supplierSearchInput.trim()}»</span>
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded ${
                                isCurrentlyPureService ? 'bg-violet-200/80 dark:bg-violet-950/80' : 'bg-emerald-200/80 dark:bg-emerald-950/80'
                              }`}
                            >
                              ثبت
                            </span>
                          </div>
                        )}

                        {filteredSuppliers.length === 0 ? (
                          <div className="py-3 text-center text-slate-400 text-[11px]">
                            {isCurrentlyPureService
                              ? 'مجری خدمات یا طرف حسابی یافت نشد. نام دلخواه را تایپ کنید.'
                              : 'تامین‌کننده‌ای یافت نشد. نام دلخواه را تایپ کنید.'}
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            {filteredSuppliers.map((s, idx) => (
                              <div
                                key={idx}
                                onClick={() => handleSelectSupplier(s)}
                                className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between transition-colors cursor-pointer"
                              >
                                <span className="font-bold text-slate-800 dark:text-slate-100 text-xs truncate">{s.name}</span>
                                {s.phone && (
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    {toPersianDigits(s.phone)}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Invoice Number & Date Columns (Side-by-side on mobile, 6 cols on desktop) */}
              <div className="grid grid-cols-2 gap-2.5 md:col-span-6">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                      <Hash className="w-3.5 h-3.5 text-slate-400" />
                      <span>{isCurrentlyPureService ? 'شماره فاکتور / سند' : 'شماره فاکتور'}</span>
                    </label>
                    <span
                      className={`text-[9px] font-bold px-1.5 rounded border hidden sm:inline-block ${
                        isCurrentlyPureService
                          ? 'text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/50 border-violet-200 dark:border-violet-800/70'
                          : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70'
                      }`}
                    >
                      خودکار
                    </span>
                  </div>
                  <input
                    type="text"
                    required
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    placeholder="PUR-1002"
                    className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-2.5 text-xs font-mono font-black text-slate-800 dark:text-slate-100 text-left focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>

                <div>
                  <JalaliDatePicker
                    value={date}
                    onChange={setDate}
                    label={isCurrentlyPureService ? 'تاریخ خدمت' : 'تاریخ خرید'}
                    required
                    buttonClassName="!h-9"
                  />
                </div>
              </div>
            </div>

            {/* Optional Supplier / Service Provider Details Collapsible Panel */}
            {showOptionalDetails && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2.5 border-t border-slate-200/80 dark:border-slate-700/80 text-xs animate-in fade-in">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {isCurrentlyPureService ? 'تلفن مجری / طرف حساب:' : 'تلفن فروشنده:'}
                  </label>
                  <input
                    type="text"
                    value={supplierPhone}
                    onChange={(e) => setSupplierPhone(e.target.value)}
                    placeholder="۰۲۱-۸۸۲۲۳۳۴۴"
                    className="w-full h-8 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 font-mono text-xs text-left focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">کد اقتصادی / ملی:</label>
                  <input
                    type="text"
                    value={supplierEconomicCode}
                    onChange={(e) => setSupplierEconomicCode(e.target.value)}
                    placeholder="شناسه ۱۰ یا ۱۱ رقمی"
                    className="w-full h-8 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 font-mono text-xs text-left focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">سررسید تسویه:</label>
                  <JalaliDatePicker
                    value={dueDate}
                    onChange={setDueDate}
                    placeholder="انتخاب سررسید"
                    buttonClassName="!h-8"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {isCurrentlyPureService ? 'آدرس / محل انجام خدمت:' : 'آدرس فروشنده:'}
                  </label>
                  <input
                    type="text"
                    value={supplierAddress}
                    onChange={(e) => setSupplierAddress(e.target.value)}
                    placeholder="تهران، خیابان..."
                    className="w-full h-8 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* SECTION 2: ITEMS TABLE (PRODUCTS & SERVICES) */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-700/80">
            {/* Items Toolbar + Live Search Bar */}
            <div className="bg-slate-50/90 dark:bg-slate-800/70 p-2.5 sm:px-3 border-b border-slate-200 dark:border-slate-700/80 rounded-t-xl space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {isCurrentlyPureService ? (
                    <Wrench className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                  ) : (
                    <PackagePlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <span className="font-bold text-slate-800 dark:text-slate-100 text-xs">
                    {isCurrentlyPureService ? 'شرح خدمات و هزینه‌های فاکتور' : 'اقلام فاکتور خرید (کالا و خدمات)'}
                  </span>
                  <span className="text-[10px] font-mono font-bold bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700/80">
                    {toPersianDigits(items.length)} ردیف
                  </span>
                  {serviceItemsCount > 0 && !isCurrentlyPureService && (
                    <span className="text-[10px] font-bold bg-violet-100 dark:bg-violet-950/70 text-violet-800 dark:text-violet-300 px-2 py-0.5 rounded-full border border-violet-200 dark:border-violet-800/70">
                      {toPersianDigits(serviceItemsCount)} ردیف خدمات
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {(isCurrentlyPureService || serviceItemsCount > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsServiceUnitCreatorOpen((prev) => !prev);
                        setTargetRowForNewUnit(null);
                      }}
                      className={`flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-lg border font-bold transition-all cursor-pointer active:scale-95 ${
                        isServiceUnitCreatorOpen
                          ? 'bg-violet-100 dark:bg-violet-950/70 text-violet-900 dark:text-violet-200 border-violet-400 shadow-2xs'
                          : 'bg-violet-50 dark:bg-violet-950/50 text-violet-800 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/60 border-violet-200 dark:border-violet-800/70'
                      }`}
                      title="تعریف و مدیریت واحدهای اندازه‌گیری خدمات (مانند نفر-ساعت، مترمربع، جلسه و...)"
                    >
                      <PlusCircle className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                      <span>تعریف واحد خدمت</span>
                    </button>
                  )}

                  {isCurrentlyPureService ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleAddServiceItem()}
                        className="flex items-center gap-1 text-[11px] px-3 py-1.5 rounded-lg bg-violet-600 text-white hover:bg-violet-700 font-bold transition-all cursor-pointer active:scale-95 shadow-2xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>افزودن ردیف خدمت / هزینه جدید</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleAddItem}
                        className="flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-600 font-bold transition-all cursor-pointer active:scale-95"
                        title="در صورتی که همراه با این خدمت، قطعه یا کالایی هم خریداری شده است کلیک کنید"
                      >
                        <ShoppingBag className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>افزودن کالا / قطعه به این فاکتور</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setIsQuickProductModalOpen(true)}
                        className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 font-bold transition-colors cursor-pointer"
                      >
                        <PlusCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>تعریف کالای جدید</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAddServiceItem()}
                        className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-violet-600 text-white hover:bg-violet-700 font-bold transition-all cursor-pointer active:scale-95 shadow-2xs"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        <span>افزودن خرید خدمات / هزینه</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleAddItem}
                        className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800 dark:hover:bg-slate-700 font-bold transition-all cursor-pointer active:scale-95"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>افزودن ردیف کالا</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Inline Service Unit Creator Bar */}
              {isServiceUnitCreatorOpen && (
                <div className="p-2.5 rounded-xl bg-violet-50/90 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-800/70 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 animate-in fade-in duration-150">
                  <div className="flex items-center gap-2 flex-wrap flex-1">
                    <span className="text-[11px] font-black text-violet-900 dark:text-violet-200 flex items-center gap-1 shrink-0">
                      <PlusCircle className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                      <span>
                        {targetRowForNewUnit !== null
                          ? `تعریف واحد خدمت جدید (برای ردیف ${toPersianDigits(targetRowForNewUnit + 1)}):`
                          : 'تعریف واحد خدمت جدید:'}
                      </span>
                    </span>
                    <input
                      type="text"
                      autoFocus
                      value={newServiceUnitName}
                      onChange={(e) => setNewServiceUnitName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomServiceUnit();
                        }
                      }}
                      placeholder="نام واحد (مثلاً: نفر-ساعت، مترمربع، جلسه، نوبت، کورس...)"
                      className="flex-1 min-w-[200px] max-w-xs h-8 px-2.5 rounded-lg border border-violet-300 dark:border-violet-700/80 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomServiceUnit}
                      disabled={!newServiceUnitName.trim()}
                      className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:bg-violet-300 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>ثبت واحد</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsServiceUnitCreatorOpen(false);
                        setNewServiceUnitName('');
                        setTargetRowForNewUnit(null);
                      }}
                      className="h-8 px-2 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 text-[11px] font-bold transition-colors cursor-pointer shrink-0"
                    >
                      بستن
                    </button>
                  </div>

                  {/* Display custom defined units with ability to remove */}
                  {serviceUnits.some((u) => !DEFAULT_SERVICE_UNITS.includes(u)) && (
                    <div className="flex items-center gap-1 flex-wrap pt-1.5 sm:pt-0 border-t sm:border-t-0 border-violet-200/70 dark:border-violet-800/60">
                      <span className="text-[10px] font-bold text-violet-700 dark:text-violet-300">واحدهای سفارشی:</span>
                      {serviceUnits
                        .filter((u) => !DEFAULT_SERVICE_UNITS.includes(u))
                        .map((customUnit) => (
                          <span
                            key={customUnit}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-violet-200 dark:border-violet-800/70 text-violet-900 dark:text-violet-200 text-[10px] font-bold"
                          >
                            <span>{customUnit}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveCustomServiceUnit(customUnit)}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="حذف این واحد سفارشی"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))}
                    </div>
                  )}
                </div>
              )}

              {/* Quick Service / Expense Presets Bar (shown in pure service mode for rapid entry) */}
              {isCurrentlyPureService && (
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <span className="text-[10px] font-bold text-violet-700 dark:text-violet-300 shrink-0">افزودن سریع:</span>
                  {[
                    { title: 'کرایه حمل و باربری', unit: 'سرویس' },
                    { title: 'تعمیر و نگهداری', unit: 'مورد' },
                    { title: 'اجرت نصب و راه‌اندازی', unit: 'پروژه' },
                    { title: 'خدمات فنی و سرویس', unit: 'سرویس' },
                    { title: 'هزینه کارشناسی', unit: 'مورد' },
                    { title: 'قبض / اجاره', unit: 'دوره' },
                  ].map((preset) => (
                    <button
                      key={preset.title}
                      type="button"
                      onClick={() => handleAddServiceItem(preset.title, preset.unit)}
                      className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-violet-100 dark:hover:bg-violet-950/70 text-violet-800 dark:text-violet-300 border border-violet-200 dark:border-violet-800/70 text-[10.5px] font-bold transition-colors cursor-pointer"
                    >
                      + {preset.title}
                    </button>
                  ))}
                </div>
              )}

              {/* Live Product Search & Instant Add Bar (shown when not pure service) */}
              {!isCurrentlyPureService && (
                <div className="relative" ref={quickItemSearchRef}>
                  <div className="relative flex items-center">
                    <Search className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute right-3 pointer-events-none" />
                    <input
                      type="text"
                      value={quickItemSearch}
                      onFocus={() => setIsQuickItemDropdownOpen(true)}
                      onChange={(e) => {
                        setQuickItemSearch(e.target.value);
                        setIsQuickItemDropdownOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (filteredQuickProducts.length > 0) {
                            handleQuickAddProductFromSearch(filteredQuickProducts[0]);
                          } else if (quickItemSearch.trim()) {
                            setNewProductName(quickItemSearch.trim());
                            setIsQuickItemDropdownOpen(false);
                            setQuickItemSearch('');
                            setIsQuickProductModalOpen(true);
                          }
                        }
                      }}
                      placeholder="جستجوی زنده کالا (نام، کد یا دسته‌بندی) برای افزودن سریع (Enter)..."
                      className="w-full h-9 pr-9 pl-8 rounded-xl border border-emerald-300 dark:border-emerald-700/80 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs"
                    />
                    {quickItemSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuickItemSearch('');
                          setIsQuickItemDropdownOpen(false);
                        }}
                        className="absolute left-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {isQuickItemDropdownOpen && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700/80 max-h-60 overflow-y-auto z-50 p-1.5 text-xs animate-in fade-in duration-100">
                      {quickItemSearch.trim() && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 mb-1">
                          <button
                            type="button"
                            onClick={() => {
                              setNewProductName(quickItemSearch.trim());
                              setIsQuickItemDropdownOpen(false);
                              setQuickItemSearch('');
                              setIsQuickProductModalOpen(true);
                            }}
                            className="w-full p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200 font-bold flex items-center justify-between border border-emerald-200 dark:border-emerald-800/70 cursor-pointer transition-colors"
                          >
                            <span className="flex items-center gap-1.5 truncate">
                              <PlusCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="truncate">تعریف کالای جدید: «{quickItemSearch.trim()}»</span>
                            </span>
                            <span className="text-[10px] bg-emerald-200/80 dark:bg-emerald-950/80 px-1.5 py-0.5 rounded shrink-0">کالا</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              handleAddServiceItem(quickItemSearch.trim(), 'سرویس');
                              setIsQuickItemDropdownOpen(false);
                              setQuickItemSearch('');
                            }}
                            className="w-full p-2 rounded-lg bg-violet-50 dark:bg-violet-950/50 hover:bg-violet-100 dark:hover:bg-violet-900/60 text-violet-900 dark:text-violet-200 font-bold flex items-center justify-between border border-violet-200 dark:border-violet-800/70 cursor-pointer transition-colors"
                          >
                            <span className="flex items-center gap-1.5 truncate">
                              <Wrench className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                              <span className="truncate">ثبت به عنوان خدمت: «{quickItemSearch.trim()}»</span>
                            </span>
                            <span className="text-[10px] bg-violet-200/80 dark:bg-violet-950/80 px-1.5 py-0.5 rounded shrink-0">خدمات</span>
                          </button>
                        </div>
                      )}

                      {filteredQuickProducts.length === 0 ? (
                        <div className="py-4 text-center text-slate-400 text-[11px]">
                          کالایی با این مشخصات یافت نشد. می‌توانید آن را به عنوان کالای جدید یا خدمت ثبت کنید.
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {filteredQuickProducts.map((p) => {
                            const inInvoiceQty = inInvoiceQtyByProductId.get(p.id) || 0;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => handleQuickAddProductFromSearch(p)}
                                className="w-full px-2.5 py-2 rounded-lg hover:bg-emerald-50/80 dark:hover:bg-emerald-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 text-right transition-colors cursor-pointer group border border-slate-100 dark:border-slate-800 sm:border-transparent hover:border-emerald-200/70 dark:hover:border-emerald-800/70"
                              >
                                <div className="flex items-center gap-1.5 min-w-0 w-full sm:w-auto">
                                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 shrink-0">
                                    کد {toPersianDigits(p.code)}
                                  </span>
                                  <span className="font-bold text-slate-900 dark:text-slate-100 truncate group-hover:text-emerald-900 dark:group-hover:text-emerald-200">
                                    {p.name}
                                  </span>
                                  {inInvoiceQty > 0 && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 shrink-0">
                                      در فاکتور ({toPersianDigits(inInvoiceQty)} {p.unit})
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 text-[11px] w-full sm:w-auto pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
                                  <span className="text-slate-500 dark:text-slate-400">
                                    موجودی: <strong className="font-mono text-slate-800 dark:text-slate-100">{toPersianDigits(getProductEffectiveStock(p))}</strong> {p.unit}
                                  </span>
                                  {canViewBuyPrices && (
                                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded border border-emerald-200/60 dark:border-emerald-800/70">
                                      خرید: {toPersianDigits(formatPrice(p.purchasePrice || p.buyPrice || 0, ''))} {currencyLabel}
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80 font-bold text-[11px]">
                    <th className="py-2 px-2 text-center w-9">#</th>
                    <th className="py-2 px-2 text-center w-24">نوع ردیف</th>
                    <th className="py-2 px-2 min-w-[240px]">
                      {isCurrentlyPureService ? 'شرح خدمات / عنوان هزینه' : 'انتخاب کالا / شرح خدمات و هزینه'}
                    </th>
                    <th className="py-2 px-2 text-center w-20">تعداد / مقدار</th>
                    <th className="py-2 px-2 text-center w-22">
                      {isCurrentlyPureService ? 'واحد خدمت' : 'واحد'}
                    </th>
                    <th className="py-2 px-2 text-center w-36">
                      {isCurrentlyPureService ? `مبلغ واحد / اجرت (${currencyLabel})` : `قیمت واحد / هزینه (${currencyLabel})`}
                    </th>
                    <th className="py-2 px-2 text-center w-32">جمع ردیف</th>
                    <th className="py-2 px-2 text-center w-9">{items.length <= 1 ? 'پاک' : 'حذف'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.map((item, index) => {
                    const rowIsService = Boolean(
                      item.isService || item.itemType === 'service' || isServiceItem(item, allAvailableProducts)
                    );
                    const selectedProd = !rowIsService
                      ? allAvailableProducts.find((p) => p.id === item.productId)
                      : undefined;
                    const isRowOpen = activeRowDropdownIndex === index;

                    return (
                      <tr
                        key={item.id}
                        className={`align-top ${
                          rowIsService
                            ? 'bg-violet-50/35 dark:bg-violet-950/35 hover:bg-violet-50/60 dark:hover:bg-violet-950/50'
                            : index % 2 === 1
                            ? 'bg-slate-50/40 dark:bg-slate-800/40'
                            : 'bg-white dark:bg-slate-900'
                        }`}
                      >
                        <td className="p-1.5 pt-2.5 text-center font-mono text-slate-400 font-bold text-[11px]">
                          {toPersianDigits(index + 1)}
                        </td>
                        <td className="p-1.5 pt-2 text-center">
                          <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700/80 text-[10px] font-bold">
                            <button
                              type="button"
                              onClick={() => handleToggleRowType(index, 'product')}
                              className={`px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                                !rowIsService
                                  ? 'bg-emerald-600 text-white shadow-2xs'
                                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100'
                              }`}
                            >
                              کالا
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleRowType(index, 'service')}
                              className={`px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                                rowIsService
                                  ? 'bg-violet-600 text-white shadow-2xs'
                                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100'
                              }`}
                            >
                              خدمات
                            </button>
                          </div>
                        </td>
                        <td className="p-1.5 relative">
                          {rowIsService ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={item.productName}
                                  onChange={(e) => {
                                    handleItemChange(index, 'productName', e.target.value);
                                    setValidationError(null);
                                  }}
                                  placeholder="شرح خدمت یا هزینه (مثلاً: تعمیر دستگاه، حمل و نقل، خدمات فنی...)"
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-violet-300 dark:border-violet-700/80 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-slate-100 text-xs outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleOpenProductEditModal(index)}
                                  className="h-[30px] px-2 rounded-lg border border-violet-300 dark:border-violet-700/80 bg-violet-50 dark:bg-violet-950/60 hover:bg-violet-100 dark:hover:bg-violet-900/70 text-violet-800 dark:text-violet-200 text-[10.5px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                                  title="باز کردن پنجره ویرایش مشخصات کالا"
                                  aria-label="ویرایش مشخصات کالا"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>ویرایش</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="relative" data-row-dropdown="true">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isRowOpen) {
                                      setActiveRowDropdownIndex(null);
                                    } else {
                                      setActiveRowDropdownIndex(index);
                                      setRowSearchQuery('');
                                    }
                                  }}
                                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 hover:border-emerald-500 bg-white dark:bg-slate-900 font-bold text-slate-800 dark:text-slate-100 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer text-right"
                                >
                                  <div className="flex items-center gap-1.5 min-w-0 truncate">
                                    <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    {selectedProd ? (
                                      <span className="truncate">
                                        {item.productName || selectedProd.name}{' '}
                                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 font-normal">
                                          (کد: {toPersianDigits(selectedProd.code)} | موجودی: {toPersianDigits(getProductEffectiveStock(selectedProd))})
                                        </span>
                                      </span>
                                    ) : item.productName.trim() ? (
                                      <span className="truncate text-amber-700 dark:text-amber-300">
                                        {item.productName}{' '}
                                        <span className="text-[10px] font-normal text-amber-600 dark:text-amber-400">
                                          (انتخاب از انبار)
                                        </span>
                                      </span>
                                    ) : (
                                      <span className="text-slate-400 font-normal">-- جستجو و انتخاب کالا --</span>
                                    )}
                                  </div>
                                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenProductEditModal(index)}
                                  className="h-[30px] px-2 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 text-[10.5px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                                  title="باز کردن پنجره ویرایش مشخصات کالا"
                                  aria-label="ویرایش مشخصات کالا"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>ویرایش</span>
                                </button>
                              </div>

                              {selectedProd && hasActiveVariants(selectedProd) && (
                                <select
                                  value={item.variantId || ''}
                                  onChange={(e) => handleVariantSelect(index, e.target.value)}
                                  className="mt-1 w-full px-2 py-1 rounded-lg border border-purple-200 dark:border-purple-800/70 bg-purple-50/70 dark:bg-purple-950/45 text-purple-900 dark:text-purple-200 font-bold text-[11px] focus:outline-none focus:border-purple-500 cursor-pointer"
                                >
                                  <option value="">-- انتخاب تنوع کالا --</option>
                                  {selectedProd.variants!.map((v) => (
                                    <option key={v.id} value={v.id}>
                                      تنوع: {v.name} (موجودی: {toPersianDigits(v.stock)})
                                    </option>
                                  ))}
                                </select>
                              )}

                              {isRowOpen && (
                                <div className="absolute top-full right-0 left-0 mt-1 bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700/80 z-50 p-1.5 min-w-[300px] animate-in fade-in duration-100">
                                  <div className="relative mb-1.5">
                                    <Search className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                      type="text"
                                      autoFocus
                                      value={rowSearchQuery}
                                      onChange={(e) => setRowSearchQuery(e.target.value)}
                                      placeholder="تایپ نام یا کد کالا..."
                                      className="w-full h-8 pr-8 pl-7 rounded-lg border border-emerald-400 bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
                                    />
                                    {rowSearchQuery && (
                                      <button
                                        type="button"
                                        onClick={() => setRowSearchQuery('')}
                                        className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>

                                  <div className="max-h-48 overflow-y-auto space-y-0.5">
                                    {filteredRowProducts.length === 0 ? (
                                      <div className="py-3 text-center text-slate-400 text-[11px]">
                                        کالایی یافت نشد
                                      </div>
                                    ) : (
                                      filteredRowProducts.map((p) => (
                                        <button
                                          key={p.id}
                                          type="button"
                                          onClick={() => handleProductSelect(index, p.id)}
                                          className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-right text-xs transition-colors cursor-pointer ${
                                            p.id === item.productId
                                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 font-black border border-emerald-200 dark:border-emerald-800/70'
                                              : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold'
                                          }`}
                                        >
                                          <span className="truncate">
                                            {p.name}{' '}
                                            <span className="text-[10px] font-mono text-slate-400 font-normal">
                                              (کد {toPersianDigits(p.code)})
                                            </span>
                                          </span>
                                          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                                            موجودی: {toPersianDigits(getProductEffectiveStock(p))} {p.unit}
                                          </span>
                                        </button>
                                      ))
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="p-1.5">
                          <NumericInput
                            min={1}
                            value={item.quantity}
                            onChange={(num) => handleItemChange(index, 'quantity', num || 1)}
                            textAlign="center"
                            className="w-full px-2 py-1 text-center font-mono font-black text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-600 text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          {rowIsService ? (
                            <select
                              value={item.unit || 'سرویس'}
                              onChange={(e) => {
                                if (e.target.value === '__custom__') {
                                  setTargetRowForNewUnit(index);
                                  setIsServiceUnitCreatorOpen(true);
                                } else {
                                  handleItemChange(index, 'unit', e.target.value);
                                }
                              }}
                              className="w-full px-1 py-1 rounded-lg border border-violet-200 dark:border-violet-800/70 bg-white dark:bg-slate-900 text-violet-900 dark:text-violet-200 font-bold text-[10px] focus:outline-none focus:border-violet-500 cursor-pointer"
                            >
                              {Array.from(new Set([...serviceUnits, item.unit || 'سرویس'])).map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                              <option value="__custom__" className="font-black text-violet-700 dark:text-violet-300">
                                + تعریف واحد جدید...
                              </option>
                            </select>
                          ) : (
                            <span className="text-slate-600 dark:text-slate-300 font-medium bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-[10px]">
                              {item.unit || 'عدد'}
                            </span>
                          )}
                        </td>
                        <td className="p-1.5">
                          <NumericInput
                            min={0}
                            value={item.buyPrice}
                            onChange={(num) => {
                              handleItemChange(index, 'buyPrice', num);
                              setValidationError(null);
                            }}
                            textAlign="center"
                            className={`w-full px-2 py-1 text-center font-mono font-bold rounded-lg border text-xs outline-none ${
                              rowIsService
                                ? 'border-violet-300 dark:border-violet-700/80 text-violet-900 dark:text-violet-200 focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 bg-white dark:bg-slate-900'
                                : 'border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500'
                            }`}
                          />
                        </td>
                        <td className={`p-1.5 text-center font-mono font-black text-xs ${rowIsService ? 'text-violet-900 dark:text-violet-200' : 'text-emerald-900 dark:text-emerald-200'}`}>
                          {toPersianDigits(formatPrice(item.total, ''))}
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(index)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                            title={items.length <= 1 ? 'پاک کردن مقادیر این ردیف' : 'حذف ردیف'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View */}
            <div className="md:hidden p-2.5 space-y-2.5">
              {items.map((item, index) => {
                const rowIsService = Boolean(
                  item.isService || item.itemType === 'service' || isServiceItem(item, allAvailableProducts)
                );
                const selectedProd = !rowIsService
                  ? allAvailableProducts.find((p) => p.id === item.productId)
                  : undefined;
                const isRowOpen = activeRowDropdownIndex === index;

                return (
                  <div
                    key={item.id}
                    className={`p-3 rounded-2xl border space-y-2.5 shadow-2xs ${
                      rowIsService
                        ? 'bg-violet-50/50 dark:bg-violet-950/35 border-violet-200 dark:border-violet-800/70'
                        : 'bg-slate-50/90 dark:bg-slate-800/70 border-slate-200/90 dark:border-slate-700/80'
                    }`}
                  >
                    {/* Card Header: Row Index + Type Switcher + Delete */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-6 h-6 rounded-lg text-white font-mono font-bold text-xs flex items-center justify-center shrink-0 ${
                            rowIsService ? 'bg-violet-600' : 'bg-emerald-600'
                          }`}
                        >
                          {toPersianDigits(index + 1)}
                        </span>
                        <div className="inline-flex items-center bg-white dark:bg-slate-900 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700/80 text-[11px] font-bold">
                          <button
                            type="button"
                            onClick={() => handleToggleRowType(index, 'product')}
                            className={`px-2.5 py-1 rounded-lg transition-all ${
                              !rowIsService ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            کالا
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleRowType(index, 'service')}
                            className={`px-2.5 py-1 rounded-lg transition-all ${
                              rowIsService ? 'bg-violet-600 text-white shadow-2xs' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            خدمات
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(index)}
                        className="p-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-400 hover:text-rose-600 hover:border-rose-200 active:scale-95 transition-all"
                        title={items.length <= 1 ? 'پاک کردن ردیف' : 'حذف ردیف'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Product Selector or Service Description */}
                    {rowIsService ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-12 gap-2">
                          <div className="col-span-8">
                            <label className="text-[10px] font-bold text-violet-800 dark:text-violet-300 block mb-1">
                              شرح خدمات / عنوان هزینه:
                            </label>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={item.productName}
                                onChange={(e) => {
                                  handleItemChange(index, 'productName', e.target.value);
                                  setValidationError(null);
                                }}
                                placeholder="مثلاً: تعمیر دستگاه، حمل بار..."
                                className="flex-1 min-w-0 h-9 px-2.5 rounded-xl border border-violet-300 dark:border-violet-700/80 bg-white dark:bg-slate-900 font-bold text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-violet-500"
                              />
                              <button
                                type="button"
                                onClick={() => handleOpenProductEditModal(index)}
                                className="h-9 px-2.5 rounded-xl border border-violet-300 dark:border-violet-700/80 bg-violet-50 dark:bg-violet-950/60 hover:bg-violet-100 text-violet-800 dark:text-violet-200 flex items-center justify-center shrink-0"
                                title="ویرایش مشخصات کالا"
                                aria-label="ویرایش مشخصات کالا"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                          <div className="col-span-4">
                            <label className="text-[10px] font-bold text-violet-800 dark:text-violet-300 block mb-1">
                              واحد خدمت:
                            </label>
                            <select
                              value={item.unit || 'سرویس'}
                              onChange={(e) => {
                                if (e.target.value === '__custom__') {
                                  setTargetRowForNewUnit(index);
                                  setIsServiceUnitCreatorOpen(true);
                                } else {
                                  handleItemChange(index, 'unit', e.target.value);
                                }
                              }}
                              className="w-full h-9 px-1.5 rounded-xl border border-violet-200 dark:border-violet-800/70 bg-white dark:bg-slate-900 text-violet-900 dark:text-violet-200 font-bold text-[11px]"
                            >
                              {Array.from(new Set([...serviceUnits, item.unit || 'سرویس'])).map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                              <option value="__custom__" className="font-black text-violet-700 dark:text-violet-300">
                                + واحد جدید...
                              </option>
                            </select>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-violet-100/50 dark:bg-violet-950/40 border border-violet-200/70 dark:border-violet-800/60">
                          <Tag className="w-3.5 h-3.5 text-violet-500 dark:text-violet-400 shrink-0" />
                          <span className="text-[10px] font-bold text-violet-800 dark:text-violet-300 shrink-0">دسته:</span>
                          {customCategoryRowKey === `srv-m-${item.id}` ? (
                            <div className="flex items-center gap-1 flex-1 min-w-0">
                              <input
                                type="text"
                                autoFocus
                                value={customCategoryInput}
                                onChange={(e) => setCustomCategoryInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleConfirmCustomCategory(index);
                                  }
                                }}
                                placeholder="نام دسته جدید..."
                                className="flex-1 min-w-0 h-7 px-2 rounded-lg border border-violet-400 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-900 dark:text-slate-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleConfirmCustomCategory(index)}
                                className="h-7 px-2 rounded-lg bg-violet-600 text-white shrink-0"
                                title="ثبت دسته"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setCustomCategoryRowKey(null);
                                  setCustomCategoryInput('');
                                }}
                                className="h-7 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-500 shrink-0"
                                title="انصراف"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <select
                              value={item.category || ''}
                              onChange={(e) => {
                                if (e.target.value === '__custom__') {
                                  setCustomCategoryRowKey(`srv-m-${item.id}`);
                                  setCustomCategoryInput('');
                                } else {
                                  handleRowCategoryChange(index, e.target.value);
                                }
                              }}
                              className="flex-1 min-w-0 h-7 px-2 rounded-lg border border-violet-200 dark:border-violet-800/70 bg-white dark:bg-slate-900 text-violet-900 dark:text-violet-200 font-bold text-[11px]"
                            >
                              <option value="">-- بدون دسته (اختیاری) --</option>
                              {Array.from(new Set([...availableServiceCategories, ...(item.category ? [item.category] : [])])).map((cat) => (
                                <option key={cat} value={cat}>{cat}</option>
                              ))}
                              <option value="__custom__" className="font-black text-violet-700 dark:text-violet-300">
                                + تعریف دسته جدید...
                              </option>
                            </select>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="relative" data-row-dropdown="true">
                        <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                          انتخاب کالا از انبار:
                        </label>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (isRowOpen) {
                                setActiveRowDropdownIndex(null);
                              } else {
                                setActiveRowDropdownIndex(index);
                                setRowSearchQuery('');
                              }
                            }}
                            className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-bold text-slate-800 dark:text-slate-100 text-xs flex items-center justify-between gap-2 text-right"
                          >
                            <span className="truncate">
                              {selectedProd
                                ? `${item.productName || selectedProd.name} (کد ${toPersianDigits(selectedProd.code)} | موجودی: ${toPersianDigits(getProductEffectiveStock(selectedProd))})`
                                : item.productName.trim()
                                ? `${item.productName} (انتخاب از انبار)`
                                : '-- جستجو و انتخاب کالا --'}
                            </span>
                            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenProductEditModal(index)}
                            className="h-9 px-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-800 dark:text-indigo-200 flex items-center gap-1 text-[11px] font-bold shrink-0"
                            title="ویرایش مشخصات کالا"
                            aria-label="ویرایش مشخصات کالا"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>ویرایش</span>
                          </button>
                        </div>

                        {selectedProd && hasActiveVariants(selectedProd) && (
                          <select
                            value={item.variantId || ''}
                            onChange={(e) => handleVariantSelect(index, e.target.value)}
                            className="mt-1.5 w-full h-8 px-2.5 rounded-xl border border-purple-200 dark:border-purple-800/70 bg-purple-50/70 dark:bg-purple-950/45 text-purple-900 dark:text-purple-200 font-bold text-[11px]"
                          >
                            <option value="">-- انتخاب تنوع کالا --</option>
                            {selectedProd.variants!.map((v) => (
                              <option key={v.id} value={v.id}>
                                تنوع: {v.name} (موجودی: {toPersianDigits(v.stock)})
                              </option>
                            ))}
                          </select>
                        )}

                        {(selectedProd || item.productName.trim()) && (() => {
                          const origCat = (selectedProd?.category || 'عمومی').trim();
                          const curCat = (item.category ?? origCat).trim();
                          const isMetaDirty = Boolean(
                            selectedProd &&
                              (item.productName.trim() !== selectedProd.name.trim() ||
                                curCat !== origCat)
                          );
                          const isNewTempProd = Boolean(
                            selectedProd && createdNewProducts.some((p) => p.id === selectedProd.id)
                          );
                          const syncEnabled = !skipInventorySyncIds[item.id];
                          return (
                            <div className="mt-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 space-y-2">
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
                                  ویرایش نام کالا:
                                </label>
                                <input
                                  type="text"
                                  value={item.productName}
                                  onChange={(e) => handleRowProductNameChange(index, e.target.value)}
                                  placeholder="نام کالا..."
                                  className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 mb-1">
                                  <Tag className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                  <span>تغییر دسته‌بندی کالا:</span>
                                </label>
                                {customCategoryRowKey === `prd-m-${item.id}` ? (
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="text"
                                      autoFocus
                                      value={customCategoryInput}
                                      onChange={(e) => setCustomCategoryInput(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleConfirmCustomCategory(index);
                                        }
                                      }}
                                      placeholder="نام دسته جدید..."
                                      className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-emerald-500 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100 focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleConfirmCustomCategory(index)}
                                      className="h-8 px-2.5 rounded-lg bg-emerald-600 text-white shrink-0"
                                      title="ثبت دسته"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCustomCategoryRowKey(null);
                                        setCustomCategoryInput('');
                                      }}
                                      className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-500 shrink-0"
                                      title="انصراف"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <select
                                    value={item.category || origCat}
                                    onChange={(e) => {
                                      if (e.target.value === '__custom__') {
                                        setCustomCategoryRowKey(`prd-m-${item.id}`);
                                        setCustomCategoryInput('');
                                      } else {
                                        handleRowCategoryChange(index, e.target.value);
                                      }
                                    }}
                                    className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                                  >
                                    {Array.from(new Set([...availableProductCategories, item.category || origCat])).map((cat) => (
                                      <option key={cat} value={cat}>{cat}</option>
                                    ))}
                                    <option value="__custom__" className="font-black text-emerald-700 dark:text-emerald-300">
                                      + تعریف دسته جدید...
                                    </option>
                                  </select>
                                )}
                              </div>
                              {selectedProd && isMetaDirty && !isNewTempProd && (
                                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-[10.5px]">
                                  <label className="inline-flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-bold cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={syncEnabled}
                                      onChange={(e) => handleToggleRowInventorySync(item.id, e.target.checked)}
                                      className="w-3.5 h-3.5 rounded accent-emerald-600"
                                    />
                                    <span>بروزرسانی در انبار</span>
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => handleRevertRowProductMeta(index, selectedProd)}
                                    className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-600 dark:text-slate-400 font-bold"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>بازگردانی</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {isRowOpen && (
                          <div className="absolute top-full right-0 left-0 mt-1 bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700/80 z-50 p-2">
                            <input
                              type="text"
                              autoFocus
                              value={rowSearchQuery}
                              onChange={(e) => setRowSearchQuery(e.target.value)}
                              placeholder="جستجوی نام یا کد کالا..."
                              className="w-full h-9 px-2.5 mb-1.5 rounded-lg border border-emerald-400 bg-slate-50 dark:bg-slate-800/70 text-xs"
                            />
                            <div className="max-h-48 overflow-y-auto space-y-1">
                              {filteredRowProducts.length === 0 ? (
                                <div className="py-3 text-center text-slate-400 text-[11px]">
                                  کالایی یافت نشد
                                </div>
                              ) : (
                                filteredRowProducts.map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => handleProductSelect(index, p.id)}
                                    className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-right text-xs font-bold ${
                                      p.id === item.productId
                                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70'
                                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100'
                                    }`}
                                  >
                                    <span className="truncate">
                                      {p.name}{' '}
                                      <span className="text-[10px] font-mono text-slate-400 font-normal">
                                        (کد {toPersianDigits(p.code)})
                                      </span>
                                    </span>
                                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0 mr-1">
                                      موجودی: {toPersianDigits(getProductEffectiveStock(p))} {p.unit}
                                    </span>
                                  </button>
                                ))
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Quantity Stepper + Unit Price Row */}
                    <div className="grid grid-cols-12 gap-2 items-end text-xs">
                      <div className="col-span-5">
                        <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                          تعداد ({item.unit || (rowIsService ? 'سرویس' : 'عدد')}):
                        </span>
                        <div className="flex items-center h-9 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => handleItemChange(index, 'quantity', (item.quantity || 1) + 1)}
                            className="w-8 h-full flex items-center justify-center bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 font-black text-sm active:bg-slate-200 transition-colors"
                          >
                            +
                          </button>
                          <NumericInput
                            min={1}
                            value={item.quantity}
                            onChange={(num) => handleItemChange(index, 'quantity', num || 1)}
                            textAlign="center"
                            className="w-full h-full px-1 text-center font-mono font-black text-xs bg-white dark:bg-slate-900 border-x border-slate-200 dark:border-slate-700/80 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleItemChange(index, 'quantity', Math.max(1, (item.quantity || 1) - 1))}
                            className="w-8 h-full flex items-center justify-center bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-700 dark:text-slate-200 hover:text-rose-700 dark:hover:text-rose-300 font-black text-sm active:bg-slate-200 transition-colors"
                          >
                            -
                          </button>
                        </div>
                      </div>

                      <div className="col-span-7">
                        <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                          {rowIsService ? `مبلغ واحد / اجرت (${currencyLabel}):` : `قیمت خرید واحد (${currencyLabel}):`}
                        </span>
                        <NumericInput
                          min={0}
                          value={item.buyPrice}
                          onChange={(num) => {
                            handleItemChange(index, 'buyPrice', num);
                            setValidationError(null);
                          }}
                          textAlign="center"
                          className={`w-full h-9 px-2.5 text-center font-mono font-bold text-xs rounded-xl border bg-white dark:bg-slate-900 focus:outline-none ${
                            rowIsService
                              ? 'border-violet-300 dark:border-violet-700/80 text-violet-900 dark:text-violet-200 focus:border-violet-500'
                              : 'border-slate-300 dark:border-slate-600 text-slate-900 dark:text-slate-100 focus:border-emerald-500'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Row Total Footer Strip */}
                    <div
                      className={`flex items-center justify-between px-3 py-1.5 rounded-xl border text-xs ${
                        rowIsService
                          ? 'bg-violet-100/70 dark:bg-violet-950/60 border-violet-200 dark:border-violet-800/70 text-violet-900 dark:text-violet-200'
                          : 'bg-emerald-50/90 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                      }`}
                    >
                      <span className="text-[11px] font-bold">جمع کل این ردیف:</span>
                      <span className="font-mono font-black text-sm">
                        {toPersianDigits(formatPrice(item.total, ''))} <span className="text-[10px] font-normal">{currencyLabel}</span>
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Quick Add Row Buttons at the bottom of Mobile Cards List */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleAddItem}
                  className="py-2 px-3 rounded-xl border border-dashed border-emerald-400 bg-emerald-50/60 dark:bg-emerald-950/40 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-98 transition-all cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>افزودن ردیف کالا</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddServiceItem()}
                  className="py-2 px-3 rounded-xl border border-dashed border-violet-400 bg-violet-50/60 dark:bg-violet-950/40 hover:bg-violet-50 dark:hover:bg-violet-950/60 text-violet-800 dark:text-violet-300 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-98 transition-all cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                  <span>افزودن ردیف خدمات</span>
                </button>
              </div>
            </div>
          </div>

          {/* SECTION 3: PAYMENT & FINANCIAL TOTALS (COMPACT & UNIFIED) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            
            {/* Payment Configuration (7 cols) */}
            <div className="lg:col-span-7 bg-slate-50/90 dark:bg-slate-800/70 rounded-xl border border-slate-200/90 dark:border-slate-700/80 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>
                    {isCurrentlyPureService
                      ? 'وضعیت و روش پرداخت هزینه خدمات'
                      : 'وضعیت و روش تسویه فاکتور خرید'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNotesField(!showNotesField)}
                  className="text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 flex items-center gap-1 cursor-pointer"
                >
                  <FileText className="w-3 h-3" />
                  <span>{showNotesField ? 'بستن یادداشت' : `+ افزودن یادداشت${notes.trim() ? ' (دارای متن)' : ''}`}</span>
                </button>
              </div>

              {/* Status Segmented Pills */}
              <div className="grid grid-cols-3 gap-1 bg-slate-200/70 dark:bg-slate-700/70 p-1 rounded-xl text-[11px] sm:text-xs font-bold">
                <button
                  type="button"
                  onClick={() => handlePaymentStatusChange('paid')}
                  className={`py-1.5 px-1 rounded-lg transition-all cursor-pointer ${
                    paymentStatus === 'paid'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="sm:hidden">تسویه کامل</span>
                  <span className="hidden sm:inline">تسویه کامل (پرداخت‌شده)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePaymentStatusChange('partial')}
                  className={`py-1.5 px-1 rounded-lg transition-all cursor-pointer ${
                    paymentStatus === 'partial'
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  بیعانه / بخشی
                </button>
                <button
                  type="button"
                  onClick={() => handlePaymentStatusChange('unpaid')}
                  className={`py-1.5 px-1 rounded-lg transition-all cursor-pointer ${
                    paymentStatus === 'unpaid'
                      ? 'bg-rose-600 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="sm:hidden">نسیه / دفتری</span>
                  <span className="hidden sm:inline">نسیه / طلبکار از ما</span>
                </button>
              </div>

              {/* Method Selector (Shown when paid or partial) */}
              {paymentStatus !== 'unpaid' && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-300 font-bold shrink-0 text-[11px]">روش پرداخت:</span>
                  <div className="flex-1 grid grid-cols-4 gap-1 bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700/80 text-[11px] font-bold">
                    {[
                      { id: 'transfer', label: 'کارت/شبا' },
                      { id: 'pos', label: 'کارتخوان' },
                      { id: 'cash', label: 'نقدی' },
                      { id: 'cheque', label: 'چک بانکی' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPaymentMethod(m.id as PaymentMethod)}
                        className={`py-1 rounded-md transition-all cursor-pointer ${
                          paymentMethod === m.id
                            ? 'bg-slate-900 dark:bg-slate-800 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Conditional Partial Amount + Quick Presets + Remaining Balance */}
              {paymentStatus === 'partial' && (
                <div className="p-2.5 bg-amber-50 dark:bg-amber-950/50 rounded-xl border border-amber-200 dark:border-amber-800/70 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-amber-900 dark:text-amber-200">مبلغ پرداختی فعلی ({currencyLabel}):</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {finalTotal > 0 && (
                        <div className="flex items-center gap-1">
                          {[25, 50, 75].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => {
                                setPaidAmount(Math.round((finalTotal * pct) / 100));
                                setValidationError(null);
                              }}
                              className="px-1.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 font-bold text-[10px] cursor-pointer transition-colors"
                              title={`تنظیم پرداختی روی ${toPersianDigits(pct)}٪ مبلغ کل`}
                            >
                              {toPersianDigits(pct)}٪
                            </button>
                          ))}
                        </div>
                      )}
                      <NumericInput
                        min={0}
                        max={finalTotal}
                        value={paidAmount}
                        onChange={(num) => {
                          setPaidAmount(num);
                          setValidationError(null);
                        }}
                        textAlign="center"
                        className="w-40 p-1.5 font-mono font-black rounded-lg border border-amber-300 dark:border-amber-700/80 bg-white dark:bg-slate-900 text-xs text-amber-950 dark:text-amber-200"
                      />
                    </div>
                  </div>
                  {finalTotal > 0 && paidAmount > finalTotal && (
                    <div className="text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 rounded-lg px-2 py-1">
                      مبلغ پرداختی بیشتر از مبلغ نهایی فاکتور است؛ لطفاً اصلاح کنید.
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1.5 border-t border-amber-200/70 dark:border-amber-800/60 text-[11px]">
                    <span className="text-amber-800 dark:text-amber-300 font-medium">مانده بدهی به طرف حساب:</span>
                    <span className="font-mono font-black text-rose-700 dark:text-rose-300">
                      {toPersianDigits(formatPrice(Math.max(0, finalTotal - paidAmount), ''))} {currencyLabel}
                    </span>
                  </div>
                </div>
              )}

              {/* Due Date selector right inside payment box when Unpaid or Partial */}
              {(paymentStatus === 'unpaid' || paymentStatus === 'partial') && (
                <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 p-2 rounded-xl bg-rose-50/60 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/70 text-xs">
                  <div className="sm:col-span-6 flex items-center gap-1.5 font-bold text-rose-900 dark:text-rose-200">
                    <Calendar className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span>تاریخ سررسید تسویه بدهی (اختیاری):</span>
                  </div>
                  <div className="sm:col-span-6">
                    <JalaliDatePicker
                      value={dueDate}
                      onChange={setDueDate}
                      placeholder="انتخاب تاریخ سررسید پرداخت..."
                      buttonClassName="!h-8 !bg-white dark:!bg-slate-900"
                    />
                  </div>
                </div>
              )}

              {/* Payment Tracking / Reference Description (when paid or partial with transfer/pos/cash) */}
              {paymentStatus !== 'unpaid' && paymentMethod !== 'cheque' && (
                <div>
                  <input
                    type="text"
                    value={transferDescription}
                    onChange={(e) => setTransferDescription(e.target.value)}
                    placeholder="شماره پیگیری پرداخت، چهار رقم کارت، نام بانک یا توضیحات پرداخت هزینه..."
                    className="w-full h-8 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 text-xs placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {/* Conditional Cheque Details */}
              {paymentStatus !== 'unpaid' && paymentMethod === 'cheque' && (
                <div className="p-2 bg-amber-50 dark:bg-amber-950/50 rounded-lg border border-amber-200 dark:border-amber-800/70 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="شماره صیاد / چک"
                    value={chequeNumber}
                    onChange={(e) => setChequeNumber(e.target.value)}
                    className="h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-700/80 bg-white dark:bg-slate-900 font-mono text-xs text-slate-900 dark:text-slate-100 text-left focus:outline-none focus:border-amber-500"
                  />
                  <input
                    type="text"
                    placeholder="بانک / صاحب حساب چک"
                    value={chequeName}
                    onChange={(e) => setChequeName(e.target.value)}
                    className="h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-700/80 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                  <div className="relative flex items-center">
                    <button
                      type="button"
                      onClick={openChequeDateModal}
                      className="w-full h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-700/80 bg-white dark:bg-slate-900 hover:bg-amber-50/60 transition-colors flex items-center justify-between gap-1.5 text-xs cursor-pointer"
                      title="انتخاب تاریخ سررسید چک"
                    >
                      <span className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-bold truncate">
                        <Calendar className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        {chequeDueDate ? (
                          <span className="font-mono font-black text-slate-900 dark:text-slate-100" dir="ltr">
                            {toPersianDigits(chequeDueDate)}
                          </span>
                        ) : (
                          <span className="text-slate-400 font-medium text-[11px]">
                            سررسید چک
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/70 px-1.5 py-0.5 rounded shrink-0">
                        تقویم
                      </span>
                    </button>
                    {chequeDueDate && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setChequeDueDate('');
                        }}
                        className="mr-1 p-1 text-slate-400 hover:text-rose-600 rounded-md transition-colors cursor-pointer"
                        title="پاک کردن تاریخ چک"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Collapsible Notes */}
              {showNotesField && (
                <div>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      isCurrentlyPureService
                        ? 'یادداشت، شماره فاکتور مجری خدمات، شرح تکمیلی هزینه یا شرایط گارانتی تعمیر...'
                        : 'یادداشت، شماره بارنامه، شرح تکمیلی خدمات یا شرایط گارانتی...'
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}
            </div>

            {/* Calculations & Totals (5 cols) */}
            <div className="lg:col-span-5 bg-slate-50/90 dark:bg-slate-800/70 rounded-xl border border-slate-200/90 dark:border-slate-700/80 p-3 space-y-2 text-xs flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-slate-700 dark:text-slate-200">
                  <span>
                    {isCurrentlyPureService
                      ? `جمع خدمات (${toPersianDigits(items.length)} ردیف):`
                      : `جمع اقلام (${toPersianDigits(items.length)} ردیف):`}
                  </span>
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    {toPersianDigits(formatPrice(subtotal, ''))} {currencyLabel}
                  </span>
                </div>

                {/* Optional 10% VAT Toggle */}
                <div
                  className={`rounded-lg border px-2.5 py-2 transition-colors ${
                    taxEnabled
                      ? isCurrentlyPureService
                        ? 'bg-violet-50/70 dark:bg-violet-950/30 border-violet-300 dark:border-violet-700/80'
                        : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700/80'
                      : 'bg-white dark:bg-slate-900/70 border-slate-200 dark:border-slate-700/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 block">
                        ارزش افزوده ({toPersianDigits(taxEnabled ? effectiveTaxRate : taxRate)}٪)
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        {taxEnabled
                          ? `افزوده شد به مبلغ نهایی (+ ${toPersianDigits(formatPrice(taxAmount, ''))} ${currencyLabel})`
                          : 'اختیاری — برای افزودن به قیمت تمام‌شده فعال کنید'}
                      </span>
                    </div>
                    <label
                      className="relative inline-flex items-center cursor-pointer shrink-0"
                      title="افزودن یا حذف مالیات بر ارزش افزوده"
                    >
                      <input
                        type="checkbox"
                        id="toggle-purchase-vat"
                        checked={taxEnabled}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setTaxEnabled(checked);
                          if (checked && (Number(taxRate) || 0) <= 0) {
                            setTaxRate(DEFAULT_PURCHASE_TAX_RATE);
                          }
                        }}
                        className="sr-only peer"
                      />
                      <div
                        className={`w-9 h-5 bg-slate-300 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-4 peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all ${
                          isCurrentlyPureService ? 'peer-checked:bg-violet-600' : 'peer-checked:bg-emerald-600'
                        }`}
                      ></div>
                    </label>
                  </div>

                  {taxEnabled && (
                    <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <label htmlFor="purchase-vat-rate" className="text-slate-600 dark:text-slate-300 font-medium">
                          درصد:
                        </label>
                        <input
                          id="purchase-vat-rate"
                          type="number"
                          min={0}
                          max={100}
                          step={0.5}
                          value={effectiveTaxRate}
                          onChange={(e) => {
                            const parsed = parseFloat(e.target.value);
                            setTaxRate(Math.min(100, Math.max(0, Number.isNaN(parsed) ? 0 : parsed)));
                          }}
                          className={`w-14 bg-white dark:bg-slate-900 border rounded-md px-1.5 py-0.5 text-center font-mono font-bold text-xs text-slate-900 dark:text-slate-100 outline-none ${
                            isCurrentlyPureService
                              ? 'border-violet-300 dark:border-violet-700/80 focus:border-violet-500'
                              : 'border-emerald-300 dark:border-emerald-700/80 focus:border-emerald-500'
                          }`}
                        />
                        <span className="text-slate-500 dark:text-slate-400 font-bold">٪</span>
                        {effectiveTaxRate !== DEFAULT_PURCHASE_TAX_RATE && (
                          <button
                            type="button"
                            onClick={() => setTaxRate(DEFAULT_PURCHASE_TAX_RATE)}
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded border cursor-pointer ${
                              isCurrentlyPureService
                                ? 'text-violet-700 dark:text-violet-300 bg-violet-100/70 dark:bg-violet-950/50 border-violet-200 dark:border-violet-800/70'
                                : 'text-emerald-700 dark:text-emerald-300 bg-emerald-100/70 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70'
                            }`}
                          >
                            ۱۰٪
                          </button>
                        )}
                      </div>
                      <span
                        className={`font-mono font-black ${
                          isCurrentlyPureService
                            ? 'text-violet-700 dark:text-violet-300'
                            : 'text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        +{toPersianDigits(formatPrice(taxAmount, ''))} {currencyLabel}
                      </span>
                    </div>
                  )}
                </div>

                {!showExtraFinancials && (overallDiscount > 0 || shippingCost > 0) && (
                  <div className="space-y-1 text-[11px] pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                    {overallDiscount > 0 && (
                      <div className="flex items-center justify-between text-rose-600 dark:text-rose-400">
                        <span>تخفیف کلی:</span>
                        <span className="font-mono font-bold">-{toPersianDigits(formatPrice(overallDiscount, ''))} {currencyLabel}</span>
                      </div>
                    )}
                    {shippingCost > 0 && (
                      <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                        <span>{isCurrentlyPureService ? 'هزینه ایاب و ذهاب / جانبی:' : 'کرایه حمل:'}</span>
                        <span className="font-mono font-bold">+{toPersianDigits(formatPrice(shippingCost, ''))} {currencyLabel}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-1 border-t border-slate-200/80 dark:border-slate-700/80">
                  <button
                    type="button"
                    onClick={() => setShowExtraFinancials(!showExtraFinancials)}
                    className={`text-[11px] font-bold flex items-center gap-0.5 cursor-pointer ${
                      isCurrentlyPureService
                        ? 'text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-violet-200'
                        : 'text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200'
                    }`}
                  >
                    <span>
                      {showExtraFinancials
                        ? 'بستن تخفیف و هزینه جانبی'
                        : isCurrentlyPureService
                        ? `+ افزودن تخفیف یا هزینه ایاب و ذهاب${overallDiscount > 0 || shippingCost > 0 ? ' (دارای مقدار)' : ''}`
                        : `+ افزودن تخفیف یا کرایه حمل${overallDiscount > 0 || shippingCost > 0 ? ' (دارای مقدار)' : ''}`}
                    </span>
                    {showExtraFinancials ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>

                  {showExtraFinancials && (
                    <div className="space-y-1.5 pt-2 animate-in fade-in">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-300 text-[11px]">تخفیف کلی ({currencyLabel}):</span>
                        <NumericInput
                          min={0}
                          value={overallDiscount}
                          onChange={(num) => setOverallDiscount(num)}
                          textAlign="center"
                          className="w-28 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono font-bold text-rose-600 dark:text-rose-400 text-xs"
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-300 text-[11px]">
                          {isCurrentlyPureService ? `ایاب و ذهاب / حمل (${currencyLabel}):` : `کرایه حمل (${currencyLabel}):`}
                        </span>
                        <NumericInput
                          min={0}
                          value={shippingCost}
                          onChange={(num) => setShippingCost(num)}
                          textAlign="center"
                          className="w-28 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono font-medium text-slate-800 dark:text-slate-100 text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                {/* Payment vs Remaining Balance Summary Strip */}
                {finalTotal > 0 && (
                  <div
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between ${
                      paymentStatus === 'paid'
                        ? 'bg-emerald-50/80 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                        : paymentStatus === 'partial'
                        ? 'bg-amber-50/80 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                        : 'bg-rose-50/80 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                    }`}
                  >
                    <span className="font-bold">
                      {paymentStatus === 'paid'
                        ? 'وضعیت: تسویه کامل'
                        : paymentStatus === 'partial'
                        ? `پرداختی: ${toPersianDigits(formatPrice(paidAmount, ''))} ${currencyLabel}`
                        : 'وضعیت: نسیه (بدهکار به طرف حساب)'}
                    </span>
                    <span className="font-mono font-black">
                      {paymentStatus === 'paid'
                        ? `مانده: ۰ ${currencyLabel}`
                        : `مانده بدهی: ${toPersianDigits(
                            formatPrice(paymentStatus === 'unpaid' ? finalTotal : Math.max(0, finalTotal - paidAmount), '')
                          )} ${currencyLabel}`}
                    </span>
                  </div>
                )}

                {/* Final Total Box */}
                <div
                  className={`text-white rounded-xl px-3 py-2.5 flex items-center justify-between shadow-2xs ${
                    isCurrentlyPureService ? 'bg-violet-600' : 'bg-emerald-600'
                  }`}
                >
                  <span className="font-bold text-xs">
                    {isCurrentlyPureService ? 'مبلغ نهایی هزینه خدمات:' : 'مبلغ نهایی فاکتور:'}
                  </span>
                  <span className="font-black font-mono text-sm sm:text-base">
                    {toPersianDigits(formatPrice(finalTotal, ''))} {currencyLabel}
                  </span>
                </div>
              </div>
            </div>
          </div>

          </div>

          {/* Sticky Modal Action Footer Bar */}
          <div className="shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700/80 px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 shadow-[0_-4px_12px_rgba(0,0,0,0.04)]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 sm:px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 sm:border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold text-xs transition-colors cursor-pointer"
              >
                انصراف
              </button>
              {settings?.telegramBotEnabled && (
                <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/70 text-sky-800 dark:text-sky-300 text-[10px] font-bold">
                  <Send className="w-3 h-3 text-[#229ED9]" />
                  <span>ارسال خودکار به تلگرام فعال</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 flex-1 sm:flex-initial justify-end">
              {finalTotal > 0 && (
                <div className="hidden sm:flex flex-col items-end leading-tight pl-1">
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                    {toPersianDigits(items.length)} ردیف • جمع نهایی{taxEnabled ? ` (با ${toPersianDigits(effectiveTaxRate)}٪ افزوده)` : ''}
                  </span>
                  <span
                    className={`font-mono font-black text-sm ${
                      isCurrentlyPureService
                        ? 'text-violet-700 dark:text-violet-300'
                        : 'text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {toPersianDigits(formatPrice(finalTotal, ''))} {currencyLabel}
                  </span>
                </div>
              )}
              <button
                type="submit"
                id="submit-purchase-invoice-btn"
                className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2.5 sm:py-2 rounded-xl active:scale-98 text-white font-black text-xs sm:text-sm shadow-sm transition-all cursor-pointer ${
                  isCurrentlyPureService
                    ? 'bg-violet-600 hover:bg-violet-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                <Check className="w-4 h-4 stroke-[2.5] shrink-0" />
                <span className="truncate">
                  {isEditing
                    ? isCurrentlyPureService
                      ? 'ذخیره تغییرات فاکتور خدمات'
                      : 'ذخیره تغییرات فاکتور خرید'
                    : isConvertingFromReceipt
                    ? 'ثبت فاکتور خرید و اتصال به حواله'
                    : isCurrentlyPureService
                    ? 'ثبت نهایی خرید خدمات و هزینه'
                    : serviceItemsCount > 0
                    ? 'ثبت فاکتور (کالا و خدمات)'
                    : 'ثبت فاکتور خرید و صدور حواله'}
                </span>
                {finalTotal > 0 && (
                  <span className="sm:hidden font-mono text-[11px] bg-black/20 px-2 py-0.5 rounded-lg mr-1 shrink-0">
                    {toPersianDigits(formatPrice(finalTotal, ''))} {currencyLabel}
                  </span>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Quick Product Creation Modal */}
        {isQuickProductModalOpen && (
          <div
            className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsQuickProductModalOpen(false);
              }
            }}
          >
            <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl shadow-xl p-4 border border-slate-200 dark:border-slate-700/80 animate-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-200 dark:border-slate-700/80 mb-3">
                <h3 className="font-black text-sm text-slate-900 dark:text-slate-100">
                  تعریف سریع کالای جدید
                </h3>
                <button
                  type="button"
                  onClick={() => setIsQuickProductModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateQuickProduct} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    نام کالا <span className="text-rose-600 dark:text-rose-400">*</span>:
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={newProductName}
                    onChange={(e) => setNewProductName(e.target.value)}
                    placeholder="مثلاً: فیلتر روغن بهران"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">دسته‌بندی:</label>
                    <input
                      type="text"
                      value={newProductCategory}
                      onChange={(e) => setNewProductCategory(e.target.value)}
                      placeholder="عمومی"
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">واحد سنجش:</label>
                    <input
                      type="text"
                      value={newProductUnit}
                      onChange={(e) => setNewProductUnit(e.target.value)}
                      placeholder="عدد / کارتن"
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">قیمت خرید ({currencyLabel}):</label>
                    <NumericInput
                      min={0}
                      value={newProductBuyPrice}
                      onChange={(num) => setNewProductBuyPrice(num)}
                      className="w-full px-3 py-1.5 font-mono rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">قیمت فروش ({currencyLabel}):</label>
                    <NumericInput
                      min={0}
                      value={newProductSellPrice}
                      onChange={(num) => setNewProductSellPrice(num)}
                      className="w-full px-3 py-1.5 font-mono rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
                  <button
                    type="button"
                    onClick={() => setIsQuickProductModalOpen(false)}
                    className="px-3 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                  >
                    ثبت کالا و افزودن
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        {/* Simple & Uncluttered Cheque Due Date Modal */}
        {isChequeDateModalOpen && (
          <div
            className="fixed inset-0 z-70 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => setIsChequeDateModalOpen(false)}
          >
            <div
              className="bg-white dark:bg-slate-900 w-full max-w-xs rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-4 py-3 bg-amber-50/80 dark:bg-amber-950/50 border-b border-amber-200/70 dark:border-amber-800/60">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <h3 className="font-black text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                    انتخاب تاریخ سررسید چک
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsChequeDateModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-amber-100/60 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 space-y-3">
                {/* Quick Presets for Cheque */}
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { label: 'امروز', days: 0 },
                    { label: '۱۵ روزه', days: 15 },
                    { label: '۱ ماهه', days: 30 },
                    { label: '۴۵ روزه', days: 45 },
                    { label: '۲ ماهه', days: 60 },
                    { label: '۳ ماهه', days: 90 },
                  ].map((preset) => {
                    const targetDate = preset.days === 0 ? getCurrentJalaliDate() : addDaysToJalali(preset.days);
                    const isSelected = toEnglishDigits(chequeDueDate) === toEnglishDigits(targetDate);
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setChequeDueDate(targetDate);
                          setIsChequeDateModalOpen(false);
                        }}
                        className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer border ${
                          isSelected
                            ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-800/70 hover:bg-amber-50 dark:hover:bg-amber-950/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:border-amber-300 dark:hover:border-amber-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                {/* Month & Year Navigation */}
                <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/70 rounded-xl px-2 py-1.5 border border-slate-200/80 dark:border-slate-700/80">
                  <button
                    type="button"
                    onClick={() => {
                      if (chequeCalMonth === 1) {
                        setChequeCalMonth(12);
                        setChequeCalYear((y) => y - 1);
                      } else {
                        setChequeCalMonth((m) => m - 1);
                      }
                    }}
                    className="p-1 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 hover:shadow-2xs rounded-lg transition-all cursor-pointer"
                    title="ماه قبل"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <div className="flex items-center gap-1.5 text-xs font-black text-slate-800 dark:text-slate-100">
                    <span>{JALALI_MONTH_NAMES[chequeCalMonth - 1]}</span>
                    <span className="font-mono text-amber-700 dark:text-amber-300">{toPersianDigits(chequeCalYear)}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (chequeCalMonth === 12) {
                        setChequeCalMonth(1);
                        setChequeCalYear((y) => y + 1);
                      } else {
                        setChequeCalMonth((m) => m + 1);
                      }
                    }}
                    className="p-1 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 hover:shadow-2xs rounded-lg transition-all cursor-pointer"
                    title="ماه بعد"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>

                {/* Days Grid */}
                <div>
                  <div className="grid grid-cols-7 gap-1 text-center mb-1">
                    {['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((w) => (
                      <div key={w} className="text-[10px] font-bold text-slate-400 py-0.5">
                        {w}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {Array.from({ length: getJalaliMonthStartWeekday(chequeCalYear, chequeCalMonth) }).map((_, idx) => (
                      <div key={`empty-${idx}`} className="h-8" />
                    ))}
                    {Array.from({ length: getJalaliMonthDays(chequeCalYear, chequeCalMonth) }).map((_, idx) => {
                      const d = idx + 1;
                      const formatted = `${chequeCalYear}/${String(chequeCalMonth).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
                      const isSelected = toEnglishDigits(chequeDueDate) === formatted;
                      const isToday = toEnglishDigits(getCurrentJalaliDate()) === formatted;

                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            setChequeDueDate(formatted);
                            setIsChequeDateModalOpen(false);
                          }}
                          className={`h-8 rounded-lg font-mono text-xs font-bold flex items-center justify-center transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-amber-500 text-white font-black shadow-xs scale-105'
                              : isToday
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80 font-black'
                              : 'hover:bg-amber-50 dark:hover:bg-amber-950/60 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {toPersianDigits(d)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Full Product Specifications Edit Modal triggered from row edit button */}
        {editingProductModalState && (
          <ProductModal
            product={editingProductModalState.product}
            categories={availableProductCategories}
            currency={currencyLabel}
            isAdmin={canViewBuyPrices}
            zIndexClassName="z-70"
            showCategoryManagerButton={false}
            showVariantManagerButton={false}
            onSave={handleSaveProductEditModal}
            onClose={() => setEditingProductModalState(null)}
            onRegenerateCode={() => {
              setEditingProductModalState((prev) => {
                if (!prev) return null;
                const nextCode = generateNextProductCode(
                  allAvailableProducts,
                  prev.product.category || 'عمومی',
                  availableProductCategories
                );
                return {
                  ...prev,
                  product: { ...prev.product, code: nextCode },
                };
              });
            }}
            onOpenCategoryManager={() => {}}
            onOpenVariantManager={() => {}}
            onUpdateProduct={(updated) => {
              setEditingProductModalState((prev) => (prev ? { ...prev, product: updated } : null));
            }}
            onToggleHasVariants={(enabled) => {
              setEditingProductModalState((prev) =>
                prev ? { ...prev, product: { ...prev.product, hasVariants: enabled } } : null
              );
            }}
          />
        )}
      </div>
    </div>
  );
};
