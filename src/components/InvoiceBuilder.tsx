import React, { useState, useMemo, useEffect } from 'react';
import { Product, ProductVariant, Customer, Invoice, InvoiceItem, StoreSettings, PaymentMethod, PaymentStatus, DEFAULT_PRINT_LAYOUT, AppUser } from '../types';
import { getCurrentJalaliDate, formatPrice, toPersianDigits, toEnglishDigits, formatNumber, formatThousands } from '../utils/jalali';
import { confirmAction } from '../utils/confirmDialog';
import { canUserViewBuyPrices } from '../utils/storage';
import { isReadOnlyUser } from '../utils/permissions';
import { isServiceItem } from '../utils/serviceHelper';
import {
  getProductEffectiveStock,
  getAvailableStockForItem,
  getProductEffectiveBuyPrice,
} from '../utils/productVariants';
import { NumericInput } from './NumericInput';
import { 
  Plus, 
  Minus, 
  Trash2, 
  Search, 
  X, 
  Check, 
  ChevronLeft, 
  ChevronDown, 
  ChevronUp,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Package, 
  Boxes, 
  Shapes, 
  ScanLine, 
  Camera, 
  User, 
  Users,
  UserPlus, 
  Contact, 
  FileText, 
  SlidersHorizontal, 
  ArrowUpDown, 
  CheckCircle2, 
  AlertTriangle, 
  CreditCard, 
  Banknote, 
  Landmark, 
  Calendar, 
  Hash, 
  Sparkles, 
  Pencil, 
  Printer,
  Percent,
  Tag,
  Layers,
  GraduationCap,
  RotateCcw,
  ShoppingBag,
  ArrowRight,
  Eye,
  Info,
  RefreshCw,
  Building2,
  ExternalLink,
  Menu,
  UserCheck,
  Settings
} from 'lucide-react';
import { StorageService, ROLE_LABELS, normalizeCategoryName, categoryKey } from '../utils/storage';
import { getCreatorFieldsFromUser, resolveInvoiceCreatorInfo } from '../utils/invoiceCreator';
import { broadcastLivePreview } from '../utils/livePreviewSync';
import { InvoiceDateModal } from './InvoiceDateModal';
import {
  generateNextProductCode,
  generateProductBarcode,
  generateNextServiceCode,
  generateServiceBarcode,
  getCategoryCodeMap,
  getCategoryCode,
  normalizeCategoryCodeKey,
  recomputeProductCodesByCategory,
  normalizeDigitsToEnglish,
} from '../utils/codeGenerator';

interface InvoiceBuilderProps {
  products: Product[];
  customers: Customer[];
  settings: StoreSettings;
  initialIsProforma?: boolean;
  editingInvoice?: Invoice | null;
  initialCustomer?: Customer | null;
  currentUser?: AppUser;
  onSaveInvoice: (invoice: Invoice, shouldPrint: boolean) => void;
  onUpdateInvoice?: (originalInvoice: Invoice, updatedInvoice: Invoice, shouldPrint: boolean) => void;
  onAddNewCustomer: (customer: Omit<Customer, 'id' | 'createdAt'>) => Customer;
  onSaveProduct?: (product: Product) => void;
  onBulkUpdateProducts?: (products: Product[], summaryMessage?: string) => void;
  onCancel?: () => void;
  onToggleSidebar?: () => void;
}

export const InvoiceBuilder: React.FC<InvoiceBuilderProps> = ({
  products,
  customers,
  settings,
  initialIsProforma = false,
  editingInvoice,
  initialCustomer,
  currentUser,
  onSaveInvoice,
  onUpdateInvoice,
  onAddNewCustomer,
  onSaveProduct,
  onBulkUpdateProducts,
  onCancel,
  onToggleSidebar,
}) => {
  const isEditing = !!editingInvoice;
  const canEditCatalogProducts =
    !currentUser ||
    (!isReadOnlyUser(currentUser) &&
      (currentUser.role === 'admin' ||
        Boolean(currentUser.permissions?.canAccessAdmin || currentUser.permissions?.canManageInventory)));

  // Document mode (Regular invoice vs Proforma)
  const [isProforma, setIsProforma] = useState<boolean>(() => {
    if (editingInvoice) return !!editingInvoice.isProforma;
    if (settings.enableProforma === false) return false;
    return initialIsProforma;
  });

  useEffect(() => {
    if (!editingInvoice && settings.enableProforma === false && isProforma) {
      setIsProforma(false);
    }
  }, [editingInvoice, settings.enableProforma, isProforma]);

  // Invoice Number & Date & Type (شماره‌گذاری ترتیبی و منظم بر اساس سوابق فاکتورها)
  const initialInvoiceNum = useMemo(() => {
    return StorageService.getNextInvoiceNumber(settings.enableProforma === false ? false : initialIsProforma);
  }, [initialIsProforma, settings.enableProforma]);

  const [invoiceNumber, setInvoiceNumber] = useState<string>(() => {
    if (editingInvoice) return editingInvoice.invoiceNumber;
    return initialInvoiceNum;
  });

  const handleToggleProforma = (proformaVal: boolean) => {
    if (settings.enableProforma === false && proformaVal) return;
    setIsProforma(proformaVal);
    if (!isEditing) {
      if (!invoiceNumber || invoiceNumber.startsWith('PF-') || invoiceNumber.startsWith('INV-')) {
        setInvoiceNumber(StorageService.getNextInvoiceNumber(proformaVal));
      }
    }
  };

  // Persistent Draft Key
  const DRAFT_KEY = 'sepehr_invoice_builder_draft';

  // Read draft helper safely
  const getSavedDraft = () => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return null;
  };
  const savedDraft = !editingInvoice && !initialCustomer ? getSavedDraft() : null;

  const [invoiceType, setInvoiceType] = useState<'standard' | 'official' | 'thermal' | 'simple'>(() => {
    if (editingInvoice) return editingInvoice.type || 'standard';
    if (savedDraft?.invoiceType) return savedDraft.invoiceType;
    return settings.defaultTemplate || 'standard';
  });

  const [invoiceDate, setInvoiceDate] = useState<string>(() => {
    if (editingInvoice) return editingInvoice.date;
    if (savedDraft?.invoiceDate) return savedDraft.invoiceDate;
    return getCurrentJalaliDate();
  });

  // Customer State
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(() => {
    if (editingInvoice && editingInvoice.customerId && editingInvoice.customerId !== 'guest') {
      return editingInvoice.customerId;
    }
    if (initialCustomer) return initialCustomer.id;
    if (savedDraft?.selectedCustomerId) return savedDraft.selectedCustomerId;
    return '';
  });
  const [customerName, setCustomerName] = useState<string>(() => {
    if (editingInvoice) return editingInvoice.customerName || 'متفرقه';
    if (initialCustomer) return initialCustomer.name || 'متفرقه';
    if (savedDraft?.customerName) return savedDraft.customerName;
    return 'متفرقه';
  });
  const [customerPhone, setCustomerPhone] = useState<string>(() => {
    if (editingInvoice) return editingInvoice.customerPhone || '';
    if (initialCustomer) return initialCustomer.phone || '';
    if (savedDraft?.customerPhone) return savedDraft.customerPhone;
    return '';
  });
  const [customerAddress, setCustomerAddress] = useState<string>(() => {
    if (editingInvoice) return editingInvoice.customerAddress || '';
    if (initialCustomer) return initialCustomer.address || '';
    if (savedDraft?.customerAddress) return savedDraft.customerAddress;
    return '';
  });
  const [customerNationalId, setCustomerNationalId] = useState<string>(() => {
    if (editingInvoice) return editingInvoice.customerNationalId || '';
    if (initialCustomer) return initialCustomer.nationalId || '';
    if (savedDraft?.customerNationalId) return savedDraft.customerNationalId;
    return '';
  });

  // Items State
  const [items, setItems] = useState<InvoiceItem[]>(() => {
    if (editingInvoice && editingInvoice.items && editingInvoice.items.length > 0) {
      return editingInvoice.items.map((it, idx) => ({
        ...it,
        id: it.id || `row-${idx + 1}`,
      }));
    }
    if (savedDraft?.items && Array.isArray(savedDraft.items) && savedDraft.items.length > 0) {
      return savedDraft.items;
    }
    return [];
  });

  // Sort order state
  const [sortOrder, setSortOrder] = useState<'default' | 'price-asc' | 'price-desc' | 'name'>('default');

  // Search filter query inside invoice
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [filterQuery, setFilterQuery] = useState<string>('');

  // Official tax rate from settings
  const officialTaxPercent = Math.min(100, Math.max(0, Number(settings.officialTaxPercent ?? settings.taxPercent ?? 10) || 0));
  const autoApplyOfficialTax = settings.autoApplyOfficialTax !== false;

  // Tax & Discount & Payments
  const [taxEnabled, setTaxEnabled] = useState<boolean>(() => {
    if (editingInvoice) return editingInvoice.taxRate > 0;
    if (savedDraft?.taxEnabled !== undefined) return savedDraft.taxEnabled;
    const initialTpl = settings.defaultTemplate || 'standard';
    if (initialTpl === 'official' && autoApplyOfficialTax) return true;
    return Boolean(settings.taxEnabled);
  });
  const [taxRate, setTaxRate] = useState<number>(() => {
    if (editingInvoice && editingInvoice.taxRate > 0) return editingInvoice.taxRate;
    if (savedDraft?.taxRate !== undefined) return savedDraft.taxRate;
    const initialTpl = editingInvoice ? (editingInvoice.type || 'standard') : (settings.defaultTemplate || 'standard');
    if (initialTpl === 'official' && autoApplyOfficialTax) return officialTaxPercent;
    return Math.min(100, Math.max(0, Number(settings.taxPercent ?? 10) || 0));
  });
  const [wasAutoTaxApplied, setWasAutoTaxApplied] = useState<boolean>(() => {
    if (editingInvoice) return false;
    const initialTpl = savedDraft?.invoiceType || settings.defaultTemplate || 'standard';
    return initialTpl === 'official' && autoApplyOfficialTax && !settings.taxEnabled;
  });
  const [taxToast, setTaxToast] = useState<string>('');

  const handleSelectInvoiceType = (type: 'standard' | 'official' | 'thermal' | 'simple') => {
    setInvoiceType(type);
    if (type === 'official' && autoApplyOfficialTax) {
      setTaxEnabled(true);
      const rate = officialTaxPercent;
      setTaxRate(rate);
      setWasAutoTaxApplied(true);
      setTaxToast(`تم فاکتور رسمی دارایی انتخاب شد؛ مالیات بر ارزش افزوده (${toPersianDigits(rate)}٪) به فاکتور افزوده گردید.`);
      setTimeout(() => setTaxToast(''), 4500);
    } else if (type !== 'official' && wasAutoTaxApplied) {
      setTaxEnabled(Boolean(settings.taxEnabled));
      setTaxRate(Math.min(100, Math.max(0, Number(settings.taxPercent ?? 10) || 0)));
      setWasAutoTaxApplied(false);
    }
  };

  const [extraDiscount, setExtraDiscount] = useState<number>(() => {
    if (editingInvoice) {
      const itemsDisc = editingInvoice.items?.reduce((s, it) => s + (it.discount || 0), 0) || 0;
      return Math.max(0, (editingInvoice.totalDiscount || 0) - itemsDisc);
    }
    if (savedDraft?.extraDiscount !== undefined) return savedDraft.extraDiscount;
    return 0;
  });
  const enabledPaymentMethods = useMemo<PaymentMethod[]>(() => {
    const list: PaymentMethod[] = [];
    if (settings.enableCashPayment !== false) list.push('cash');
    if (settings.enablePosPayment !== false) list.push('pos');
    if (settings.enableChequePayment !== false) list.push('cheque');
    if (settings.enableTransferPayment !== false) list.push('transfer');
    if (settings.enableCreditPayment !== false) list.push('credit');
    return list.length > 0 ? list : ['cash'];
  }, [
    settings.enableCashPayment,
    settings.enablePosPayment,
    settings.enableChequePayment,
    settings.enableTransferPayment,
    settings.enableCreditPayment,
  ]);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() => {
    if (editingInvoice) return editingInvoice.paymentMethod || 'cash';
    if (savedDraft?.paymentMethod) return savedDraft.paymentMethod;
    if (settings.enableCashPayment !== false) return 'cash';
    if (settings.enablePosPayment !== false) return 'pos';
    if (settings.enableChequePayment !== false) return 'cheque';
    if (settings.enableTransferPayment !== false) return 'transfer';
    if (settings.enableCreditPayment !== false) return 'credit';
    return 'cash';
  });

  useEffect(() => {
    if (!editingInvoice && !enabledPaymentMethods.includes(paymentMethod)) {
      setPaymentMethod(enabledPaymentMethods[0]);
    }
  }, [editingInvoice, enabledPaymentMethods, paymentMethod]);

  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'unpaid' | 'partial'>(() => {
    if (editingInvoice) return editingInvoice.paymentStatus || 'paid';
    if (savedDraft?.paymentStatus) return savedDraft.paymentStatus;
    return 'paid';
  });
  const [paidAmount, setPaidAmount] = useState<number>(() => {
    if (editingInvoice) return editingInvoice.paidAmount ?? (editingInvoice.paymentStatus === 'paid' ? editingInvoice.finalTotal : 0);
    if (savedDraft?.paidAmount !== undefined) return savedDraft.paidAmount;
    return 0;
  });
  const [dueDate, setDueDate] = useState<string>(() => {
    if (editingInvoice) return editingInvoice.dueDate || '';
    if (savedDraft?.dueDate) return savedDraft.dueDate;
    return '';
  });
  const [notes, setNotes] = useState<string>(() => {
    if (editingInvoice) return editingInvoice.notes || '';
    if (savedDraft?.notes) return savedDraft.notes;
    return '';
  });
  const [errorMessage, setErrorMessage] = useState<string>('');

  // Cheque Fields
  const [chequeNumber, setChequeNumber] = useState<string>(() => editingInvoice?.chequeNumber || savedDraft?.chequeNumber || '');
  const [chequeDueDate, setChequeDueDate] = useState<string>(() => editingInvoice?.chequeDueDate || savedDraft?.chequeDueDate || '');
  const [chequeName, setChequeName] = useState<string>(() => editingInvoice?.chequeName || savedDraft?.chequeName || '');

  // Transfer Fields
  const [transferDescription, setTransferDescription] = useState<string>(() => editingInvoice?.transferDescription || savedDraft?.transferDescription || '');

  // Modals state
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState<boolean>(false);
  const [isNewCustomerFormOpen, setIsNewCustomerFormOpen] = useState<boolean>(false);
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>('');

  const sortedFilteredCustomers = useMemo(() => {
    const normalizeText = (s?: string) =>
      (s || '').trim().replace(/ي/g, 'ی').replace(/ك/g, 'ک');
    const rawQ = customerSearchQuery.trim();
    const normQ = normalizeText(rawQ).toLowerCase();
    const digitQ = toEnglishDigits(rawQ).replace(/\s+/g, '');

    return customers
      .filter((c) => {
        if (!rawQ) return true;
        const normName = normalizeText(c.name).toLowerCase();
        const normPhone = c.phone ? toEnglishDigits(c.phone).replace(/\s+/g, '') : '';
        return normName.includes(normQ) || (digitQ ? normPhone.includes(digitQ) : false);
      })
      .slice()
      .sort((a, b) => {
        const nameA = normalizeText(a.name);
        const nameB = normalizeText(b.name);
        const cmp = nameA.localeCompare(nameB, 'fa', { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        return (a.phone || '').localeCompare(b.phone || '', 'fa');
      });
  }, [customers, customerSearchQuery]);

  const [isProductCatalogOpen, setIsProductCatalogOpen] = useState<boolean>(false);
  const [productCatalogSearch, setProductCatalogSearch] = useState<string>('');
  const [catalogCategory, setCatalogCategory] = useState<string>('all');
  const [catalogOnlyInStock, setCatalogOnlyInStock] = useState<boolean>(false);
  const [variantPickerProduct, setVariantPickerProduct] = useState<Product | null>(null);
  const [viewingCatalogProduct, setViewingCatalogProduct] = useState<Product | null>(null);
  const [editingCatalogProduct, setEditingCatalogProduct] = useState<Product | null>(null);
  const [isCreatingCatalogProduct, setIsCreatingCatalogProduct] = useState<boolean>(false);
  const [isCatalogCodeManual, setIsCatalogCodeManual] = useState<boolean>(false);
  const [addCreatedProductToInvoice, setAddCreatedProductToInvoice] = useState<boolean>(true);
  const [catalogCategoriesVersion, setCatalogCategoriesVersion] = useState<number>(0);
  const [editProductForm, setEditProductForm] = useState<{
    name: string;
    code: string;
    barcode: string;
    category: string;
    unit: string;
    stock: number;
    minStockAlert: number;
    buyPrice: number;
    sellPrice: number;
    wholesalePrice: number;
    description: string;
  }>({
    name: '',
    code: '',
    barcode: '',
    category: '',
    unit: 'عدد',
    stock: 0,
    minStockAlert: 5,
    buyPrice: 0,
    sellPrice: 0,
    wholesalePrice: 0,
    description: '',
  });

  const [isServiceModalOpen, setIsServiceModalOpen] = useState<boolean>(false);
  const [serviceName, setServiceName] = useState<string>('');
  const [servicePrice, setServicePrice] = useState<number>(0);
  const [serviceQuantity, setServiceQuantity] = useState<number>(1);
  const [serviceUnit, setServiceUnit] = useState<string>('موردی');
  const [serviceDescription, setServiceDescription] = useState<string>('');

  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState<boolean>(false);
  const [isCheckoutModalOpen, setIsCheckoutModalOpen] = useState<boolean>(false);
  const [isDateModalOpen, setIsDateModalOpen] = useState<boolean>(false);
  const [saveTypePromptModal, setSaveTypePromptModal] = useState<{
    isOpen: boolean;
    shouldPrint: boolean;
  }>({
    isOpen: false,
    shouldPrint: false,
  });

  // Mobile & Desktop Quick Item Edit Modal (Price, Discount & Row Description)
  const [mobileEditingItem, setMobileEditingItem] = useState<InvoiceItem | null>(null);
  const [mobileEditUnitPrice, setMobileEditUnitPrice] = useState<number>(0);
  const [mobileEditDiscount, setMobileEditDiscount] = useState<number>(0);
  const [mobileEditDescription, setMobileEditDescription] = useState<string>('');

  // Dedicated Desktop Row Description Modal State
  const [descriptionModalItem, setDescriptionModalItem] = useState<InvoiceItem | null>(null);
  const [rowDescriptionInput, setRowDescriptionInput] = useState<string>('');

  const handleOpenRowDescription = (item: InvoiceItem) => {
    setDescriptionModalItem(item);
    setRowDescriptionInput(item.description || item.notes || '');
  };

  const handleSaveRowDescription = () => {
    if (!descriptionModalItem) return;
    const cleanDesc = rowDescriptionInput.trim() || undefined;
    setItems((prev) =>
      prev.map((it) => {
        if (it.id === descriptionModalItem.id) {
          return {
            ...it,
            description: cleanDesc,
            notes: cleanDesc,
          };
        }
        return it;
      })
    );
    setDescriptionModalItem(null);
  };

  const handleDeleteRowDescription = () => {
    if (!descriptionModalItem) return;
    setItems((prev) =>
      prev.map((it) => {
        if (it.id === descriptionModalItem.id) {
          return {
            ...it,
            description: undefined,
            notes: undefined,
          };
        }
        return it;
      })
    );
    setDescriptionModalItem(null);
  };

  // Row Reordering & Moving State (قابلیت جابجایی ردیف‌های کالاها در زمان صدور فاکتور)
  const [isReorderModalOpen, setIsReorderModalOpen] = useState<boolean>(false);
  const [moveItemDialog, setMoveItemDialog] = useState<{
    isOpen: boolean;
    fromIndex: number;
    targetPosition: number; // 1-based (e.g. 1, 2, 3...)
    mode: 'move' | 'swap';
  }>({
    isOpen: false,
    fromIndex: 0,
    targetPosition: 1,
    mode: 'move',
  });
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Official Seller Details State (نام، کد اقتصادی، شماره ثبت، تلفن، آدرس جهت فاکتور رسمی)
  const [officialSellerName, setOfficialSellerName] = useState<string>(
    editingInvoice?.sellerName || settings.sellerName || settings.storeName || ''
  );
  const [officialEconomicCode, setOfficialEconomicCode] = useState<string>(
    editingInvoice?.sellerEconomicCode || settings.economicCode || ''
  );
  const [officialRegistrationNumber, setOfficialRegistrationNumber] = useState<string>(
    editingInvoice?.sellerRegistrationNumber || settings.registrationNumber || settings.nationalCode || ''
  );
  const [officialPhone, setOfficialPhone] = useState<string>(
    editingInvoice?.sellerPhone || settings.phone || settings.mobile || ''
  );
  const [officialAddress, setOfficialAddress] = useState<string>(
    editingInvoice?.sellerAddress || settings.address || ''
  );
  const [isOfficialSellerModalOpen, setIsOfficialSellerModalOpen] = useState<boolean>(false);

  // Mobile Fast Product Search
  const [mobileProductSearch, setMobileProductSearch] = useState<string>('');

  // Quick Customer Creation Inputs
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustNationalId, setNewCustNationalId] = useState('');
  const [newCustType, setNewCustType] = useState<'regular' | 'colleague'>('regular');

  // سطح قیمت‌گذاری فعال فاکتور (عادی یا همکار/عمده) - متناسب با نوع مشتری انتخاب‌شده
  const [pricingTier, setPricingTier] = useState<'regular' | 'colleague'>(() => {
    const initialCustId =
      selectedCustomerId ||
      editingInvoice?.customerId ||
      initialCustomer?.id ||
      savedDraft?.selectedCustomerId ||
      '';
    const matchedCust =
      initialCustomer && initialCustomer.id === initialCustId
        ? initialCustomer
        : customers.find((c) => c.id === initialCustId);
    return matchedCust?.customerType === 'colleague' ? 'colleague' : 'regular';
  });

  // محاسبه قیمت موثر هر کالا بر اساس سطح قیمت‌گذاری (عادی یا همکار/عمده)
  const getEffectiveProductPrice = (
    prod: Product,
    variant?: ProductVariant,
    tier: 'regular' | 'colleague' = pricingTier
  ): number => {
    if (tier === 'colleague') {
      if (variant?.wholesalePrice && variant.wholesalePrice > 0) return variant.wholesalePrice;
      if (prod.wholesalePrice && prod.wholesalePrice > 0) return prod.wholesalePrice;
    }
    return variant?.sellPrice && variant.sellPrice > 0 ? variant.sellPrice : prod.sellPrice;
  };

  // تغییر سطح قیمت‌گذاری فاکتور و بروزرسانی خودکار قیمت واحد کالاهای موجود در فاکتور
  const handleSwitchPricingTier = (newTier: 'regular' | 'colleague', showFeedback = true) => {
    setPricingTier(newTier);
    setItems((prev) =>
      prev.map((it) => {
        if (!it.productId || it.isService) return it;
        const prod = products.find((p) => p.id === it.productId);
        if (!prod) return it;
        const variant = it.variantId ? prod.variants?.find((v) => v.id === it.variantId) : undefined;
        const newUnitPrice = getEffectiveProductPrice(prod, variant, newTier);
        return {
          ...it,
          unitPrice: newUnitPrice,
          price: newUnitPrice,
          total: Math.max(0, it.quantity * newUnitPrice - (it.discount || 0)),
        };
      })
    );
    if (showFeedback) {
      setTaxToast(
        newTier === 'colleague'
          ? 'سطح قیمت‌گذاری «همکار / عمده» فعال شد و قیمت اقلام فاکتور بر اساس نرخ همکار بروزرسانی گردید.'
          : 'سطح قیمت‌گذاری «مشتری عادی» فعال شد و قیمت اقلام فاکتور به نرخ فروش عادی تغییر یافت.'
      );
      setTimeout(() => setTaxToast(''), 4000);
    }
  };

  // Calculations
  const subtotal = useMemo(() => {
    return items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  }, [items]);

  // Persist invoice draft so user's work is never lost on reload or tab switch
  useEffect(() => {
    if (!editingInvoice) {
      try {
        if (items.length > 0 || customerName !== 'متفرقه' || customerPhone || notes || dueDate || extraDiscount > 0) {
          const draft = {
            invoiceType,
            invoiceDate,
            selectedCustomerId,
            customerName,
            customerPhone,
            customerAddress,
            customerNationalId,
            items,
            taxEnabled,
            taxRate,
            extraDiscount,
            paymentMethod,
            paymentStatus,
            paidAmount,
            dueDate,
            notes,
            chequeNumber,
            chequeDueDate,
            chequeName,
            transferDescription,
          };
          localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
        } else {
          localStorage.removeItem(DRAFT_KEY);
        }
      } catch {}
    }
  }, [
    editingInvoice,
    invoiceType,
    invoiceDate,
    selectedCustomerId,
    customerName,
    customerPhone,
    customerAddress,
    customerNationalId,
    items,
    taxEnabled,
    taxRate,
    extraDiscount,
    paymentMethod,
    paymentStatus,
    paidAmount,
    dueDate,
    notes,
    chequeNumber,
    chequeDueDate,
    chequeName,
    transferDescription,
  ]);

  const rowDiscounts = useMemo(() => {
    if (!isEditing && settings.enableItemDiscount === false) return 0;
    return items.reduce((sum, item) => sum + (item.discount || 0), 0);
  }, [items, isEditing, settings.enableItemDiscount]);

  const effectiveExtraDiscount = settings.enableInvoiceDiscount !== false ? extraDiscount : 0;

  const totalDiscount = useMemo(() => {
    return rowDiscounts + effectiveExtraDiscount;
  }, [rowDiscounts, effectiveExtraDiscount]);

  const taxableAmount = useMemo(() => {
    return Math.max(0, subtotal - totalDiscount);
  }, [subtotal, totalDiscount]);

  const safeTaxRate = Math.min(100, Math.max(0, Number(taxRate) || 0));

  const taxAmount = useMemo(() => {
    return taxEnabled ? Math.round((taxableAmount * safeTaxRate) / 100) : 0;
  }, [taxEnabled, taxableAmount, safeTaxRate]);

  const finalTotal = useMemo(() => {
    return taxableAmount + taxAmount;
  }, [taxableAmount, taxAmount]);

  // Synchronize draft invoice to live preview window in 0ms!
  useEffect(() => {
    const activeCreator = currentUser || StorageService.getLoggedInUser() || StorageService.getCurrentUser();
    const previewCreator =
      editingInvoice && (editingInvoice.createdById || editingInvoice.createdByName)
        ? resolveInvoiceCreatorInfo(editingInvoice)
        : resolveInvoiceCreatorInfo(getCreatorFieldsFromUser(activeCreator));

    broadcastLivePreview({
      mode: 'invoice_draft',
      config: settings.printLayout || DEFAULT_PRINT_LAYOUT,
      settings,
      previewPageSize: 'a4',
      previewOrientation: 'portrait',
      sampleNotes: notes,
      draftInvoice: {
        invoiceNumber,
        date: invoiceDate,
        isProforma,
        type: invoiceType,
        customerName: customerName || 'متفرقه',
        customerPhone,
        customerAddress,
        customerNationalId,
        items: items.map(it => ({
          productId: it.productId,
          productName: it.productName,
          quantity: it.quantity,
          unit: it.unit,
          unitPrice: it.unitPrice,
          discount: it.discount,
          total: it.total,
          code: it.code,
          description: it.description || it.notes,
          variantName: it.variantName,
        })),
        subtotal,
        totalDiscount,
        totalTax: taxAmount,
        finalTotal,
        notes: settings.enableInvoiceNotes !== false ? notes : '',
        dueDate: settings.enableDueDate !== false ? (dueDate.trim() || undefined) : undefined,
        paymentMethod: paymentMethod === 'cash' ? 'نقدی' : paymentMethod === 'pos' ? 'کارت‌خوان (POS)' : paymentMethod === 'cheque' ? 'چک' : paymentMethod === 'credit' ? 'نسیه / اعتباری' : 'انتقال بانکی',
        createdByName: previewCreator.name || undefined,
        createdByRole: previewCreator.role || undefined,
        createdByPhone: previewCreator.phone || undefined,
      },
      updatedAt: Date.now()
    });
  }, [items, customerName, customerPhone, customerAddress, customerNationalId, invoiceNumber, invoiceDate, isProforma, invoiceType, subtotal, totalDiscount, taxAmount, finalTotal, notes, dueDate, paymentMethod, settings, currentUser, editingInvoice]);

  // Product Catalog Categories (ترکیب دسته‌های ذخیره‌شده و دسته‌های موجود روی کالاها)
  const categories = useMemo(() => {
    const stored = StorageService.getCategories();
    const seen = new Set<string>();
    const list: string[] = [];
    const pushUnique = (raw?: string) => {
      const clean = normalizeCategoryName(raw || '');
      if (!clean) return;
      const key = categoryKey(clean);
      if (!seen.has(key)) {
        seen.add(key);
        list.push(clean);
      }
    };
    stored.forEach(pushUnique);
    products.forEach((p) => pushUnique(p.category || 'عمومی'));
    return list;
  }, [products, catalogCategoriesVersion]);

  // نگاشت پایدار کد هر دسته‌بندی (مثلاً عمومی ← 01، ابزارآلات ← 02)
  const categoryCodeMap = useMemo(
    () => getCategoryCodeMap(categories, products),
    [categories, products]
  );

  // Filtered & Category-Sorted Products for Catalog
  const filteredProducts = useMemo(() => {
    let list = products;
    if (catalogCategory !== 'all') {
      const targetKey = categoryKey(catalogCategory);
      list = list.filter((p) => categoryKey(p.category || 'عمومی') === targetKey);
    }
    if (catalogOnlyInStock) {
      list = list.filter((p) => getProductEffectiveStock(p) > 0);
    }
    if (productCatalogSearch.trim()) {
      const rawQ = productCatalogSearch.trim();
      const q = rawQ.toLowerCase();
      const qEng = normalizeDigitsToEnglish(rawQ).toLowerCase();
      list = list.filter((p) => {
        const catName = p.category || 'عمومی';
        const catCode = categoryCodeMap[normalizeCategoryCodeKey(catName)] || '';
        const codeEng = normalizeDigitsToEnglish(p.code || '').toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          (p.code && p.code.toLowerCase().includes(q)) ||
          codeEng.includes(qEng) ||
          (p.barcode && p.barcode.toLowerCase().includes(qEng)) ||
          catName.toLowerCase().includes(q) ||
          (catCode && catCode.includes(qEng))
        );
      });
    }
    return [...list].sort((a, b) => {
      const catCodeA = categoryCodeMap[normalizeCategoryCodeKey(a.category || 'عمومی')] || '99';
      const catCodeB = categoryCodeMap[normalizeCategoryCodeKey(b.category || 'عمومی')] || '99';
      const catCmp = catCodeA.localeCompare(catCodeB, 'en', { numeric: true });
      if (catCmp !== 0) return catCmp;
      const codeA = normalizeDigitsToEnglish(a.code || '');
      const codeB = normalizeDigitsToEnglish(b.code || '');
      const codeCmp = codeA.localeCompare(codeB, 'en', { numeric: true });
      if (codeCmp !== 0) return codeCmp;
      return a.name.localeCompare(b.name, 'fa');
    });
  }, [products, catalogCategory, catalogOnlyInStock, productCatalogSearch, categoryCodeMap]);

  // Filtered & Sorted Invoice Items
  const displayedItems = useMemo(() => {
    let list = [...items];
    if (filterQuery.trim()) {
      const q = filterQuery.trim().toLowerCase();
      list = list.filter((it) => it.productName.toLowerCase().includes(q) || it.productCode?.toLowerCase().includes(q));
    }
    if (sortOrder === 'price-asc') {
      list.sort((a, b) => a.unitPrice - b.unitPrice);
    } else if (sortOrder === 'price-desc') {
      list.sort((a, b) => b.unitPrice - a.unitPrice);
    } else if (sortOrder === 'name') {
      list.sort((a, b) => a.productName.localeCompare(b.productName, 'fa'));
    }
    return list;
  }, [items, filterQuery, sortOrder]);

  // Mobile Fast Product Search Results
  const mobileSearchResults = useMemo(() => {
    if (!mobileProductSearch.trim()) return [];
    const rawQ = mobileProductSearch.trim();
    const q = rawQ.toLowerCase();
    const qEng = normalizeDigitsToEnglish(rawQ).toLowerCase();
    return products
      .filter((p) => {
        const catName = p.category || 'عمومی';
        const catCode = categoryCodeMap[normalizeCategoryCodeKey(catName)] || '';
        const codeEng = normalizeDigitsToEnglish(p.code || '').toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          (p.code && p.code.toLowerCase().includes(q)) ||
          codeEng.includes(qEng) ||
          (p.barcode && p.barcode.toLowerCase().includes(qEng)) ||
          catName.toLowerCase().includes(q) ||
          (catCode && catCode.includes(qEng))
        );
      })
      .slice(0, 6);
  }, [mobileProductSearch, products, categoryCodeMap]);

  // Add a product from catalog (with variant support)
  const handleAddProduct = (prod: Product, variant?: ProductVariant) => {
    // If product has variants and no specific variant is passed, open variant picker
    if (prod.hasVariants && prod.variants && prod.variants.length > 0 && !variant) {
      setVariantPickerProduct(prod);
      return;
    }

    const targetVariantId = variant?.id;
    const existingIndex = items.findIndex(
      (it) => it.productId === prod.id && it.variantId === targetVariantId
    );

    if (existingIndex !== -1) {
      // Increment quantity
      setItems((prev) => {
        const next = [...prev];
        const item = { ...next[existingIndex] };
        item.quantity += 1;
        item.total = Math.max(0, item.quantity * item.unitPrice - (item.discount || 0));
        next[existingIndex] = item;
        return next;
      });
    } else {
      // Add new row using active pricing tier (regular vs colleague/wholesale)
      const unitPrice = getEffectiveProductPrice(prod, variant, pricingTier);
      const unitBuyPrice = getProductEffectiveBuyPrice(prod, variant);
      const newItem: InvoiceItem = {
        id: `row-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        productId: prod.id,
        productName: variant ? `${prod.name} (${variant.name})` : prod.name,
        productCode: variant?.code || prod.code,
        barcode: variant?.barcode || prod.barcode,
        unit: prod.unit || 'عدد',
        quantity: 1,
        unitPrice: unitPrice,
        buyPrice: unitBuyPrice,
        discount: 0,
        total: unitPrice,
        variantId: variant?.id,
        variantName: variant?.name,
      };
      setItems((prev) => [newItem, ...prev]);
    }

    if (variantPickerProduct) {
      setVariantPickerProduct(null);
    }
  };

  // افزودن یا حذف مستقیم کالا از لیست فاکتور با کلیک مجدد (حالت انتخاب سریع انبار)
  const handleToggleCatalogProduct = (prod: Product) => {
    if (prod.hasVariants && prod.variants && prod.variants.length > 0) {
      setVariantPickerProduct(prod);
      return;
    }
    const alreadyInInvoice = items.some((it) => it.productId === prod.id && !it.variantId);
    if (alreadyInInvoice) {
      setItems((prev) => prev.filter((it) => !(it.productId === prod.id && !it.variantId)));
    } else {
      handleAddProduct(prod);
    }
  };

  // Decrement or remove product from invoice directly in catalog modal (variant-aware)
  const handleDecrementProduct = (prod: Product, variantId?: string) => {
    const existingIndex = items.findIndex((it) =>
      variantId !== undefined
        ? it.productId === prod.id && it.variantId === variantId
        : it.productId === prod.id && !it.variantId
    );
    const fallbackIndex =
      existingIndex !== -1
        ? existingIndex
        : variantId === undefined
        ? items.findIndex((it) => it.productId === prod.id)
        : -1;
    if (fallbackIndex !== -1) {
      setItems((prev) => {
        const next = [...prev];
        const item = { ...next[fallbackIndex] };
        if (item.quantity > 1) {
          item.quantity -= 1;
          item.total = Math.max(0, item.quantity * item.unitPrice - (item.discount || 0));
          next[fallbackIndex] = item;
        } else {
          next.splice(fallbackIndex, 1);
        }
        return next;
      });
    }
  };

  // Open Quick Create for a new product right inside the warehouse selector modal
  const handleOpenCreateCatalogProduct = (prefillName = '') => {
    if (!canEditCatalogProducts) return;
    const defaultCategory = catalogCategory !== 'all' ? catalogCategory : (categories[0] || 'عمومی');
    const nextCode = generateNextProductCode(products, defaultCategory, categories);
    const nextBarcode = generateProductBarcode(nextCode, products);
    setEditingCatalogProduct(null);
    setIsCreatingCatalogProduct(true);
    setIsCatalogCodeManual(false);
    setAddCreatedProductToInvoice(true);
    setEditProductForm({
      name: prefillName.trim(),
      code: nextCode,
      barcode: nextBarcode,
      category: defaultCategory,
      unit: 'عدد',
      stock: 1,
      minStockAlert: 5,
      buyPrice: 0,
      sellPrice: 0,
      wholesalePrice: 0,
      description: '',
    });
  };

  // Open Quick Edit for a product from the catalog
  const handleOpenEditProduct = (prod: Product) => {
    setIsCreatingCatalogProduct(false);
    setEditingCatalogProduct(prod);
    setIsCatalogCodeManual(true);
    const otherProducts = products.filter((p) => p.id !== prod.id);
    const safeCategory = prod.category?.trim() || 'عمومی';
    const safeCode = prod.code?.trim() || generateNextProductCode(otherProducts, safeCategory, categories);
    const safeBarcode = prod.barcode?.trim() || generateProductBarcode(safeCode, otherProducts);
    setEditProductForm({
      name: prod.name || '',
      code: safeCode,
      barcode: safeBarcode,
      category: safeCategory,
      unit: prod.unit || 'عدد',
      stock: getProductEffectiveStock(prod),
      minStockAlert: prod.minStockAlert ?? 5,
      buyPrice: prod.buyPrice ?? 0,
      sellPrice: prod.sellPrice ?? 0,
      wholesalePrice: prod.wholesalePrice ?? 0,
      description: prod.description || '',
    });
  };

  // Close Create / Edit catalog product modal
  const handleCloseCatalogProductModal = () => {
    setEditingCatalogProduct(null);
    setIsCreatingCatalogProduct(false);
    setIsCatalogCodeManual(false);
  };

  // Update category in Create/Edit form (auto-recalculates category-based code when creating)
  const handleCatalogProductCategoryChange = (nextCategory: string) => {
    setEditProductForm((prev) => {
      if (isCreatingCatalogProduct && !isCatalogCodeManual) {
        const cleanCat = nextCategory.trim() || 'عمومی';
        const nextCode = generateNextProductCode(products, cleanCat, categories);
        const nextBarcode = generateProductBarcode(nextCode, products);
        return {
          ...prev,
          category: nextCategory,
          code: nextCode,
          barcode: nextBarcode,
        };
      }
      return { ...prev, category: nextCategory };
    });
  };

  // Save product create or edit directly from catalog modal
  const handleSaveProductEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!editingCatalogProduct && !isCreatingCatalogProduct) || !editProductForm.name.trim()) return;

    const cleanCategory = normalizeCategoryName(editProductForm.category) || 'عمومی';
    const matchedExistingCategory =
      categories.find((c) => categoryKey(c) === categoryKey(cleanCategory)) || cleanCategory;
    if (matchedExistingCategory) {
      StorageService.addCategory(matchedExistingCategory);
      setCatalogCategoriesVersion((v) => v + 1);
    }

    if (isCreatingCatalogProduct) {
      const finalCode =
        editProductForm.code.trim() ||
        generateNextProductCode(products, matchedExistingCategory, [...categories, matchedExistingCategory]);
      const finalBarcode =
        editProductForm.barcode.trim() || generateProductBarcode(finalCode, products);

      const newProduct: Product = {
        id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: editProductForm.name.trim(),
        code: finalCode,
        barcode: finalBarcode,
        category: matchedExistingCategory,
        unit: editProductForm.unit.trim() || 'عدد',
        stock: Math.max(0, Number(editProductForm.stock) || 0),
        minStockAlert: Math.max(0, Number(editProductForm.minStockAlert) || 0),
        buyPrice: Math.max(0, Number(editProductForm.buyPrice) || 0),
        sellPrice: Math.max(0, Number(editProductForm.sellPrice) || 0),
        wholesalePrice:
          Number(editProductForm.wholesalePrice) > 0
            ? Math.max(0, Number(editProductForm.wholesalePrice))
            : undefined,
        description: editProductForm.description.trim() || undefined,
        hasVariants: false,
        variants: [],
        updatedAt: getCurrentJalaliDate(),
      };

      if (onSaveProduct) {
        onSaveProduct(newProduct);
      } else {
        StorageService.saveProduct(newProduct);
      }

      if (addCreatedProductToInvoice) {
        handleAddProduct(newProduct);
      }

      if (productCatalogSearch.trim()) {
        setProductCatalogSearch('');
      }
      handleCloseCatalogProductModal();
      return;
    }

    if (!editingCatalogProduct) return;

    const otherProducts = products.filter((p) => p.id !== editingCatalogProduct.id);
    const finalCode =
      editProductForm.code.trim() ||
      generateNextProductCode(otherProducts, matchedExistingCategory, [...categories, matchedExistingCategory]);
    const finalBarcode =
      editProductForm.barcode.trim() || generateProductBarcode(finalCode, otherProducts);

    const hasVariants =
      Boolean(editingCatalogProduct.hasVariants && editingCatalogProduct.variants && editingCatalogProduct.variants.length > 0);
    const updatedProduct: Product = {
      ...editingCatalogProduct,
      name: editProductForm.name.trim(),
      code: finalCode,
      barcode: finalBarcode,
      category: matchedExistingCategory,
      unit: editProductForm.unit.trim() || 'عدد',
      stock: hasVariants
        ? getProductEffectiveStock(editingCatalogProduct)
        : Math.max(0, Number(editProductForm.stock) || 0),
      minStockAlert: Math.max(0, Number(editProductForm.minStockAlert) || 0),
      buyPrice: Math.max(0, Number(editProductForm.buyPrice) || 0),
      sellPrice: Math.max(0, Number(editProductForm.sellPrice) || 0),
      wholesalePrice:
        Number(editProductForm.wholesalePrice) > 0
          ? Math.max(0, Number(editProductForm.wholesalePrice))
          : undefined,
      description: editProductForm.description.trim() || undefined,
      updatedAt: getCurrentJalaliDate(),
    };

    if (onSaveProduct) {
      onSaveProduct(updatedProduct);
    } else {
      StorageService.saveProduct(updatedProduct);
    }

    // Update current invoice items if this product was already in items (preserving variant metadata & price)
    setItems((prev) =>
      prev.map((it) => {
        if (it.productId === updatedProduct.id) {
          const matchedVariant = it.variantId
            ? updatedProduct.variants?.find((v) => v.id === it.variantId)
            : undefined;
          const resolvedVariantName = matchedVariant?.name || it.variantName;
          const effectivePrice = getEffectiveProductPrice(updatedProduct, matchedVariant, pricingTier);
          const effectiveBuyPrice = getProductEffectiveBuyPrice(updatedProduct, matchedVariant);
          return {
            ...it,
            productCode: matchedVariant?.code || updatedProduct.code,
            barcode: matchedVariant?.barcode || updatedProduct.barcode,
            productName: resolvedVariantName
              ? `${updatedProduct.name} (${resolvedVariantName})`
              : updatedProduct.name,
            variantName: resolvedVariantName,
            unitPrice: effectivePrice,
            buyPrice: effectiveBuyPrice,
            total: Math.max(0, it.quantity * effectivePrice - (it.discount || 0)),
          };
        }
        return it;
      })
    );

    // If details modal was open for this product, update it
    if (viewingCatalogProduct?.id === updatedProduct.id) {
      setViewingCatalogProduct(updatedProduct);
    }

    handleCloseCatalogProductModal();
  };

  // تولید مجدد کد در فرم تعریف / ویرایش سریع کالا بر اساس دسته‌بندی
  const handleRegenerateCatalogCode = () => {
    const otherProducts = editingCatalogProduct
      ? products.filter((p) => p.id !== editingCatalogProduct.id)
      : products;
    const targetCategory = editProductForm.category.trim() || 'عمومی';
    const newCode = generateNextProductCode(otherProducts, targetCategory, categories);
    const newBarcode = generateProductBarcode(newCode, otherProducts);
    setIsCatalogCodeManual(false);
    setEditProductForm((prev) => ({ ...prev, code: newCode, barcode: newBarcode }));
  };

  // کدگذاری مجدد کل کالاهای انبار بر اساس کد هر دسته‌بندی (الگوی 01-01، 02-01 و...)
  const handleRenumberAllProductsByCategory = async () => {
    if (!canEditCatalogProducts || products.length === 0) return;
    const confirmed = await confirmAction(
      `به هر دسته‌بندی یک کد ۲ رقمی اختصاص داده می‌شود و تمام ${toPersianDigits(products.length)} کالای انبار با الگوی «کد دسته - شماره کالا» (مثلاً ۰۱-۰۱، ۰۲-۰۱) شماره‌گذاری می‌شوند. ادامه می‌دهید؟`,
      {
        title: 'کدگذاری کالاها بر اساس دسته‌بندی',
        confirmLabel: 'بله، کدگذاری انجام شود',
        cancelLabel: 'انصراف',
        variant: 'warning',
      }
    );
    if (!confirmed) return;

    const { products: renumbered, changedCount } = recomputeProductCodesByCategory(products, categories);
    if (changedCount === 0) return;

    if (onBulkUpdateProducts) {
      onBulkUpdateProducts(
        renumbered,
        `کد ${toPersianDigits(changedCount)} کالا بر اساس دسته‌بندی بروزرسانی شد.`
      );
    } else {
      StorageService.saveProducts(renumbered);
    }

    // همگام‌سازی کد کالاهای موجود در فاکتور فعلی
    const codeById = new Map(renumbered.map((p) => [p.id, p.code]));
    setItems((prev) =>
      prev.map((it) => {
        const nextCode = it.productId ? codeById.get(it.productId) : undefined;
        return nextCode ? { ...it, productCode: nextCode } : it;
      })
    );
  };

  // Add custom non-inventory / service item with automatic system code & barcode
  const handleAddServiceItem = () => {
    if (!serviceName.trim()) {
      setErrorMessage('لطفاً عنوان خدمات یا آیتم را وارد نمایید.');
      return;
    }
    const safeQty = Math.max(1, serviceQuantity || 1);
    const safePrice = Math.max(0, servicePrice || 0);
    const srvCode = generateNextServiceCode(items);
    const srvBarcode = generateServiceBarcode(srvCode, items);
    const newItem: InvoiceItem = {
      id: `service-${Date.now()}`,
      productId: '', // empty productId indicates non-inventory service item
      productName: serviceName.trim(),
      productCode: srvCode,
      barcode: srvBarcode,
      unit: serviceUnit || 'موردی',
      quantity: safeQty,
      unitPrice: safePrice,
      buyPrice: 0,
      discount: 0,
      total: safeQty * safePrice,
      description: serviceDescription.trim() || undefined,
      notes: serviceDescription.trim() || undefined,
      isService: true,
      itemType: 'service',
    };
    setItems((prev) => [newItem, ...prev]);
    setServiceName('');
    setServicePrice(0);
    setServiceQuantity(1);
    setServiceDescription('');
    setIsServiceModalOpen(false);
  };

  // Adjust item quantity
  const handleAdjustQuantity = (itemId: string, delta: number) => {
    setItems((prev) => {
      return prev
        .map((it) => {
          if (it.id === itemId) {
            const newQty = it.quantity + delta;
            if (newQty <= 0) return null; // remove
            return {
              ...it,
              quantity: newQty,
              total: Math.max(0, newQty * it.unitPrice - (it.discount || 0)),
            };
          }
          return it;
        })
        .filter(Boolean) as InvoiceItem[];
    });
  };

  // Remove single item
  const handleRemoveItem = (itemId: string) => {
    setItems((prev) => prev.filter((it) => it.id !== itemId));
  };

  // Select customer & auto-apply customer pricing tier (عادی vs همکار/عمده)
  const handleSelectCustomer = (cust: Customer | null) => {
    if (!cust) {
      setSelectedCustomerId('');
      setCustomerName('متفرقه');
      setCustomerPhone('');
      setCustomerAddress('');
      setCustomerNationalId('');
      if (pricingTier !== 'regular') {
        handleSwitchPricingTier('regular', true);
      }
    } else {
      setSelectedCustomerId(cust.id);
      setCustomerName(cust.name);
      setCustomerPhone(cust.phone || '');
      setCustomerAddress(cust.address || '');
      setCustomerNationalId(cust.nationalId || '');
      const targetTier: 'regular' | 'colleague' = cust.customerType === 'colleague' ? 'colleague' : 'regular';
      if (targetTier !== pricingTier) {
        handleSwitchPricingTier(targetTier, true);
      } else if (targetTier === 'colleague') {
        setTaxToast(`مشتری همکار «${cust.name}» انتخاب شد؛ قیمت‌های فروش همکار/عمده به صورت خودکار اعمال می‌گردد.`);
        setTimeout(() => setTaxToast(''), 3500);
      }
    }
    setIsCustomerModalOpen(false);
  };

  // Create new customer
  const handleCreateCustomer = () => {
    if (!newCustName.trim()) {
      setErrorMessage('لطفاً نام مشتری را وارد نمایید.');
      return;
    }
    const created = onAddNewCustomer({
      name: newCustName.trim(),
      phone: newCustPhone.trim(),
      address: newCustAddress.trim(),
      nationalId: newCustNationalId.trim(),
      customerType: newCustType,
    });
    handleSelectCustomer(created);
    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddress('');
    setNewCustNationalId('');
    setNewCustType('regular');
    setIsNewCustomerFormOpen(false);
  };

  const normalizeInvoiceItemsList = (list: InvoiceItem[]): InvoiceItem[] =>
    list.map((it) =>
      it.quantity < 1
        ? { ...it, quantity: 1, total: Math.max(0, 1 * it.unitPrice - (it.discount || 0)) }
        : it
    );

  // Continue to checkout or validate
  const handleProceedToCheckout = () => {
    // Normalize any zero quantities to 1
    setItems((prev) => normalizeInvoiceItemsList(prev));
    if (items.length === 0) {
      setErrorMessage('لطفاً ابتدا حداقل یک کالا یا آیتم به فاکتور اضافه کنید.');
      setTimeout(() => setErrorMessage(''), 3000);
      return;
    }
    setIsCheckoutModalOpen(true);
  };

  // Final Submit trigger: opens modal to ask whether to save as Invoice or Proforma
  const handleFinalSubmit = (shouldPrint: boolean) => {
    setErrorMessage('');

    if (items.length === 0) {
      setErrorMessage('حداقل یک قلم کالا در فاکتور الزامی است.');
      return;
    }

    const normalizedItems = normalizeInvoiceItemsList(items);
    const hasNormalizedChanges = normalizedItems.some((it, idx) => it !== items[idx]);
    if (hasNormalizedChanges) {
      setItems(normalizedItems);
    }

    if (settings.enableProforma === false && !isProforma) {
      handleConfirmSaveWithType(false, shouldPrint, normalizedItems);
      return;
    }

    setSaveTypePromptModal({
      isOpen: true,
      shouldPrint,
    });
  };

  // Confirmed execution of final save with user's selected type (Invoice vs Proforma)
  const handleConfirmSaveWithType = async (
    asProforma: boolean,
    shouldPrint: boolean,
    overrideItems?: InvoiceItem[]
  ) => {
    setSaveTypePromptModal({ isOpen: false, shouldPrint: false });

    const workingItems = normalizeInvoiceItemsList(overrideItems ?? items);
    const workingSubtotal = workingItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const workingRowDiscounts =
      !isEditing && settings.enableItemDiscount === false
        ? 0
        : workingItems.reduce((sum, item) => sum + (item.discount || 0), 0);
    const workingTotalDiscount = workingRowDiscounts + effectiveExtraDiscount;
    const workingTaxableAmount = Math.max(0, workingSubtotal - workingTotalDiscount);
    const workingTaxAmount = taxEnabled ? Math.round((workingTaxableAmount * safeTaxRate) / 100) : 0;
    const workingFinalTotal = workingTaxableAmount + workingTaxAmount;

    // Stock check if saving as official Invoice (deducting stock)
    if (!asProforma && settings.autoDeductStock !== false) {
      const requestedMap = new Map<string, { productId: string; variantId?: string; quantity: number }>();
      workingItems.forEach((item) => {
        if (!item.productId || isServiceItem(item, products)) return;
        const key = `${item.productId}::${item.variantId || ''}`;
        const prev = requestedMap.get(key);
        requestedMap.set(key, {
          productId: item.productId,
          variantId: item.variantId,
          quantity: (prev?.quantity || 0) + (Number(item.quantity) || 0),
        });
      });

      const oldQtyMap = new Map<string, number>();
      if (editingInvoice && !editingInvoice.isProforma) {
        editingInvoice.items.forEach((oldItem) => {
          if (!oldItem.productId || isServiceItem(oldItem, products)) return;
          const key = `${oldItem.productId}::${oldItem.variantId || ''}`;
          oldQtyMap.set(key, (oldQtyMap.get(key) || 0) + (Number(oldItem.quantity) || 0));
        });
      }

      const stockIssues: string[] = [];
      requestedMap.forEach((entry, key) => {
        const prod = products.find((p) => p.id === entry.productId);
        if (!prod) return;
        const variant =
          prod.hasVariants && entry.variantId && Array.isArray(prod.variants)
            ? prod.variants.find((v) => v.id === entry.variantId)
            : undefined;
        const currentStock = variant ? Number(variant.stock) || 0 : Number(prod.stock) || 0;
        const previouslyAllocated = oldQtyMap.get(key) || 0;
        const availableStock = currentStock + previouslyAllocated;

        if (entry.quantity > availableStock) {
          const itemLabel = variant ? `${prod.name} (${variant.name})` : prod.name;
          stockIssues.push(
            `موجودی کالا "${itemLabel}" (${toPersianDigits(availableStock)} ${prod.unit}) کمتر از تعداد فاکتور (${toPersianDigits(entry.quantity)}) است.`
          );
        }
      });

      if (stockIssues.length > 0) {
        if (settings.allowNegativeStock === false) {
          setErrorMessage(
            `خطای کنترل موجودی انبار: اجازه ثبت کالای ناموجود در پنل غیرفعال است.\n${stockIssues.join('\n')}`
          );
          return;
        }
        const confirmContinue = await confirmAction(
          `هشدار کسری موجودی:\n${stockIssues.join('\n')}\n\nآیا با وجود کسری موجودی، فاکتور ثبت گردد؟`,
          { title: 'هشدار کسری موجودی انبار', variant: 'warning', confirmLabel: 'ثبت با وجود کسری' }
        );
        if (!confirmContinue) return;
      }
    }

    // Determine appropriate invoice number (update prefix if switching between proforma and invoice)
    let finalInvNumber = invoiceNumber.trim();
    if (!isEditing) {
      if (asProforma && (!finalInvNumber || !finalInvNumber.startsWith('PF-'))) {
        finalInvNumber = StorageService.getNextInvoiceNumber(true);
      } else if (!asProforma && (!finalInvNumber || finalInvNumber.startsWith('PF-'))) {
        finalInvNumber = StorageService.getNextInvoiceNumber(false);
      }
    }
    if (!finalInvNumber) {
      finalInvNumber = StorageService.getNextInvoiceNumber(asProforma);
    }

    const activeCreatorUser = currentUser || StorageService.getLoggedInUser() || StorageService.getCurrentUser();
    const activeCreatorFields = getCreatorFieldsFromUser(activeCreatorUser);
    const hasOriginalCreator = Boolean(
      editingInvoice &&
      (editingInvoice.createdById ||
        (editingInvoice.createdByName && editingInvoice.createdByName.trim() !== ''))
    );
    const resolvedOriginalCreator = hasOriginalCreator
      ? resolveInvoiceCreatorInfo(editingInvoice)
      : null;

    const isOfficialType = invoiceType === 'official';
    const defaultSellerNameSetting = (settings.sellerName || settings.storeName || '').trim();
    const trimmedOfficialSeller = officialSellerName.trim();
    const hasCustomOfficialSeller =
      Boolean(trimmedOfficialSeller) && trimmedOfficialSeller !== defaultSellerNameSetting;
    const defaultSellerPhoneSetting = (settings.phone || settings.mobile || '').trim();
    const trimmedOfficialPhone = officialPhone.trim();
    const hasCustomOfficialPhone =
      Boolean(trimmedOfficialPhone) && trimmedOfficialPhone !== defaultSellerPhoneSetting;

    const effectivePaidAmount =
      paymentStatus === 'paid'
        ? workingFinalTotal
        : paymentStatus === 'unpaid'
        ? 0
        : Math.min(workingFinalTotal, Math.max(0, Number(paidAmount) || 0));
    const effectivePaymentStatus: PaymentStatus =
      paymentStatus === 'partial'
        ? effectivePaidAmount >= workingFinalTotal && workingFinalTotal > 0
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

    const newInvoice: Invoice = {
      id: editingInvoice ? editingInvoice.id : `inv-${Date.now()}`,
      invoiceNumber: finalInvNumber,
      type: invoiceType,
      isProforma: asProforma,
      customerId: selectedCustomerId || 'guest',
      customerName: customerName.trim() || 'متفرقه',
      customerPhone: customerPhone.trim(),
      customerAddress: customerAddress.trim(),
      customerNationalId: customerNationalId.trim(),
      customerGender: editingInvoice?.customerGender || customers.find((c) => c.id === selectedCustomerId)?.gender,
      customerTitlePrefix: editingInvoice?.customerTitlePrefix || customers.find((c) => c.id === selectedCustomerId)?.titlePrefix,
      date: invoiceDate,
      items: workingItems,
      subtotal: workingSubtotal,
      totalDiscount: workingTotalDiscount,
      taxRate: taxEnabled ? safeTaxRate : 0,
      taxAmount: workingTaxAmount,
      finalTotal: workingFinalTotal,
      paymentStatus: effectivePaymentStatus,
      paymentMethod: effectivePaymentMethod,
      paidAmount: effectivePaidAmount,
      dueDate: settings.enableDueDate !== false ? (dueDate.trim() || undefined) : editingInvoice?.dueDate,
      chequeNumber: effectivePaymentStatus !== 'unpaid' && effectivePaymentMethod === 'cheque' ? chequeNumber.trim() : undefined,
      chequeDueDate: effectivePaymentStatus !== 'unpaid' && effectivePaymentMethod === 'cheque' ? chequeDueDate.trim() : undefined,
      chequeName: effectivePaymentStatus !== 'unpaid' && effectivePaymentMethod === 'cheque' ? chequeName.trim() : undefined,
      transferDescription: effectivePaymentStatus !== 'unpaid' && effectivePaymentMethod === 'transfer' ? transferDescription.trim() : undefined,
      notes: settings.enableInvoiceNotes !== false ? notes.trim() : (editingInvoice?.notes || ''),
      // ثبت اطلاعات فروشنده رسمی فقط در فاکتور رسمی (یا در صورت ویرایش اختصاصی) تا نام متصدی پیش‌فرض جایگزین کاربر ثبت‌کننده نشود
      sellerName: isOfficialType
        ? (trimmedOfficialSeller || settings.sellerName || settings.storeName)
        : (hasCustomOfficialSeller ? trimmedOfficialSeller : undefined),
      sellerEconomicCode: isOfficialType ? (officialEconomicCode.trim() || settings.economicCode) : editingInvoice?.sellerEconomicCode,
      sellerRegistrationNumber: isOfficialType ? (officialRegistrationNumber.trim() || settings.registrationNumber || settings.nationalCode) : editingInvoice?.sellerRegistrationNumber,
      sellerNationalCode: isOfficialType ? settings.nationalCode : editingInvoice?.sellerNationalCode,
      sellerPhone: isOfficialType
        ? (trimmedOfficialPhone || settings.phone || settings.mobile)
        : (hasCustomOfficialPhone ? trimmedOfficialPhone : undefined),
      sellerAddress: isOfficialType ? (officialAddress.trim() || settings.address) : editingInvoice?.sellerAddress,
      sellerPostalCode: isOfficialType ? settings.postalCode : editingInvoice?.sellerPostalCode,
      createdAt: editingInvoice ? editingInvoice.createdAt : new Date().toISOString(),
      updatedAt: isEditing ? new Date().toISOString() : undefined,
      convertedFromProforma: editingInvoice?.convertedFromProforma,
      convertedAt: editingInvoice?.convertedAt,
      // ثبت اطلاعات دقیق کاربر ایجادکننده یا صادرکننده فاکتور و پیش‌فاکتور
      createdById: hasOriginalCreator
        ? (resolvedOriginalCreator?.id || editingInvoice?.createdById)
        : activeCreatorFields.createdById,
      createdByName: hasOriginalCreator
        ? (resolvedOriginalCreator?.name || editingInvoice?.createdByName)
        : activeCreatorFields.createdByName,
      createdByRole: hasOriginalCreator
        ? (resolvedOriginalCreator?.role || editingInvoice?.createdByRole)
        : activeCreatorFields.createdByRole,
      createdByPhone: hasOriginalCreator
        ? (resolvedOriginalCreator?.phone || editingInvoice?.createdByPhone)
        : activeCreatorFields.createdByPhone,
      createdByUsername: hasOriginalCreator
        ? (resolvedOriginalCreator?.username || editingInvoice?.createdByUsername)
        : activeCreatorFields.createdByUsername,
      updatedById: isEditing ? activeCreatorFields.createdById : undefined,
      updatedByName: isEditing ? activeCreatorFields.createdByName : undefined,
    };

    setIsCheckoutModalOpen(false);

    if (editingInvoice && onUpdateInvoice) {
      onUpdateInvoice(editingInvoice, newInvoice, shouldPrint || !!settings.autoPrintAfterSave);
    } else {
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {}
      onSaveInvoice(newInvoice, shouldPrint || !!settings.autoPrintAfterSave);
    }
  };

  // Desktop specific states
  const [desktopSidebarTab, setDesktopSidebarTab] = useState<'catalog' | 'checkout'>('checkout');
  const [desktopCatalogSearch, setDesktopCatalogSearch] = useState<string>('');
  const [desktopCatalogCategory, setDesktopCatalogCategory] = useState<string>('all');

  // Desktop Fast Item Search & Barcode Input in Workstation Toolbar
  const [desktopFastSearch, setDesktopFastSearch] = useState<string>('');
  const desktopFastSearchResults = useMemo(() => {
    if (!desktopFastSearch.trim()) return [];
    const q = desktopFastSearch.trim().toLowerCase();
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.code && p.code.toLowerCase().includes(q)) ||
          (p.barcode && p.barcode.toLowerCase().includes(q)) ||
          (p.category && p.category.toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [desktopFastSearch, products]);

  const handleDesktopFastSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (desktopFastSearchResults.length > 0) {
        const topMatch = desktopFastSearchResults[0];
        if (topMatch.hasVariants && topMatch.variants && topMatch.variants.length > 0) {
          setVariantPickerProduct(topMatch);
        } else {
          handleAddProduct(topMatch);
        }
        setDesktopFastSearch('');
      }
    } else if (e.key === 'Escape') {
      setDesktopFastSearch('');
    }
  };

  // Filtered Products for Desktop Quick Catalog
  const desktopFilteredProducts = useMemo(() => {
    let list = products;
    if (desktopCatalogCategory !== 'all') {
      list = list.filter((p) => p.category === desktopCatalogCategory);
    }
    if (desktopCatalogSearch.trim()) {
      const q = desktopCatalogSearch.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    }
    return list;
  }, [products, desktopCatalogCategory, desktopCatalogSearch]);

  // Directly set item quantity
  const handleSetQuantity = (itemId: string, newQty: number) => {
    setItems((prev) => {
      return prev
        .map((it) => {
          if (it.id === itemId) {
            const safeQty = Math.max(0, newQty);
            return {
              ...it,
              quantity: safeQty,
              total: Math.max(0, safeQty * it.unitPrice - (it.discount || 0)),
            };
          }
          return it;
        })
        .filter(Boolean) as InvoiceItem[];
    });
  };

  // Directly set item discount
  const handleSetItemDiscount = (itemId: string, disc: number) => {
    setItems((prev) => {
      return prev.map((it) => {
        if (it.id === itemId) {
          const safeDisc = Math.max(0, disc);
          return {
            ...it,
            discount: safeDisc,
            total: Math.max(0, it.quantity * it.unitPrice - safeDisc),
          };
        }
        return it;
      });
    });
  };

  // Directly set item unit price
  const handleSetItemUnitPrice = (itemId: string, newPrice: number) => {
    setItems((prev) => {
      return prev.map((it) => {
        if (it.id === itemId) {
          const safePrice = Math.max(0, newPrice);
          return {
            ...it,
            unitPrice: safePrice,
            total: Math.max(0, it.quantity * safePrice - (it.discount || 0)),
          };
        }
        return it;
      });
    });
  };

  // Open mobile/desktop edit item modal (price, discount, row description)
  const handleOpenMobileEditItem = (item: InvoiceItem) => {
    setMobileEditingItem(item);
    setMobileEditUnitPrice(item.unitPrice);
    setMobileEditDiscount(item.discount || 0);
    setMobileEditDescription(item.description || item.notes || '');
  };

  // Save mobile/desktop edit item
  const handleSaveMobileEditItem = () => {
    if (!mobileEditingItem) return;
    const cleanDesc = mobileEditDescription.trim() || undefined;
    setItems((prev) =>
      prev.map((it) => {
        if (it.id === mobileEditingItem.id) {
          const safePrice = Math.max(0, mobileEditUnitPrice);
          const safeDisc =
            settings.enableItemDiscount !== false
              ? Math.max(0, mobileEditDiscount)
              : isEditing
              ? it.discount || 0
              : 0;
          return {
            ...it,
            unitPrice: safePrice,
            discount: safeDisc,
            total: Math.max(0, it.quantity * safePrice - safeDisc),
            description: cleanDesc,
            notes: cleanDesc,
          };
        }
        return it;
      })
    );
    setMobileEditingItem(null);
  };

  // ================= ROW REORDERING & MOVING LOGIC =================
  // Swap two items at indexA and indexB (مثلاً ردیف ۱ به ۲ و ردیف ۲ به ۱ منتقل شود)
  const handleSwapItems = (idxA: number, idxB: number) => {
    if (idxA === idxB || idxA < 0 || idxB < 0 || idxA >= items.length || idxB >= items.length) return;
    setSortOrder('default'); // Prioritize user custom ordering
    setItems((prev) => {
      const list = [...prev];
      const temp = list[idxA];
      list[idxA] = list[idxB];
      list[idxB] = temp;
      return list;
    });
  };

  // Move item from fromIdx to toIdx (مثلاً ردیف ۱ به ردیف ۳ منتقل شود و بقیه ردیف‌ها شیفت شوند)
  const handleMoveItemToPosition = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= items.length || toIdx >= items.length) return;
    setSortOrder('default');
    setItems((prev) => {
      const list = [...prev];
      const [moved] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, moved);
      return list;
    });
  };

  // Move item up (یک ردیف به بالا / جابجایی با ردیف ماقبل)
  const handleMoveItemUp = (idx: number) => {
    if (idx > 0) {
      handleSwapItems(idx, idx - 1);
    }
  };

  // Move item down (یک ردیف به پایین / جابجایی با ردیف مابعد)
  const handleMoveItemDown = (idx: number) => {
    if (idx < items.length - 1) {
      handleSwapItems(idx, idx + 1);
    }
  };

  // Open direct row move / swap dialog
  const handleOpenMoveDialog = (fromIdx: number) => {
    const defaultTarget = fromIdx === 0 && items.length > 1 ? 2 : (fromIdx > 0 ? fromIdx : 1);
    setMoveItemDialog({
      isOpen: true,
      fromIndex: fromIdx,
      targetPosition: defaultTarget,
      mode: 'move',
    });
  };

  // Execute move or swap from dialog
  const handleExecuteMoveDialog = () => {
    const toIdx = moveItemDialog.targetPosition - 1; // convert 1-based position to 0-based index
    if (moveItemDialog.mode === 'move') {
      handleMoveItemToPosition(moveItemDialog.fromIndex, toIdx);
    } else {
      handleSwapItems(moveItemDialog.fromIndex, toIdx);
    }
    setMoveItemDialog((prev) => ({ ...prev, isOpen: false }));
  };

  // Reverse all items order
  const handleReverseItems = () => {
    if (items.length <= 1) return;
    setSortOrder('default');
    setItems((prev) => [...prev].reverse());
  };

  // HTML5 Drag & Drop Handlers
  const handleDragStart = (idx: number) => {
    setDraggedIndex(idx);
  };

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (dragOverIndex !== idx) {
      setDragOverIndex(idx);
    }
  };

  const handleDrop = (toIdx: number) => {
    if (draggedIndex !== null && draggedIndex !== toIdx) {
      handleMoveItemToPosition(draggedIndex, toIdx);
    }
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  // Clear all items
  const handleClearAllItems = async () => {
    if (items.length === 0) return;
    const confirmed = await confirmAction('آیا از حذف کلیه اقلام فاکتور جاری اطمینان دارید؟', {
      title: 'حذف اقلام فاکتور',
      variant: 'danger',
      confirmLabel: 'حذف همه اقلام',
    });
    if (confirmed) {
      setItems([]);
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {}
    }
  };

  // ================= INVOICE NOTES AUTO-BULLET LOGIC =================
  // در اول هر خط یک بولت گذاشته شود؛ زمانی که کاربر در یک خط می‌نویسد و اینتر می‌زند، در اول خط بعد یک بولت قرار داده شود
  const handleNotesKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const textarea = e.currentTarget;
      const { selectionStart, selectionEnd, value } = textarea;

      const before = value.substring(0, selectionStart);
      const after = value.substring(selectionEnd);

      // درج خط جدید به همراه علامت بولت در اول خط
      const bulletNewline = '\n• ';
      const nextValue = before + bulletNewline + after;
      setNotes(nextValue);

      const targetPos = selectionStart + bulletNewline.length;
      setTimeout(() => {
        textarea.setSelectionRange(targetPos, targetPos);
      }, 0);
    }
  };

  const handleNotesFocus = (e: React.FocusEvent<HTMLTextAreaElement>) => {
    // اگر متن توضیحات خالی است، ابتدای خط اول بولت قرار گیرد
    if (!notes || notes.trim() === '') {
      const initial = '• ';
      setNotes(initial);
      setTimeout(() => {
        e.target.setSelectionRange(initial.length, initial.length);
      }, 0);
    }
  };

  const handleNotesChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    let val = e.target.value;
    // اگر کاربر در ابتدای متنی که بولت ندارد شروع به تایپ کرد، بولت به اول خط اضافه شود
    if (val.trim() !== '' && !val.startsWith('• ') && !val.startsWith('•')) {
      val = '• ' + val;
    }
    setNotes(val);
  };

  // تابع یکپارچه‌سازی و افزودن بولت به تمام خطوط توضیحات
  const handleFormatAllLinesWithBullet = () => {
    if (!notes.trim()) {
      setNotes('• ');
      return;
    }
    const formatted = notes
      .split('\n')
      .map((line) => {
        const trimmed = line.trimStart();
        if (!trimmed) return '';
        if (trimmed.startsWith('•')) {
          return trimmed.startsWith('• ') ? line : line.replace('•', '• ');
        }
        return `• ${line}`;
      })
      .join('\n');
    setNotes(formatted);
  };

  // ذخیره اطلاعات فروشنده رسمی (در این فاکتور و ذخیره اختیاری در تنظیمات سیستم)
  const handleSaveOfficialSellerInfo = (saveToGlobalSettings: boolean) => {
    if (saveToGlobalSettings) {
      try {
        const updatedSettings: StoreSettings = {
          ...settings,
          sellerName: officialSellerName.trim() || settings.sellerName,
          storeName: settings.storeName || officialSellerName.trim(),
          economicCode: officialEconomicCode.trim(),
          registrationNumber: officialRegistrationNumber.trim(),
          phone: officialPhone.trim() || settings.phone,
          address: officialAddress.trim() || settings.address,
        };
        StorageService.saveSettings(updatedSettings);
      } catch (err) {
        console.error('Failed to save official seller settings', err);
      }
    }
    setIsOfficialSellerModalOpen(false);
  };

  // Desktop Global Shortcuts
  const handleFinalSubmitRef = React.useRef(handleFinalSubmit);
  handleFinalSubmitRef.current = handleFinalSubmit;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        isCustomerModalOpen ||
        isProductCatalogOpen ||
        isServiceModalOpen ||
        isSettingsModalOpen ||
        isCheckoutModalOpen ||
        saveTypePromptModal.isOpen
      ) {
        return;
      }

      if (e.key === 'F2') {
        e.preventDefault();
        setIsProductCatalogOpen(true);
      } else if (e.key === 'F3') {
        e.preventDefault();
        setIsServiceModalOpen(true);
      } else if (e.key === 'F4') {
        e.preventDefault();
        handleFinalSubmitRef.current(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        setDesktopSidebarTab((prev) => (prev === 'catalog' ? 'checkout' : 'catalog'));
      } else if (e.key === 'F9') {
        e.preventDefault();
        handleFinalSubmitRef.current(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isCustomerModalOpen,
    isProductCatalogOpen,
    isServiceModalOpen,
    isSettingsModalOpen,
    isCheckoutModalOpen,
    saveTypePromptModal.isOpen,
  ]);

  const renderVatControlCard = (compact = false) => (
    <div className={`${compact ? 'p-2.5' : 'p-3'} bg-slate-50 dark:bg-slate-800/70 rounded-xl border ${taxEnabled ? 'border-emerald-300 dark:border-emerald-700/80 bg-emerald-50/40 dark:bg-emerald-950/25' : 'border-slate-200 dark:border-slate-700/80'} space-y-2`}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-[11.5px] font-extrabold text-slate-900 dark:text-slate-100 block">
            مالیات بر ارزش افزوده (فاکتور رسمی)
          </span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400">
            {taxEnabled
              ? `نرخ اعمال‌شده: ${toPersianDigits(safeTaxRate)}٪ (+ ${formatPrice(taxAmount)})`
              : 'غیرفعال — برای صدور رسمی فعال کنید'}
          </span>
        </div>
        <label className="relative inline-flex items-center cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={taxEnabled}
            onChange={(e) => {
              const checked = e.target.checked;
              setTaxEnabled(checked);
              if (checked && safeTaxRate <= 0) {
                setTaxRate(officialTaxPercent);
              }
              setWasAutoTaxApplied(false);
            }}
            className="sr-only peer"
          />
          <div className="w-10 h-5 bg-slate-300 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
        </label>
      </div>

      {taxEnabled && (
        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              درصد ارزش افزوده:
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={safeTaxRate}
                onChange={(e) => {
                  const parsed = parseFloat(e.target.value);
                  const next = Math.min(100, Math.max(0, Number.isNaN(parsed) ? 0 : parsed));
                  setTaxRate(next);
                  setWasAutoTaxApplied(false);
                }}
                className="w-16 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700/80 rounded-lg px-2 py-1 text-center font-black text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 font-mono"
              />
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">٪</span>
              {safeTaxRate !== officialTaxPercent && (
                <button
                  type="button"
                  onClick={() => {
                    setTaxRate(officialTaxPercent);
                    setWasAutoTaxApplied(false);
                  }}
                  className="text-[10px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 px-1.5 py-1 rounded-md hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer shrink-0"
                  title={`بازنشانی به درصد رسمی مصوب (${toPersianDigits(officialTaxPercent)}٪)`}
                >
                  مصوب ({toPersianDigits(officialTaxPercent)}٪)
                </button>
              )}
            </div>
          </div>

          {invoiceType !== 'official' && settings.enableOfficialTemplate !== false && (
            <button
              type="button"
              onClick={() => setInvoiceType('official')}
              className="w-full py-1.5 px-2.5 rounded-lg text-[10.5px] font-bold bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 cursor-pointer transition-colors"
            >
              تنظیم قالب چاپ روی «فاکتور رسمی دارایی»
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="w-full max-w-7xl mx-auto select-none h-full flex flex-col">
      {/* ========================================================================= */}
      {/*                       1. MOBILE VIEW (Screens < lg)                       */}
      {/* ========================================================================= */}
      <div
        id="invoice-builder-mobile-card"
        className="lg:hidden max-w-xl mx-auto w-full flex flex-col bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-700/80 shadow-sm overflow-hidden min-h-[calc(100dvh-5rem)] flex-1"
      >
        {/* ================= 1. TOP HEADER (TWO ROWS ON MOBILE) ================= */}
        <div className="border-b border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 sticky top-0 z-20 shrink-0 shadow-2xs">
          {/* Row 1: Back Button, Hamburger, Title, Invoice # & Type Switcher */}
          <div className="flex items-center justify-between px-3 pt-2.5 pb-2 border-b border-slate-100/80">
            {/* Title & Document Identity */}
            <div className="flex items-center gap-1.5 min-w-0">
              {onToggleSidebar && (
                <button
                  type="button"
                  id="invoice-mobile-hamburger-btn"
                  onClick={onToggleSidebar}
                  title="منوی سایدبار برنامه"
                  aria-label="دکمه همبرگری سایدبار"
                  className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors shrink-0 cursor-pointer active:scale-95"
                >
                  <Menu className="w-4 h-4" />
                </button>
              )}
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  title="بازگشت"
                  className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors shrink-0 cursor-pointer active:scale-95"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              <div className="flex items-center gap-1.5 min-w-0">
                <h1 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 tracking-tight whitespace-nowrap">
                  {isEditing ? 'ویرایش فاکتور فروش' : isProforma ? 'پیش‌فاکتور فروش' : 'صدور فاکتور فروش'}
                </h1>
                <span className="text-[11px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-1.5 py-0.2 rounded-md border border-slate-200/60 dark:border-slate-700/60 shrink-0">
                  #{invoiceNumber}
                </span>
                {isProforma && (
                  <span className="text-[10px] bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-bold px-1.5 py-0.2 rounded-md border border-indigo-200 dark:border-indigo-800/70 shrink-0">
                    پیش‌نویس
                  </span>
                )}
              </div>
            </div>


          </div>

          {/* Row 2: Date, Print Template & Action Buttons */}
          <div className="flex items-center justify-between px-3 py-1.5 bg-slate-50/70 dark:bg-slate-800/60">
            {/* Meta Info: Date */}
            <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 font-medium">
              <button
                type="button"
                onClick={() => setIsDateModalOpen(true)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 active:scale-95 border border-slate-200 dark:border-slate-700/80 hover:border-emerald-400 dark:hover:border-emerald-600 text-slate-700 dark:text-slate-200 hover:text-emerald-800 dark:hover:text-emerald-200 font-bold transition-all cursor-pointer shadow-2xs group"
                title="کلیک برای تغییر تاریخ فاکتور یا پیش‌فاکتور"
              >
                <Calendar className="w-3 h-3 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
                <span className="font-mono font-bold text-slate-800 dark:text-slate-100 group-hover:text-emerald-900">{toPersianDigits(invoiceDate)}</span>
                <Pencil className="w-2.5 h-2.5 text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400" />
              </button>
            </div>

            {/* Quick Actions (Search, Settings, Checkout CTA) */}
            <div className="flex items-center gap-1.5 shrink-0">
              {/* In-Invoice Items Search Toggle */}
              <button
                type="button"
                id="btn-toggle-search-items"
                onClick={() => setIsSearchOpen(!isSearchOpen)}
                title="جستجوی اقلام داخل فاکتور"
                className={`h-7 px-2 rounded-lg flex items-center gap-1 text-[11px] font-bold transition-all cursor-pointer border ${
                  isSearchOpen ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-700/80' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Search className="w-3.5 h-3.5 stroke-[2.2]" />
                <span className="hidden xs:inline">جستجو</span>
              </button>

              {/* Document Settings Button: فقط لوگو چرخ‌دنده بدون نوشته */}
              <button
                type="button"
                id="btn-invoice-settings-options"
                onClick={() => setIsSettingsModalOpen(true)}
                title="مشخصات سند و قالب"
                aria-label="مشخصات سند و قالب"
                className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center transition-all cursor-pointer shrink-0"
              >
                <Settings className="w-3.5 h-3.5 text-slate-700 dark:text-slate-200" />
              </button>

              {/* Continue to checkout top button */}
              <button
                type="button"
                id="btn-invoice-continue-top"
                onClick={handleProceedToCheckout}
                className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-[11px] font-black transition-all cursor-pointer shadow-xs shadow-emerald-600/20 flex items-center gap-1"
                title="تسویه و ثبت فاکتور"
              >
                <span>تسویه</span>
                <ChevronLeft className="w-3.5 h-3.5 stroke-[2.8]" />
              </button>
            </div>
          </div>
        </div>

        {/* Quick In-Invoice Search Input (Collapsible) */}
        {isSearchOpen && (
          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex items-center gap-2 animate-in fade-in">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="جستجو بین اقلام فاکتور..."
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              autoFocus
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* ================= 1.8. OFFICIAL SELLER BANNER (MOBILE) ================= */}
        {invoiceType === 'official' && (
          <div className="px-3.5 py-2.5 bg-gradient-to-r from-emerald-50 dark:from-emerald-950/50 via-teal-50 dark:via-teal-950/40 to-white dark:to-slate-900 border-b-2 border-emerald-300/80 text-xs shrink-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Building2 className="w-3.5 h-3.5" />
                </div>
                <div className="truncate">
                  <span className="text-[10px] text-emerald-800 dark:text-emerald-300 font-bold ml-1">فروشنده رسمی:</span>
                  <span className="font-black text-slate-900 dark:text-slate-100 truncate">
                    {officialSellerName || settings.sellerName || settings.storeName || 'ثبت نشده'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsOfficialSellerModalOpen(true)}
                  className="text-[10px] font-black text-emerald-800 dark:text-emerald-300 hover:text-emerald-950 bg-emerald-100/90 dark:bg-emerald-950/70 hover:bg-emerald-200 dark:hover:bg-emerald-900/70 px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-700/80 shadow-2xs shrink-0 cursor-pointer active:scale-95 transition-all flex items-center gap-1"
                >
                  <Pencil className="w-2.5 h-2.5 text-emerald-700 dark:text-emerald-300" />
                  <span>ویرایش مشخصات</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-2.5 gap-y-1 pt-1.5 border-t border-emerald-200/60 text-[10px] text-slate-600 dark:text-slate-300">
              <div>
                <span className="text-slate-400 ml-1">شماره اقتصادی:</span>
                <b className="font-mono text-slate-800 dark:text-slate-100 font-bold" dir="ltr">
                  {officialEconomicCode || settings.economicCode ? toPersianDigits(officialEconomicCode || settings.economicCode) : 'ثبت نشده'}
                </b>
              </div>
              <div>
                <span className="text-slate-400 ml-1">شماره ثبت:</span>
                <b className="font-mono text-slate-800 dark:text-slate-100 font-bold" dir="ltr">
                  {officialRegistrationNumber || settings.registrationNumber ? toPersianDigits(officialRegistrationNumber || settings.registrationNumber) : (settings.nationalCode ? toPersianDigits(settings.nationalCode) : 'ثبت نشده')}
                </b>
              </div>
              <div>
                <span className="text-slate-400 ml-1">شماره تلفن:</span>
                <b className="font-mono text-slate-800 dark:text-slate-100 font-bold" dir="ltr">
                  {(officialPhone || settings.phone || settings.mobile) ? toPersianDigits(officialPhone || settings.phone || settings.mobile) : 'ثبت نشده'}
                </b>
              </div>
              <div className="truncate">
                <span className="text-slate-400 ml-1">آدرس:</span>
                <span className="text-slate-800 dark:text-slate-100 font-medium truncate" title={officialAddress || settings.address}>
                  {officialAddress || settings.address || 'ثبت نشده'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* ================= 2. SUB-BAR: CUSTOMER SELECTOR & PRICING TIER ================= */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 shrink-0">
          {/* Customer Selection Target */}
          <div
            id="btn-customer-selector"
            onClick={() => setIsCustomerModalOpen(true)}
            className="flex items-center gap-2 cursor-pointer group select-none min-w-0 flex-1"
          >
            <div className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center shrink-0 group-hover:bg-emerald-600 transition-colors shadow-2xs">
              <Contact className="w-4 h-4 stroke-[2]" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-slate-400 font-medium">مشتری:</span>
                <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors truncate">
                  {customerName || 'مشتری متفرقه / گذری'}
                </span>
                {customerPhone && (
                  <span className="text-[11px] text-slate-700 dark:text-slate-200 font-mono font-bold bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200/80 dark:border-slate-700/80" dir="ltr">
                    {customerPhone}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Quick Pricing Tier Toggle (Icon-only: عادی / همکار) */}
            <button
              type="button"
              onClick={() => handleSwitchPricingTier(pricingTier === 'colleague' ? 'regular' : 'colleague')}
              className={`w-8 h-8 rounded-xl border transition-all cursor-pointer flex items-center justify-center shrink-0 ${
                pricingTier === 'colleague'
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={
                pricingTier === 'colleague'
                  ? 'نرخ همکار / عمده فعال است (کلیک برای تغییر به نرخ عادی)'
                  : 'نرخ فروش عادی فعال است (کلیک برای تغییر به نرخ همکار/عمده)'
              }
              aria-label="تغییر سطح قیمت‌گذاری فاکتور"
            >
              {pricingTier === 'colleague' ? (
                <Users className="w-4 h-4 stroke-[2.2]" />
              ) : (
                <User className="w-4 h-4 stroke-[2.2]" />
              )}
            </button>

            {/* Quick Change Customer Button */}
            <button
              type="button"
              onClick={() => setIsCustomerModalOpen(true)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold transition-colors cursor-pointer shrink-0"
            >
              تغییر
            </button>
          </div>
        </div>

        {/* ================= 2.5. MOBILE FAST PRODUCT SEARCH & SCAN BAR ================= */}
        <div className="p-2.5 sm:p-3 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 relative shrink-0">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={mobileProductSearch}
                onChange={(e) => setMobileProductSearch(e.target.value)}
                placeholder="جستجوی سریع نام، کد یا بارکد کالا..."
                className="w-full bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100/70 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-9 pl-8 py-2 text-xs font-medium placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
              />
              {mobileProductSearch && (
                <button
                  type="button"
                  onClick={() => setMobileProductSearch('')}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                  title="پاک کردن جستجو"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              id="btn-mobile-open-catalog-top"
              onClick={() => setIsProductCatalogOpen(true)}
              className="px-2.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1 shrink-0 active:scale-95 shadow-xs cursor-pointer"
              title="مشاهده کاتالوگ انبار"
            >
              <Package className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-[11px]">انبار</span>
            </button>

            <button
              type="button"
              id="btn-mobile-open-service-top"
              onClick={() => setIsServiceModalOpen(true)}
              className="px-2.5 py-2 rounded-xl bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 text-purple-900 dark:text-purple-200 border border-purple-200 dark:border-purple-800/70 font-bold text-xs flex items-center gap-1 shrink-0 active:scale-95 cursor-pointer"
              title="ثبت خدمات یا آیتم متفرقه"
            >
              <Shapes className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              <span className="text-[11px]">خدمات</span>
            </button>
          </div>

          {/* Instant Dropdown Search Results */}
          {mobileProductSearch.trim() && (
            <div className="absolute left-2.5 right-2.5 top-full mt-1.5 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700/80 z-30 overflow-hidden max-h-72 overflow-y-auto animate-in fade-in duration-100">
              {mobileSearchResults.length > 0 ? (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {mobileSearchResults.map((prod) => {
                    const effectivePrice = getEffectiveProductPrice(prod, undefined, pricingTier);
                    const effectiveStock = getProductEffectiveStock(prod);
                    const isOutOfStock = effectiveStock <= 0;
                    const isInList = items.some((it) => it.productId === prod.id);
                    return (
                      <div
                        key={prod.id}
                        onClick={() => {
                          handleToggleCatalogProduct(prod);
                          setMobileProductSearch('');
                        }}
                        className={`px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                          isInList ? 'bg-emerald-50/50 dark:bg-emerald-950/35 active:bg-rose-50/60' : 'active:bg-emerald-50/70 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-[13px] text-slate-900 dark:text-slate-100 truncate">{prod.name}</div>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="font-mono tabular-nums font-bold text-slate-800 dark:text-slate-100">
                              {formatPrice(effectivePrice, '')} {settings.currency}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className={`font-mono tabular-nums ${isOutOfStock ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}`}>
                              {isOutOfStock ? 'ناموجود' : `موجودی ${toPersianDigits(effectiveStock)}`}
                            </span>
                            {prod.code && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span dir="ltr" className="text-slate-400 font-mono tabular-nums">
                                  {toPersianDigits(prod.code)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <span
                          className={`w-9 h-9 text-white rounded-xl shrink-0 flex items-center justify-center transition-colors ${
                            isInList ? 'bg-emerald-600 active:bg-rose-600' : 'bg-slate-900 active:bg-emerald-600'
                          }`}
                        >
                          {isInList ? (
                            <Check className="w-4 h-4 stroke-[2.5]" />
                          ) : (
                            <Plus className="w-4 h-4 stroke-[2.5]" />
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="truncate">کالایی با «{mobileProductSearch.trim()}» یافت نشد</span>
                  {canEditCatalogProducts && (
                    <button
                      type="button"
                      onClick={() => {
                        const term = mobileProductSearch.trim();
                        setMobileProductSearch('');
                        handleOpenCreateCatalogProduct(term);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-bold text-[11px] shrink-0 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>تعریف کالا</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>



        {/* Error banner */}
        {errorMessage && (
          <div className="mx-3 my-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300 text-xs flex items-center gap-2 animate-in fade-in shrink-0">
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
            <span className="flex-1">{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage('')}
              className="text-rose-400 hover:text-rose-600 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* ================= 3. CENTER / ITEMS LIST AREA ================= */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 flex flex-col justify-start">
          {displayedItems.length === 0 ? (
            /* INTERACTIVE FRIENDLY EMPTY STATE */
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4 space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center shadow-xs">
                <ShoppingBag className="w-8 h-8 stroke-[1.5]" />
              </div>

              <div className="space-y-1 max-w-xs">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-100">
                  فاکتور فروش در حال حاضر خالی است
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  با دکمه‌های زیر یا جستجوی سریع نام کالا، اقلام را به این فاکتور اضافه فرمایید.
                </p>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap justify-center w-full max-w-xs pt-2">
                <button
                  type="button"
                  id="btn-mobile-empty-catalog"
                  onClick={() => setIsProductCatalogOpen(true)}
                  className="flex-1 py-2.5 px-3 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 active:scale-95 text-white font-extrabold text-xs rounded-xl shadow-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                >
                  <Package className="w-4 h-4 text-emerald-400" />
                  <span>انتخاب کالا از انبار</span>
                </button>

                <button
                  type="button"
                  id="btn-mobile-empty-service"
                  onClick={() => setIsServiceModalOpen(true)}
                  className="py-2.5 px-3 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 active:scale-95 text-purple-900 dark:text-purple-200 font-extrabold text-xs rounded-xl border border-purple-200 dark:border-purple-800/70 flex items-center justify-center gap-1 cursor-pointer transition-all"
                >
                  <Shapes className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  <span>آیتم خدماتی</span>
                </button>
              </div>
            </div>
          ) : (
            /* ITEMS CARDS LIST */
            <div className="space-y-2.5 pb-2">
              {items.length > 1 && (
                <div className="flex items-center justify-between gap-2 px-1 pb-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 font-bold">
                    <span>اقلام فاکتور:</span>
                    <span className="font-extrabold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md font-mono">
                      {toPersianDigits(items.length)} قلم
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsReorderModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-extrabold text-xs border border-indigo-200/80 dark:border-indigo-800/70 active:scale-95 transition-all cursor-pointer shadow-2xs"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>جابجایی و ترتیب ردیف‌ها</span>
                  </button>
                </div>
              )}
              {displayedItems.map((item, idx) => {
                const isService = !item.productId;
                const realIdx = items.findIndex((it) => it.id === item.id);
                const actualIndex = realIdx !== -1 ? realIdx : idx;
                const isDraggingThis = draggedIndex === actualIndex;
                const isDragOverThis = dragOverIndex === actualIndex;
                return (
                  <div
                    key={item.id || idx}
                    draggable={items.length > 1}
                    onDragStart={() => handleDragStart(actualIndex)}
                    onDragOver={(e) => handleDragOver(e, actualIndex)}
                    onDrop={() => handleDrop(actualIndex)}
                    onDragEnd={handleDragEnd}
                    className={`${
                      idx % 2 === 1 ? 'bg-slate-50/90 dark:bg-slate-800/70' : 'bg-white dark:bg-slate-900'
                    } ${isDraggingThis ? 'opacity-40 border-dashed border-2 border-indigo-400' : ''} ${
                      isDragOverThis && !isDraggingThis ? 'border-t-2 border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30' : ''
                    } rounded-2xl border border-slate-200/90 dark:border-slate-700/80 p-3 shadow-2xs hover:border-slate-300 transition-all space-y-2.5`}
                  >
                    {/* Top Header Row of Mobile Card: Row Badge, Reorder controls & Delete */}
                    <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800 gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenMoveDialog(actualIndex)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 font-black text-xs border border-slate-200 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700 cursor-pointer transition-all active:scale-95 shadow-2xs"
                          title="کلیک جهت انتقال به ردیف دیگر (مثلا ردیف ۱ به ۳) یا تعویض جایگاه"
                        >
                          <span>ردیف {toPersianDigits(actualIndex + 1)}</span>
                          <ArrowUpDown className="w-2.5 h-2.5 text-slate-400" />
                        </button>

                        {items.length > 1 && (
                          <div className="flex items-center gap-0.5 bg-slate-100/90 dark:bg-slate-800/90 rounded-lg p-0.5 border border-slate-200/60 dark:border-slate-700/60">
                            <button
                              type="button"
                              disabled={actualIndex === 0}
                              onClick={() => handleMoveItemUp(actualIndex)}
                              className="w-6 h-6 flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-indigo-600 disabled:opacity-20 cursor-pointer"
                              title="انتقال به ردیف بالا"
                            >
                              <ChevronUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={actualIndex === items.length - 1}
                              onClick={() => handleMoveItemDown(actualIndex)}
                              className="w-6 h-6 flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-indigo-600 disabled:opacity-20 cursor-pointer"
                              title="انتقال به ردیف پایین"
                            >
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Action buttons: Description/Edit button & Delete button */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenRowDescription(item)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/60 text-slate-600 dark:text-slate-300 hover:text-amber-800 dark:hover:text-amber-200 border border-slate-200/80 dark:border-slate-700/80 hover:border-amber-300 dark:hover:border-amber-700 font-bold text-[11px] transition-all cursor-pointer shadow-2xs active:scale-95"
                          title={item.description ? 'ویرایش توضیح ردیف (چاپ و PDF)' : 'افزودن توضیح ردیف (چاپ و PDF)'}
                        >
                          <FileText className={`w-3.5 h-3.5 ${item.description ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}`} />
                          <span>{item.description ? 'توضیح' : 'افزودن توضیح'}</span>
                        </button>

                        {/* Delete Item Button */}
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          className="text-slate-300 hover:text-rose-500 p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer shrink-0"
                          title="حذف ردیف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Product Name & Unit Price Row (قیمت واحد روبروی نام کالا) */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap min-w-0 flex-1">
                        <span className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm truncate">
                          {item.productName}
                        </span>
                        {isService ? (
                          <span className="text-[10px] bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 font-bold px-1.5 py-0.5 rounded-md border border-amber-200 dark:border-amber-800/70 shrink-0">
                            خدماتی / بدون کالا
                          </span>
                        ) : item.productCode ? (
                          <span className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold px-1.5 py-0.5 rounded-md font-mono shrink-0" dir="ltr">
                            #{item.productCode}
                          </span>
                        ) : null}
                        {item.variantName && (
                          <span className="text-[10px] bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300 font-bold px-1.5 py-0.5 rounded-md border border-purple-200 dark:border-purple-800/70 flex items-center gap-1 shrink-0">
                            <Layers className="w-3 h-3 text-purple-600 dark:text-purple-400" />
                            <span>{item.variantName}</span>
                          </span>
                        )}
                      </div>

                      {/* Unit Price Button (روبروی نام کالا) */}
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 shrink-0">
                        <span className="text-slate-400 font-medium">قیمت واحد:</span>
                        <button
                          type="button"
                          onClick={() => handleOpenMobileEditItem(item)}
                          className="font-bold text-slate-800 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-300 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 px-2 py-0.5 rounded-lg border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-300 dark:hover:border-emerald-700 flex items-center gap-1 transition-all cursor-pointer shadow-2xs active:scale-95"
                          title="کلیک جهت ویرایش قیمت، تخفیف یا توضیحات این ردیف"
                        >
                          <span>{formatPrice(item.unitPrice, '')}</span>
                          <Pencil className="w-2.5 h-2.5 text-slate-400 hover:text-emerald-600" />
                        </button>
                        {item.unit && <span className="text-slate-400 font-normal">({item.unit})</span>}
                      </div>
                    </div>

                    {/* Item Description (نمایش توضیحات ثبت‌شده ردیف جهت چاپ و PDF) */}
                    {item.description && (
                      <div 
                        onClick={() => handleOpenRowDescription(item)}
                        className="mt-1.5 flex items-start gap-1.5 text-[11px] text-slate-700 dark:text-slate-200 bg-amber-50/80 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 rounded-xl px-2.5 py-1.5 cursor-pointer hover:bg-amber-100/70 dark:hover:bg-amber-900/50 transition-colors"
                        title="کلیک برای ویرایش توضیح چاپ"
                      >
                        <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <span className="font-bold text-amber-800 dark:text-amber-300 text-[10px] ml-1">توضیح چاپ:</span>
                          <span className="text-slate-700 dark:text-slate-200 leading-tight break-words">{item.description}</span>
                        </div>
                      </div>
                    )}

                    {/* Quantity & Row Total Bar */}
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                      {/* Quantity Input (بدون دکمه‌های منفی و مثبت) */}
                      <div className="flex items-center gap-1.5 bg-slate-100/90 dark:bg-slate-800/90 px-2.5 py-1.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80 shadow-2xs">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">تعداد:</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={item.quantity === 0 ? '' : toPersianDigits(item.quantity)}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const clean = toEnglishDigits(e.target.value).replace(/\D/g, '');
                            if (clean === '') {
                              handleSetQuantity(item.id, 0);
                            } else {
                              const val = parseInt(clean, 10);
                              handleSetQuantity(item.id, val);
                            }
                          }}
                          onBlur={(e) => {
                            const clean = toEnglishDigits(e.target.value).replace(/\D/g, '');
                            const val = parseInt(clean, 10);
                            if (!val || val < 1) {
                              handleSetQuantity(item.id, 1);
                            }
                          }}
                          className="w-14 h-7 text-center text-xs font-black text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700/80 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 focus:outline-none transition-all shadow-2xs"
                          title="تعداد کالا"
                          placeholder="۱"
                        />
                        {item.unit && <span className="text-[11px] text-slate-600 dark:text-slate-300 font-bold">{item.unit}</span>}
                      </div>

                      {/* Row Total */}
                      <div className="flex flex-col items-end">
                        <span className="text-[10px] text-slate-400 font-bold">مجموع ردیف</span>
                        <span className="text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400 font-mono" dir="ltr">
                          {formatPrice(item.total, '')}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ================= 4. BOTTOM DOCK (ACTION BUTTONS) ================= */}
        <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 space-y-2.5 shrink-0 shadow-lg shadow-slate-900/5">
          {/* Quick Summary row if items exist */}
          {items.length > 0 && (
            <div className="flex items-center justify-between text-xs px-1 text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-400">اقلام:</span>
                <span className="font-black bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-2 py-0.5 rounded-md font-mono">
                  {toPersianDigits(items.length)} قلم ({toPersianDigits(items.reduce((s, it) => s + it.quantity, 0))} واحد)
                </span>
              </div>
              {totalDiscount > 0 && (
                <span className="text-[10px] sm:text-[11px] font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 px-2 py-0.5 rounded-md border border-rose-200 dark:border-rose-800/70">
                  تخفیف: {formatPrice(totalDiscount)}
                </span>
              )}
              <button
                type="button"
                onClick={handleClearAllItems}
                className="text-[11px] text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 font-medium flex items-center gap-1 cursor-pointer transition-colors"
                title="پاک کردن همه اقلام"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>پاکسازی</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {/* Button 1 (Right in RTL): انتخاب کالا */}
            <button
              type="button"
              id="btn-dock-select-product"
              onClick={() => setIsProductCatalogOpen(true)}
              className="bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 active:scale-97 text-white rounded-2xl py-2.5 sm:py-3 px-3 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs"
            >
              <div className="w-6 h-6 rounded-lg bg-white/20 text-white flex items-center justify-center shrink-0">
                <Package className="w-4 h-4 stroke-[2.2]" />
              </div>
              <span className="text-xs sm:text-sm font-extrabold">
                انتخاب کالا
              </span>
            </button>

            {/* Button 2 (Left in RTL): آیتم خدماتی */}
            <button
              type="button"
              id="btn-dock-service-item"
              onClick={() => setIsServiceModalOpen(true)}
              className="bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/90 active:scale-97 border border-slate-200 dark:border-slate-700/80 rounded-2xl py-2.5 sm:py-3 px-3 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-0.5 text-slate-800 dark:text-slate-100 font-black text-xs shrink-0">
                <span>▲</span>
                <span>■</span>
                <span>●</span>
              </div>
              <span className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-100">
                آیتم خدماتی
              </span>
            </button>
          </div>

          {/* ================= 5. FULL-WIDTH BLUE TOTAL BANNER BUTTON ================= */}
          <button
            type="button"
            id="btn-invoice-total-footer"
            onClick={handleProceedToCheckout}
            className="w-full bg-[#1877f2] hover:bg-blue-600 active:scale-99 text-white rounded-2xl py-3 px-4 shadow-md shadow-blue-500/25 flex items-center justify-between transition-all cursor-pointer"
          >
            {/* Right side in RTL: < ادامه و تسویه فاکتور */}
            <div className="flex items-center gap-1.5">
              <ChevronLeft className="w-5 h-5 stroke-[2.8]" />
              <span className="text-xs sm:text-sm font-black tracking-tight">
                ادامه و تسویه فاکتور
              </span>
            </div>

            {/* Left side: Total Price */}
            <div className="text-sm sm:text-base font-black tracking-wide" dir="ltr">
              {formatPrice(finalTotal)}
            </div>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/*                      2. DESKTOP VIEW (Screens >= lg)                      */}
      {/* ========================================================================= */}
      <div className="hidden lg:flex flex-col min-h-[calc(100vh-5rem)] bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-700/80 shadow-xl overflow-hidden">
        {/* DESKTOP HEADER */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 px-6 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 sticky top-0 z-20 shadow-2xs">
          {/* Document Title & Meta Information */}
          <div className="flex items-center gap-3.5 min-w-0">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                title="بازگشت به داشبورد"
                className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer shrink-0 active:scale-95"
              >
                <ArrowRight className="w-4.5 h-4.5" />
              </button>
            )}
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
                  {isEditing ? 'ویرایش فاکتور فروش' : isProforma ? 'پیش‌فاکتور فروش' : 'صدور فاکتور فروش'}
                </h1>
                <span className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-2.5 py-1 rounded-lg font-['Vazirmatn'] text-[11px] font-bold border border-slate-200/60 dark:border-slate-700/60">
                  <span className="text-slate-400 font-normal">شماره:</span>
                  <span>{toPersianDigits(invoiceNumber)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsDateModalOpen(true)}
                  className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 active:scale-95 text-slate-800 dark:text-slate-100 hover:text-emerald-900 dark:hover:text-emerald-200 px-2.5 py-1 rounded-lg font-['Vazirmatn'] text-[11px] font-bold border border-slate-200 dark:border-slate-700/80 hover:border-emerald-400 dark:hover:border-emerald-600 shadow-2xs transition-all cursor-pointer group"
                  title="کلیک برای تغییر تاریخ صدور فاکتور / پیش‌فاکتور"
                >
                  <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
                  <span className="text-slate-500 dark:text-slate-400 font-normal">تاریخ:</span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-300 font-extrabold">{toPersianDigits(invoiceDate)}</span>
                  <Pencil className="w-3 h-3 text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
                </button>
                {isProforma && (
                  <span className="text-[11px] bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-bold px-2 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800/70">
                    پیش‌نویس (بدون کسر از موجودی)
                  </span>
                )}
                {/* دکمه مشخصات سند و قالب: فقط به صورت یک لوگوی چرخ‌دنده بدون نوشته در سمت مقابل */}
                <button
                  type="button"
                  id="btn-desktop-doc-settings"
                  onClick={() => setIsSettingsModalOpen(true)}
                  className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/90 active:scale-95 border border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-all cursor-pointer shadow-2xs shrink-0"
                  title="مشخصات سند و قالب فاکتور"
                  aria-label="مشخصات سند و قالب"
                >
                  <Settings className="w-4.5 h-4.5 text-slate-700 dark:text-slate-200" />
                </button>
              </div>
            </div>
          </div>


        </div>

        {/* Tax Notification Toast Banner */}
        {taxToast && (
          <div className="mx-5 mt-3 p-3 bg-emerald-600 text-white rounded-xl shadow-md flex items-center justify-between text-xs font-bold animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-white shrink-0" />
              <span>{taxToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setTaxToast('')}
              className="text-white/80 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* DESKTOP WORKSTATION BODY */}
        <div className="grid grid-cols-12 gap-5 p-5 bg-slate-50/70 dark:bg-slate-800/60 flex-1">
          {/* RIGHT COLUMN: INVOICE TABLE & FAST ADD (Col Span 8) */}
          <div className="col-span-8 flex flex-col gap-4">
            {/* اطلاعات و مشخصات فروشنده رسمی در بالای فاکتور رسمی */}
            {invoiceType === 'official' && (
              <div className="bg-gradient-to-r from-emerald-50 dark:from-emerald-950/50 via-teal-50/50 dark:via-teal-950/40 to-white dark:to-slate-900 rounded-2xl p-4 border-2 border-emerald-300/80 dark:border-emerald-800/80 shadow-2xs space-y-3">
                <div className="flex items-center justify-between border-b border-emerald-200/70 dark:border-emerald-800/60 pb-2.5 flex-wrap gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                      <Building2 className="w-4.5 h-4.5" />
                    </div>
                    <div>
                      <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>اطلاعات فروشنده رسمی (فاکتور رسمی دارایی)</span>
                        <span className="text-[10px] bg-emerald-600 text-white px-2 py-0.5 rounded-md font-bold">
                          درج در بالای فاکتور
                        </span>
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        مشخصات فروشنده رسمی طبق قوانین مالیاتی که در سربرگ و بالای فاکتور رسمی ثبت و چاپ می‌گردد.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsOfficialSellerModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black transition-all cursor-pointer shadow-xs active:scale-95"
                      title="ویرایش سریع مشخصات فروشنده رسمی برای این فاکتور یا تنظیمات"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>ویرایش اطلاعات فروشنده</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsSettingsModalOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 hover:border-emerald-300 dark:hover:border-emerald-700 text-xs font-bold transition-all cursor-pointer shadow-2xs active:scale-95"
                      title="باز کردن پنل تنظیمات کامل فروشگاه"
                    >
                      <span>تنظیمات</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                  {/* نام فروشنده */}
                  <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold mb-0.5">نام فروشنده / شرکت:</span>
                    <span className="font-black text-slate-900 dark:text-slate-100 truncate block" title={officialSellerName || settings.sellerName || settings.storeName}>
                      {officialSellerName || settings.sellerName || settings.storeName || 'ثبت نشده'}
                    </span>
                  </div>

                  {/* شماره اقتصادی */}
                  <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold mb-0.5">شماره اقتصادی:</span>
                    <span className="font-black text-slate-900 dark:text-slate-100 font-mono truncate block" dir="ltr">
                      {officialEconomicCode || settings.economicCode ? toPersianDigits(officialEconomicCode || settings.economicCode) : 'ثبت نشده'}
                    </span>
                  </div>

                  {/* شماره ثبت */}
                  <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold mb-0.5">شماره ثبت / مجوز:</span>
                    <span className="font-black text-slate-900 dark:text-slate-100 font-mono truncate block" dir="ltr">
                      {officialRegistrationNumber || settings.registrationNumber ? toPersianDigits(officialRegistrationNumber || settings.registrationNumber) : (settings.nationalCode ? toPersianDigits(settings.nationalCode) : 'ثبت نشده')}
                    </span>
                  </div>

                  {/* شماره تلفن */}
                  <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold mb-0.5">شماره تلفن:</span>
                    <span className="font-black text-slate-900 dark:text-slate-100 font-mono truncate block" dir="ltr">
                      {(officialPhone || settings.phone || settings.mobile) ? toPersianDigits(officialPhone || settings.phone || settings.mobile) : 'ثبت نشده'}
                    </span>
                  </div>

                  {/* آدرس */}
                  <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50 shadow-2xs col-span-2 sm:col-span-1 lg:col-span-1">
                    <span className="text-[10px] text-slate-400 block font-bold mb-0.5">آدرس و نشانی:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate block text-[11px]" title={`${officialAddress || settings.address || 'ثبت نشده'} ${settings.postalCode ? `(کدپستی: ${settings.postalCode})` : ''}`}>
                      {officialAddress || settings.address || 'ثبت نشده'}
                    </span>
                  </div>
                </div>

                {(!officialEconomicCode && !settings.economicCode || !officialRegistrationNumber && !settings.registrationNumber || !officialAddress && !settings.address) && (
                  <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50/90 dark:bg-amber-950/50 border border-amber-200/90 rounded-xl px-3 py-1.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>توجه: برخی از مشخصات رسمی فروشنده (کد اقتصادی، شماره ثبت یا آدرس) خالی است.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsOfficialSellerModalOpen(true)}
                      className="text-amber-900 dark:text-amber-200 font-black underline hover:text-amber-700 dark:hover:text-amber-300 cursor-pointer text-xs shrink-0"
                    >
                      تکمیل سریع اطلاعات
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 1. Customer Selection Card & Automatic Pricing Tier Switcher */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/90 dark:border-slate-700/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 flex items-center justify-center shrink-0 shadow-2xs">
                  <Contact className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-slate-400 font-medium">طرف‌حساب فاکتور:</span>
                    <span className="text-sm font-black text-slate-900 dark:text-slate-100 truncate">
                      {customerName || 'مشتری متفرقه / گذری (نقدی)'}
                    </span>
                    {pricingTier === 'colleague' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-black border border-indigo-200 dark:border-indigo-800/70">
                        همکار / عمده
                      </span>
                    )}
                    {customerPhone && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-mono font-bold border border-slate-200/80 dark:border-slate-700/80 shadow-2xs" dir="ltr">
                        {customerPhone}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end md:self-auto flex-wrap">
                {/* Pricing Tier Segmented Switcher (Icon-Only for Decluttered UI) */}
                <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/80 gap-0.5 h-[33.6px]">
                  <button
                    type="button"
                    onClick={() => handleSwitchPricingTier('regular')}
                    title="نرخ فروش عادی (مصرف‌کننده)"
                    aria-label="نرخ فروش عادی"
                    className={`w-[30px] h-[26px] rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                      pricingTier === 'regular'
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    <User className="w-4 h-4 stroke-[2.2]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchPricingTier('colleague')}
                    title="نرخ فروش همکار / عمده"
                    aria-label="نرخ فروش همکار / عمده"
                    className={`w-[30px] h-[26px] pr-0 mr-[2px] rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                      pricingTier === 'colleague'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300'
                    }`}
                  >
                    <Users className="w-4 h-4 stroke-[2.2]" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsNewCustomerFormOpen(false);
                    setIsCustomerModalOpen(true);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-white dark:hover:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200 transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs hover:shadow-xs active:scale-95"
                >
                  <User className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <span>انتخاب / تغییر مشتری</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsNewCustomerFormOpen(true);
                    setIsCustomerModalOpen(true);
                  }}
                  className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white transition-all flex items-center justify-center cursor-pointer shadow-xs active:scale-95 shrink-0"
                  title="تعریف مشتری جدید"
                  aria-label="تعریف مشتری جدید"
                >
                  <UserPlus className="w-4 h-4 text-emerald-400 stroke-[2.2]" />
                </button>
              </div>
            </div>

            {/* 2. Fast Item Addition Toolbar (Optimized Layout for High-Productivity POS) */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col gap-3">
              {/* Top Row: Fast Search Bar + Direct Actions */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                {/* Search & Barcode Input with Autocomplete */}
                <div className="relative flex-1 min-w-[280px]">
                  <div className="relative flex items-center">
                    <ScanLine className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute right-3.5 pointer-events-none" />
                    <input
                      type="text"
                      value={desktopFastSearch}
                      onChange={(e) => setDesktopFastSearch(e.target.value)}
                      onKeyDown={handleDesktopFastSearchKeyDown}
                      placeholder="جستجوی سریع کالا / اسکن بارکد (نام، کد یا بارکد)... [Enter برای ثبت مستقیم]"
                      className="w-full bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100/60 dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-10 pl-9 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                    />
                    {desktopFastSearch && (
                      <button
                        type="button"
                        onClick={() => setDesktopFastSearch('')}
                        className="absolute left-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                        title="پاک کردن جستجو"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Autocomplete Dropdown */}
                  {desktopFastSearchResults.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 p-2 z-40 space-y-1 divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto animate-in fade-in zoom-in-98 duration-100">
                      <div className="px-2.5 py-1.5 text-[11px] font-black text-slate-500 dark:text-slate-400 flex items-center justify-between bg-slate-50 dark:bg-slate-800/70 rounded-lg">
                        <span>کالاهای منطبق با جستجو ({toPersianDigits(desktopFastSearchResults.length)} قلم):</span>
                        <span className="text-[10px] text-slate-400">کلید Enter یا کلیک برای افزودن به فاکتور</span>
                      </div>
                      {desktopFastSearchResults.map((prod) => (
                        <div
                          key={prod.id}
                          onClick={() => {
                            if (prod.hasVariants && prod.variants && prod.variants.length > 0) {
                              setVariantPickerProduct(prod);
                            } else {
                              handleAddProduct(prod);
                            }
                            setDesktopFastSearch('');
                          }}
                          className="p-2.5 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/60 rounded-xl flex items-center justify-between gap-3 cursor-pointer transition-colors group"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="font-black text-xs text-slate-900 dark:text-slate-100 group-hover:text-emerald-800 dark:group-hover:text-emerald-300 transition-colors">
                              {prod.name}
                            </div>
                            <div className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 flex-wrap">
                              {prod.code && <span className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.2 rounded text-slate-700 dark:text-slate-200">#{prod.code}</span>}
                              {prod.barcode && <span className="font-mono text-slate-400">بارکد: {prod.barcode}</span>}
                              <span>•</span>
                              <span>موجودی: <b className="text-slate-800 dark:text-slate-100">{toPersianDigits(getProductEffectiveStock(prod))} {prod.unit || ''}</b></span>
                              <span>•</span>
                              <span className="text-emerald-700 dark:text-emerald-300 font-extrabold">{formatPrice(prod.sellPrice)}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="px-3 py-1.5 bg-emerald-600 group-hover:bg-emerald-700 text-white text-[11px] font-black rounded-lg shrink-0 flex items-center gap-1 shadow-xs cursor-pointer active:scale-95"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>افزودن</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Primary Action Buttons */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    id="btn-desktop-open-catalog"
                    onClick={() => setIsProductCatalogOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-black text-xs flex items-center gap-2 transition-all shadow-xs cursor-pointer active:scale-95"
                  >
                    <Package className="w-4 h-4 text-emerald-400" />
                    <span>+ کاتالوگ انبار</span>
                    <kbd className="px-1.5 py-0.5 bg-white/20 rounded text-[10px] font-mono">F2</kbd>
                  </button>

                  <button
                    type="button"
                    id="btn-desktop-open-service"
                    onClick={() => setIsServiceModalOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 text-purple-900 dark:text-purple-200 border border-purple-200 dark:border-purple-800/70 font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  >
                    <Shapes className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    <span>+ ثبت خدمات</span>
                    <kbd className="px-1.5 py-0.5 bg-purple-200 dark:bg-purple-950/80 text-purple-900 dark:text-purple-200 rounded text-[10px] font-mono">F3</kbd>
                  </button>
                </div>
              </div>


            </div>

            {/* 3. Invoice Items POS Table */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex-1 flex flex-col overflow-hidden">
              {items.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-12 text-center">
                  <div className="w-20 h-20 rounded-3xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mb-4">
                    <ShoppingBag className="w-10 h-10 stroke-[1.4]" />
                  </div>
                  <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100 mb-1">
                    فاکتور در حال حاضر خالی است
                  </h3>
                  <p className="text-xs text-slate-400 max-w-md mb-6 leading-relaxed">
                    برای شروع، از کاتالوگ سریع در پنل سمت چپ روی کالا کلیک کنید، یا از دکمه «+ انتخاب کالا از کاتالوگ» استفاده فرمایید.
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setIsProductCatalogOpen(true)}
                      className="px-4 py-2.5 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <Package className="w-4 h-4" />
                      <span>مشاهده و انتخاب از انبار کالا</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsServiceModalOpen(true)}
                      className="px-4 py-2.5 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800/70 text-purple-800 dark:text-purple-300 font-bold text-xs rounded-xl transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <Shapes className="w-4 h-4" />
                      <span>ثبت هزینه یا خدمات</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col">
                  {/* Table Container - Fits 100% inside card with NO scrollbars */}
                  <div className="w-full overflow-hidden">
                    <table className="w-full table-fixed text-right border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100/95 dark:bg-slate-800/95 text-slate-700 dark:text-slate-200 font-black border-b border-slate-200 dark:border-slate-700/80 select-none shadow-2xs">
                          <th className="py-2.5 px-1 text-center w-[6%] text-[11px] font-black">ردیف</th>
                          <th className="py-2.5 px-1 text-center w-[9%] text-[11px] font-black">کد کالا</th>
                          <th className="py-2.5 px-3 text-right w-[40.6%] text-xs font-black">شرح کالا یا خدمت</th>
                          <th className="py-2.5 px-2 text-right w-[14%] whitespace-nowrap text-[11px] font-black">قیمت واحد ({settings.currency || 'تومان'})</th>
                          <th className="py-2.5 px-1 text-center whitespace-nowrap text-[11px] font-black" style={{ width: '118px', textAlign: 'center' }}>تعداد / مقدار</th>
                          <th className="py-2.5 px-2 text-right w-[15.4%] whitespace-nowrap text-[11px] font-black">مبلغ کل ({settings.currency || 'تومان'})</th>
                          <th className="py-2.5 p-0 text-center w-[4%]" title="حذف"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-800 dark:text-slate-100">
                        {displayedItems.map((item, idx) => {
                          const prod = products.find((p) => p.id === item.productId);
                          const rowIsService = !item.productId || isServiceItem(item, products);
                          const availableStock = prod ? getAvailableStockForItem(prod, item.variantId) : 0;
                          const isShortage = Boolean(prod && !rowIsService && !isProforma && item.quantity > availableStock);
                          const realIdx = items.findIndex((it) => it.id === item.id);
                          const actualIndex = realIdx !== -1 ? realIdx : idx;
                          const isDraggingThis = draggedIndex === actualIndex;
                          const isDragOverThis = dragOverIndex === actualIndex;
                          return (
                            <tr
                              key={item.id}
                              draggable={items.length > 1}
                              onDragStart={() => handleDragStart(actualIndex)}
                              onDragOver={(e) => handleDragOver(e, actualIndex)}
                              onDrop={() => handleDrop(actualIndex)}
                              onDragEnd={handleDragEnd}
                              className={`${
                                idx % 2 === 1 ? 'bg-slate-50/85 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'
                              } ${isDraggingThis ? 'opacity-40 bg-indigo-50 dark:bg-indigo-950/50 border-dashed border-2 border-indigo-400' : ''} ${
                                isDragOverThis && !isDraggingThis ? 'border-t-2 border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30' : ''
                              } hover:bg-slate-100/75 dark:hover:bg-slate-800/80 transition-all group/row`}
                            >
                              {/* Index & Reorder Controls */}
                              <td className="py-2.5 px-1 text-center w-[6%]">
                                <div className="flex items-center justify-center gap-0.5">
                                  {items.length > 1 && (
                                    <span
                                      className="text-slate-300 group-hover/row:text-slate-500 cursor-grab active:cursor-grabbing p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors hidden sm:inline-block"
                                      title="کشیدن و رها کردن برای تغییر ترتیب ردیف"
                                    >
                                      <GripVertical className="w-3 h-3" />
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleOpenMoveDialog(actualIndex)}
                                    className="min-w-5 h-5 px-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 font-black text-[11px] border border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700 flex items-center justify-center transition-all cursor-pointer shadow-2xs active:scale-95"
                                    title="کلیک جهت انتقال به ردیف دیگر یا تعویض جایگاه ردیف‌ها"
                                  >
                                    {toPersianDigits(actualIndex + 1)}
                                  </button>
                                  {items.length > 1 && (
                                    <div className="flex flex-col gap-0.5 hidden xl:flex">
                                      <button
                                        type="button"
                                        disabled={actualIndex === 0}
                                        onClick={() => handleMoveItemUp(actualIndex)}
                                        className="w-3.5 h-3.5 rounded flex items-center justify-center text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 disabled:opacity-20 disabled:hover:text-slate-400 disabled:hover:bg-transparent transition-all cursor-pointer"
                                        title="یک ردیف به بالا"
                                      >
                                        <ChevronUp className="w-2.5 h-2.5 stroke-[2.5]" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={actualIndex === items.length - 1}
                                        onClick={() => handleMoveItemDown(actualIndex)}
                                        className="w-3.5 h-3.5 rounded flex items-center justify-center text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 disabled:opacity-20 disabled:hover:text-slate-400 disabled:hover:bg-transparent transition-all cursor-pointer"
                                        title="یک ردیف به پایین"
                                      >
                                        <ChevronDown className="w-2.5 h-2.5 stroke-[2.5]" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </td>

                              {/* Product Code */}
                              <td className="py-2.5 px-1 text-center text-slate-500 dark:text-slate-400 font-mono text-[11px] w-[9%] truncate" dir="ltr" title={item.productCode || '-'}>
                                {item.productCode || '-'}
                              </td>

                              {/* Item name and variant */}
                              <td className="py-2.5 px-3 w-[40.6%] overflow-hidden">
                                <div className="font-extrabold text-slate-900 dark:text-slate-100 text-xs flex items-center gap-1.5 flex-wrap">
                                  <span className="truncate max-w-[240px] xl:max-w-[340px]" title={item.productName}>
                                    {item.productName}
                                  </span>
                                  {/* علامت مداد در جلوی نام کالا جهت افزودن یا ویرایش توضیحات ردیف */}
                                  <button
                                    type="button"
                                    onClick={() => handleOpenRowDescription(item)}
                                    className={`inline-flex items-center justify-center p-1 rounded-md transition-all cursor-pointer shrink-0 ${
                                      item.description
                                        ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 hover:text-amber-800 dark:hover:text-amber-200 border border-amber-200 dark:border-amber-800/70 shadow-2xs'
                                        : 'text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-200/60 dark:border-slate-700/60 hover:border-emerald-300 dark:hover:border-emerald-700'
                                    }`}
                                    title={item.description ? 'ویرایش توضیح این ردیف (چاپ و PDF)' : 'افزودن توضیح برای این ردیف (چاپ و PDF)'}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  {isShortage && (
                                    <span className="text-[10px] bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-bold px-1.5 py-0.2 rounded shrink-0" title="موجودی انبار کمتر از این مقدار است">
                                      کسری موجودی
                                    </span>
                                  )}
                                </div>
                                {item.variantName && (
                                  <span className="text-[10px] bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 font-bold px-1.5 py-0.5 rounded border border-purple-200 dark:border-purple-800/70 inline-block mt-0.5 truncate max-w-full">
                                    تنوع: {item.variantName}
                                  </span>
                                )}
                                {!item.productId && (
                                  <span className="text-[10px] bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 font-bold px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800/70 inline-block mt-0.5">
                                    آیتم خدماتی
                                  </span>
                                )}

                                {/* Item Description (نمایش فقط در صورت ثبت بودن توضیح) */}
                                {item.description && (
                                  <div
                                    onClick={() => handleOpenRowDescription(item)}
                                    className="flex items-start gap-1.5 mt-1 text-[11px] text-slate-700 dark:text-slate-200 bg-amber-50/80 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 rounded-lg px-2 py-0.5 max-w-md cursor-pointer hover:bg-amber-100/70 dark:hover:bg-amber-900/50 transition-colors group"
                                    title="کلیک برای ویرایش توضیح چاپ"
                                  >
                                    <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                    <span className="flex-1 font-normal leading-tight text-slate-700 dark:text-slate-200 break-words" title={item.description}>
                                      <span className="text-amber-800 dark:text-amber-300 font-bold ml-1 text-[10px]">توضیح:</span>
                                      {item.description}
                                    </span>
                                    <Pencil className="w-3 h-3 text-amber-600/70 group-hover:text-amber-800 shrink-0 mr-1 mt-0.5" />
                                  </div>
                                )}
                              </td>

                              {/* Unit Price - Clickable to open Price Change Modal */}
                              <td className="py-2.5 px-2 w-[14%] whitespace-nowrap text-right">
                                <button
                                  type="button"
                                  onClick={() => handleOpenMobileEditItem(item)}
                                  className="group/price inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-800 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-300 font-mono font-bold text-xs border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-300 dark:hover:border-emerald-700 transition-all cursor-pointer shadow-2xs active:scale-95 text-right"
                                  title="جهت تغییر قیمت این کالا در فاکتور کلیک کنید"
                                >
                                  <span className="truncate">{formatPrice(item.unitPrice, '')}</span>
                                  <Pencil className="w-2.5 h-2.5 text-slate-400 group-hover/price:text-emerald-600 opacity-70 group-hover/price:opacity-100 transition-opacity shrink-0" />
                                </button>
                              </td>

                              {/* Quantity Editor - Simple Numeric Textbox Only (بدون استپر منفی و مثبت) */}
                              <td className="py-2.5 px-1" style={{ width: '118px', textAlign: 'right' }}>
                                <div className="inline-flex items-center justify-start gap-1">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    pattern="[0-9]*"
                                    value={item.quantity === 0 ? '' : toPersianDigits(item.quantity)}
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) => {
                                      const clean = toEnglishDigits(e.target.value).replace(/\D/g, '');
                                      if (clean === '') {
                                        handleSetQuantity(item.id, 0);
                                      } else {
                                        const val = parseInt(clean, 10);
                                        handleSetQuantity(item.id, val);
                                      }
                                    }}
                                    onBlur={(e) => {
                                      const clean = toEnglishDigits(e.target.value).replace(/\D/g, '');
                                      const val = parseInt(clean, 10);
                                      if (!val || val < 1) {
                                        handleSetQuantity(item.id, 1);
                                      }
                                    }}
                                    className="w-12 sm:w-14 h-7 bg-white dark:bg-slate-900 rounded-lg text-center font-black text-xs text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none shadow-2xs transition-all"
                                    placeholder="۱"
                                    title="تعداد یا مقدار کالا"
                                  />
                                  {item.unit && (
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold hidden xl:inline">
                                      {item.unit}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Total Row Price */}
                              <td className="py-2.5 px-2 w-[15.4%] font-black text-emerald-700 dark:text-emerald-300 text-xs whitespace-nowrap text-right font-mono" style={{ textAlign: 'right' }}>
                                {formatPrice(item.total, '')}
                              </td>

                              {/* Remove - Minimal width */}
                              <td className="py-2.5 p-0 text-center w-[4%]">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(item.id)}
                                  className="w-5 h-5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 flex items-center justify-center transition-colors mx-auto cursor-pointer"
                                  title="حذف ردیف"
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

                  {/* Table Footer Bar */}
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                    <div className="flex items-center gap-4">
                      <span>تعداد ردیف‌ها: <b className="text-slate-900 dark:text-slate-100">{toPersianDigits(items.length)} قلم</b></span>
                      <span>مجموع اقلام فاکتور: <b className="text-slate-900 dark:text-slate-100">{toPersianDigits(items.reduce((acc, it) => acc + it.quantity, 0))} عدد</b></span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-slate-500 dark:text-slate-400">جمع ناخالص اقلام:</span>
                      <span className="text-sm font-black text-slate-900 dark:text-slate-100">{formatPrice(subtotal)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* LEFT COLUMN: DESKTOP ASSISTANT - CATALOG & CHECKOUT (Col Span 4) */}
          <div className="col-span-4 flex flex-col gap-4">
            {/* Sidebar Tabs: Settlement/Checkout First (Default Active), then Catalog */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-1.5 border border-slate-200 dark:border-slate-700/80 shadow-xs flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDesktopSidebarTab('checkout')}
                className={`flex-1 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  desktopSidebarTab === 'checkout'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>تسویه و ثبت فاکتور</span>
                {items.length > 0 && (
                  <span className={`w-5 h-5 rounded-full text-[10px] flex items-center justify-center font-bold ${
                    desktopSidebarTab === 'checkout' ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300' : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                  }`}>
                    {toPersianDigits(items.length)}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setDesktopSidebarTab('catalog')}
                className={`flex-1 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  desktopSidebarTab === 'catalog'
                    ? 'bg-slate-900 dark:bg-slate-800 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Boxes className="w-4 h-4" />
                <span>کاتالوگ سریع اقلام</span>
              </button>
            </div>

            {/* TAB CONTENT 1: QUICK CATALOG */}
            {desktopSidebarTab === 'catalog' && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-700/80 shadow-xs flex-1 flex flex-col gap-3">
                {/* Search */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <input
                    type="text"
                    value={desktopCatalogSearch}
                    onChange={(e) => setDesktopCatalogSearch(e.target.value)}
                    placeholder="جستجوی سریع نام یا کد کالا..."
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-9 pl-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                  {desktopCatalogSearch && (
                    <button
                      type="button"
                      onClick={() => setDesktopCatalogSearch('')}
                      className="absolute left-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Categories */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setDesktopCatalogCategory('all')}
                    className={`px-2.5 py-1 rounded-lg font-bold text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                      desktopCatalogCategory === 'all'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    همه دسته‌ها
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setDesktopCatalogCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg font-bold text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                        desktopCatalogCategory === cat
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Products Grid / List */}
                <div className="flex-1 overflow-y-auto space-y-2 pr-1 max-h-[500px]">
                  {desktopFilteredProducts.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-xs font-medium">
                      کالایی مطابق جستجو یافت نشد.
                    </div>
                  ) : (
                    desktopFilteredProducts.map((prod) => {
                      const existing = items.find((it) => it.productId === prod.id);
                      return (
                        <div
                          key={prod.id}
                          onClick={() => handleAddProduct(prod)}
                          className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between group ${
                            existing
                              ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/30'
                              : 'border-slate-200 dark:border-slate-700/80 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="flex-1 min-w-0 pr-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-extrabold text-slate-900 dark:text-slate-100 text-xs truncate block">
                                {prod.name}
                              </span>
                              {prod.hasVariants && (
                                <span className="text-[9px] bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300 font-bold px-1.5 py-0.2 rounded shrink-0">
                                  دارای تنوع
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>کد: <b className="font-mono">{prod.code}</b></span>
                              <span>• موجودی: <b className={getProductEffectiveStock(prod) <= 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-700 dark:text-slate-200'}>{toPersianDigits(getProductEffectiveStock(prod))}</b></span>
                            </div>
                          </div>

                          <div className="text-left shrink-0 pl-1">
                            {existing ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenMobileEditItem(existing);
                                }}
                                className="font-black text-xs text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                title="کلیک برای تغییر قیمت در فاکتور"
                              >
                                <span>{formatPrice(existing.unitPrice)}</span>
                                <Pencil className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                              </button>
                            ) : (
                              <div className="font-black text-slate-900 dark:text-slate-100 text-xs">
                                {formatPrice(prod.sellPrice)}
                              </div>
                            )}
                            {existing ? (
                              <div className="flex flex-col items-end gap-1 mt-1">
                                <span className="text-[10px] bg-emerald-600 text-white font-bold px-2 py-0.5 rounded-full inline-block">
                                  {toPersianDigits(existing.quantity)} در فاکتور
                                </span>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 font-bold inline-flex items-center gap-0.5 mt-1">
                                <Plus className="w-3 h-3" /> افزودن
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* TAB CONTENT 2: CHECKOUT & SETTLEMENT */}
            {desktopSidebarTab === 'checkout' && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-700/80 shadow-xs flex-1 flex flex-col gap-3.5 overflow-y-auto max-h-[640px]">
                {/* Financial Summary */}
                <div className="bg-slate-50 dark:bg-slate-800/70 rounded-xl p-3.5 border border-slate-200 dark:border-slate-700/80 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span>جمع اقلام ({toPersianDigits(items.length)} قلم):</span>
                    <span className="font-bold">{formatPrice(subtotal)}</span>
                  </div>

                  {totalDiscount > 0 && (
                    <div className="flex items-center justify-between text-rose-600 dark:text-rose-400 font-bold">
                      <span>مجموع تخفیف‌ها:</span>
                      <span>- {formatPrice(totalDiscount)}</span>
                    </div>
                  )}

                  {taxEnabled && (
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span>مالیات بر ارزش افزوده ({toPersianDigits(taxRate)}٪):</span>
                      <span className="font-bold">+ {formatPrice(taxAmount)}</span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
                    <span className="font-black text-slate-900 dark:text-slate-100 text-xs">مبلغ قابل پرداخت نهایی:</span>
                    <span className="font-black text-emerald-700 dark:text-emerald-300 text-base">{formatPrice(finalTotal)}</span>
                  </div>
                </div>

                {/* Extra discount */}
                {settings.enableInvoiceDiscount !== false && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      تخفیف کلی مازاد روی فاکتور:
                    </label>
                    <NumericInput
                      min={0}
                      value={extraDiscount || ''}
                      onChange={(num) => setExtraDiscount(num)}
                      placeholder="مبلغ تخفیف"
                      currency={settings.currency}
                      className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 text-left focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                )}

                {/* VAT / Official Invoice Control */}
                {renderVatControlCard(true)}

                {/* Payment Method */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    روش تسویه:
                  </label>
                  <div className={`grid gap-1.5 ${enabledPaymentMethods.length >= 4 ? 'grid-cols-3 sm:grid-cols-5' : enabledPaymentMethods.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {settings.enableCashPayment !== false && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('cash')}
                        className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                          paymentMethod === 'cash'
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        <span>نقدی</span>
                      </button>
                    )}

                    {settings.enablePosPayment !== false && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('pos')}
                        className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                          paymentMethod === 'pos'
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>کارتخوان</span>
                      </button>
                    )}

                    {settings.enableChequePayment !== false && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('cheque')}
                        className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                          paymentMethod === 'cheque'
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Landmark className="w-3.5 h-3.5" />
                        <span>چک صیاد</span>
                      </button>
                    )}

                    {settings.enableTransferPayment !== false && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('transfer')}
                        className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                          paymentMethod === 'transfer'
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <ArrowUpDown className="w-3.5 h-3.5" />
                        <span>حواله</span>
                      </button>
                    )}

                    {settings.enableCreditPayment !== false && (
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('credit');
                          if (!editingInvoice && paymentStatus === 'paid') {
                            setPaymentStatus('unpaid');
                            setPaidAmount(0);
                          }
                        }}
                        className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                          paymentMethod === 'credit'
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>نسیه</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Payment Status */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    وضعیت پرداخت:
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentStatus('paid');
                        setPaidAmount(finalTotal);
                        if (paymentMethod === 'credit') {
                          setPaymentMethod(enabledPaymentMethods.find((m) => m !== 'credit') || 'cash');
                        }
                      }}
                      className={`py-1.5 text-center rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        paymentStatus === 'paid'
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      تسویه کامل
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPaymentStatus('partial');
                        if (paidAmount <= 0 || paidAmount >= finalTotal) {
                          setPaidAmount(Math.round(finalTotal / 2));
                        }
                        if (paymentMethod === 'credit') {
                          setPaymentMethod(enabledPaymentMethods.find((m) => m !== 'credit') || 'cash');
                        }
                      }}
                      className={`py-1.5 text-center rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        paymentStatus === 'partial'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      بیعانه / بخشی
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPaymentStatus('unpaid');
                        setPaidAmount(0);
                        setPaymentMethod('credit');
                      }}
                      className={`py-1.5 text-center rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        paymentStatus === 'unpaid'
                          ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300'
                          : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      نسیه
                    </button>
                  </div>
                </div>

                {paymentStatus === 'partial' && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      مبلغ پرداخت شده علی‌الحساب:
                    </label>
                    <NumericInput
                      min={0}
                      value={paidAmount || ''}
                      onChange={(num) => setPaidAmount(num)}
                      placeholder="مبلغ پرداختی"
                      currency={settings.currency}
                      showWords={true}
                      className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 text-left focus:ring-2 focus:ring-blue-500 focus:outline-none"
                    />
                  </div>
                )}

                {/* Invoice Due Date (if enableDueDate !== false) */}
                {settings.enableDueDate !== false && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      تاریخ سررسید تسویه فاکتور (اختیاری):
                    </label>
                    <input
                      type="text"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      placeholder="مثلاً ۱۴۰۵/۰۹/۳۰"
                      className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 text-center focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                )}

                {/* Cheque Info if Cheque */}
                {paymentMethod === 'cheque' && (
                  <div className="p-3 bg-amber-50/70 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 rounded-xl space-y-2 text-xs">
                    <span className="font-extrabold text-amber-900 dark:text-amber-200 block text-[11px]">مشخصات چک صیادی:</span>
                    <input
                      type="text"
                      value={chequeNumber}
                      onChange={(e) => setChequeNumber(e.target.value)}
                      placeholder="شناسه ۱۶ رقمی صیادی"
                      className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-lg px-2.5 py-1 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={chequeDueDate}
                        onChange={(e) => setChequeDueDate(e.target.value)}
                        placeholder="سررسید (۱۴۰۳/۰۵/۰۱)"
                        className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-lg px-2 py-1 text-xs text-center text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                      <input
                        type="text"
                        value={chequeName}
                        onChange={(e) => setChequeName(e.target.value)}
                        placeholder="صاحب حساب"
                        className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-lg px-2 py-1 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  </div>
                )}

                {/* Notes */}
                {settings.enableInvoiceNotes !== false && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        توضیحات و یادداشت فاکتور:
                      </label>
                      <button
                        type="button"
                        onClick={handleFormatAllLinesWithBullet}
                        className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200 font-bold flex items-center gap-1 cursor-pointer hover:underline"
                        title="افزودن بولت (•) به تمام خطوط توضیحات"
                      >
                        <span>• بولت‌گذاری خطوط</span>
                      </button>
                    </div>
                    <textarea
                      value={notes}
                      onChange={handleNotesChange}
                      onKeyDown={handleNotesKeyDown}
                      onFocus={handleNotesFocus}
                      rows={2}
                      placeholder="• هر توضیح را بنویسید؛ با فشردن Enter بولت جدید در اول خط بعد درج می‌شود..."
                      className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-none leading-relaxed"
                    />
                    <div className="flex items-center justify-between mt-1 text-[10px] text-slate-400">
                      <span>💡 با فشردن Enter در اول هر خط به طور خودکار علامت بولت (•) قرار داده می‌شود.</span>
                    </div>
                  </div>
                )}

                {/* Final Action Buttons */}
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => handleFinalSubmit(true)}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-extrabold text-xs py-3 rounded-xl transition-all shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>ثبت و چاپ فوری فاکتور [F4]</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleFinalSubmit(false)}
                    className="w-full bg-[#1877f2] hover:bg-blue-600 active:scale-98 text-white font-extrabold text-xs py-3 rounded-xl transition-all shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>ثبت نهایی فاکتور [F9]</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* DESKTOP FOOTER SHORTCUTS BAR */}
        <div className="px-6 py-2.5 bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-between text-xs">
          <div className="flex items-center gap-4 text-slate-300">
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] text-amber-300 font-mono">F2</kbd>
              <span>جستجوی کالا و کد</span>
            </span>
            <span>•</span>
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] text-amber-300 font-mono">F4</kbd>
              <span>ثبت و چاپ</span>
            </span>
            <span>•</span>
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] text-amber-300 font-mono">F8</kbd>
              <span>سوییچ کاتالوگ/تسویه</span>
            </span>
            <span>•</span>
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] text-amber-300 font-mono">F9</kbd>
              <span>ثبت نهایی</span>
            </span>
          </div>

          <div className="flex items-center gap-3 text-slate-400 font-medium">
            <span>واحد پولی: <b className="text-slate-200">{settings.currency || 'ریال'}</b></span>
            <span>|</span>
            <span>صندوق: <b className="text-slate-200">{settings.storeName || 'فروشگاه سپهر'}</b></span>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/*                               MODALS                                      */}
      {/* ========================================================================= */}

      {/* MODAL 1: PRODUCT CATALOG SELECTION (انتخاب کالا از انبار - بهینه برای موبایل و دسکتاپ) */}
      {isProductCatalogOpen && (
        <div
          id="product-catalog-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsProductCatalogOpen(false);
          }}
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
        >
          <div
            id="product-catalog-modal"
            className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl w-full sm:max-w-2xl lg:max-w-3xl xl:max-w-4xl shadow-2xl border-t sm:border border-slate-200 dark:border-slate-700/80 h-[92dvh] sm:h-auto sm:max-h-[88vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150"
          >
            {/* Mobile Sheet Handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 bg-white dark:bg-slate-900 shrink-0">
              <span className="w-10 h-1 rounded-full bg-slate-300/90" />
            </div>

            {/* Compact Minimal Header */}
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 sm:px-5 sm:py-3.5 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 sm:border-slate-200 shrink-0">
              <div className="flex items-baseline gap-2 min-w-0">
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-[15px] sm:text-base tracking-tight truncate">
                  <span className="sm:hidden">انتخاب کالا</span>
                  <span className="hidden sm:inline">انتخاب کالا از انبار</span>
                </h3>
                <span className="text-xs text-slate-400 sm:text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
                  <span className="sm:hidden">{toPersianDigits(filteredProducts.length)}</span>
                  <span className="hidden sm:inline">
                    {toPersianDigits(filteredProducts.length)} از {toPersianDigits(products.length)}
                  </span>
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {canEditCatalogProducts && products.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRenumberAllProductsByCategory}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="شماره‌گذاری خودکار همه کالاها بر اساس کد دسته‌بندی (مثلاً ۰۱-۰۱، ۰۲-۰۱)"
                  >
                    <Hash className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span>کدگذاری دسته‌ای</span>
                  </button>
                )}

                {canEditCatalogProducts && (
                  <button
                    type="button"
                    id="catalog-new-product-btn"
                    onClick={() => handleOpenCreateCatalogProduct('')}
                    className="h-9 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-xl sm:rounded-lg text-xs font-bold bg-slate-900 dark:bg-slate-800 hover:bg-emerald-600 active:bg-emerald-600 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="تعریف کالای جدید در انبار"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                    <span className="sm:hidden">جدید</span>
                    <span className="hidden sm:inline">کالای جدید</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsProductCatalogOpen(false)}
                  className="w-9 h-9 sm:w-8 sm:h-8 rounded-xl sm:rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                  title="بستن پنجره"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Clean Search & Category Strip */}
            <div className="px-4 py-2.5 sm:px-5 sm:py-3 bg-white dark:bg-slate-900 sm:bg-slate-50/70 border-b border-slate-200/80 dark:border-slate-700/80 space-y-2 shrink-0">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={productCatalogSearch}
                    onChange={(e) => setProductCatalogSearch(e.target.value)}
                    placeholder="جستجوی نام یا کد کالا..."
                    className="w-full h-10 sm:h-9 bg-slate-50 dark:bg-slate-800/70 sm:bg-white border border-slate-200 dark:border-slate-700/80 rounded-xl sm:rounded-lg pr-9 pl-8 text-sm sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 focus:outline-none transition-all"
                  />
                  {productCatalogSearch && (
                    <button
                      type="button"
                      onClick={() => setProductCatalogSearch('')}
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      title="پاک کردن جستجو"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setCatalogOnlyInStock(!catalogOnlyInStock)}
                  className={`h-10 sm:h-9 inline-flex items-center gap-1.5 px-3 rounded-xl sm:rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    catalogOnlyInStock
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-800 dark:text-emerald-300'
                      : 'bg-slate-50 dark:bg-slate-800/70 sm:bg-white border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300'
                  }`}
                >
                  <Check className={`w-3.5 h-3.5 shrink-0 ${catalogOnlyInStock ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-300'}`} />
                  <span>فقط موجود</span>
                </button>
              </div>

              {/* Clean Category Filter Strip with Category Codes */}
              {categories.length > 0 && (
                <div className="flex items-center gap-1.5 sm:gap-1 overflow-x-auto pb-0.5 text-xs no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setCatalogCategory('all')}
                    className={`h-8 sm:h-auto px-3 sm:px-2.5 py-1 rounded-lg sm:rounded-md font-semibold whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0 ${
                      catalogCategory === 'all'
                        ? 'bg-slate-900 dark:bg-slate-800 text-white'
                        : 'bg-slate-100/80 dark:bg-slate-800/80 sm:bg-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span>همه</span>
                    <span
                      className={`hidden sm:inline text-[11px] font-mono tabular-nums ${
                        catalogCategory === 'all' ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {toPersianDigits(products.length)}
                    </span>
                  </button>

                  {categories.map((cat) => {
                    const catKeyNorm = categoryKey(cat);
                    const count = products.filter((p) => categoryKey(p.category || 'عمومی') === catKeyNorm).length;
                    const catCode = categoryCodeMap[normalizeCategoryCodeKey(cat)] || '01';
                    const isActive = categoryKey(catalogCategory) === catKeyNorm;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCatalogCategory(cat)}
                        className={`h-8 sm:h-auto px-3 sm:px-2.5 py-1 rounded-lg sm:rounded-md font-semibold whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0 ${
                          isActive
                            ? 'bg-slate-900 dark:bg-slate-800 text-white'
                            : 'bg-slate-100/80 dark:bg-slate-800/80 sm:bg-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <span
                          dir="ltr"
                          className={`text-[11px] font-mono tabular-nums ${
                            isActive ? 'text-emerald-300' : 'text-slate-400'
                          }`}
                        >
                          {toPersianDigits(catCode)}
                        </span>
                        <span>{cat}</span>
                        <span
                          className={`hidden sm:inline text-[11px] font-mono tabular-nums ${
                            isActive ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          ({toPersianDigits(count)})
                        </span>
                      </button>
                    );
                  })}

                  {/* Mobile-only clean renumber action tucked at end of strip */}
                  {canEditCatalogProducts && products.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRenumberAllProductsByCategory}
                      className="sm:hidden h-8 px-2.5 rounded-lg font-semibold text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 whitespace-nowrap inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Hash className="w-3 h-3" />
                      <span>کدگذاری دسته‌ای</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Minimal Single-Elevation Product List */}
            <div className="flex-1 overflow-y-auto overscroll-contain bg-white dark:bg-slate-900">
              {filteredProducts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-14 px-5 text-center">
                  <Package className="w-8 h-8 text-slate-300 stroke-[1.5] mb-3" />
                  <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-1">کالایی پیدا نشد</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mb-4 leading-relaxed">
                    جستجو یا دسته را تغییر دهید یا همین حالا کالای جدید ثبت کنید.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {canEditCatalogProducts && (
                      <button
                        type="button"
                        onClick={() => handleOpenCreateCatalogProduct(productCatalogSearch)}
                        className="h-10 sm:h-9 inline-flex items-center gap-1.5 px-4 rounded-xl sm:rounded-lg text-xs font-bold bg-slate-900 dark:bg-slate-800 hover:bg-emerald-600 text-white transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>
                          {productCatalogSearch.trim()
                            ? `تعریف «${productCatalogSearch.trim()}»`
                            : 'تعریف کالای جدید'}
                        </span>
                      </button>
                    )}
                    {(productCatalogSearch || catalogCategory !== 'all' || catalogOnlyInStock) && (
                      <button
                        type="button"
                        onClick={() => {
                          setProductCatalogSearch('');
                          setCatalogCategory('all');
                          setCatalogOnlyInStock(false);
                        }}
                        className="h-10 sm:h-9 px-4 rounded-xl sm:rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        حذف فیلترها
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredProducts.map((p) => {
                    const invoiceItemsForProduct = items.filter((it) => it.productId === p.id);
                    const totalQtyInInvoice = invoiceItemsForProduct.reduce((sum, it) => sum + it.quantity, 0);
                    const inInvoice = totalQtyInInvoice > 0;
                    const hasVariants = Boolean(p.hasVariants && p.variants && p.variants.length > 0);
                    const catName = p.category?.trim() || 'عمومی';
                    const catCode = categoryCodeMap[normalizeCategoryCodeKey(catName)] || '01';
                    const effectivePrice = getEffectiveProductPrice(p, undefined, pricingTier);
                    const effectiveStock = getProductEffectiveStock(p);
                    const isOutOfStock = effectiveStock <= 0;
                    const isLowStock = !isOutOfStock && effectiveStock <= (p.minStockAlert || 0);
                    const displayCode = toPersianDigits(p.code || `${catCode}-00`);

                    return (
                      <div
                        key={p.id}
                        id={`catalog-product-${p.id}`}
                        className={`px-4 sm:px-5 py-3 flex items-center justify-between gap-3 sm:gap-4 transition-colors select-none ${
                          inInvoice
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/35 border-r-2 border-r-emerald-600'
                            : 'bg-white dark:bg-slate-900 active:bg-slate-50 sm:hover:bg-slate-50/80 border-r-2 border-r-transparent'
                        }`}
                      >
                        {/* Clickable Row Main Content */}
                        <div
                          onClick={() => handleToggleCatalogProduct(p)}
                          className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer group"
                          title={inInvoice && !hasVariants ? 'کلیک مجدد برای حذف از لیست فاکتور' : 'کلیک برای افزودن به فاکتور'}
                        >
                          {/* Desktop-only Product Code Column (on mobile code sits inline to save width) */}
                          <span
                            dir="ltr"
                            className={`hidden sm:inline-block font-mono tabular-nums text-xs font-bold w-16 shrink-0 text-right transition-colors ${
                              inInvoice ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-400 group-hover:text-slate-600'
                            }`}
                          >
                            {displayCode}
                          </span>

                          {/* Readable Name + Single Calm Metadata Line */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span className="font-bold text-slate-900 dark:text-slate-100 text-[14px] sm:text-sm leading-snug group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors line-clamp-2 sm:line-clamp-none sm:truncate">
                                {p.name}
                              </span>
                              {hasVariants && (
                                <span className="hidden sm:inline text-[11px] text-purple-700 dark:text-purple-300 font-semibold shrink-0">
                                  ({toPersianDigits(p.variants!.length)} تنوع)
                                </span>
                              )}
                            </div>

                            {/* Mobile Single-Line Metadata: Price · Stock · Code */}
                            <div className="sm:hidden flex items-center gap-1.5 mt-1 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                                {formatPrice(effectivePrice)}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span
                                className={`font-mono tabular-nums ${
                                  isOutOfStock
                                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                    : isLowStock
                                    ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {isOutOfStock ? 'ناموجود' : `موجودی ${toPersianDigits(effectiveStock)}`}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span dir="ltr" className="font-mono tabular-nums text-[11px] text-slate-400">
                                {displayCode}
                              </span>
                            </div>

                            {/* Desktop Metadata: Category · Stock · Price */}
                            <div className="hidden sm:flex items-center flex-wrap gap-x-1.5 gap-y-0.5 mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              <span className="truncate max-w-[160px]">
                                <span dir="ltr" className="font-mono tabular-nums text-slate-400">
                                  {toPersianDigits(catCode)}
                                </span>{' '}
                                {catName}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span
                                className={`font-mono tabular-nums ${
                                  isOutOfStock
                                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                    : isLowStock
                                    ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                    : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {isOutOfStock
                                  ? 'ناموجود'
                                  : `موجودی: ${toPersianDigits(effectiveStock)} ${p.unit || 'عدد'}`}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-100">
                                {formatPrice(effectivePrice, '')} {settings.currency}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Minimal Row Controls (Mobile: quiet Info + 1 touch CTA; Desktop: Details, Edit, CTA) */}
                        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewingCatalogProduct(p);
                            }}
                            className="w-9 h-9 sm:w-8 sm:h-8 rounded-xl sm:rounded-lg text-slate-300 sm:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                            title="جزئیات و ویرایش کالا"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {canEditCatalogProducts && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenEditProduct(p);
                              }}
                              className="hidden sm:flex w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 items-center justify-center transition-colors cursor-pointer shrink-0"
                              title="ویرایش مشخصات کالا"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {hasVariants ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setVariantPickerProduct(p);
                              }}
                              className={`h-10 sm:h-8 inline-flex items-center justify-center gap-1 px-3 sm:px-2.5 rounded-xl sm:rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                totalQtyInInvoice > 0
                                  ? 'bg-purple-600 text-white border-purple-600 hover:bg-purple-700'
                                  : 'bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/70 hover:bg-purple-50 dark:hover:bg-purple-950/60'
                              }`}
                              title="انتخاب تنوع"
                            >
                              <Layers className="w-3.5 h-3.5 shrink-0" />
                              <span>تنوع</span>
                              {totalQtyInInvoice > 0 && (
                                <span className="font-mono tabular-nums">
                                  ({toPersianDigits(totalQtyInInvoice)})
                                </span>
                              )}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleCatalogProduct(p);
                              }}
                              className={`w-10 h-10 sm:w-auto sm:h-8 inline-flex items-center justify-center gap-1 sm:px-3 rounded-xl sm:rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                inInvoice
                                  ? 'bg-emerald-600 hover:bg-rose-600 active:bg-rose-600 text-white'
                                  : 'bg-slate-900 dark:bg-slate-800 hover:bg-emerald-600 active:bg-emerald-600 text-white'
                              }`}
                              title={inInvoice ? 'کلیک مجدد برای حذف از لیست' : 'افزودن به فاکتور'}
                              aria-label={inInvoice ? `حذف ${p.name} از لیست` : `افزودن ${p.name}`}
                            >
                              {inInvoice ? (
                                <>
                                  <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 stroke-[2.5] shrink-0" />
                                  <span className="hidden sm:inline">افزوده شد</span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5 stroke-[2.5] shrink-0" />
                                  <span className="hidden sm:inline">افزودن</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Single-Row Thumb-Zone Bottom Bar on Mobile / Clean Summary Bar on Desktop */}
            <div className="px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3 bg-white dark:bg-slate-900 sm:bg-slate-50/70 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-3 shrink-0">
              {/* Mobile Stacked Compact Summary */}
              <div className="sm:hidden min-w-0">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                  {toPersianDigits(items.length)} ردیف · {toPersianDigits(items.reduce((s, it) => s + it.quantity, 0))} قلم
                </div>
                <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                  {formatPrice(finalTotal, '')} <span className="text-[11px] font-sans font-medium text-slate-500 dark:text-slate-400">{settings.currency}</span>
                </div>
              </div>

              {/* Desktop Inline Summary */}
              <div className="hidden sm:flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-semibold">
                  انتخاب‌شده:{' '}
                  <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                    {toPersianDigits(items.length)} ردیف
                  </strong>{' '}
                  <span className="text-slate-400 font-mono tabular-nums">
                    ({toPersianDigits(items.reduce((s, it) => s + it.quantity, 0))} قلم)
                  </span>
                </span>
                <span className="text-slate-300">·</span>
                <span className="font-semibold">
                  جمع:{' '}
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatPrice(finalTotal, '')}
                  </strong>{' '}
                  <span className="text-slate-500 dark:text-slate-400">{settings.currency}</span>
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsProductCatalogOpen(false)}
                  className="hidden sm:inline-flex px-4 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer whitespace-nowrap"
                >
                  بستن
                </button>
                <button
                  type="button"
                  onClick={() => setIsProductCatalogOpen(false)}
                  className="h-11 sm:h-auto inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold text-xs sm:text-xs px-5 sm:px-4 py-2 rounded-xl sm:rounded-lg transition-all cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4 stroke-[2.5] shrink-0" />
                  <span className="sm:hidden">
                    {items.length > 0 ? `تایید (${toPersianDigits(items.length)})` : 'تایید'}
                  </span>
                  <span className="hidden sm:inline">تایید و بازگشت به فاکتور</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRODUCT DETAILS (پنجره جداگانه جزئیات کامل کالا) */}
      {viewingCatalogProduct && (
        <div
          id="product-details-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingCatalogProduct(null);
          }}
          className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-150"
        >
          <div
            id="product-details-modal"
            className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-lg shadow-2xl border border-slate-200/80 dark:border-slate-700/80 max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-3.5 py-3 sm:px-5 sm:py-3.5 bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-700/80 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 flex items-center justify-center shadow-2xs shrink-0">
                  <Eye className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-slate-900 dark:text-slate-100 text-sm sm:text-base leading-tight truncate">
                    جزئیات و مشخصات کالا
                  </h3>
                  <span className="text-[11px] text-slate-400 font-medium truncate block">
                    اطلاعات انبار و قیمت‌گذاری
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingCatalogProduct(null)}
                className="w-8 h-8 rounded-full bg-slate-200/70 dark:bg-slate-700/70 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                title="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3 sm:space-y-4">
              {/* Product Title Card */}
              <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3">
                <div className="space-y-1 flex-1 min-w-0">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    نام محصول
                  </span>
                  <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 leading-snug break-words">
                    {viewingCatalogProduct.name}
                  </h4>
                </div>
                <div className="shrink-0 flex items-center sm:flex-col sm:items-end gap-1.5 flex-wrap">
                  {viewingCatalogProduct.category && (
                    <span className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-bold shadow-2xs">
                      {viewingCatalogProduct.category}
                    </span>
                  )}
                  {viewingCatalogProduct.stock <= 0 ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 px-2 py-0.5 rounded-lg">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      ناموجود
                    </span>
                  ) : viewingCatalogProduct.stock <= (viewingCatalogProduct.minStockAlert || 5) ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 px-2 py-0.5 rounded-lg">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      موجودی رو به اتمام
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 px-2 py-0.5 rounded-lg">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      موجود در انبار
                    </span>
                  )}
                </div>
              </div>

              {/* Specs Grid */}
              <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                {/* Sell Price */}
                <div className="p-3 rounded-2xl bg-emerald-50/50 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-800/60 space-y-1">
                  <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    قیمت فروش:
                  </span>
                  <div className="text-xs sm:text-base font-black text-emerald-700 dark:text-emerald-300 font-mono">
                    {formatPrice(viewingCatalogProduct.sellPrice, '')} <span className="text-[11px] font-bold text-emerald-800/80">{settings.currency}</span>
                  </div>
                </div>

                {/* Wholesale Price */}
                <div className="p-3 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/70 space-y-1">
                  <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                    <Tag className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    قیمت فروش همکار/عمده:
                  </span>
                  <div className="text-xs sm:text-base font-black text-indigo-900 dark:text-indigo-200 font-mono">
                    {viewingCatalogProduct.wholesalePrice ? (
                      <>
                        {formatPrice(viewingCatalogProduct.wholesalePrice, '')}{' '}
                        <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">{settings.currency}</span>
                      </>
                    ) : (
                      <span className="text-xs font-normal text-slate-400">تعریف نشده</span>
                    )}
                  </div>
                </div>

                {/* Buy Price */}
                {canUserViewBuyPrices(currentUser) && (
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1">
                        <Banknote className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        قیمت خرید:
                      </span>
                      {viewingCatalogProduct.buyPrice > 0 && viewingCatalogProduct.sellPrice > 0 && (
                        <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 px-1.5 py-0.2 rounded font-mono">
                          سود: {toPersianDigits(Math.round(((viewingCatalogProduct.sellPrice - viewingCatalogProduct.buyPrice) / viewingCatalogProduct.buyPrice) * 100))}٪
                        </span>
                      )}
                    </span>
                    <div className="text-xs sm:text-base font-black text-slate-800 dark:text-slate-100 font-mono">
                      {viewingCatalogProduct.buyPrice ? formatPrice(viewingCatalogProduct.buyPrice, '') : '۰'} <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{settings.currency}</span>
                    </div>
                  </div>
                )}

                {/* Stock */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <Boxes className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    موجودی فعلی انبار:
                  </span>
                  <div className="text-xs sm:text-base font-black text-slate-900 dark:text-slate-100 font-mono">
                    {toPersianDigits(viewingCatalogProduct.stock)} <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{viewingCatalogProduct.unit || 'عدد'}</span>
                  </div>
                </div>

                {/* Min Stock Alert */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    حداقل هشدار موجودی:
                  </span>
                  <div className="text-xs sm:text-base font-black text-slate-800 dark:text-slate-100 font-mono">
                    {toPersianDigits(viewingCatalogProduct.minStockAlert || 0)} <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{viewingCatalogProduct.unit || 'عدد'}</span>
                  </div>
                </div>

                {/* Code */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <Hash className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    کد کالا:
                  </span>
                  <div className="text-xs sm:text-sm font-black font-mono text-slate-800 dark:text-slate-100 truncate">
                    {toPersianDigits(viewingCatalogProduct.code)}
                  </div>
                </div>

                {/* Unit */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <Boxes className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    واحد سنجش:
                  </span>
                  <div className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100 truncate">
                    {viewingCatalogProduct.unit || 'عدد'}
                  </div>
                </div>
              </div>

              {/* Description if available */}
              {viewingCatalogProduct.description && (
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">توضیحات و مشخصات تکمیلی:</span>
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                    {viewingCatalogProduct.description}
                  </p>
                </div>
              )}

              {/* Variants List if available */}
              {viewingCatalogProduct.hasVariants && viewingCatalogProduct.variants && viewingCatalogProduct.variants.length > 0 && (
                <div className="p-3 sm:p-3.5 rounded-2xl bg-purple-50/50 dark:bg-purple-950/35 border border-purple-200/80 dark:border-purple-800/70 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-purple-900 dark:text-purple-200">
                    <span className="flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                      تنوع‌های رنگ و مدل تعریف‌شده ({toPersianDigits(viewingCatalogProduct.variants.length)} مورد):
                    </span>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {viewingCatalogProduct.variants.map((v) => (
                      <div
                        key={v.id}
                        className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-purple-100 dark:border-purple-900/50 flex items-center justify-between text-xs gap-2"
                      >
                        <span className="font-bold text-slate-800 dark:text-slate-100 truncate">{v.name}</span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            موجودی: <strong className="text-slate-800 dark:text-slate-100 font-mono">{toPersianDigits(v.stock)}</strong>
                          </span>
                          <span className="text-[11px] font-black text-emerald-700 dark:text-emerald-300 font-mono">
                            {formatPrice(getEffectiveProductPrice(viewingCatalogProduct, v, pricingTier), '')} {settings.currency}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Purchase Price History inside Catalog Details Modal */}
              {canUserViewBuyPrices(currentUser) && viewingCatalogProduct.priceHistory && viewingCatalogProduct.priceHistory.length > 0 && (
                <div className="p-3 sm:p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
                    <span className="flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      تاریخچه تغییرات قیمت خرید ({toPersianDigits(viewingCatalogProduct.priceHistory.length)} مورد):
                    </span>
                  </div>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {[...viewingCatalogProduct.priceHistory].reverse().map((ph, idx) => (
                      <div key={ph.id || idx} className="bg-white dark:bg-slate-900 p-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                            {toPersianDigits(ph.date)}
                          </span>
                          <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                            {ph.supplierName ? `تامین: ${ph.supplierName}` : ph.note || 'ثبت قیمت خرید'}
                          </span>
                        </div>
                        <span className="font-mono font-black text-slate-900 dark:text-slate-100 text-xs">
                          {formatPrice(ph.buyPrice, '')} {settings.currency}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 bg-slate-50/80 dark:bg-slate-800/70 border-t border-slate-200/80 dark:border-slate-700/80 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
              {canEditCatalogProducts ? (
                <button
                  type="button"
                  onClick={() => {
                    const p = viewingCatalogProduct;
                    setViewingCatalogProduct(null);
                    handleOpenEditProduct(p);
                  }}
                  className="flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 transition-all cursor-pointer shadow-2xs active:scale-[0.98]"
                >
                  <Pencil className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>ویرایش این کالا</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewingCatalogProduct(null)}
                  className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer text-center"
                >
                  بستن
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (viewingCatalogProduct.hasVariants && viewingCatalogProduct.variants && viewingCatalogProduct.variants.length > 0) {
                      setVariantPickerProduct(viewingCatalogProduct);
                    } else {
                      handleAddProduct(viewingCatalogProduct);
                    }
                    setViewingCatalogProduct(null);
                  }}
                  className="flex-2 sm:flex-none flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-4 py-2.5 sm:py-2 rounded-xl transition-all shadow-xs cursor-pointer active:scale-[0.98]"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>افزودن به فاکتور</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRODUCT QUICK CREATE / EDIT (تعریف یا ویرایش سریع کالا در پنجره انتخاب کالا) */}
      {(editingCatalogProduct || isCreatingCatalogProduct) && (
        <div
          id="product-edit-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseCatalogProductModal();
          }}
          className="fixed inset-0 z-70 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-150"
        >
          <div
            id="product-edit-modal"
            className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg shadow-2xl border border-slate-200 dark:border-slate-700/80 max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3.5 sm:px-5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700/80 shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm sm:text-base leading-tight truncate">
                  {isCreatingCatalogProduct ? 'تعریف کالای جدید در انبار' : 'ویرایش مشخصات کالا'}
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate block mt-0.5">
                  {isCreatingCatalogProduct
                    ? 'کد کالا به صورت خودکار بر اساس کد دسته‌بندی تولید می‌شود'
                    : 'بروزرسانی مستقیم نام، کد، قیمت و موجودی انبار'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCloseCatalogProductModal}
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                title="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveProductEdit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
                {/* Product Name (الزامی) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    نام کالا *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={editProductForm.name}
                    onChange={(e) => setEditProductForm({ ...editProductForm, name: e.target.value })}
                    placeholder="نام کامل کالا..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all"
                  />
                </div>

                {/* Category + Auto-Assigned Category-Based Code */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  {/* Category */}
                  <div className="sm:col-span-7">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        دسته‌بندی
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        کد دسته: {toPersianDigits(getCategoryCode(editProductForm.category || 'عمومی', categories, products))}
                      </span>
                    </div>
                    <input
                      type="text"
                      list="catalog-categories-datalist"
                      value={editProductForm.category}
                      onChange={(e) => handleCatalogProductCategoryChange(e.target.value)}
                      placeholder="انتخاب یا تایپ دسته جدید..."
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all"
                    />
                    <datalist id="catalog-categories-datalist">
                      {categories.map((cat) => (
                        <option key={cat} value={cat} />
                      ))}
                    </datalist>
                  </div>

                  {/* Category-Based Product Code */}
                  <div className="sm:col-span-5">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        کد کالا
                      </label>
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        بر اساس دسته
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        dir="ltr"
                        value={editProductForm.code}
                        onChange={(e) => {
                          setIsCatalogCodeManual(true);
                          setEditProductForm({ ...editProductForm, code: e.target.value });
                        }}
                        placeholder="01-01"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 pl-8 text-xs sm:text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all text-left"
                      />
                      <button
                        type="button"
                        onClick={handleRegenerateCatalogCode}
                        className="absolute left-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                        title="تولید مجدد کد کالا بر اساس دسته‌بندی"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Quick Category Picker Strip */}
                {categories.length > 0 && (
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
                    {categories.slice(0, 12).map((cat) => {
                      const catCode = categoryCodeMap[normalizeCategoryCodeKey(cat)] || '01';
                      const isPicked = categoryKey(editProductForm.category || 'عمومی') === categoryKey(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => handleCatalogProductCategoryChange(cat)}
                          className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer inline-flex items-center gap-1 ${
                            isPicked
                              ? 'bg-slate-900 dark:bg-slate-800 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <span dir="ltr" className={`font-mono tabular-nums ${isPicked ? 'text-emerald-300' : 'text-slate-400'}`}>
                            {toPersianDigits(catCode)}
                          </span>
                          <span>{cat}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Unit + Stock Row */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      واحد
                    </label>
                    <select
                      value={editProductForm.unit}
                      onChange={(e) => setEditProductForm({ ...editProductForm, unit: e.target.value })}
                      className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 text-xs font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all cursor-pointer"
                    >
                      <option value="عدد">عدد</option>
                      <option value="دستگاه">دستگاه</option>
                      <option value="بسته">بسته</option>
                      <option value="کیلوگرم">کیلوگرم</option>
                      <option value="متر">متر</option>
                      <option value="کارتن">کارتن</option>
                      <option value="جفت">جفت</option>
                      <option value="لیتر">لیتر</option>
                      <option value="قوطی">قوطی</option>
                      <option value="شاخه">شاخه</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      موجودی ({editProductForm.unit})
                    </label>
                    <NumericInput
                      min={0}
                      value={editProductForm.stock}
                      onChange={(num) => setEditProductForm({ ...editProductForm, stock: num })}
                      className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all text-center"
                      textAlign="center"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      حداقل هشدار
                    </label>
                    <NumericInput
                      min={0}
                      value={editProductForm.minStockAlert}
                      onChange={(num) => setEditProductForm({ ...editProductForm, minStockAlert: num })}
                      className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all text-center"
                      textAlign="center"
                    />
                  </div>
                </div>

                {/* Pricing Section */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                    قیمت‌گذاری ({settings.currency})
                  </span>
                  <div className={`grid grid-cols-1 ${canUserViewBuyPrices(currentUser) ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2.5`}>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        قیمت فروش عادی *
                      </label>
                      <NumericInput
                        min={0}
                        value={editProductForm.sellPrice}
                        onChange={(num) => setEditProductForm({ ...editProductForm, sellPrice: num })}
                        className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 text-xs font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-300 outline-none focus:ring-2 focus:ring-emerald-500/15 focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        قیمت همکار / عمده
                      </label>
                      <NumericInput
                        min={0}
                        value={editProductForm.wholesalePrice}
                        onChange={(num) => setEditProductForm({ ...editProductForm, wholesalePrice: num })}
                        placeholder="اختیاری..."
                        className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 text-xs font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-300 outline-none focus:ring-2 focus:ring-indigo-500/15 focus:border-indigo-500"
                      />
                    </div>
                    {canUserViewBuyPrices(currentUser) && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          قیمت خرید
                        </label>
                        <NumericInput
                          min={0}
                          value={editProductForm.buyPrice}
                          onChange={(num) => setEditProductForm({ ...editProductForm, buyPrice: num })}
                          className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 text-xs font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-emerald-500/15 focus:border-emerald-600"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    توضیحات (اختیاری)
                  </label>
                  <textarea
                    rows={2}
                    value={editProductForm.description}
                    onChange={(e) => setEditProductForm({ ...editProductForm, description: e.target.value })}
                    placeholder="مشخصات فنی، محل قفسه یا یادداشت..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 transition-all resize-none"
                  />
                </div>

                {/* Auto-add toggle for new product */}
                {isCreatingCatalogProduct && (
                  <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={addCreatedProductToInvoice}
                      onChange={(e) => setAddCreatedProductToInvoice(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      بلافاصله پس از ثبت در انبار، به فاکتور اضافه شود
                    </span>
                  </label>
                )}
              </div>

              {/* Footer */}
              <div className="px-4 py-3 sm:px-5 bg-slate-50/80 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCloseCatalogProductModal}
                  className="flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer text-center"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="flex-2 sm:flex-none inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-5 py-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4 stroke-[2.5] shrink-0" />
                  <span>
                    {isCreatingCatalogProduct
                      ? addCreatedProductToInvoice
                        ? 'ثبت کالا و افزودن به فاکتور'
                        : 'ثبت کالای جدید در انبار'
                      : 'ذخیره تغییرات کالا'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VARIANT SELECTION MODAL (انتخاب تنوع و رنگ کالا) */}
      {variantPickerProduct && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-4 sm:p-5 shadow-2xl space-y-3.5 sm:space-y-4 max-h-[88vh] sm:max-h-[85vh] flex flex-col animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-purple-100 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-slate-900 dark:text-slate-100 text-sm sm:text-base leading-tight truncate">
                    {variantPickerProduct.name}
                  </h3>
                  <span className="text-[11px] text-purple-700 dark:text-purple-300 font-medium truncate block">
                    انتخاب رنگ و مدل جهت درج در فاکتور
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVariantPickerProduct(null)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-500 dark:text-slate-400">
              این کالا دارای تنوع‌های مختلف است. رنگ یا مدل مورد نظرتان را برای افزودن به فاکتور انتخاب نمایید:
            </div>

            {/* List of variants */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
              {(variantPickerProduct.variants || []).map((v) => {
                const inInvoice = items.find(
                  (it) => it.productId === variantPickerProduct.id && it.variantId === v.id
                );
                const isOutOfStock = v.stock <= 0;
                const price = getEffectiveProductPrice(variantPickerProduct, v, pricingTier);

                return (
                  <div
                    key={v.id}
                    onClick={() => handleAddProduct(variantPickerProduct, v)}
                    className={`p-3 sm:p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                      inInvoice
                        ? 'border-purple-500 bg-purple-50/50 dark:bg-purple-950/35 shadow-xs'
                        : 'border-slate-200 dark:border-slate-700/80 hover:border-purple-300 dark:hover:border-purple-700 hover:bg-purple-50/20 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                          {v.name}
                        </span>
                        {v.code && (
                          <span className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded-md font-mono">
                            {v.code}
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                        <span>
                          موجودی:{' '}
                          <strong className={isOutOfStock ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-800 dark:text-slate-100 font-mono'}>
                            {toPersianDigits(v.stock)} {variantPickerProduct.unit}
                          </strong>
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="font-extrabold text-emerald-700 dark:text-emerald-300 font-mono">
                          {formatPrice(price, '')} {settings.currency}
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {inInvoice ? (
                        <div className="flex items-center gap-1 bg-purple-600 text-white text-xs font-black px-2.5 py-1 rounded-xl shadow-xs">
                          <Check className="w-3.5 h-3.5" />
                          <span>{toPersianDigits(inInvoice.quantity)}</span>
                        </div>
                      ) : (
                        <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 flex items-center justify-center hover:bg-purple-600 hover:text-white transition-colors">
                          <Plus className="w-4 h-4 stroke-[2.5]" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                موجودی کل کالا: <strong className="text-slate-800 dark:text-slate-100 font-mono">{toPersianDigits(getProductEffectiveStock(variantPickerProduct))} {variantPickerProduct.unit}</strong>
              </span>
              <button
                type="button"
                onClick={() => setVariantPickerProduct(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition-colors cursor-pointer"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: SERVICE / CUSTOM ITEM (آیتم خدماتی بدون کالا) */}
      {isServiceModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-5 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-0.5 text-blue-600 dark:text-blue-400 font-black text-sm bg-blue-50 dark:bg-blue-950/50 p-2 rounded-xl border border-blue-200 dark:border-blue-800/70">
                  <span>▲</span>
                  <span>■</span>
                  <span>●</span>
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-base">افزودن آیتم خدماتی / بدون کالا</h3>
                  <span className="text-[11px] text-slate-400 font-medium">خدمات، حمل و نقل، یا اقلام سفارشی بدون کسر از موجودی</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsServiceModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  شرح خدمات یا نام آیتم:
                </label>
                <input
                  type="text"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder="مثلاً: هزینه حمل و ارسال، نصب و راه‌اندازی، بسته بندی..."
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    قیمت واحد ({settings.currency}):
                  </label>
                  <NumericInput
                    min={0}
                    value={servicePrice || ''}
                    onChange={(num) => setServicePrice(num)}
                    placeholder="مبلغ"
                    currency={settings.currency}
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 text-left"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    واحد:
                  </label>
                  <input
                    type="text"
                    value={serviceUnit}
                    onChange={(e) => setServiceUnit(e.target.value)}
                    placeholder="موردی، ساعت، سرویس..."
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  تعداد / مقدار:
                </label>
                <NumericInput
                  min={1}
                  value={serviceQuantity}
                  onChange={(num) => setServiceQuantity(num || 1)}
                  textAlign="center"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 text-center"
                />
              </div>

              {/* توضیحات اختصاصی خدمات (نمایش زیر ردیف در چاپ و PDF) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  توضیحات خدمات (جهت نمایش در چاپ و فایل PDF زیر ردیف):
                </label>
                <textarea
                  value={serviceDescription}
                  onChange={(e) => setServiceDescription(e.target.value)}
                  placeholder="مثلاً: شرایط ارائه خدمت، مدت زمان پشتیبانی یا گارانتی، جزئیات سفارش..."
                  rows={2}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-slate-900 resize-none"
                />
              </div>

              {/* کد اختصاصی خدمات تعیین‌شده توسط سیستم */}
              <div className="bg-blue-50/70 dark:bg-blue-950/45 border border-blue-200/80 dark:border-blue-800/70 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>شناسه و کد اختصاصی خدمات (سیستم خودکار):</span>
                  </span>
                  <span className="text-[10px] font-bold bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 px-2 py-0.5 rounded-full">
                    سیستم هوشمند
                  </span>
                </div>
                <div className="text-xs">
                  <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-blue-100 dark:border-blue-900/50 flex items-center justify-between">
                    <span className="text-xs text-slate-500 dark:text-slate-400">کد خدمات:</span>
                    <span className="font-mono font-bold text-blue-950 dark:text-blue-200 text-sm">{toPersianDigits(generateNextServiceCode(items))}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <button
                type="button"
                onClick={handleAddServiceItem}
                className="flex-1 bg-[#1877f2] hover:bg-blue-600 text-white font-extrabold text-xs py-2.5 rounded-xl transition-colors shadow-xs"
              >
                افزودن به فاکتور
              </button>
              <button
                type="button"
                onClick={() => setIsServiceModalOpen(false)}
                className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition-colors"
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: CUSTOMER SELECTOR (انتخاب مشتری) */}
      {isCustomerModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md lg:max-w-xl p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center">
                  <Contact className="w-5 h-5 stroke-[2]" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-base">انتخاب طرف حساب / خریدار</h3>
                  <span className="text-[11px] text-slate-400 font-medium">مشتری مورد نظر را انتخاب یا جدید تعریف کنید</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCustomerModalOpen(false);
                  setIsNewCustomerFormOpen(false);
                }}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isNewCustomerFormOpen ? (
              <>
                {/* Search Customer Input */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                  <input
                    type="text"
                    value={customerSearchQuery}
                    onChange={(e) => setCustomerSearchQuery(e.target.value)}
                    placeholder="جستجوی نام یا شماره تماس مشتری..."
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-9 pl-3 py-2 text-xs sm:text-sm font-medium focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    autoFocus
                  />
                </div>

                {/* Option: Walk-in (متفرقه) */}
                <div
                  onClick={() => handleSelectCustomer(null)}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                    !selectedCustomerId
                      ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/35'
                      : 'border-slate-200 dark:border-slate-700/80 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center font-bold text-xs">
                      م
                    </div>
                    <div>
                      <span className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm block">
                        مشتری متفرقه / گذری
                      </span>
                      <span className="text-[11px] text-slate-400">فروش بدون نیاز به ثبت حساب مشتری</span>
                    </div>
                  </div>
                  {!selectedCustomerId && <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                </div>

                {/* Customer List (Sorted Alphabetically in Persian) */}
                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {sortedFilteredCustomers.map((cust) => {
                      const isSelected = selectedCustomerId === cust.id;
                      return (
                        <div
                          key={cust.id}
                          onClick={() => handleSelectCustomer(cust)}
                          className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                            isSelected
                              ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/35'
                              : 'border-slate-200 dark:border-slate-700/80 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 flex items-center justify-center font-bold text-xs">
                              {cust.name.slice(0, 1)}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                                  {cust.name}
                                </span>
                                {cust.customerType === 'colleague' && (
                                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 text-[10px] font-bold">
                                    همکار / عمده
                                  </span>
                                )}
                              </div>
                              {cust.phone && (
                                <span className="text-[11px] text-slate-400" dir="ltr">
                                  {cust.phone}
                                </span>
                              )}
                            </div>
                          </div>
                          {isSelected && <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                        </div>
                      );
                    })}
                </div>

                {/* Bottom: Add New Customer Button */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsNewCustomerFormOpen(true)}
                    className="w-full bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-extrabold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 shadow-xs"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>تعریف و ثبت مشتری جدید</span>
                  </button>
                </div>
              </>
            ) : (
              /* New Customer Form */
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    نام و نام خانوادگی خریدار: *
                  </label>
                  <input
                    type="text"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    placeholder="مثلاً: علی رضایی"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    نوع مشتری و سطح قیمت‌گذاری پیش‌فرض:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNewCustType('regular')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        newCustType === 'regular'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-black'
                          : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      مشتری عادی (نرخ پایه)
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewCustType('colleague')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        newCustType === 'colleague'
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 text-indigo-900 dark:text-indigo-200 font-black'
                          : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      همکار / عمده (نرخ همکار)
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    شماره تماس / موبایل:
                  </label>
                  <input
                    type="tel"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none text-left"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    آدرس خریدار:
                  </label>
                  <input
                    type="text"
                    value={newCustAddress}
                    onChange={(e) => setNewCustAddress(e.target.value)}
                    placeholder="نشانی کامل جهت درج در پیش‌فاکتور یا فاکتور..."
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    کد ملی / شناسه ملی:
                  </label>
                  <input
                    type="text"
                    value={newCustNationalId}
                    onChange={(e) => setNewCustNationalId(e.target.value)}
                    placeholder="۱۰ رقمی"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none text-left"
                  />
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCreateCustomer}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs py-2.5 rounded-xl transition-colors shadow-xs"
                  >
                    ذخیره و انتخاب مشتری
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsNewCustomerFormOpen(false)}
                    className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition-colors"
                  >
                    بازگشت
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 5: SETTINGS & DETAILS (تنظیمات فاکتور و سربرگ) */}
      {isSettingsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-5 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center">
                  <GraduationCap className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-base">مشخصات سند و نوع فاکتور</h3>
                  <span className="text-[11px] text-slate-400 font-medium">شماره فاکتور، تاریخ، قالب و پیش‌فاکتور</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Proforma Switcher */}
              {settings.enableProforma !== false && (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 block">حالت پیش‌فاکتور</span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">عدم کسر از موجودی انبار تا تایید مشتری</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleProforma(!isProforma)}
                    className={`px-3 py-1.5 rounded-xl font-extrabold text-xs transition-colors ${
                      isProforma
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300'
                    }`}
                  >
                    {isProforma ? 'فعال (پیش‌فاکتور)' : 'فاکتور قطعی فروش'}
                  </button>
                </div>
              )}

              {/* Number and Date */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    شماره فاکتور:
                  </label>
                  <input
                    type="text"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 text-center focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                      تاریخ صدور:
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsDateModalOpen(true)}
                      className="text-[10px] text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Calendar className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      <span>تقویم شمسی</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={invoiceDate}
                      onChange={(e) => setInvoiceDate(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 text-center focus:ring-2 focus:ring-emerald-500 focus:outline-none font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setIsDateModalOpen(true)}
                      className="h-9 px-2.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl flex items-center justify-center cursor-pointer transition-colors shrink-0"
                      title="انتخاب از تقویم"
                    >
                      <Calendar className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Template Choice */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  قالب چاپ فاکتور:
                </label>
                {(() => {
                  const templateOptions: Array<{ id: 'standard' | 'official' | 'simple' | 'thermal'; label: string; enabled: boolean }> = [
                    { id: 'standard', label: 'استاندارد', enabled: settings.enableStandardTemplate !== false },
                    { id: 'official', label: 'رسمی دارایی', enabled: settings.enableOfficialTemplate !== false },
                    { id: 'simple', label: 'ساده و خوانا', enabled: settings.enableSimpleTemplate !== false },
                    { id: 'thermal', label: 'حرارتی فیش', enabled: settings.enableThermalTemplate !== false },
                  ];
                  const visibleTemplates = templateOptions.filter((t) => t.enabled || invoiceType === t.id);
                  const listToShow = visibleTemplates.length > 0 ? visibleTemplates : templateOptions;
                  return (
                    <div className={`grid gap-2 ${listToShow.length >= 4 ? 'grid-cols-2 sm:grid-cols-4' : listToShow.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                      {listToShow.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleSelectInvoiceType(tpl.id)}
                          className={`py-2 px-1 text-center rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                            invoiceType === tpl.id
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  );
                })()}

                {invoiceType === 'official' && (
                  <div className={`mt-2 p-2.5 border rounded-xl text-xs flex items-center justify-between gap-2 ${
                    autoApplyOfficialTax && taxEnabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-950 dark:text-emerald-200'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200'
                  }`}>
                    <div className="flex items-center gap-1.5 font-bold">
                      <CheckCircle2 className={`w-4 h-4 shrink-0 ${autoApplyOfficialTax && taxEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
                      <span>
                        {autoApplyOfficialTax && taxEnabled
                          ? 'قالب رسمی: مالیات بر ارزش افزوده به صورت خودکار به فاکتور افزوده شد.'
                          : !autoApplyOfficialTax
                          ? 'قالب رسمی انتخاب شده (افزودن خودکار مالیات در تنظیمات غیرفعال است).'
                          : 'قالب رسمی فعال است (مالیات به صورت دستی خاموش شده است).'}
                      </span>
                    </div>
                    <span className={`text-[11px] font-black px-2 py-0.5 rounded-md shrink-0 ${
                      taxEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}>
                      {taxEnabled ? `${toPersianDigits(safeTaxRate)}٪` : '۰٪'}
                    </span>
                  </div>
                )}
              </div>

              {/* Tax Toggle */}
              {renderVatControlCard(false)}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="w-full bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-extrabold text-xs py-2.5 rounded-xl transition-colors"
              >
                تایید و بستن
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: CHECKOUT / SETTLEMENT & PRINT (تسویه و ثبت نهایی) */}
      {isCheckoutModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-lg lg:max-w-2xl p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <FileText className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-base">تسویه حساب و ثبت فاکتور</h3>
                  <span className="text-[11px] text-slate-400 font-medium">روش تسویه و ثبت نهایی سند</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCheckoutModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Financial Summary Card */}
            <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-3.5 border border-slate-200 dark:border-slate-700/80 space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                <span>جمع اقلام ({toPersianDigits(items.length)} قلم):</span>
                <span className="font-bold">{formatPrice(subtotal)}</span>
              </div>

              {totalDiscount > 0 && (
                <div className="flex items-center justify-between text-rose-600 dark:text-rose-400 font-bold">
                  <span>تخفیف کل:</span>
                  <span>- {formatPrice(totalDiscount)}</span>
                </div>
              )}

              {taxEnabled && (
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>مالیات بر ارزش افزوده ({toPersianDigits(taxRate)}٪):</span>
                  <span className="font-bold">+ {formatPrice(taxAmount)}</span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-sm font-black text-slate-900 dark:text-slate-100">
                <span>مبلغ قابل پرداخت نهایی:</span>
                <span className="text-emerald-700 dark:text-emerald-300 text-base">{formatPrice(finalTotal)}</span>
              </div>
            </div>

            {/* Extra Discount Input */}
            {settings.enableInvoiceDiscount !== false && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  تخفیف کلی مازاد روی فاکتور:
                </label>
                <NumericInput
                  min={0}
                  value={extraDiscount || ''}
                  onChange={(num) => setExtraDiscount(num)}
                  placeholder="مبلغ تخفیف مازاد"
                  currency={settings.currency}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 text-left focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
            )}

            {/* VAT / Official Invoice Control */}
            {renderVatControlCard(false)}

            {/* Payment Method Selector */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
                روش پرداخت / تسویه:
              </label>
              <div id="checkout-payment-methods-grid" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {settings.enableCashPayment !== false && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cash')}
                    className={`group p-3 rounded-2xl border text-right transition-all flex items-center justify-between gap-3 cursor-pointer select-none active:scale-[0.99] ${
                      paymentMethod === 'cash'
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          paymentMethod === 'cash'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-slate-200'
                        }`}
                      >
                        <Banknote className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">پرداخت نقدی</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">دریافت وجه نقد فوری</span>
                      </div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        paymentMethod === 'cash'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70'
                      }`}
                    >
                      {paymentMethod === 'cash' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                )}

                {settings.enablePosPayment !== false && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('pos')}
                    className={`group p-3 rounded-2xl border text-right transition-all flex items-center justify-between gap-3 cursor-pointer select-none active:scale-[0.99] ${
                      paymentMethod === 'pos'
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          paymentMethod === 'pos'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-slate-200'
                        }`}
                      >
                        <CreditCard className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">کارتخوان (POS)</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">پایانه فروشگاهی</span>
                      </div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        paymentMethod === 'pos'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70'
                      }`}
                    >
                      {paymentMethod === 'pos' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                )}

                {settings.enableChequePayment !== false && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cheque')}
                    className={`group p-3 rounded-2xl border text-right transition-all flex items-center justify-between gap-3 cursor-pointer select-none active:scale-[0.99] ${
                      paymentMethod === 'cheque'
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          paymentMethod === 'cheque'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-slate-200'
                        }`}
                      >
                        <Landmark className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">چک صیادی</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">ثبت مشخصات و سررسید</span>
                      </div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        paymentMethod === 'cheque'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70'
                      }`}
                    >
                      {paymentMethod === 'cheque' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                )}

                {settings.enableTransferPayment !== false && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('transfer')}
                    className={`group p-3 rounded-2xl border text-right transition-all flex items-center justify-between gap-3 cursor-pointer select-none active:scale-[0.99] ${
                      paymentMethod === 'transfer'
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          paymentMethod === 'transfer'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-slate-200'
                        }`}
                      >
                        <ArrowUpDown className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">کارت به کارت / حواله</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">انتقال وجه و شماره پیگیری</span>
                      </div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        paymentMethod === 'transfer'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70'
                      }`}
                    >
                      {paymentMethod === 'transfer' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                )}

                {settings.enableCreditPayment !== false && (
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('credit');
                      if (paymentStatus === 'paid') {
                        setPaymentStatus('unpaid');
                        setPaidAmount(0);
                      }
                    }}
                    className={`group p-3 rounded-2xl border text-right transition-all flex items-center justify-between gap-3 cursor-pointer select-none active:scale-[0.99] ${
                      paymentMethod === 'credit'
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          paymentMethod === 'credit'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-slate-200'
                        }`}
                      >
                        <Calendar className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">حساب دفتری / نسیه</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">ثبت در حساب مشتری و تسویه آتی</span>
                      </div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        paymentMethod === 'credit'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70'
                      }`}
                    >
                      {paymentMethod === 'credit' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                )}
              </div>
            </div>

            {/* Payment Status (Paid / Unpaid / Partial) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                وضعیت پرداخت:
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentStatus('paid');
                    setPaidAmount(finalTotal);
                    if (paymentMethod === 'credit') {
                      setPaymentMethod('cash');
                    }
                  }}
                  className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors ${
                    paymentStatus === 'paid'
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  تسویه کامل
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPaymentStatus('partial');
                    if (paidAmount <= 0 || paidAmount >= finalTotal) {
                      setPaidAmount(Math.round(finalTotal / 2));
                    }
                    if (paymentMethod === 'credit') {
                      setPaymentMethod('cash');
                    }
                  }}
                  className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors ${
                    paymentStatus === 'partial'
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  بیعانه / بخشی
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPaymentStatus('unpaid');
                    setPaidAmount(0);
                    setPaymentMethod('credit');
                  }}
                  className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors ${
                    paymentStatus === 'unpaid'
                      ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300'
                      : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  نسیه / مانده حساب
                </button>
              </div>
            </div>

            {/* If Partial: Paid Amount input */}
            {paymentStatus === 'partial' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  مبلغ پرداخت شده نقدی / علی‌الحساب:
                </label>
                <NumericInput
                  min={0}
                  value={paidAmount || ''}
                  onChange={(num) => setPaidAmount(num)}
                  placeholder="مبلغ پرداختی"
                  currency={settings.currency}
                  showWords={true}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 text-left focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
            )}

            {/* Invoice Due Date (if enableDueDate !== false) */}
            {settings.enableDueDate !== false && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  تاریخ سررسید تسویه فاکتور (اختیاری):
                </label>
                <input
                  type="text"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  placeholder="مثلاً ۱۴۰۵/۰۹/۳۰"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 text-center focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
            )}

            {/* If Cheque: Cheque Details */}
            {paymentMethod === 'cheque' && (
              <div className="p-3 bg-amber-50/70 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 rounded-2xl space-y-2">
                <span className="text-xs font-extrabold text-amber-900 dark:text-amber-200 block">مشخصات چک صیادی:</span>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={chequeNumber}
                    onChange={(e) => setChequeNumber(e.target.value)}
                    placeholder="شماره صیادی ۱۶ رقمی"
                    className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={chequeDueDate}
                    onChange={(e) => setChequeDueDate(e.target.value)}
                    placeholder="تاریخ سررسید (۱۴۰۳/۰۵/۰۱)"
                    className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 text-center"
                  />
                </div>
                <input
                  type="text"
                  value={chequeName}
                  onChange={(e) => setChequeName(e.target.value)}
                  placeholder="نام صاحب حساب / بانک صادرکننده"
                  className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                />
              </div>
            )}

            {/* Notes */}
            {settings.enableInvoiceNotes !== false && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    توضیحات و یادداشت فاکتور:
                  </label>
                  <button
                    type="button"
                    onClick={handleFormatAllLinesWithBullet}
                    className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200 font-bold flex items-center gap-1 cursor-pointer hover:underline"
                    title="افزودن بولت (•) به تمام خطوط توضیحات"
                  >
                    <span>• بولت‌گذاری خطوط</span>
                  </button>
                </div>
                <textarea
                  value={notes}
                  onChange={handleNotesChange}
                  onKeyDown={handleNotesKeyDown}
                  onFocus={handleNotesFocus}
                  rows={3}
                  placeholder="• هر توضیح را بنویسید؛ با زدن Enter در آغاز هر خط بولت (•) قرار داده می‌شود..."
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-none leading-relaxed"
                />
                <p className="mt-1 text-[10px] text-slate-400">
                  💡 با فشردن کلید Enter، به طور خودکار در اول هر خط یک بولت (•) گذاشته می‌شود.
                </p>
              </div>
            )}

            {/* Actions: Save & Print vs Save */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                id="btn-save-and-print"
                onClick={() => handleFinalSubmit(true)}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm py-3 rounded-2xl transition-all shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>ثبت و چاپ فوری فاکتور</span>
              </button>

              <button
                type="button"
                id="btn-save-final"
                onClick={() => handleFinalSubmit(false)}
                className="flex-1 bg-[#1877f2] hover:bg-blue-600 text-white font-extrabold text-xs sm:text-sm py-3 rounded-2xl transition-all shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>ثبت نهایی فاکتور</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 7: ITEM PRICE CHANGE MODAL */}
      {mobileEditingItem && (
        <div 
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setMobileEditingItem(null);
            }
          }}
        >
          <form 
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveMobileEditItem();
            }}
            className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-sm p-5 shadow-2xl space-y-4 animate-in zoom-in-95"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-100 dark:border-emerald-900/50">
                  <Pencil className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 truncate">
                    ویرایش ردیف فاکتور (قیمت، تخفیف و توضیحات)
                  </h3>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                    {mobileEditingItem.productName} ({toPersianDigits(mobileEditingItem.quantity)} {mobileEditingItem.unit || 'عدد'})
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileEditingItem(null)}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Row-specific Description Input (توضیحات اختصاصی ردیف جهت چاپ و PDF) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  توضیح اختصاصی این ردیف (نمایش در چاپ و PDF):
                </label>
                {mobileEditDescription && (
                  <button
                    type="button"
                    onClick={() => setMobileEditDescription('')}
                    className="text-[10px] text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 font-bold cursor-pointer"
                  >
                    پاک کردن
                  </button>
                )}
              </div>
              <textarea
                value={mobileEditDescription}
                onChange={(e) => setMobileEditDescription(e.target.value)}
                placeholder="توضیح این کالا یا خدمت که زیر ردیف در چاپ و فایل PDF نشان داده می‌شود (مثلاً: گارانتی، مدل، رنگ، مشخصات، شماره سریال...)"
                rows={2}
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-900 resize-none transition-all"
              />
              <span className="text-[10px] text-slate-400 block">
                این توضیح در زیر نام کالا/خدمت در نسخه چاپی و خروجی PDF با قلم کوچک چاپ می‌شود.
              </span>
            </div>

            {/* Price Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  قیمت واحد جدید:
                </label>
                {(() => {
                  const catalogProd = products.find((p) => p.id === mobileEditingItem.productId);
                  if (
                    !catalogProd ||
                    mobileEditingItem.isService ||
                    isServiceItem(mobileEditingItem, products)
                  ) {
                    return null;
                  }
                  const matchedVariant = mobileEditingItem.variantId
                    ? catalogProd.variants?.find((v) => v.id === mobileEditingItem.variantId)
                    : undefined;
                  const baseWarehousePrice = getEffectiveProductPrice(
                    catalogProd,
                    matchedVariant,
                    pricingTier
                  );
                  if (baseWarehousePrice !== mobileEditUnitPrice) {
                    return (
                      <button
                        type="button"
                        onClick={() => setMobileEditUnitPrice(baseWarehousePrice)}
                        className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200 font-bold underline cursor-pointer"
                        title="بازگردانی به قیمت پیش‌فرض انبار"
                      >
                        قیمت پایه انبار: {formatPrice(baseWarehousePrice)}
                      </button>
                    );
                  }
                  return null;
                })()}
              </div>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  autoFocus
                  value={mobileEditUnitPrice ? toPersianDigits(mobileEditUnitPrice) : ''}
                  onChange={(e) => {
                    const clean = toEnglishDigits(e.target.value).replace(/\D/g, '');
                    setMobileEditUnitPrice(clean ? parseInt(clean, 10) : 0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveMobileEditItem();
                    }
                  }}
                  onFocus={(e) => e.target.select()}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-mono"
                  dir="ltr"
                  placeholder="۰"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold pointer-events-none">
                  {settings.currency || 'تومان'}
                </span>
              </div>
            </div>

            {/* Discount Input */}
            {settings.enableItemDiscount !== false && (
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  تخفیف این ردیف (اختیاری):
                </label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={mobileEditDiscount ? toPersianDigits(mobileEditDiscount) : ''}
                    onChange={(e) => {
                      const clean = toEnglishDigits(e.target.value).replace(/\D/g, '');
                      setMobileEditDiscount(clean ? parseInt(clean, 10) : 0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveMobileEditItem();
                      }
                    }}
                    onFocus={(e) => e.target.select()}
                    placeholder="۰"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 text-left font-mono"
                    dir="ltr"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-bold pointer-events-none">
                    {settings.currency || 'تومان'}
                  </span>
                </div>
              </div>
            )}

            {/* Total Preview */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-500 dark:text-slate-400">مجموع پس از کسر تخفیف:</span>
              <span className="font-black text-emerald-600 dark:text-emerald-400 font-mono" dir="ltr">
                {formatPrice(
                  Math.max(
                    0,
                    mobileEditingItem.quantity * mobileEditUnitPrice - mobileEditDiscount
                  )
                )}
              </span>
            </div>

            {/* Buttons */}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setMobileEditingItem(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer transition-colors"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-xs cursor-pointer active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>ذخیره تغییرات ردیف</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= MODAL: DEDICATED ROW DESCRIPTION MODAL ================= */}
      {descriptionModalItem && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150 font-['Vazirmatn']"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setDescriptionModalItem(null);
            }
          }}
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-5 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4 animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 border border-amber-200/80 dark:border-amber-800/70 shadow-2xs">
                  <Pencil className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 truncate">
                    توضیحات اختصاصی ردیف
                  </h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-bold truncate mt-0.5">
                    {descriptionModalItem.productName}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDescriptionModalItem(null)}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                title="بستن (ESC)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                متن توضیح ردیف (نمایش در پیش‌نمایش، چاپ و فایل PDF فاکتور):
              </label>
              <textarea
                autoFocus
                value={rowDescriptionInput}
                onChange={(e) => setRowDescriptionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    handleSaveRowDescription();
                  }
                }}
                rows={3}
                placeholder="توضیحات این ردیف (مثلاً: شماره سریال، گارانتی، مدل، رنگ، مشخصات فنی و...)"
                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-2xl p-3 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-900 resize-none transition-all leading-relaxed"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-normal">
                💡 این توضیح مستقیماً در زیر عنوان کالا یا خدمت در فاکتور رسمی، پیش‌فاکتور و برگه خروج انبار چاپ خواهد شد. (کلید میانبر ذخیره: <kbd className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200">Ctrl+Enter</kbd>)
              </p>
            </div>

            {/* Quick Suggestions Chips */}
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-[10px] text-slate-400 font-bold ml-1">پیشنهاد سریع:</span>
              {[
                'دارای ۱۸ ماه گارانتی شرکتی',
                'رنگ‌بندی و سایز درخواستی مشتری',
                'تحویل فوری و سلامت فیزیکی',
                'سفارش اختصاصی',
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setRowDescriptionInput((prev) => (prev ? `${prev} - ${chip}` : chip));
                  }}
                  className="text-[10px] bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300 border border-slate-200/80 dark:border-slate-700/80 rounded-lg px-2 py-1 transition-colors cursor-pointer font-medium"
                >
                  + {chip}
                </button>
              ))}
            </div>

            {/* Footer Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDescriptionModalItem(null)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer transition-colors"
              >
                انصراف
              </button>

              {descriptionModalItem.description && (
                <button
                  type="button"
                  onClick={handleDeleteRowDescription}
                  className="py-2.5 px-3 rounded-xl border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 font-bold text-xs cursor-pointer transition-colors inline-flex items-center gap-1"
                  title="حذف توضیح این ردیف"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف توضیح</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveRowDescription}
                className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md shadow-emerald-600/20 cursor-pointer active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>ثبت و ذخیره توضیح</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: DIRECT ROW MOVE & SWAP DIALOG ================= */}
      {moveItemDialog.isOpen && items[moveItemDialog.fromIndex] && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-2xs">
                  <ArrowUpDown className="w-4 h-4 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-800 dark:text-slate-100">
                    جابجایی ردیف {toPersianDigits(moveItemDialog.fromIndex + 1)}
                  </h3>
                  <p className="text-[11px] text-slate-400 font-medium truncate max-w-[200px]">
                    {items[moveItemDialog.fromIndex].productName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoveItemDialog((prev) => ({ ...prev, isOpen: false }))}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mode Selector Tabs: انتقال ردیف (Move) یا تعویض جایگاه (Swap) */}
            <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl gap-1">
              <button
                type="button"
                onClick={() => setMoveItemDialog((prev) => ({ ...prev, mode: 'move' }))}
                className={`py-2 text-xs font-black rounded-xl transition-all cursor-pointer ${
                  moveItemDialog.mode === 'move'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                انتقال به ردیف جدید
              </button>
              <button
                type="button"
                onClick={() => setMoveItemDialog((prev) => ({ ...prev, mode: 'swap' }))}
                className={`py-2 text-xs font-black rounded-xl transition-all cursor-pointer ${
                  moveItemDialog.mode === 'swap'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                تعویض جایگاه (Swap)
              </button>
            </div>

            {moveItemDialog.mode === 'move' ? (
              <div className="space-y-3">
                <div className="text-xs text-slate-700 dark:text-slate-200 font-bold flex items-center justify-between">
                  <span>انتقال ردیف {toPersianDigits(moveItemDialog.fromIndex + 1)} به شماره ردیف:</span>
                  <span className="text-indigo-600 dark:text-indigo-400 font-black text-sm font-mono">
                    ردیف {toPersianDigits(moveItemDialog.targetPosition)}
                  </span>
                </div>

                {/* Quick Number Selector Grid */}
                <div className="grid grid-cols-5 gap-1.5 max-h-40 overflow-y-auto p-1.5 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-100 dark:border-slate-800">
                  {items.map((_, i) => {
                    const pos = i + 1;
                    const isCurrent = moveItemDialog.fromIndex === i;
                    const isSelected = moveItemDialog.targetPosition === pos;
                    return (
                      <button
                        key={pos}
                        type="button"
                        disabled={isCurrent}
                        onClick={() => setMoveItemDialog((prev) => ({ ...prev, targetPosition: pos }))}
                        className={`py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex flex-col items-center justify-center ${
                          isSelected
                            ? 'bg-indigo-600 text-white shadow-xs scale-105'
                            : isCurrent
                            ? 'bg-slate-200/60 dark:bg-slate-700/60 text-slate-400 cursor-not-allowed opacity-60'
                            : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80 active:scale-95'
                        }`}
                      >
                        <span>{toPersianDigits(pos)}</span>
                        {isCurrent && <span className="text-[9px] font-normal">فعلی</span>}
                      </button>
                    );
                  })}
                </div>

                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed bg-indigo-50/70 dark:bg-indigo-950/45 p-2.5 rounded-xl border border-indigo-100 dark:border-indigo-900/50 space-y-1">
                  <div className="font-bold text-indigo-900 dark:text-indigo-200">نحوه عملکرد جابجایی:</div>
                  <div>
                    ردیف {toPersianDigits(moveItemDialog.fromIndex + 1)} برداشته شده و در جایگاه ردیف {toPersianDigits(moveItemDialog.targetPosition)} قرار می‌گیرد و سایر ردیف‌ها به طور خودکار جابجا می‌شوند.
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-slate-700 dark:text-slate-200 font-bold">
                  تعویض جایگاه ردیف <span className="text-indigo-600 dark:text-indigo-400 font-black">{toPersianDigits(moveItemDialog.fromIndex + 1)}</span> با کدام ردیف؟
                </div>

                {/* Select target item to swap with */}
                <div className="space-y-1.5 max-h-44 overflow-y-auto p-1 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-100 dark:border-slate-800">
                  {items.map((it, i) => {
                    const pos = i + 1;
                    const isCurrent = moveItemDialog.fromIndex === i;
                    const isSelected = moveItemDialog.targetPosition === pos;
                    return (
                      <button
                        key={it.id || i}
                        type="button"
                        disabled={isCurrent}
                        onClick={() => setMoveItemDialog((prev) => ({ ...prev, targetPosition: pos }))}
                        className={`w-full text-right p-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : isCurrent
                            ? 'bg-slate-200/50 dark:bg-slate-700/50 text-slate-400 cursor-not-allowed opacity-50'
                            : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-black shrink-0 ${isSelected ? 'bg-indigo-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}>
                            ردیف {toPersianDigits(pos)}
                          </span>
                          <span className="truncate">{it.productName}</span>
                        </div>
                        {isCurrent && <span className="text-[10px] text-slate-400 shrink-0">ردیف جاری</span>}
                      </button>
                    );
                  })}
                </div>

                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed bg-indigo-50/70 dark:bg-indigo-950/45 p-2.5 rounded-xl border border-indigo-100 dark:border-indigo-900/50 space-y-1">
                  <div className="font-bold text-indigo-900 dark:text-indigo-200">نحوه عملکرد تعویض (Swap):</div>
                  <div>
                    جایگاه ردیف {toPersianDigits(moveItemDialog.fromIndex + 1)} و ردیف {toPersianDigits(moveItemDialog.targetPosition)} با هم عوض می‌شود (مثلاً ردیف ۱ به ۲ و ردیف ۲ به ۱ منتقل می‌گردد).
                  </div>
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setMoveItemDialog((prev) => ({ ...prev, isOpen: false }))}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleExecuteMoveDialog}
                className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-xs cursor-pointer active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>
                  {moveItemDialog.mode === 'move'
                    ? `انتقال به ردیف ${toPersianDigits(moveItemDialog.targetPosition)}`
                    : `تعویض با ردیف ${toPersianDigits(moveItemDialog.targetPosition)}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: REORDER ALL ITEMS MODAL ================= */}
      {isReorderModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-100 dark:border-slate-800 flex flex-col max-h-[85vh] space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-2xs">
                  <ArrowUpDown className="w-5 h-5 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-800 dark:text-slate-100">
                    مدیریت و ترتیب ردیف‌های کالاها
                  </h3>
                  <p className="text-xs text-slate-400">
                    جابجایی، تعویض ردیف‌ها و انتقال به موقعیت دلخواه در فاکتور
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsReorderModalOpen(false)}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Helper Banner */}
            <div className="bg-indigo-50/70 dark:bg-indigo-950/45 border border-indigo-100 dark:border-indigo-900/50 rounded-2xl p-3 flex items-center justify-between gap-2 text-xs">
              <span className="text-indigo-800 dark:text-indigo-300 font-bold leading-relaxed">
                می‌توانید با دکمه‌های بالا/پایین، درگ و رها کردن، یا انتخاب شماره ردیف جدید، جایگاه اقلام را تغییر دهید.
              </span>
              <button
                type="button"
                onClick={handleReverseItems}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-black text-[11px] border border-indigo-200/80 dark:border-indigo-800/70 shrink-0 cursor-pointer active:scale-95 transition-all shadow-2xs"
                title="معکوس کردن کامل ترتیب اقلام فاکتور"
              >
                معکوس کردن ترتیب
              </button>
            </div>

            {/* Items List */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {items.map((item, idx) => {
                const isDragging = draggedIndex === idx;
                const isOver = dragOverIndex === idx;
                return (
                  <div
                    key={item.id || idx}
                    draggable
                    onDragStart={() => handleDragStart(idx)}
                    onDragOver={(e) => handleDragOver(e, idx)}
                    onDrop={() => handleDrop(idx)}
                    onDragEnd={handleDragEnd}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-2xl border transition-all ${
                      isDragging
                        ? 'opacity-40 border-dashed border-2 border-indigo-400 bg-indigo-50 dark:bg-indigo-950/50'
                        : isOver
                        ? 'border-t-2 border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/35'
                        : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 border-slate-200 dark:border-slate-700/80'
                    }`}
                  >
                    {/* Drag Handle & Row Badge */}
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="text-slate-300 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
                        <GripVertical className="w-4 h-4" />
                      </span>

                      <span className="min-w-14 text-center px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-black text-xs border border-indigo-100 dark:border-indigo-900/50 font-mono">
                        ردیف {toPersianDigits(idx + 1)}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="font-black text-xs text-slate-800 dark:text-slate-100 truncate">
                          {item.productName}
                        </div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5">
                          <span>{toPersianDigits(item.quantity)} {item.unit}</span>
                          <span>•</span>
                          <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold" dir="ltr">{formatPrice(item.total)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Controls: Up/Down buttons + Jump Select */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Move Up */}
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveItemUp(idx)}
                        className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-600 dark:text-slate-300 hover:text-indigo-600 disabled:opacity-20 flex items-center justify-center transition-colors cursor-pointer"
                        title="انتقال به یک ردیف بالاتر"
                      >
                        <ChevronUp className="w-4 h-4" />
                      </button>

                      {/* Move Down */}
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => handleMoveItemDown(idx)}
                        className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-600 dark:text-slate-300 hover:text-indigo-600 disabled:opacity-20 flex items-center justify-center transition-colors cursor-pointer"
                        title="انتقال به یک ردیف پایین‌تر"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>

                      {/* Move to Position Dropdown */}
                      <div className="relative">
                        <select
                          value={idx + 1}
                          onChange={(e) => {
                            const targetPos = parseInt(e.target.value, 10);
                            handleMoveItemToPosition(idx, targetPos - 1);
                          }}
                          className="bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-lg px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700 outline-none cursor-pointer transition-colors"
                          title="انتقال مستقیم به شماره ردیف دلخواه (مثلاً ردیف ۱ به ۳)"
                        >
                          {items.map((_, pIdx) => (
                            <option key={pIdx + 1} value={pIdx + 1}>
                              به ردیف {toPersianDigits(pIdx + 1)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsReorderModalOpen(false)}
                className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-black text-xs shadow-xs cursor-pointer active:scale-95 transition-all flex items-center gap-1.5"
              >
                <Check className="w-4 h-4 text-emerald-400" />
                <span>تایید و بازگشت به فاکتور</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: OFFICIAL SELLER QUICK EDIT MODAL ================= */}
      {isOfficialSellerModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-2xs">
                  <Building2 className="w-5 h-5 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-800 dark:text-slate-100">
                    مشخصات فروشنده رسمی (فاکتور دارایی)
                  </h3>
                  <p className="text-xs text-slate-400">
                    این اطلاعات در بالای فاکتور رسمی ثبت، ذخیره و چاپ می‌شود.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOfficialSellerModalOpen(false)}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form Fields */}
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1">
                  ۱. نام فروشنده / نام شرکت و شخص حقوقی <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={officialSellerName}
                  onChange={(e) => setOfficialSellerName(e.target.value)}
                  placeholder="مثال: شرکت تجارت گستر ایرانیان"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1">
                    ۲. شماره اقتصادی (کد اقتصادی دارایی) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={officialEconomicCode}
                    onChange={(e) => setOfficialEconomicCode(e.target.value)}
                    placeholder="۱۲ رقم کد اقتصادی"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 text-left focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1">
                    ۳. شماره ثبت شرکت یا پروانه کسب <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={officialRegistrationNumber}
                    onChange={(e) => setOfficialRegistrationNumber(e.target.value)}
                    placeholder="شماره ثبت رسمی"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 text-left focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                    dir="ltr"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1">
                  ۴. شماره تلفن رسمی فروشنده <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={officialPhone}
                  onChange={(e) => setOfficialPhone(e.target.value)}
                  placeholder="تلفن ثابت یا همراه"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 text-left focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1">
                  ۵. نشانی و آدرس دقیق فروشنده رسمی <span className="text-rose-500">*</span>
                </label>
                <textarea
                  value={officialAddress}
                  onChange={(e) => setOfficialAddress(e.target.value)}
                  rows={2}
                  placeholder="نشانی کامل جهت درج در سربرگ بالای فاکتور رسمی..."
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none leading-relaxed"
                />
              </div>
            </div>

            {/* Actions */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => handleSaveOfficialSellerInfo(true)}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-xs cursor-pointer active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>ذخیره در این فاکتور و تنظیمات دائمی</span>
              </button>

              <button
                type="button"
                onClick={() => handleSaveOfficialSellerInfo(false)}
                className="py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs cursor-pointer active:scale-95 transition-all"
              >
                <span>فقط اعمال در این فاکتور</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: INVOICE / PROFORMA DATE PICKER (تغییر تاریخ فاکتور یا پیش‌فاکتور) */}
      <InvoiceDateModal
        isOpen={isDateModalOpen}
        currentDate={invoiceDate}
        invoiceNumber={invoiceNumber}
        isProforma={isProforma}
        onSave={(newDate) => {
          setInvoiceDate(newDate);
        }}
        onClose={() => setIsDateModalOpen(false)}
      />

      {/* MODAL: CHOOSE INVOICE VS PROFORMA ON FINAL SUBMISSION */}
      {saveTypePromptModal.isOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150 font-['Vazirmatn']"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setSaveTypePromptModal({ isOpen: false, shouldPrint: false });
            }
          }}
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-5 sm:p-6 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4 animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 border border-blue-100 dark:border-blue-900/50 shadow-2xs">
                  <FileText className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100 leading-tight">
                    انتخاب نوع ثبت سند
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate mt-0.5">
                    مایلید این سند به چه صورت در سیستم ثبت گردد؟
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSaveTypePromptModal({ isOpen: false, shouldPrint: false })}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                title="بستن (ESC)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Options */}
            <div className="space-y-3 pt-1">
              {/* Option 1: فاکتور فروش (قطعی) */}
              <button
                type="button"
                onClick={() => handleConfirmSaveWithType(false, saveTypePromptModal.shouldPrint)}
                className={`w-full text-right p-4 rounded-2xl border-2 transition-all flex items-center justify-between gap-3 group cursor-pointer shadow-xs active:scale-[0.99] ${
                  !isProforma
                    ? 'border-emerald-500 bg-emerald-50/80 dark:bg-emerald-950/50 hover:bg-emerald-100/90 dark:hover:bg-emerald-900/60'
                    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-emerald-400 dark:hover:border-emerald-600 hover:bg-emerald-50/40'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0 group-hover:scale-105 transition-transform">
                    <Check className="w-6 h-6 stroke-[2.5]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-slate-900 dark:text-slate-100 text-sm sm:text-base">
                        ثبت به عنوان فاکتور فروش
                      </span>
                      {!isProforma && (
                        <span className="text-[10px] bg-emerald-600 text-white px-2 py-0.5 rounded-full font-bold">
                          پیش‌فرض
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      ثبت فاکتور رسمی قطعی، ثبت در مانده و گردش حسابداری طرف‌حساب و کسر موجودی انبار
                    </p>
                  </div>
                </div>
                <ChevronLeft className="w-5 h-5 text-emerald-700 dark:text-emerald-300 shrink-0 group-hover:-translate-x-1 transition-transform" />
              </button>

              {/* Option 2: پیش‌فاکتور (پیش‌نویس) */}
              {settings.enableProforma !== false && (
                <button
                  type="button"
                  onClick={() => handleConfirmSaveWithType(true, saveTypePromptModal.shouldPrint)}
                  className={`w-full text-right p-4 rounded-2xl border-2 transition-all flex items-center justify-between gap-3 group cursor-pointer shadow-xs active:scale-[0.99] ${
                    isProforma
                      ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-950/50 hover:bg-indigo-100/90 dark:hover:bg-indigo-900/60'
                      : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-indigo-400 dark:hover:border-indigo-600 hover:bg-indigo-50/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0 group-hover:scale-105 transition-transform">
                      <FileText className="w-6 h-6 stroke-[2.2]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900 dark:text-slate-100 text-sm sm:text-base">
                          ثبت به عنوان پیش‌فاکتور
                        </span>
                        {isProforma && (
                          <span className="text-[10px] bg-indigo-600 text-white px-2 py-0.5 rounded-full font-bold">
                            پیش‌فرض
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                        پیش‌نویس استعلام قیمت؛ بدون اعمال در حسابداری و بدون کسر از موجودی انبار
                      </p>
                    </div>
                  </div>
                  <ChevronLeft className="w-5 h-5 text-indigo-700 dark:text-indigo-300 shrink-0 group-hover:-translate-x-1 transition-transform" />
                </button>
              )}
            </div>

            {/* Cancel Button */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSaveTypePromptModal({ isOpen: false, shouldPrint: false })}
                className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition-colors cursor-pointer"
              >
                انصراف و بازگشت
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
