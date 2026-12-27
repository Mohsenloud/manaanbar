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
import { renderInvoiceBuilderDesktopView } from './invoiceBuilder/InvoiceBuilderDesktopView';
import { renderInvoiceBuilderCatalogModals } from './invoiceBuilder/InvoiceBuilderCatalogModals';
import { renderInvoiceBuilderCheckoutModals } from './invoiceBuilder/InvoiceBuilderCheckoutModals';
import { renderInvoiceBuilderRowModals } from './invoiceBuilder/InvoiceBuilderRowModals';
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

  const builderCtx = {
    addCreatedProductToInvoice,
    autoApplyOfficialTax,
    canEditCatalogProducts,
    catalogCategory,
    catalogOnlyInStock,
    categories,
    categoryCodeMap,
    chequeDueDate,
    chequeName,
    chequeNumber,
    currentUser,
    customerName,
    customerPhone,
    customerSearchQuery,
    descriptionModalItem,
    desktopCatalogCategory,
    desktopCatalogSearch,
    desktopFastSearch,
    desktopFastSearchResults,
    desktopFilteredProducts,
    desktopSidebarTab,
    displayedItems,
    dragOverIndex,
    draggedIndex,
    dueDate,
    editProductForm,
    editingCatalogProduct,
    editingInvoice,
    enabledPaymentMethods,
    extraDiscount,
    filteredProducts,
    finalTotal,
    getEffectiveProductPrice,
    handleAddProduct,
    handleAddServiceItem,
    handleCatalogProductCategoryChange,
    handleCloseCatalogProductModal,
    handleConfirmSaveWithType,
    handleCreateCustomer,
    handleDeleteRowDescription,
    handleDesktopFastSearchKeyDown,
    handleDragEnd,
    handleDragOver,
    handleDragStart,
    handleDrop,
    handleExecuteMoveDialog,
    handleFinalSubmit,
    handleFormatAllLinesWithBullet,
    handleMoveItemDown,
    handleMoveItemToPosition,
    handleMoveItemUp,
    handleNotesChange,
    handleNotesFocus,
    handleNotesKeyDown,
    handleOpenCreateCatalogProduct,
    handleOpenEditProduct,
    handleOpenMobileEditItem,
    handleOpenMoveDialog,
    handleOpenRowDescription,
    handleRegenerateCatalogCode,
    handleRemoveItem,
    handleRenumberAllProductsByCategory,
    handleReverseItems,
    handleSaveMobileEditItem,
    handleSaveOfficialSellerInfo,
    handleSaveProductEdit,
    handleSaveRowDescription,
    handleSelectCustomer,
    handleSelectInvoiceType,
    handleSetQuantity,
    handleSwitchPricingTier,
    handleToggleCatalogProduct,
    handleToggleProforma,
    invoiceDate,
    invoiceNumber,
    invoiceType,
    isCheckoutModalOpen,
    isCreatingCatalogProduct,
    isCustomerModalOpen,
    isDateModalOpen,
    isEditing,
    isNewCustomerFormOpen,
    isOfficialSellerModalOpen,
    isProductCatalogOpen,
    isProforma,
    isReorderModalOpen,
    isServiceModalOpen,
    isSettingsModalOpen,
    items,
    mobileEditDescription,
    mobileEditDiscount,
    mobileEditUnitPrice,
    mobileEditingItem,
    moveItemDialog,
    newCustAddress,
    newCustName,
    newCustNationalId,
    newCustPhone,
    newCustType,
    notes,
    officialAddress,
    officialEconomicCode,
    officialPhone,
    officialRegistrationNumber,
    officialSellerName,
    onCancel,
    paidAmount,
    paymentMethod,
    paymentStatus,
    pricingTier,
    productCatalogSearch,
    products,
    renderVatControlCard,
    rowDescriptionInput,
    safeTaxRate,
    saveTypePromptModal,
    selectedCustomerId,
    serviceDescription,
    serviceName,
    servicePrice,
    serviceQuantity,
    serviceUnit,
    setAddCreatedProductToInvoice,
    setCatalogCategory,
    setCatalogOnlyInStock,
    setChequeDueDate,
    setChequeName,
    setChequeNumber,
    setCustomerSearchQuery,
    setDescriptionModalItem,
    setDesktopCatalogCategory,
    setDesktopCatalogSearch,
    setDesktopFastSearch,
    setDesktopSidebarTab,
    setDueDate,
    setEditProductForm,
    setExtraDiscount,
    setInvoiceDate,
    setInvoiceNumber,
    setIsCatalogCodeManual,
    setIsCheckoutModalOpen,
    setIsCustomerModalOpen,
    setIsDateModalOpen,
    setIsNewCustomerFormOpen,
    setIsOfficialSellerModalOpen,
    setIsProductCatalogOpen,
    setIsReorderModalOpen,
    setIsServiceModalOpen,
    setIsSettingsModalOpen,
    setMobileEditDescription,
    setMobileEditDiscount,
    setMobileEditUnitPrice,
    setMobileEditingItem,
    setMoveItemDialog,
    setNewCustAddress,
    setNewCustName,
    setNewCustNationalId,
    setNewCustPhone,
    setNewCustType,
    setOfficialAddress,
    setOfficialEconomicCode,
    setOfficialPhone,
    setOfficialRegistrationNumber,
    setOfficialSellerName,
    setPaidAmount,
    setPaymentMethod,
    setPaymentStatus,
    setProductCatalogSearch,
    setRowDescriptionInput,
    setSaveTypePromptModal,
    setServiceDescription,
    setServiceName,
    setServicePrice,
    setServiceQuantity,
    setServiceUnit,
    setTaxToast,
    setVariantPickerProduct,
    setViewingCatalogProduct,
    settings,
    sortedFilteredCustomers,
    subtotal,
    taxAmount,
    taxEnabled,
    taxRate,
    taxToast,
    totalDiscount,
    variantPickerProduct,
    viewingCatalogProduct,
  };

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
        <div className="border-b border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 sticky top-0 z-20 pt-[env(safe-area-inset-top,0px)] shrink-0 shadow-2xs">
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
      {renderInvoiceBuilderDesktopView(builderCtx)}

      {/* ========================================================================= */}
      {/*                               MODALS                                      */}
      {/* ========================================================================= */}

      {renderInvoiceBuilderCatalogModals(builderCtx)}

      {renderInvoiceBuilderCheckoutModals(builderCtx)}

      {renderInvoiceBuilderRowModals(builderCtx)}
    </div>
  );
};
