import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Product, ProductVariant, StockMovement, StoreSettings, AppUser, Invoice, ExitSlipData, InboundReceipt, InboundReceiptItem, InboundReceiptVerificationUpdates, PurchaseInvoice, DirectTransfer, Customer } from '../types';
import { toPersianDigits, toEnglishDigits, getCurrentJalaliDate, getCurrentJalaliTime, formatPrice, formatNumber, formatThousands } from '../utils/jalali';
import { StorageService, canUserViewBuyPrices, normalizeCategoryName, categoryKey } from '../utils/storage';
import { isReadOnlyUser, isWarehouseUser, canUserOperateWarehouseVouchers } from '../utils/permissions';
import { exportProductsToExcel, exportExitSlipsListToExcel } from '../utils/excelHelper';
import { ExcelImportModal } from './ExcelImportModal';
import { ExitSlipModal } from './ExitSlipModal';
import { ExitSlipDeliveryModal, ExitSlipDeliverySavePayload } from './ExitSlipDeliveryModal';
import { ExitSlipDetailsModal } from './ExitSlipDetailsModal';
import { CustomerExportModal } from './CustomerExportModal';
import { InboundReceiptsList } from './InboundReceiptsList';
import { DirectTransfersList } from './DirectTransfersList';
import { CategoryManagerModal } from './CategoryManagerModal';
import { ProductDetailsModal } from './ProductDetailsModal';
import { ProductModal } from './ProductModal';
import { WarehouseStatsModal } from './WarehouseStatsModal';
import { SmartPagination, paginateArray } from './SmartPagination';
import { autoSendExitSlipReportToTelegram } from '../utils/telegramService';
import { hasPhysicalGoods } from '../utils/serviceHelper';
import { getExitSlipItemProgress } from '../utils/exitSlipHelper';
import { confirmAction } from '../utils/confirmDialog';
import { compareExitSlipItemsDesc, compareStockMovementsDesc } from '../utils/voucherSort';
import { ErrorBoundary } from './ErrorBoundary';
import { NumericInput } from './NumericInput';
import { 
  Plus, 
  Search, 
  AlertTriangle, 
  ArrowDownRight, 
  ArrowUpLeft, 
  ArrowLeftRight,
  Edit3, 
  Trash2, 
  History, 
  PackageCheck, 
  Boxes,
  Filter,
  CheckCircle2,
  X,
  Printer,
  FileText,
  Clock,
  Truck,
  AlertCircle,
  Eye,
  Check,
  Layers,
  FileSpreadsheet,
  Download,
  Upload,
  Sparkles,
  SlidersHorizontal,
  Barcode,
  RefreshCw,
  Hash,
  FolderTree,
  Tag,
  BarChart3,
  ChevronDown
} from 'lucide-react';
import {
  generateNextProductCode,
  generateProductBarcode,
  generateVariantCode,
  generateVariantBarcode,
} from '../utils/codeGenerator';

interface InventoryManagerProps {
  products: Product[];
  movements: StockMovement[];
  invoices?: Invoice[];
  purchaseInvoices?: PurchaseInvoice[];
  inboundReceipts?: InboundReceipt[];
  settings: StoreSettings;
  currentUser?: AppUser;
  onSaveProduct: (product: Product) => void;
  onDeleteProduct: (productId: string) => void;
  onAdjustStock: (
    productId: string, 
    type: 'purchase' | 'adjustment' | 'return' | 'set_stock', 
    quantity: number, 
    note: string,
    variantId?: string,
    exactStock?: number
  ) => void;
  onImportProducts?: (products: Product[], mode: 'merge' | 'replace') => void;
  onRefreshProducts?: () => void;
  onConfirmInboundReceipt?: (
    receiptId: string,
    verifiedItems: InboundReceiptItem[],
    warehouseNotes: string,
    verifiedBy: string,
    receiptUpdates?: InboundReceiptVerificationUpdates
  ) => void;
  onCreatePurchaseFromReceipt?: (receipt: InboundReceipt) => void;
  onDeleteInboundReceipt?: (receiptId: string) => void;
  selectedInboundReceiptId?: string | null;
  initialSubTab?: 'items' | 'inbound-receipts' | 'exit-slips' | 'direct-transfers' | 'movements';
  onSubTabChange?: (subTab: 'items' | 'inbound-receipts' | 'exit-slips' | 'direct-transfers' | 'movements') => void;
  onUpdateSettings?: (newSettings: StoreSettings) => void;
  onToast?: (message: string) => void;
}

export const InventoryManager: React.FC<InventoryManagerProps> = ({
  products,
  movements,
  invoices = [],
  purchaseInvoices = [],
  inboundReceipts = [],
  settings,
  currentUser,
  onSaveProduct,
  onDeleteProduct,
  onAdjustStock,
  onImportProducts,
  onRefreshProducts,
  onConfirmInboundReceipt,
  onCreatePurchaseFromReceipt,
  onDeleteInboundReceipt,
  selectedInboundReceiptId,
  initialSubTab,
  onSubTabChange,
  onUpdateSettings,
  onToast,
}) => {
  const isReadOnly = isReadOnlyUser(currentUser);
  const isWarehouse = isWarehouseUser(currentUser);
  const canOperateVouchers = canUserOperateWarehouseVouchers(currentUser);
  const canMutateInventory =
    !isReadOnly &&
    !isWarehouse &&
    (!currentUser ||
      currentUser.role === 'admin' ||
      Boolean(currentUser.permissions?.canAccessAdmin || currentUser.permissions?.canManageInventory));

  const [activeSubTab, setActiveSubTab] = useState<'items' | 'inbound-receipts' | 'exit-slips' | 'direct-transfers' | 'movements'>(() => {
    if (selectedInboundReceiptId) return 'inbound-receipts';
    if (initialSubTab) {
      if (isWarehouse && (initialSubTab === 'items' || initialSubTab === 'movements')) {
        return 'exit-slips';
      }
      return initialSubTab;
    }
    return isWarehouse ? 'exit-slips' : 'items';
  });

  const handleSelectSubTab = (sub: 'items' | 'inbound-receipts' | 'exit-slips' | 'direct-transfers' | 'movements') => {
    if (isWarehouse && (sub === 'items' || sub === 'movements')) {
      return;
    }
    setActiveSubTab(sub);
    onSubTabChange?.(sub);
  };

  useEffect(() => {
    if (selectedInboundReceiptId) {
      setActiveSubTab('inbound-receipts');
      onSubTabChange?.('inbound-receipts');
    } else if (initialSubTab && initialSubTab !== activeSubTab) {
      if (isWarehouse && (initialSubTab === 'items' || initialSubTab === 'movements')) {
        setActiveSubTab('exit-slips');
        onSubTabChange?.('exit-slips');
      } else if (initialSubTab === 'direct-transfers' && settings?.enableDirectTransfers === false) {
        const fallback = isWarehouse ? 'exit-slips' : 'items';
        setActiveSubTab(fallback);
        onSubTabChange?.(fallback);
      } else {
        setActiveSubTab(initialSubTab);
      }
    }
  }, [initialSubTab, selectedInboundReceiptId, settings?.enableDirectTransfers, isWarehouse]);

  useEffect(() => {
    if (isWarehouse && (activeSubTab === 'items' || activeSubTab === 'movements')) {
      setActiveSubTab('exit-slips');
      onSubTabChange?.('exit-slips');
      return;
    }
    if (activeSubTab === 'direct-transfers' && settings?.enableDirectTransfers === false) {
      const fallback = isWarehouse ? 'exit-slips' : 'items';
      setActiveSubTab(fallback);
      onSubTabChange?.(fallback);
    }
  }, [activeSubTab, settings?.enableDirectTransfers, isWarehouse]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    try {
      return localStorage.getItem('sepehr_inventory_category') || 'all';
    } catch {
      return 'all';
    }
  });
  const [stockStatusFilter, setStockStatusFilter] = useState<'all' | 'in_stock' | 'low_stock' | 'out_of_stock'>(() => {
    try {
      return (localStorage.getItem('sepehr_inventory_stock_filter') as any) || 'all';
    } catch {
      return 'all';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('sepehr_inventory_category', selectedCategory);
    } catch {}
  }, [selectedCategory]);

  useEffect(() => {
    try {
      localStorage.setItem('sepehr_inventory_stock_filter', stockStatusFilter);
    } catch {}
  }, [stockStatusFilter]);

  // Smart Pagination states
  const [itemsPage, setItemsPage] = useState(1);
  const [itemsPageSize, setItemsPageSize] = useState(50);
  const [movementsPage, setMovementsPage] = useState(1);
  const [movementsPageSize, setMovementsPageSize] = useState(50);
  const [slipsPage, setSlipsPage] = useState(1);
  const [slipsPageSize, setSlipsPageSize] = useState(50);

  useEffect(() => {
    setItemsPage(1);
  }, [searchQuery, selectedCategory, stockStatusFilter]);

  // Direct Transfers (خروج و ورود بدون فاکتور - امانی/تعمیرات)
  const [directTransfers, setDirectTransfers] = useState<DirectTransfer[]>(() => StorageService.getDirectTransfers());

  // Exit Slips State
  const [exitSlipLogs, setExitSlipLogs] = useState<Record<string, ExitSlipData>>(() => StorageService.getExitSlipLogs());
  const [selectedExitSlipInvoice, setSelectedExitSlipInvoice] = useState<Invoice | null>(null);
  const [selectedExitSlipBatchId, setSelectedExitSlipBatchId] = useState<string | null>(null);
  const [historyModalInvoice, setHistoryModalInvoice] = useState<Invoice | null>(null);
  const [deliveryModalInvoice, setDeliveryModalInvoice] = useState<Invoice | null>(null);
  const [detailSlipInvoice, setDetailSlipInvoice] = useState<Invoice | null>(null);
  const [exitSlipSearch, setExitSlipSearch] = useState('');
  const [exitSlipFilter, setExitSlipFilter] = useState<'all' | 'pending_delivery' | 'partial_delivery' | 'delivered' | 'unprinted' | 'printed'>('all');

  useEffect(() => {
    setSlipsPage(1);
  }, [exitSlipSearch, exitSlipFilter]);
  const [isCustomerExportModalOpen, setIsCustomerExportModalOpen] = useState(false);
  const [customerExportSelected, setCustomerExportSelected] = useState<Customer | null>(null);
  const [customersList, setCustomersList] = useState<Customer[]>(() => StorageService.getCustomers());

  // Categories State & Management
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [categoriesList, setCategoriesList] = useState<string[]>(() => StorageService.getCategories());

  // Internal toast notifications
  const [internalToast, setInternalToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const internalToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (internalToastTimerRef.current) clearTimeout(internalToastTimerRef.current);
    };
  }, []);

  const notifyToast = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (internalToastTimerRef.current) clearTimeout(internalToastTimerRef.current);
    setInternalToast({ message: msg, type });
    if (onToast) onToast(msg);
    internalToastTimerRef.current = setTimeout(() => {
      setInternalToast(null);
    }, 4500);
  };

  // Keep storage in sync with updates
  useEffect(() => {
    const unsub = StorageService.subscribe(() => {
      setExitSlipLogs(StorageService.getExitSlipLogs());
      setDirectTransfers(StorageService.getDirectTransfers());
      setCustomersList(StorageService.getCustomers());
      setCategoriesList(StorageService.getCategories());
    });
    return () => unsub();
  }, []);

  // Modal states
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isVariantModalOpen, setIsVariantModalOpen] = useState(false);
  const [isStatsModalOpen, setIsStatsModalOpen] = useState(false);
  
  // Excel Import Modal State
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Stock Adjustment Modal
  const [adjustingProduct, setAdjustingProduct] = useState<Product | null>(null);
  const [adjustType, setAdjustType] = useState<'purchase' | 'adjustment' | 'set_stock'>('purchase');
  const [adjustQuantity, setAdjustQuantity] = useState<number>(1);
  const [exactStockTarget, setExactStockTarget] = useState<number>(0);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [adjustNote, setAdjustNote] = useState<string>('');

  // Delete Confirmation Modal
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);

  // Detail Modal for Clean 1-Row / 2-Row List View
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);

  // User selection for table display: 'single_row' (فقط نام و دسته) | 'double_row' (دو ردیفه)
  const [productTableView, setProductTableView] = useState<'single_row' | 'double_row'>(() => {
    const saved = localStorage.getItem('inventory_product_table_view');
    return saved === 'double_row' ? 'double_row' : 'single_row';
  });

  const handleSetProductTableView = (mode: 'single_row' | 'double_row') => {
    setProductTableView(mode);
    localStorage.setItem('inventory_product_table_view', mode);
  };

  // Mobile Filter & View Unified Dropdown state & ref
  const [isMobileFilterDropdownOpen, setIsMobileFilterDropdownOpen] = useState(false);
  const mobileFilterDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (mobileFilterDropdownRef.current && !mobileFilterDropdownRef.current.contains(event.target as Node)) {
        setIsMobileFilterDropdownOpen(false);
      }
    };
    if (isMobileFilterDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isMobileFilterDropdownOpen]);

  // Header Actions Dropdown state & ref
  const [isActionsDropdownOpen, setIsActionsDropdownOpen] = useState(false);
  const actionsDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (actionsDropdownRef.current && !actionsDropdownRef.current.contains(event.target as Node)) {
        setIsActionsDropdownOpen(false);
      }
    };
    if (isActionsDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isActionsDropdownOpen]);

  // Combined, Normalized & Deduped Categories list (preserves custom sort order)
  const categories = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const addIfNew = (raw?: string) => {
      const clean = normalizeCategoryName(raw);
      if (!clean) return;
      const k = clean.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push(k === 'عمومی' ? 'عمومی' : clean);
    };
    categoriesList.forEach(addIfNew);
    products.forEach((p) => addIfNew(p.category));
    if (!seen.has('عمومی')) {
      out.unshift('عمومی');
    }
    return out;
  }, [categoriesList, products]);

  // O(P) precomputed product counts per normalized category key
  const categoryCountsMap = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of products) {
      const k = categoryKey(p.category || 'عمومی') || 'عمومی';
      counts[k] = (counts[k] || 0) + 1;
    }
    return counts;
  }, [products]);

  // Category CRUD Handlers
  const handleAddCategory = (name: string) => {
    if (!canMutateInventory) return false;
    const success = StorageService.addCategory(name);
    if (success) {
      setCategoriesList(StorageService.getCategories());
    }
    return success;
  };

  const handleRenameCategory = (oldName: string, newName: string) => {
    if (!canMutateInventory) return false;
    const success = StorageService.renameCategory(oldName, newName, true);
    if (success) {
      const cleanNew = normalizeCategoryName(newName);
      setCategoriesList(StorageService.getCategories());
      if (categoryKey(selectedCategory) === categoryKey(oldName)) {
        setSelectedCategory(cleanNew);
      }
      onRefreshProducts?.();
    }
    return success;
  };

  const handleDeleteCategory = (name: string, reassignTo = 'عمومی') => {
    if (!canMutateInventory) return false;
    const success = StorageService.deleteCategory(name, reassignTo);
    if (success) {
      setCategoriesList(StorageService.getCategories());
      if (categoryKey(selectedCategory) === categoryKey(name)) {
        setSelectedCategory('all');
      }
      onRefreshProducts?.();
    }
    return success;
  };

  // Filtered products
  const filteredProducts = products.filter((p) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.code.toLowerCase().includes(q) ||
      (p.variants && p.variants.some((v) => v.name.toLowerCase().includes(q) || (v.code && v.code.toLowerCase().includes(q)))) ||
      (p.description && p.description.toLowerCase().includes(q));

    const matchesCategory =
      selectedCategory === 'all' ||
      categoryKey(p.category || 'عمومی') === categoryKey(selectedCategory);

    let matchesStock = true;
    if (stockStatusFilter === 'out_of_stock') {
      matchesStock = p.stock === 0;
    } else if (stockStatusFilter === 'low_stock') {
      matchesStock = p.stock > 0 && p.stock <= p.minStockAlert;
    } else if (stockStatusFilter === 'in_stock') {
      matchesStock = p.stock > p.minStockAlert;
    }

    return matchesSearch && matchesCategory && matchesStock;
  });

  // Open New Product Modal - با تعیین خودکار کد بر اساس دسته‌بندی و بارکد توسط سیستم
  const handleOpenNewProduct = () => {
    if (!canMutateInventory) return;
    const defaultCategory = selectedCategory !== 'all' ? selectedCategory : 'عمومی';
    const nextCode = generateNextProductCode(products, defaultCategory, categories);
    const nextBarcode = generateProductBarcode(nextCode, products);
    setEditingProduct({
      id: '',
      code: nextCode,
      barcode: nextBarcode,
      name: '',
      category: defaultCategory,
      unit: 'عدد',
      buyPrice: 0,
      sellPrice: 0,
      stock: 0,
      minStockAlert: 5,
      description: '',
      updatedAt: getCurrentJalaliDate(),
      hasVariants: false,
      variants: [],
    });
    setIsProductModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEditProduct = (prod: Product) => {
    if (!canMutateInventory) return;
    const otherProducts = products.filter((p) => p.id !== prod.id);
    const safeCode = prod.code?.trim() || generateNextProductCode(otherProducts, prod.category, categories);
    const safeBarcode = prod.barcode?.trim() || generateProductBarcode(safeCode, otherProducts);
    setEditingProduct({
      ...prod,
      code: safeCode,
      barcode: safeBarcode,
      hasVariants: !!prod.hasVariants,
      variants: prod.variants ? prod.variants.map((v, idx) => ({
        ...v,
        code: v.code?.trim() || generateVariantCode(safeCode, idx + 1, v.name),
        barcode: v.barcode?.trim() || generateVariantBarcode(safeCode, idx + 1, products),
      })) : [],
    });
    setIsProductModalOpen(true);
  };

  // تولید مجدد کد کالا بر اساس دسته‌بندی توسط سیستم
  const handleRegenerateCode = () => {
    if (!editingProduct) return;
    const otherProducts = products.filter((p) => p.id !== editingProduct.id);
    const newCode = generateNextProductCode(otherProducts, editingProduct.category, categories);
    setEditingProduct({
      ...editingProduct,
      code: newCode,
    });
  };

  // Variant helper functions for Product Modal
  const handleToggleHasVariants = (enabled: boolean) => {
    if (!editingProduct) return;
    if (enabled && (!editingProduct.variants || editingProduct.variants.length === 0)) {
      const vCode = generateVariantCode(editingProduct.code || '101', 1, 'طوسی');
      const vBarcode = generateVariantBarcode(editingProduct.code || '101', 1, products);
      const defaultVariant: ProductVariant = {
        id: `var-${Date.now()}-1`,
        name: 'طوسی',
        code: vCode,
        barcode: vBarcode,
        stock: editingProduct.stock || 0,
        buyPrice: editingProduct.buyPrice || 0,
        sellPrice: editingProduct.sellPrice || 0,
      };
      setEditingProduct({
        ...editingProduct,
        hasVariants: true,
        variants: [defaultVariant],
      });
      setIsVariantModalOpen(true);
    } else {
      setEditingProduct({
        ...editingProduct,
        hasVariants: enabled,
      });
      if (enabled) {
        setIsVariantModalOpen(true);
      }
    }
  };

  const handleAddQuickVariant = (variantName: string) => {
    if (!editingProduct) return;
    const currentVariants = editingProduct.variants || [];
    if (currentVariants.some((v) => v.name.trim().toLowerCase() === variantName.trim().toLowerCase())) {
      return;
    }
    const variantIndex = currentVariants.length + 1;
    const vCode = generateVariantCode(editingProduct.code || '101', variantIndex, variantName);
    const vBarcode = generateVariantBarcode(editingProduct.code || '101', variantIndex, products);
    const newVariant: ProductVariant = {
      id: `var-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      name: variantName,
      code: vCode,
      barcode: vBarcode,
      stock: 0,
      buyPrice: editingProduct.buyPrice || 0,
      sellPrice: editingProduct.sellPrice || 0,
    };
    const nextList = [...currentVariants, newVariant];
    const totalStock = nextList.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    setEditingProduct({
      ...editingProduct,
      hasVariants: true,
      variants: nextList,
      stock: totalStock,
    });
  };

  const handleUpdateVariantField = (varId: string, field: keyof ProductVariant, value: any) => {
    if (!editingProduct || !editingProduct.variants) return;
    const nextVariants = editingProduct.variants.map((v) => {
      if (v.id === varId) {
        return { ...v, [field]: value };
      }
      return v;
    });
    const totalStock = nextVariants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    setEditingProduct({
      ...editingProduct,
      variants: nextVariants,
      stock: totalStock,
    });
  };

  const handleRemoveVariant = (varId: string) => {
    if (!editingProduct || !editingProduct.variants) return;
    const nextVariants = editingProduct.variants.filter((v) => v.id !== varId);
    const totalStock = nextVariants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    setEditingProduct({
      ...editingProduct,
      variants: nextVariants,
      hasVariants: nextVariants.length > 0,
      stock: totalStock,
    });
  };

  // Save Product Form
  const handleSaveProductForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canMutateInventory || !editingProduct || !editingProduct.name.trim()) return;

    const otherProducts = products.filter((p) => p.id !== editingProduct.id);
    const finalCode = editingProduct.code.trim() || generateNextProductCode(otherProducts, editingProduct.category, categories);
    const finalBarcode = editingProduct.barcode?.trim() || generateProductBarcode(finalCode, otherProducts);

    const hasVars = !!editingProduct.hasVariants && (editingProduct.variants?.length || 0) > 0;
    const cleanVariants = hasVars 
      ? (editingProduct.variants || [])
          .filter((v) => v.name && v.name.trim().length > 0)
          .map((v, vIdx) => ({
            ...v,
            code: v.code?.trim() || generateVariantCode(finalCode, vIdx + 1, v.name),
            barcode: v.barcode?.trim() || generateVariantBarcode(finalCode, vIdx + 1, products),
          }))
      : [];
    const totalStock = hasVars && cleanVariants.length > 0
      ? cleanVariants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0)
      : Math.max(0, Number(editingProduct.stock) || 0);

    const catNameRaw = normalizeCategoryName(editingProduct.category) || 'عمومی';
    const catName = categories.find((c) => categoryKey(c) === catNameRaw.toLowerCase()) || catNameRaw;
    if (catName) {
      handleAddCategory(catName);
    }

    const saved: Product = {
      ...editingProduct,
      category: catName,
      id: editingProduct.id || `prod-${Date.now()}`,
      name: editingProduct.name.trim(),
      code: finalCode,
      barcode: finalBarcode,
      buyPrice: Math.max(0, Number(editingProduct.buyPrice) || 0),
      sellPrice: Math.max(0, Number(editingProduct.sellPrice) || 0),
      stock: totalStock,
      minStockAlert: Math.max(0, Number(editingProduct.minStockAlert) || 0),
      updatedAt: getCurrentJalaliDate(),
      hasVariants: hasVars,
      variants: cleanVariants,
    };

    onSaveProduct(saved);
    setIsProductModalOpen(false);
    setEditingProduct(null);
  };

  // Open Adjust Modal
  const handleOpenAdjustStock = (prod: Product, type: 'purchase' | 'adjustment' | 'set_stock' = 'purchase') => {
    if (!canMutateInventory) return;
    setAdjustingProduct(prod);
    setAdjustType(type);
    setAdjustQuantity(1);
    const hasVars = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
    const firstVarId = hasVars ? prod.variants![0].id : '';
    setSelectedVariantId(firstVarId);

    const initialCurrentStock = hasVars && firstVarId
      ? (prod.variants?.find((v) => v.id === firstVarId)?.stock || 0)
      : (prod.stock || 0);
    setExactStockTarget(initialCurrentStock);

    setAdjustNote(
      type === 'purchase'
        ? 'ورود کالای جدید به انبار (خرید)'
        : type === 'set_stock'
        ? 'ثبت موجودی واقعی در انبارگردانی'
        : 'کاهش موجودی و انبارگردانی'
    );
  };

  // Submit Stock Adjustment
  const handleSubmitStockAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canMutateInventory || !adjustingProduct) return;

    const hasVars = !!adjustingProduct.hasVariants && Array.isArray(adjustingProduct.variants) && adjustingProduct.variants.length > 0;
    const currentTargetStock = hasVars && selectedVariantId
      ? (adjustingProduct.variants?.find((v) => v.id === selectedVariantId)?.stock || 0)
      : (adjustingProduct.stock || 0);

    if (adjustType === 'set_stock') {
      const cleanExact = Math.max(0, Number(exactStockTarget) || 0);
      const diff = Math.abs(cleanExact - currentTargetStock);
      onAdjustStock(
        adjustingProduct.id,
        'set_stock',
        diff,
        adjustNote.trim() || 'ثبت موجودی واقعی در انبارگردانی',
        selectedVariantId || undefined,
        cleanExact
      );
    } else {
      const cleanQty = Math.max(1, Number(adjustQuantity) || 1);
      onAdjustStock(
        adjustingProduct.id,
        adjustType,
        cleanQty,
        adjustNote.trim() || (adjustType === 'purchase' ? 'ورود کالای جدید به انبار' : 'کاهش و خروج از انبار'),
        selectedVariantId || undefined
      );
    }
    setAdjustingProduct(null);
  };

  // Quick stats
  const totalItemsCount = products.length;
  const lowStockCount = products.filter((p) => p.stock > 0 && p.stock <= p.minStockAlert).length;
  const outOfStockCount = products.filter((p) => p.stock === 0).length;
  const totalStockUnits = products.reduce((sum, p) => sum + p.stock, 0);

  const getResolvedSlipLog = (inv: Invoice): ExitSlipData =>
    exitSlipLogs[inv.id] || inv.exitSlip || { invoiceId: inv.id, printCount: 0, history: [] };

  // Exit slip stats & filters (فقط فاکتورهای قطعی و دارای کالای فیزیکی دارای حواله خروج هستند، پیش‌فاکتورها و خدمات فاقد حواله خروج می‌باشند)
  // مرتب‌سازی نزولی از جدیدترین تاریخ و جدیدترین شماره حواله به پایین
  const regularInvoices = useMemo(() => {
    return invoices
      .filter((inv) => !inv.isProforma && hasPhysicalGoods(inv, products))
      .sort((a, b) => {
        const slipA = exitSlipLogs[a.id] || a.exitSlip;
        const slipB = exitSlipLogs[b.id] || b.exitSlip;
        return compareExitSlipItemsDesc(
          {
            date: a.date,
            slipNumber: slipA?.slipNumber,
            invoiceNumber: a.invoiceNumber,
            createdAt: a.createdAt,
            convertedAt: a.convertedAt,
            id: a.id,
          },
          {
            date: b.date,
            slipNumber: slipB?.slipNumber,
            invoiceNumber: b.invoiceNumber,
            createdAt: b.createdAt,
            convertedAt: b.convertedAt,
            id: b.id,
          }
        );
      });
  }, [invoices, products, exitSlipLogs]);

  const sortedMovements = useMemo(
    () => [...movements].sort(compareStockMovementsDesc),
    [movements]
  );

  const unprintedSlipsCount = regularInvoices.filter(
    (inv) => (getResolvedSlipLog(inv).printCount || 0) === 0
  ).length;
  const printedSlipsCount = regularInvoices.length - unprintedSlipsCount;
  const pendingDeliverySlipsCount = regularInvoices.filter(
    (inv) => getExitSlipItemProgress(inv, getResolvedSlipLog(inv), products).status !== 'delivered'
  ).length;
  const partialDeliverySlipsCount = regularInvoices.filter(
    (inv) => getExitSlipItemProgress(inv, getResolvedSlipLog(inv), products).status === 'partial'
  ).length;
  const deliveredSlipsCount = regularInvoices.filter(
    (inv) => getExitSlipItemProgress(inv, getResolvedSlipLog(inv), products).status === 'delivered'
  ).length;

  const totalDispatchedUnits = regularInvoices.reduce(
    (sum, inv) => sum + inv.items.reduce((s, it) => s + it.quantity, 0),
    0
  );

  const pendingInboundCount = inboundReceipts.filter(
    (r) => r.status === 'pending_verification'
  ).length;

  const handleOpenExitSlip = (inv: Invoice, batchId?: string | null) => {
    if (inv.isProforma) {
      window.dispatchEvent(
        new CustomEvent('sepehr-toast', {
          detail: {
            message: 'امکان صدور حواله خروج برای پیش‌فاکتور وجود ندارد. حواله خروج انبار صرفاً برای فاکتورهای رسمی و قطعی صادر می‌گردد.',
          },
        })
      );
      return;
    }
    if (!hasPhysicalGoods(inv, products)) {
      window.dispatchEvent(
        new CustomEvent('sepehr-toast', {
          detail: {
            message: 'این سند مربوط به ثبت خدمات بوده و فاقد کالای فیزیکی است؛ بنابراین نیازی به تولید حواله خروج انبار ندارد.',
          },
        })
      );
      return;
    }
    // اطمینان از تخصیص شماره ترتیبی و منظم به حواله خروج انبار (در حالت فقط مشاهده بدون نوشتن در دیتابیس)
    let currentLog = exitSlipLogs[inv.id] || inv.exitSlip;
    if (!currentLog?.slipNumber) {
      if (canOperateVouchers) {
        const assignedSlipNum = StorageService.getOrAssignExitSlipNumber(inv.id, inv.invoiceNumber);
        currentLog = {
          ...(currentLog || { invoiceId: inv.id, printCount: 0, history: [] }),
          slipNumber: assignedSlipNum,
        };
        setExitSlipLogs((prev) => ({
          ...prev,
          [inv.id]: currentLog!,
        }));
      }
    }
    setSelectedExitSlipBatchId(batchId || null);
    setSelectedExitSlipInvoice(inv);
  };

  const handleRecordExitSlipPrint = (invoiceId: string, currentSlipLog?: ExitSlipData) => {
    if (!canOperateVouchers) return;
    const targetInv = invoices.find((i) => i.id === invoiceId);
    const currentInMemory = currentSlipLog || exitSlipLogs[invoiceId] || targetInv?.exitSlip;
    const updated = StorageService.recordExitSlipPrint(
      invoiceId,
      currentUser?.fullName || 'انباردار',
      undefined,
      currentInMemory
    );
    setExitSlipLogs((prev) => ({
      ...prev,
      [invoiceId]: updated,
    }));
  };

  const handleSaveExitSlipDelivery = (
    invoiceId: string,
    deliveryData: ExitSlipDeliverySavePayload
  ): ExitSlipData | undefined => {
    if (!canOperateVouchers) return undefined;
    const updated = StorageService.updateExitSlipDelivery(invoiceId, deliveryData);
    setExitSlipLogs((prev) => ({
      ...prev,
      [invoiceId]: updated,
    }));

    if (deliveryData.isDelivered) {
      if (updated.deliveryStatus === 'partial') {
        const stageNum = updated.deliveryBatches?.length || 1;
        notifyToast(`تحویل مرحله ${toPersianDigits(stageNum)} ثبت شد (باقیمانده در انبار محفوظ است).`, 'success');
      } else {
        notifyToast('تحویل کامل بار با موفقیت ثبت شد.', 'success');
      }

      // ارسال خودکار گزارش حواله خروج به تلگرام در صورت تایید تحویل (مرحله‌ای یا کامل)
      const liveSettings = StorageService.getSettings() || settings;
      const shouldSendExitConfirm = liveSettings.telegramAutoSendExitSlipConfirm ?? Boolean(liveSettings.telegramAutoSendExitSlip);
      if (liveSettings.telegramBotEnabled && shouldSendExitConfirm) {
        const targetInvoice = invoices.find((inv) => inv.id === invoiceId);
        if (targetInvoice) {
          autoSendExitSlipReportToTelegram(targetInvoice, updated, true, liveSettings, currentUser, {
            onStart: () => notifyToast('در حال ارسال گزارش حواله خروج به تلگرام...', 'info'),
            onSuccess: (msg) => notifyToast(msg || '✈️ گزارش تایید حواله خروج با موفقیت به تلگرام ارسال شد.', 'success'),
            onError: (err) => notifyToast('⚠️ خطا در ارسال حواله خروج به تلگرام: ' + err, 'error'),
          });
        }
      }
    }
    return updated;
  };

  const handleQuickToggleDelivery = async (invoiceId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!canOperateVouchers) return;
    const targetInv = invoices.find((i) => i.id === invoiceId);
    const current = exitSlipLogs[invoiceId] || targetInv?.exitSlip || { invoiceId, printCount: 0, history: [] };
    const progress = getExitSlipItemProgress(targetInv, current, products);
    const isCurrentlyCompleted = progress.status === 'delivered';

    if (isCurrentlyCompleted && progress.batches.length > 1) {
      const ok = await confirmAction('این حواله دارای چندین نوبت تحویل مرحله‌ای است. آیا کل تحویل‌های آن لغو شود؟', {
        title: 'لغو کامل تحویل حواله',
        confirmLabel: 'بله، لغو شود',
        variant: 'danger',
      });
      if (!ok) return;
    }

    const updated = StorageService.updateExitSlipDelivery(
      invoiceId,
      isCurrentlyCompleted
        ? {
            isDelivered: false,
            deliveryMode: 'reset',
            deliveredAt: '',
            deliveredBy: '',
            receiverName: current.receiverName || '',
            receiverPhone: current.receiverPhone || '',
            vehicleInfo: current.vehicleInfo || '',
            deliveryNotes: current.deliveryNotes || '',
          }
        : {
            isDelivered: true,
            deliveryMode: 'full_remaining',
            deliveredAt: `${getCurrentJalaliDate()} - ساعت ${getCurrentJalaliTime()}`,
            deliveredBy: currentUser?.fullName || 'انباردار',
            receiverName: current.receiverName || targetInv?.customerName || '',
            receiverPhone: current.receiverPhone || targetInv?.customerPhone || '',
            vehicleInfo: current.vehicleInfo || '',
            deliveryNotes: current.deliveryNotes || '',
          }
    );
    setExitSlipLogs((prev) => ({
      ...prev,
      [invoiceId]: updated,
    }));

    // ارسال خودکار به تلگرام در صورت تغییر به وضعیت تحویل‌شده
    if (!isCurrentlyCompleted) {
      const liveSettings = StorageService.getSettings() || settings;
      const shouldSendExitConfirm = liveSettings.telegramAutoSendExitSlipConfirm ?? Boolean(liveSettings.telegramAutoSendExitSlip);
      if (liveSettings.telegramBotEnabled && shouldSendExitConfirm) {
        const targetInvoice = invoices.find((inv) => inv.id === invoiceId);
        if (targetInvoice) {
          autoSendExitSlipReportToTelegram(targetInvoice, updated, true, liveSettings, currentUser, {
            onStart: () => notifyToast('در حال ارسال گزارش حواله خروج به تلگرام...', 'info'),
            onSuccess: (msg) => notifyToast(msg || '✈️ گزارش تایید حواله خروج با موفقیت به تلگرام ارسال شد.', 'success'),
            onError: (err) => notifyToast('⚠️ خطا در ارسال حواله خروج به تلگرام: ' + err, 'error'),
          });
        }
      }
    }
  };

  const handleDeleteDeliveryBatch = async (invoiceId: string, batchId: string) => {
    if (!canOperateVouchers) return;
    const confirmed = await confirmAction('آیا از حذف این نوبت تحویل اطمینان دارید؟ مقدار اقلام آن به باقیمانده انبار برمی‌گردد.', {
      title: 'حذف نوبت تحویل',
      confirmLabel: 'بله، حذف شود',
      variant: 'danger',
    });
    if (!confirmed) return;
    const updated = StorageService.deleteExitSlipDeliveryBatch(invoiceId, batchId);
    setExitSlipLogs((prev) => ({
      ...prev,
      [invoiceId]: updated,
    }));
    notifyToast('نوبت تحویل حذف شد و باقیمانده اقلام بروزرسانی گردید.', 'info');
  };

  // Direct Transfers Handlers (خروج و ورود بدون فاکتور - تعمیرات/امانی)
  const activeDirectCount = directTransfers.filter(
    (t) => t.status === 'dispatched' || t.status === 'partially_returned'
  ).length;

  const handleSaveDirectDispatch = (data: Omit<DirectTransfer, 'id' | 'createdAt'>) => {
    if (!canOperateVouchers) return;
    StorageService.createDirectTransferDispatch(data);
    setDirectTransfers(StorageService.getDirectTransfers());
    onRefreshProducts?.();
    notifyToast(`حواله خروج دستگاه / امانی (${data.transferNumber}) با موفقیت ثبت شد.`, 'success');
  };

  const handleUpdateDirectTransfer = (transferId: string, updates: Partial<DirectTransfer>) => {
    if (!canOperateVouchers) return;
    StorageService.updateDirectTransfer(transferId, updates);
    setDirectTransfers(StorageService.getDirectTransfers());
    notifyToast('اطلاعات حواله امانی / تعمیرات با موفقیت ویرایش شد.', 'success');
  };

  const handleCompleteDirectTransferWithoutReturn = (transferId: string, reasonNote?: string) => {
    if (!canOperateVouchers) return;
    StorageService.completeDirectTransferWithoutReturn(transferId, reasonNote || '');
    setDirectTransfers(StorageService.getDirectTransfers());
    notifyToast('حواله به عنوان مختومه (بدون بازگشت به انبار) ثبت شد.', 'info');
  };

  const handleSaveDirectReturn = (transferId: string, returnData: any) => {
    if (!canOperateVouchers) return;
    StorageService.recordDirectTransferReturn(transferId, returnData);
    setDirectTransfers(StorageService.getDirectTransfers());
    onRefreshProducts?.();
    notifyToast('بازگشت کالا / دستگاه به انبار با موفقیت ثبت شد.', 'success');
  };

  const handleDeleteDirectTransfer = (transferId: string, returnStock: boolean) => {
    if (!canMutateInventory) return;
    StorageService.deleteDirectTransfer(transferId, returnStock);
    setDirectTransfers(StorageService.getDirectTransfers());
    if (returnStock) {
      onRefreshProducts?.();
    }
    notifyToast('حواله امانی / تعمیرات حذف شد.', 'info');
  };

  const filteredExitSlips = regularInvoices.filter((inv) => {
    const log: Partial<ExitSlipData> = getResolvedSlipLog(inv);
    const progress = getExitSlipItemProgress(inv, log, products);
    if (exitSlipFilter === 'pending_delivery' && progress.status === 'delivered') return false;
    if (exitSlipFilter === 'partial_delivery' && progress.status !== 'partial') return false;
    if (exitSlipFilter === 'delivered' && progress.status !== 'delivered') return false;
    if (exitSlipFilter === 'unprinted' && (log.printCount || 0) > 0) return false;
    if (exitSlipFilter === 'printed' && (log.printCount || 0) === 0) return false;

    if (exitSlipSearch.trim()) {
      const q = exitSlipSearch.toLowerCase();
      const matchesSlipNum = (log.slipNumber || '').toLowerCase().includes(q);
      const matchesNum = inv.invoiceNumber.toLowerCase().includes(q) || matchesSlipNum;
      const matchesCust = inv.customerName.toLowerCase().includes(q);
      const matchesItem = inv.items.some((it) => it.productName.toLowerCase().includes(q));
      const matchesReceiver = (log.receiverName || '').toLowerCase().includes(q);
      const matchesPhone = (log.receiverPhone || '').includes(q);
      const matchesVehicle = (log.vehicleInfo || '').toLowerCase().includes(q);
      return matchesNum || matchesCust || matchesItem || matchesReceiver || matchesPhone || matchesVehicle;
    }
    return true;
  });

  return (
    <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6 pb-12">
      {/* Toast Notification Banner */}
      {internalToast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-70 pointer-events-none animate-fadeIn">
          <div className={`px-4 py-2.5 rounded-xl shadow-xl border text-xs font-bold flex items-center gap-2 ${
            internalToast.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700/80'
              : internalToast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80'
              : 'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border-blue-300 dark:border-blue-700/80'
          }`}>
            <span>{internalToast.message}</span>
          </div>
        </div>
      )}
      {/* MOBILE-FIRST DEDICATED WAREHOUSE NAVIGATION BAR (STICKY BELOW MAIN HEADER) */}
      <div className="sm:hidden sticky top-16 z-20 bg-slate-100/95 dark:bg-slate-900/95 backdrop-blur-xs pb-2 pt-1.5 -mx-3 px-3 border-b border-slate-200/90 dark:border-slate-700/80 shadow-2xs">
        <div
          className={`grid gap-1 p-1 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 shadow-xs ${
            isWarehouse
              ? settings?.enableDirectTransfers !== false
                ? 'grid-cols-3'
                : 'grid-cols-2'
              : settings?.enableDirectTransfers !== false
              ? 'grid-cols-5'
              : 'grid-cols-4'
          }`}
        >
          {/* Tab 1: کالاها و موجودی */}
          {!isWarehouse && (
          <button
            type="button"
            id="mobile-tab-items"
            onClick={() => handleSelectSubTab('items')}
            className={`flex flex-col items-center justify-center py-2 px-0.5 rounded-xl transition-all duration-200 active:scale-95 cursor-pointer relative ${
              activeSubTab === 'items'
                ? 'bg-gradient-to-b from-blue-600 to-blue-700 text-white shadow-xs font-black ring-1 ring-blue-500/30'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white font-semibold'
            }`}
          >
            <Boxes className="w-4 h-4" />
            <span className="text-[10px] mt-0.5 whitespace-nowrap font-bold">کالاها</span>
            <span className={`text-[9px] font-mono tabular-nums ${activeSubTab === 'items' ? 'text-blue-100 font-bold' : 'text-slate-400'}`}>
              ({toPersianDigits(products.length)})
            </span>
          </button>
          )}

          {/* Tab 2: حواله ورود کالا */}
          <button
            type="button"
            id="mobile-tab-inbound"
            onClick={() => handleSelectSubTab('inbound-receipts')}
            title={`کل حواله‌های ورود: ${toPersianDigits(inboundReceipts.length)}${pendingInboundCount > 0 ? ` • تاییدنشده: ${toPersianDigits(pendingInboundCount)}` : ''}`}
            className={`flex flex-col items-center justify-center py-2 px-0.5 rounded-xl transition-all duration-200 active:scale-95 cursor-pointer relative ${
              activeSubTab === 'inbound-receipts'
                ? 'bg-gradient-to-b from-emerald-600 to-emerald-700 text-white shadow-xs font-black ring-1 ring-emerald-500/30'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white font-semibold'
            }`}
          >
            <ArrowDownRight className="w-4 h-4" />
            <span className="text-[10px] mt-0.5 whitespace-nowrap font-bold">حواله ورود</span>
            {pendingInboundCount > 0 ? (
              <span className={`mt-0.5 text-[9px] font-mono font-black tabular-nums px-1.5 py-0.5 rounded-md border leading-none ${
                activeSubTab === 'inbound-receipts'
                  ? 'bg-amber-300 text-amber-950 dark:text-amber-200 border-amber-200 dark:border-amber-800/70'
                  : 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700/80'
              }`}>
                {toPersianDigits(pendingInboundCount)}
              </span>
            ) : (
              <span className={`text-[9px] font-mono tabular-nums ${activeSubTab === 'inbound-receipts' ? 'text-emerald-100 font-bold' : 'text-slate-400'}`}>
                ({toPersianDigits(inboundReceipts.length)})
              </span>
            )}
          </button>

          {/* Tab 3: برگه خروج فاکتورها */}
          <button
            type="button"
            id="mobile-tab-exit-slips"
            onClick={() => handleSelectSubTab('exit-slips')}
            title={`کل برگه‌های خروج: ${toPersianDigits(regularInvoices.length)}${pendingDeliverySlipsCount > 0 ? ` • تاییدنشده: ${toPersianDigits(pendingDeliverySlipsCount)}` : ''}`}
            className={`flex flex-col items-center justify-center py-2 px-0.5 rounded-xl transition-all duration-200 active:scale-95 cursor-pointer relative ${
              activeSubTab === 'exit-slips'
                ? 'bg-gradient-to-b from-indigo-600 to-indigo-700 text-white shadow-xs font-black ring-1 ring-indigo-500/30'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white font-semibold'
            }`}
          >
            <Truck className="w-4 h-4" />
            <span className="text-[10px] mt-0.5 whitespace-nowrap font-bold">برگه خروج</span>
            {pendingDeliverySlipsCount > 0 ? (
              <span className={`mt-0.5 text-[9px] font-mono font-black tabular-nums px-1.5 py-0.5 rounded-md border leading-none ${
                activeSubTab === 'exit-slips'
                  ? 'bg-amber-300 text-amber-950 dark:text-amber-200 border-amber-200 dark:border-amber-800/70'
                  : 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700/80'
              }`}>
                {toPersianDigits(pendingDeliverySlipsCount)}
              </span>
            ) : (
              <span className={`text-[9px] font-mono tabular-nums ${activeSubTab === 'exit-slips' ? 'text-indigo-100 font-bold' : 'text-slate-400'}`}>
                ({toPersianDigits(regularInvoices.length)})
              </span>
            )}
          </button>

          {/* Tab 4: خروج مستقیم بدون فاکتور (امانی / تعمیرات) */}
          {settings?.enableDirectTransfers !== false && (
            <button
              type="button"
              id="mobile-tab-direct-transfers"
              onClick={() => handleSelectSubTab('direct-transfers')}
              className={`flex flex-col items-center justify-center py-2 px-0.5 rounded-xl transition-all duration-200 active:scale-95 cursor-pointer relative ${
                activeSubTab === 'direct-transfers'
                  ? 'bg-gradient-to-b from-amber-600 to-amber-700 text-white shadow-xs font-black ring-1 ring-amber-500/30'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white font-semibold'
              }`}
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span className="text-[10px] mt-0.5 whitespace-nowrap font-bold">تعمیرات/امانی</span>
              <span className={`text-[9px] font-mono tabular-nums ${activeSubTab === 'direct-transfers' ? 'text-amber-100 font-bold' : 'text-slate-400'}`}>
                ({toPersianDigits(directTransfers.length)})
              </span>
            </button>
          )}

          {/* Tab 5: گردش و کاردکس */}
          {!isWarehouse && (
          <button
            type="button"
            id="mobile-tab-movements"
            onClick={() => handleSelectSubTab('movements')}
            className={`flex flex-col items-center justify-center py-2 px-0.5 rounded-xl transition-all duration-200 active:scale-95 cursor-pointer relative ${
              activeSubTab === 'movements'
                ? 'bg-gradient-to-b from-slate-800 to-slate-900 text-white shadow-xs font-black ring-1 ring-slate-700/40'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white font-semibold'
            }`}
          >
            <History className="w-4 h-4" />
            <span className="text-[10px] mt-0.5 whitespace-nowrap font-bold">کاردکس</span>
            <span className={`text-[9px] font-mono tabular-nums ${activeSubTab === 'movements' ? 'text-slate-300 font-bold' : 'text-slate-400'}`}>
              ({toPersianDigits(movements.length)})
            </span>
          </button>
          )}
        </div>
      </div>

      {/* Read-only notice banner for accountant users */}
      {isReadOnly && (
        <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 px-3.5 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-2xs">
          <Eye className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            حالت مشاهده (فقط خواندنی): حساب کاربری شما با سطح دسترسی «حسابدار» فقط مجاز به مشاهده موجودی، حواله‌ها و دریافت خروجی اکسل/PDF است و امکان ثبت، تغییر یا حذف ندارد.
          </span>
        </div>
      )}

      {/* Top Header Card (Mobile & Desktop) */}
      <div className="bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
        {/* Top Tier: Title, Quick Add Product & Actions Dropdown */}
        <div className="flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <span className="p-1.5 sm:p-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 shrink-0 shadow-2xs border border-blue-200/60">
              <PackageCheck className="w-4 h-4 sm:w-5 sm:h-5" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 truncate">
                {isWarehouse ? 'حواله‌های ورود، خروج و امانی انبار' : 'مدیریت انبار و موجودی کالاها'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden md:block">
                {isWarehouse
                  ? 'ثبت و تایید حواله‌های ورود و خروج کالا و امانی / تعمیرات'
                  : 'کنترل موجودی، حواله‌های ورود و خروج، امانی و گردش انبار'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Action: New Product */}
            {canMutateInventory && (
              <button
                type="button"
                id="header-quick-add-product-btn"
                onClick={handleOpenNewProduct}
                className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>کالای جدید</span>
              </button>
            )}

            {/* Single Compact Actions Dropdown (hidden for warehouse role) */}
            {!isWarehouse && (
            <div className="relative" ref={actionsDropdownRef}>
              <button
                type="button"
                id="inventory-actions-dropdown-btn"
                onClick={() => setIsActionsDropdownOpen(!isActionsDropdownOpen)}
                className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 active:scale-95 text-slate-700 dark:text-slate-200 border border-slate-200/90 dark:border-slate-700/80 px-3 py-2 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
                title="عملیات و ابزارهای انبار"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                <span>عملیات</span>
                {lowStockCount > 0 && (
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                )}
                <ChevronDown className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform duration-200 ${isActionsDropdownOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Dropdown Menu */}
              {isActionsDropdownOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-56 sm:w-60 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 shadow-xl z-50 p-1.5 space-y-1 animate-in fade-in zoom-in-95 duration-100">
                  {/* 1. خلاصه آمار انبار */}
                  <button
                    type="button"
                    id="open-inventory-stats-modal-btn"
                    onClick={() => {
                      setIsActionsDropdownOpen(false);
                      setIsStatsModalOpen(true);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold rounded-xl text-blue-800 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors cursor-pointer text-right"
                  >
                    <div className="flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>خلاصه آمار انبار</span>
                    </div>
                    {lowStockCount > 0 && (
                      <span className="bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full">
                        {toPersianDigits(lowStockCount)} کسری
                      </span>
                    )}
                  </button>

                  {/* 2. دسته‌بندی‌ها */}
                  <button
                    type="button"
                    id="manage-categories-btn"
                    onClick={() => {
                      setIsActionsDropdownOpen(false);
                      setIsCategoryModalOpen(true);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold rounded-xl text-slate-700 dark:text-slate-200 hover:text-indigo-900 dark:hover:text-indigo-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors cursor-pointer text-right"
                  >
                    <div className="flex items-center gap-2">
                      <FolderTree className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>دسته‌بندی‌ها</span>
                    </div>
                    <span className="bg-indigo-100 dark:bg-indigo-950/70 text-indigo-900 dark:text-indigo-200 text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                      {toPersianDigits(categories.length)}
                    </span>
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                  {/* 3. خروجی اکسل */}
                  <button
                    type="button"
                    id="export-inventory-excel-btn"
                    onClick={() => {
                      setIsActionsDropdownOpen(false);
                      exportProductsToExcel(products, canUserViewBuyPrices(currentUser), settings.currency);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-right"
                  >
                    <Download className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span>خروجی اکسل کالاها</span>
                  </button>

                  {/* 4. ورود از اکسل */}
                  {canMutateInventory && (
                    <button
                      type="button"
                      id="import-inventory-excel-btn"
                      onClick={() => {
                        setIsActionsDropdownOpen(false);
                        setIsImportModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold rounded-xl text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer text-right"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>ورود کالاها از اکسل</span>
                    </button>
                  )}
                </div>
              )}
            </div>
            )}
          </div>
        </div>

        {/* Bottom Tier: Segment Grid (Desktop & Tablet) */}
        <div className="hidden sm:block border-t border-slate-100/90 pt-3 mt-3">
          <div
            className={`grid gap-1.5 p-1.5 bg-slate-100/80 dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-2xs w-full ${
              isWarehouse
                ? settings?.enableDirectTransfers !== false
                  ? 'grid-cols-3'
                  : 'grid-cols-2'
                : settings?.enableDirectTransfers !== false
                ? 'grid-cols-5'
                : 'grid-cols-4'
            }`}
          >
            {/* Tab 1: کالاها و موجودی */}
            {!isWarehouse && (
            <button
              type="button"
              id="subtab-items"
              onClick={() => handleSelectSubTab('items')}
              title={`کل کالاها: ${toPersianDigits(products.length)} • رو به اتمام: ${toPersianDigits(lowStockCount)} • ناموجود: ${toPersianDigits(outOfStockCount)}`}
              className={`flex items-center justify-center gap-1.5 lg:gap-2 py-2 px-2 rounded-xl text-xs transition-all duration-150 cursor-pointer select-none active:scale-98 ${
                activeSubTab === 'items'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200/90 dark:border-slate-700/80 font-black ring-1 ring-blue-500/20'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 font-bold border border-transparent'
              }`}
            >
              <Boxes className={`w-4 h-4 shrink-0 transition-colors ${activeSubTab === 'items' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
              <span className="truncate">کالاها و موجودی</span>
              <span className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-lg font-bold transition-colors shrink-0 ${
                activeSubTab === 'items' ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60' : 'bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200'
              }`}>
                {toPersianDigits(products.length)}
              </span>
            </button>
            )}

            {/* Tab 2: حواله‌های ورود */}
            <button
              type="button"
              id="subtab-inbound-receipts"
              onClick={() => handleSelectSubTab('inbound-receipts')}
              title={`کل حواله‌های ورود: ${toPersianDigits(inboundReceipts.length)}${pendingInboundCount > 0 ? ` • تاییدنشده (منتظر شمارش): ${toPersianDigits(pendingInboundCount)}` : ''}`}
              className={`flex items-center justify-center gap-1.5 lg:gap-2 py-2 px-2 rounded-xl text-xs transition-all duration-150 cursor-pointer select-none active:scale-[0.98] ${
                activeSubTab === 'inbound-receipts'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200/90 dark:border-slate-700/80 font-black ring-1 ring-emerald-500/20'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 font-bold border border-transparent'
              }`}
            >
              <ArrowDownRight className={`w-4 h-4 shrink-0 transition-colors ${activeSubTab === 'inbound-receipts' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
              <span className="truncate">حواله‌های ورود</span>
              {pendingInboundCount > 0 ? (
                <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-lg font-black shrink-0 bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/80 shadow-2xs flex items-center gap-1">
                  <span>{toPersianDigits(pendingInboundCount)}</span>
                  <span className="hidden xl:inline font-sans font-bold text-[10px]">تاییدنشده</span>
                </span>
              ) : (
                <span className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-lg font-bold transition-colors shrink-0 ${
                  activeSubTab === 'inbound-receipts' ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60' : 'bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200'
                }`}>
                  {toPersianDigits(inboundReceipts.length)}
                </span>
              )}
            </button>

            {/* Tab 3: برگه‌های خروج */}
            <button
              type="button"
              id="subtab-exit-slips"
              onClick={() => handleSelectSubTab('exit-slips')}
              title={`کل برگه‌های خروج: ${toPersianDigits(regularInvoices.length)}${pendingDeliverySlipsCount > 0 ? ` • تاییدنشده (منتظر تحویل): ${toPersianDigits(pendingDeliverySlipsCount)}` : ''}`}
              className={`flex items-center justify-center gap-1.5 lg:gap-2 py-2 px-2 rounded-xl text-xs transition-all duration-150 cursor-pointer select-none active:scale-[0.98] ${
                activeSubTab === 'exit-slips'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200/90 dark:border-slate-700/80 font-black ring-1 ring-indigo-500/20'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 font-bold border border-transparent'
              }`}
            >
              <Truck className={`w-4 h-4 shrink-0 transition-colors ${activeSubTab === 'exit-slips' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`} />
              <span className="truncate">برگه‌های خروج</span>
              {pendingDeliverySlipsCount > 0 ? (
                <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-lg font-black shrink-0 bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/80 shadow-2xs flex items-center gap-1">
                  <span>{toPersianDigits(pendingDeliverySlipsCount)}</span>
                  <span className="hidden xl:inline font-sans font-bold text-[10px]">تاییدنشده</span>
                </span>
              ) : (
                <span className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-lg font-bold transition-colors shrink-0 ${
                  activeSubTab === 'exit-slips' ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60' : 'bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200'
                }`}>
                  {toPersianDigits(regularInvoices.length)}
                </span>
              )}
            </button>

            {/* Tab 4: امانی و تعمیرات */}
            {settings?.enableDirectTransfers !== false && (
              <button
                type="button"
                id="subtab-direct-transfers"
                onClick={() => handleSelectSubTab('direct-transfers')}
                title={`کل برگه‌های امانی/تعمیرات: ${toPersianDigits(directTransfers.length)}${activeDirectCount > 0 ? ` • بیرون از انبار: ${toPersianDigits(activeDirectCount)}` : ''}`}
                className={`flex items-center justify-center gap-1.5 lg:gap-2 py-2 px-2 rounded-xl text-xs transition-all duration-150 cursor-pointer select-none active:scale-98 ${
                  activeSubTab === 'direct-transfers'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200/90 dark:border-slate-700/80 font-black ring-1 ring-amber-500/20'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 font-bold border border-transparent'
                }`}
              >
                <ArrowLeftRight className={`w-4 h-4 shrink-0 transition-colors ${activeSubTab === 'direct-transfers' ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`} />
                <span className="truncate">امانی و تعمیرات</span>
                <span className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-lg font-bold transition-colors shrink-0 ${
                  activeSubTab === 'direct-transfers' ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60' : 'bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200'
                }`}>
                  {toPersianDigits(directTransfers.length)}
                </span>
              </button>
            )}

            {/* Tab 5: گردش و کاردکس */}
            {!isWarehouse && (
            <button
              type="button"
              id="subtab-movements"
              onClick={() => handleSelectSubTab('movements')}
              title={`کل تراکنش‌های گردش انبار: ${toPersianDigits(movements.length)}`}
              className={`flex items-center justify-center gap-1.5 lg:gap-2 py-2 px-2 rounded-xl text-xs transition-all duration-150 cursor-pointer select-none active:scale-98 ${
                activeSubTab === 'movements'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200/90 dark:border-slate-700/80 font-black ring-1 ring-slate-800/20'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 font-bold border border-transparent'
              }`}
            >
              <History className={`w-4 h-4 shrink-0 transition-colors ${activeSubTab === 'movements' ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400'}`} />
              <span className="truncate">گردش و کاردکس</span>
              <span className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-lg font-bold transition-colors shrink-0 ${
                activeSubTab === 'movements' ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80' : 'bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200'
              }`}>
                {toPersianDigits(movements.length)}
              </span>
            </button>
            )}
          </div>
        </div>
      </div>

      {/* SUBTAB 1: PRODUCTS LIST */}
      {!isWarehouse && activeSubTab === 'items' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs overflow-hidden">
          {/* Filters Bar */}
          <div className="p-2.5 sm:p-3.5 border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60 flex flex-col md:flex-row gap-2 sm:gap-2.5 md:gap-3 items-stretch md:items-center justify-between">
            {/* Search */}
            <div className="flex items-center gap-2 flex-1 max-w-sm">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  id="inventory-search-input"
                  placeholder="جستجو در کالاها (نام یا کد)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 rounded-xl pr-9 pl-8 py-1.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all shadow-2xs"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs p-0.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="پاک کردن جستجو"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Category & Status & Layout Controls Group */}
            {/* Desktop Controls (hidden on mobile, visible on sm/md and up) */}
            <div className="hidden sm:flex flex-wrap items-center gap-1.5 sm:gap-2">
              {/* Category Dropdown (Compact) */}
              <div className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 rounded-xl px-2 py-1.5 shadow-2xs">
                <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  id="inventory-category-select"
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="bg-transparent font-medium text-slate-700 dark:text-slate-200 outline-none cursor-pointer text-xs max-w-[130px] sm:max-w-none truncate"
                >
                  <option value="all">همه دسته‌ها ({toPersianDigits(products.length)})</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c} ({toPersianDigits(products.filter((p) => p.category === c).length)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Status Pills (Compact Segmented) */}
              <div className="flex bg-slate-200/60 dark:bg-slate-700/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl p-0.5 text-xs shadow-2xs overflow-x-auto no-scrollbar">
                <button
                  id="filter-stock-all"
                  onClick={() => setStockStatusFilter('all')}
                  className={`px-2 py-1 rounded-lg transition-all cursor-pointer font-medium whitespace-nowrap ${
                    stockStatusFilter === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs font-bold' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  همه
                </button>
                <button
                  id="filter-stock-in"
                  onClick={() => setStockStatusFilter('in_stock')}
                  className={`px-2 py-1 rounded-lg transition-all cursor-pointer font-medium whitespace-nowrap ${
                    stockStatusFilter === 'in_stock' ? 'bg-emerald-600 text-white shadow-2xs font-bold' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  موجود
                </button>
                <button
                  id="filter-stock-low"
                  onClick={() => setStockStatusFilter('low_stock')}
                  className={`px-2 py-1 rounded-lg transition-all cursor-pointer font-medium whitespace-nowrap ${
                    stockStatusFilter === 'low_stock' ? 'bg-amber-500 text-white shadow-2xs font-bold' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  رو به اتمام ({toPersianDigits(lowStockCount)})
                </button>
                <button
                  id="filter-stock-out"
                  onClick={() => setStockStatusFilter('out_of_stock')}
                  className={`px-2 py-1 rounded-lg transition-all cursor-pointer font-medium whitespace-nowrap ${
                    stockStatusFilter === 'out_of_stock' ? 'bg-rose-600 text-white shadow-2xs font-bold' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  ناموجود ({toPersianDigits(outOfStockCount)})
                </button>
              </div>

              {/* Layout Mode Switcher (Clean & Compact) */}
              <div className="flex bg-slate-200/60 dark:bg-slate-700/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl p-0.5 text-xs shadow-2xs shrink-0">
                <button
                  type="button"
                  id="view-mode-single-row"
                  onClick={() => handleSetProductTableView('single_row')}
                  className={`px-2 py-1 rounded-lg transition-all font-medium cursor-pointer flex items-center gap-1 ${
                    productTableView === 'single_row'
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs font-bold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                  title="جدول تک‌ردیفه (نام و دسته‌بندی)"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>تک‌ردیفه</span>
                </button>
                <button
                  type="button"
                  id="view-mode-double-row"
                  onClick={() => handleSetProductTableView('double_row')}
                  className={`px-2 py-1 rounded-lg transition-all font-medium cursor-pointer flex items-center gap-1 ${
                    productTableView === 'double_row'
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs font-bold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                  title="نمای دو ردیفه فشرده"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>دو ردیفه</span>
                </button>
              </div>
            </div>

            {/* Mobile Unified Filter & Layout Dropdown (sm:hidden) */}
            <div className="sm:hidden relative" ref={mobileFilterDropdownRef}>
              <button
                type="button"
                id="mobile-inventory-filter-dropdown-btn"
                onClick={() => setIsMobileFilterDropdownOpen(!isMobileFilterDropdownOpen)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                  stockStatusFilter !== 'all' || selectedCategory !== 'all'
                    ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700/80 text-indigo-800 dark:text-indigo-300 shadow-2xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 shadow-2xs hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center gap-1.5 truncate">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="truncate">
                    فیلتر و چیدمان: {
                      stockStatusFilter === 'all' ? 'همه' :
                      stockStatusFilter === 'in_stock' ? 'موجود' :
                      stockStatusFilter === 'low_stock' ? 'رو به اتمام' : 'ناموجود'
                    } • {selectedCategory === 'all' ? 'همه کالاها' : selectedCategory} • {productTableView === 'single_row' ? 'تک‌ردیفه' : 'دو ردیفه'}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {(stockStatusFilter !== 'all' || selectedCategory !== 'all') && (
                    <span className="w-2 h-2 rounded-full bg-indigo-600 ring-2 ring-indigo-200"></span>
                  )}
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${isMobileFilterDropdownOpen ? 'rotate-180 text-indigo-600 dark:text-indigo-400' : ''}`} />
                </div>
              </button>

              {/* Dropdown Menu Modal/Popover */}
              {isMobileFilterDropdownOpen && (
                <div className="absolute top-full left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-xl z-50 p-3 space-y-3.5 animate-in fade-in slide-in-from-top-2">
                  {/* Section 1: Stock Status Filter */}
                  <div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1">
                      <Filter className="w-3 h-3 text-slate-400" />
                      <span>وضعیت موجودی کالا:</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => {
                          setStockStatusFilter('all');
                        }}
                        className={`py-1.5 text-center text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          stockStatusFilter === 'all'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        همه
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStockStatusFilter('in_stock');
                        }}
                        className={`py-1.5 text-center text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          stockStatusFilter === 'in_stock'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        موجود
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStockStatusFilter('low_stock');
                        }}
                        className={`py-1.5 text-center text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          stockStatusFilter === 'low_stock'
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        رو به اتمام
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStockStatusFilter('out_of_stock');
                        }}
                        className={`py-1.5 text-center text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          stockStatusFilter === 'out_of_stock'
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        ناموجود
                      </button>
                    </div>
                  </div>

                  {/* Section 2: Layout Table View Mode */}
                  <div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1">
                      <Layers className="w-3 h-3 text-slate-400" />
                      <span>نوع نمایش جدول:</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => {
                          handleSetProductTableView('single_row');
                        }}
                        className={`py-1.5 px-2 flex items-center justify-center gap-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          productTableView === 'single_row'
                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>تک‌ردیفه</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleSetProductTableView('double_row');
                        }}
                        className={`py-1.5 px-2 flex items-center justify-center gap-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                          productTableView === 'double_row'
                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>دو ردیفه</span>
                      </button>
                    </div>
                  </div>

                  {/* Section 3: Categories Selection */}
                  <div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 flex items-center justify-between">
                      <div className="flex items-center gap-1">
                        <FolderTree className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        <span>دسته‌ها:</span>
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {toPersianDigits(categories.length)} دسته
                      </span>
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1 p-1 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategory('all');
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          selectedCategory === 'all'
                            ? 'bg-slate-900 dark:bg-slate-800 text-white shadow-xs'
                            : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80'
                        }`}
                      >
                        <span>همه کالاها</span>
                        <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                          selectedCategory === 'all' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}>
                          {toPersianDigits(products.length)}
                        </span>
                      </button>

                      {categories.map((cat) => {
                        const catCount = categoryCountsMap[categoryKey(cat)] || 0;
                        const isSelected = categoryKey(selectedCategory) === categoryKey(cat);
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => {
                              setSelectedCategory(cat);
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-indigo-600 text-white shadow-xs'
                                : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80'
                            }`}
                          >
                            <span>{cat}</span>
                            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono tabular-nums font-bold ${
                              isSelected ? 'bg-indigo-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}>
                              {toPersianDigits(catCount)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Close & Action Buttons */}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setStockStatusFilter('all');
                        setSelectedCategory('all');
                      }}
                      className="text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-rose-600 transition-colors cursor-pointer py-1 px-1.5"
                    >
                      تنظیم مجدد به همه
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsMobileFilterDropdownOpen(false)}
                      className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer transition-all"
                    >
                      تأیید و بستن
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Visual Category Quick-Filter Bar with Horizontal Scroll (hidden on mobile, visible on sm and up) */}
          <div className="hidden sm:flex px-4 py-2.5 bg-slate-100/70 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-700/80 items-center gap-2 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0 flex items-center gap-1">
              <FolderTree className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>دسته‌ها:</span>
            </span>

            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === 'all'
                  ? 'bg-slate-900 dark:bg-slate-800 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/90 dark:border-slate-700/80'
              }`}
            >
              <span>همه کالاها</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                selectedCategory === 'all' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}>
                {toPersianDigits(products.length)}
              </span>
            </button>

            {categories.map((cat) => {
              const catCount = categoryCountsMap[categoryKey(cat)] || 0;
              const isSelected = categoryKey(selectedCategory) === categoryKey(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-indigo-600 text-white shadow-xs ring-2 ring-indigo-500/20'
                      : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-900 dark:hover:text-indigo-200 border border-slate-200/90 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700'
                  }`}
                >
                  <span>{cat}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono tabular-nums font-bold ${
                    isSelected ? 'bg-indigo-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}>
                    {toPersianDigits(catCount)}
                  </span>
                </button>
              );
            })}

            {canMutateInventory && (
              <button
                type="button"
                onClick={() => setIsCategoryModalOpen(true)}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/90 transition-all shrink-0 cursor-pointer flex items-center gap-1 shadow-2xs"
                title="مدیریت و تعریف دسته‌بندی جدید"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>تعریف دسته جدید</span>
              </button>
            )}
          </div>

          {/* Active Category Information Banner */}
          {selectedCategory !== 'all' && (
            <div className="mx-4 mt-3 mb-1 p-3 bg-gradient-to-r from-indigo-50/90 via-blue-50/70 to-indigo-50/90 dark:from-indigo-950/50 dark:via-blue-950/40 dark:to-indigo-950/50 border border-indigo-200/90 dark:border-indigo-800/70 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs animate-in fade-in">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
                  <FolderTree className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <span className="text-slate-500 dark:text-slate-400 font-normal">دسته‌بندی فیلتر شده:</span>
                    <span className="text-indigo-900 dark:text-indigo-200 bg-white dark:bg-slate-900 px-2.5 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800/70 font-black shadow-2xs">
                      {selectedCategory}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap items-center gap-2">
                    <span>
                      <strong>{toPersianDigits(filteredProducts.length)}</strong> قلم کالا
                    </span>
                    <span>•</span>
                    <span>
                      مجموع موجودی فیزیکی این دسته: <strong className="font-mono font-bold text-indigo-950 dark:text-indigo-200">{formatNumber(filteredProducts.reduce((s, p) => s + (Number(p.stock) || 0), 0))}</strong> عدد
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {canMutateInventory && (
                  <button
                    type="button"
                    onClick={() => setIsCategoryModalOpen(true)}
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>مدیریت این دسته</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                >
                  <X className="w-3.5 h-3.5 text-slate-400" />
                  <span>نمایش همه کالاها</span>
                </button>
              </div>
            </div>
          )}

          {/* PRODUCT LIST VIEWS (تک ردیفه یا دو ردیفه بر اساس انتخاب کاربر) */}
          {productTableView === 'single_row' ? (
            /* 1. SINGLE-ROW TABLE (فقط نام و دسته‌بندی - اطلاعات کالا در صفحه جداگانه) */
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                    <th className="p-3.5 font-bold w-16 text-center">ردیف</th>
                    <th className="p-3.5 font-bold">نام کالا</th>
                    <th className="p-3.5 font-bold w-56">دسته‌بندی</th>
                    <th className="p-3.5 font-bold text-center w-48">اطلاعات کالا</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="text-center py-12 text-slate-400">
                        هیچ کالایی با معیارهای جستجو یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    paginateArray(filteredProducts, itemsPage, itemsPageSize).map((prod, index) => {
                      const globalIndex = itemsPageSize > 0 ? (itemsPage - 1) * itemsPageSize + index : index;
                      return (
                      <tr
                        key={prod.id}
                        onClick={() => setDetailProduct(prod)}
                        className={`cursor-pointer transition-colors ${
                          globalIndex % 2 === 1 ? 'bg-slate-50/60 dark:bg-slate-800/50' : 'bg-white dark:bg-slate-900'
                        } hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30`}
                        title="جهت مشاهده تمام اطلاعات این کالا کلیک کنید"
                      >
                        {/* 1. Index */}
                        <td className="p-3.5 text-center text-slate-400 font-mono text-xs">
                          {toPersianDigits(globalIndex + 1)}
                        </td>

                        {/* 2. Product Name */}
                        <td className="p-3.5">
                          <div className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm flex items-center gap-2">
                            <span>{prod.name}</span>
                            {prod.hasVariants && prod.variants && prod.variants.length > 0 && (
                              <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/70 px-2 py-0.5 rounded-md">
                                {toPersianDigits(prod.variants.length)} تنوع
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 3. Category */}
                        <td className="p-3.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedCategory(prod.category);
                            }}
                            className="bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 px-3 py-1 rounded-lg font-bold text-xs transition-colors cursor-pointer"
                            title={`فیلتر بر اساس دسته «${prod.category}»`}
                          >
                            {prod.category}
                          </button>
                        </td>

                        {/* 4. Complete Details Button */}
                        <td className="p-3.5 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailProduct(prod);
                            }}
                            className="px-3.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                          >
                            <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>مشاهده صفحه کالا</span>
                          </button>
                        </td>
                      </tr>
                    );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            /* 2. DOUBLE-ROW STREAMLINED VIEW (جدول / نمای دو ردیفه) */
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredProducts.length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  هیچ کالایی با معیارهای جستجو یافت نشد.
                </div>
              ) : (
                paginateArray(filteredProducts, itemsPage, itemsPageSize).map((prod, index) => {
                  const globalIndex = itemsPageSize > 0 ? (itemsPage - 1) * itemsPageSize + index : index;
                  return (
                  <div
                    key={prod.id}
                    onClick={() => setDetailProduct(prod)}
                    className={`p-3.5 space-y-2 cursor-pointer transition-colors hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 active:bg-slate-100 dark:active:bg-slate-800 ${
                      globalIndex % 2 === 1 ? 'bg-slate-50/60 dark:bg-slate-800/50' : 'bg-white dark:bg-slate-900'
                    }`}
                    title="جهت مشاهده تمام اطلاعات این کالا کلیک کنید"
                  >
                    {/* Row 1: Index & Product Name */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-slate-400 text-xs w-6 text-center shrink-0">
                          {toPersianDigits(globalIndex + 1)}.
                        </span>
                        <span className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm truncate">
                          {prod.name}
                        </span>
                        {prod.hasVariants && prod.variants && prod.variants.length > 0 && (
                          <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/70 px-1.5 py-0.2 rounded shrink-0">
                            {toPersianDigits(prod.variants.length)} تنوع
                          </span>
                        )}
                      </div>

                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700/80 shrink-0">
                        کد: {toPersianDigits(prod.code)}
                      </span>
                    </div>

                    {/* Row 2: Category & Complete Details Button */}
                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100/90 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-slate-400 text-[11px]">دسته‌بندی:</span>
                        <span className="bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 px-2.5 py-0.5 rounded-lg font-bold text-xs truncate">
                          {prod.category}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailProduct(prod);
                        }}
                        className="px-3.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>مشاهده صفحه جزئیات کالا</span>
                      </button>
                    </div>
                  </div>
                );
                })
              )}
            </div>
          )}

          {filteredProducts.length > 0 && (
            <div className="p-3 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40">
              <SmartPagination
                currentPage={itemsPage}
                totalItems={filteredProducts.length}
                pageSize={itemsPageSize}
                onPageChange={setItemsPage}
                onPageSizeChange={setItemsPageSize}
                itemLabel="کالا"
              />
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: STOCK MOVEMENTS (KARDEX LOG) */}
      {activeSubTab === 'movements' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/50 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">کاردکس و لاگ گردش انبار</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">تمامی ورود، خروج و کسر خودکار انبار توسط فاکتورها</p>
            </div>
          </div>

          {/* Mobile View: Movements Cards (Hidden on Desktop) */}
          <div className="block sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {movements.length === 0 ? (
              <div className="text-center py-8 text-slate-400 p-4">
                هیچ تراکنشی در انبار ثبت نشده است.
              </div>
            ) : (
              paginateArray(sortedMovements, movementsPage, movementsPageSize).map((mov, index) => {
                const isPositive = mov.quantity > 0;
                return (
                  <div key={mov.id} className={`p-3.5 space-y-2 ${index % 2 === 1 ? 'bg-slate-50/85 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'} hover:bg-slate-100/60 dark:hover:bg-slate-800 transition-colors`}>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-xs">{mov.productName}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold text-[10px] ${
                          mov.type === 'sale'
                            ? 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300'
                            : mov.type === 'purchase'
                            ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                            : mov.type === 'return'
                            ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {mov.type === 'sale'
                          ? 'کسر با فروش'
                          : mov.type === 'purchase'
                          ? 'ورود (خرید)'
                          : mov.type === 'return'
                          ? 'مرجوعی'
                          : 'تعدیل دستی'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800/70 p-2 rounded-lg border border-slate-100 dark:border-slate-800">
                      <div>
                        <span className="text-[10px] text-slate-400 block">تغییر موجودی:</span>
                        <span className={`font-black font-mono ${isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {isPositive ? `+${toPersianDigits(mov.quantity)}` : toPersianDigits(mov.quantity)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block">مانده انبار:</span>
                        <span className="font-bold font-mono text-slate-800 dark:text-slate-100">
                          {toPersianDigits(mov.remainingStock)}
                        </span>
                      </div>
                      <div className="text-left">
                        <span className="text-[10px] text-slate-400 block">تاریخ:</span>
                        <span className="font-mono text-slate-600 dark:text-slate-300 text-[11px]">
                          {mov.date}
                        </span>
                      </div>
                    </div>

                    {(mov.invoiceNumber || mov.note) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between pt-0.5">
                        {mov.invoiceNumber && (
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            فاکتور شماره: {toPersianDigits(mov.invoiceNumber)}
                          </span>
                        )}
                        {mov.note && <span className="text-slate-400 truncate">{mov.note}</span>}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop View: Table (Hidden on Mobile) */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                  <th className="p-3.5 font-bold">تاریخ</th>
                  <th className="p-3.5 font-bold">نام کالا</th>
                  <th className="p-3.5 font-bold">نوع تراکنش</th>
                  <th className="p-3.5 font-bold text-center">تعداد تغییر</th>
                  <th className="p-3.5 font-bold text-center">مانده موجودی</th>
                  <th className="p-3.5 font-bold">ارجاع / فاکتور</th>
                  <th className="p-3.5 font-bold">توضیحات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-slate-400">
                      هیچ تراکنشی در انبار ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  paginateArray(sortedMovements, movementsPage, movementsPageSize).map((mov, index) => {
                    const isPositive = mov.quantity > 0;
                    return (
                      <tr key={mov.id} className={`${index % 2 === 1 ? 'bg-slate-50/80 dark:bg-slate-800/70' : 'bg-white dark:bg-slate-900'} hover:bg-slate-100/70 dark:hover:bg-slate-800 transition-colors`}>
                        <td className="p-3.5 text-slate-600 dark:text-slate-300 font-mono">{mov.date}</td>
                        <td className="p-3.5 font-bold text-slate-900 dark:text-slate-100">{mov.productName}</td>
                        <td className="p-3.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-md font-semibold text-[11px] ${
                              mov.type === 'sale'
                                ? 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300'
                                : mov.type === 'purchase'
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                : mov.type === 'return'
                                ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {mov.type === 'sale'
                              ? 'کسر با فروش'
                              : mov.type === 'purchase'
                              ? 'ورود به انبار (خرید)'
                              : mov.type === 'return'
                              ? 'مرجوعی به انبار'
                              : 'تعدیل دستی'}
                          </span>
                        </td>
                        <td className="p-3.5 text-center font-bold font-mono">
                          <span className={isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            {isPositive ? `+${toPersianDigits(mov.quantity)}` : toPersianDigits(mov.quantity)}
                          </span>
                        </td>
                        <td className="p-3.5 text-center font-bold text-slate-800 dark:text-slate-100 font-mono">
                          {toPersianDigits(mov.remainingStock)}
                        </td>
                        <td className="p-3.5 text-slate-600 dark:text-slate-300">
                          {mov.invoiceNumber ? (
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              فاکتور {toPersianDigits(mov.invoiceNumber)}
                            </span>
                          ) : (
                            '---'
                          )}
                        </td>
                        <td className="p-3.5 text-slate-500 dark:text-slate-400 text-[11px]">{mov.note}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {movements.length > 0 && (
            <div className="p-3 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40">
              <SmartPagination
                currentPage={movementsPage}
                totalItems={movements.length}
                pageSize={movementsPageSize}
                onPageChange={setMovementsPage}
                onPageSizeChange={setMovementsPageSize}
                itemLabel="تراکنش"
              />
            </div>
          )}
        </div>
      )}

      {/* SUBTAB: INBOUND GOODS RECEIPTS (حواله‌های ورود به انبار) */}
      {activeSubTab === 'inbound-receipts' && (
        <InboundReceiptsList
          inboundReceipts={inboundReceipts}
          purchaseInvoices={purchaseInvoices}
          settings={settings}
          currentUser={currentUser}
          initialSelectedReceiptId={selectedInboundReceiptId}
          onConfirmReceipt={(receiptId, verifiedItems, warehouseNotes, verifiedBy, receiptUpdates) => {
            if (!canOperateVouchers) return;
            if (onConfirmInboundReceipt) {
              onConfirmInboundReceipt(receiptId, verifiedItems, warehouseNotes, verifiedBy, receiptUpdates);
            }
          }}
          onCreatePurchaseFromReceipt={onCreatePurchaseFromReceipt}
          onDeleteReceipt={onDeleteInboundReceipt}
        />
      )}

      {/* SUBTAB 3: EXIT SLIPS (برگه‌های خروج از انبار) */}
      {activeSubTab === 'exit-slips' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs overflow-hidden">
          {/* Unified Filter, Search & Export Toolbar */}
          <div className="p-3 sm:p-3.5 border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center justify-between">
            {/* Search & Status Pills */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="exit-slip-search-input"
                  type="text"
                  placeholder="جستجو در حواله، مشتری، کالا، راننده..."
                  value={exitSlipSearch}
                  onChange={(e) => setExitSlipSearch(e.target.value)}
                  className="w-full pr-9 pl-7 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 rounded-xl text-xs focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all shadow-2xs"
                />
                {exitSlipSearch && (
                  <button
                    type="button"
                    onClick={() => setExitSlipSearch('')}
                    className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex bg-slate-200/60 dark:bg-slate-700/60 p-1 rounded-xl text-xs font-bold overflow-x-auto no-scrollbar gap-1">
                <button
                  id="filter-all-slips"
                  onClick={() => setExitSlipFilter('all')}
                  className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    exitSlipFilter === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  همه ({toPersianDigits(regularInvoices.length)})
                </button>
                <button
                  id="filter-pending-delivery-slips"
                  onClick={() => setExitSlipFilter('pending_delivery')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    exitSlipFilter === 'pending_delivery' ? 'bg-amber-500 text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>منتظر تحویل ({toPersianDigits(pendingDeliverySlipsCount)})</span>
                </button>
                <button
                  id="filter-partial-delivery-slips"
                  onClick={() => setExitSlipFilter('partial_delivery')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    exitSlipFilter === 'partial_delivery' ? 'bg-sky-600 text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>تحویل جزئی ({toPersianDigits(partialDeliverySlipsCount)})</span>
                </button>
                <button
                  id="filter-delivered-slips"
                  onClick={() => setExitSlipFilter('delivered')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    exitSlipFilter === 'delivered' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>تحویل شده ({toPersianDigits(deliveredSlipsCount)})</span>
                </button>
                <button
                  id="filter-unprinted-slips"
                  onClick={() => setExitSlipFilter('unprinted')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    exitSlipFilter === 'unprinted' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>منتظر چاپ ({toPersianDigits(unprintedSlipsCount)})</span>
                </button>
              </div>
            </div>

            {/* Compact Export Buttons */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                id="direct-export-slips-excel-btn"
                onClick={() => {
                  exportExitSlipsListToExcel(invoices, exitSlipLogs, settings, {
                    filter: exitSlipFilter,
                    searchQuery: exitSlipSearch,
                    products,
                  });
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
                title="دانلود مستقیم فایل اکسل حواله‌های خروج انبار"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>اکسل حواله‌ها</span>
              </button>

              {!isWarehouse && (
                <button
                  type="button"
                  id="export-customer-slips-from-inventory-btn"
                  onClick={() => {
                    setCustomerExportSelected(null);
                    setIsCustomerExportModalOpen(true);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
                  title="اکسپورت اکسل و PDF فاکتورها و حواله‌های خروج"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>گزارش فاکتورها و حواله‌ها</span>
                </button>
              )}
            </div>
          </div>

            {filteredExitSlips.length === 0 ? (
              <div className="text-center py-12 text-slate-400 p-4 space-y-2">
                <Truck className="w-10 h-10 mx-auto text-slate-300 stroke-1" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">هیچ برگ خروجی با این مشخصات یافت نشد.</p>
                <p className="text-xs text-slate-400">
                  {invoices.length === 0
                    ? 'ابتدا در بخش صدور فاکتور، یک فاکتور صادر نمایید تا برگ خروج آن در این قسمت ایجاد شود.'
                    : 'فیلتر جستجو را پاک کنید تا کلیه حواله‌ها نمایش داده شوند.'}
                </p>
              </div>
            ) : (
              <>
                {/* Mobile View: Ultra-Clean 2-Row Cards */}
                <div className="block sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
                  {paginateArray(filteredExitSlips, slipsPage, slipsPageSize).map((inv) => {
                    const slipLog = getResolvedSlipLog(inv);
                    const slipProgress = getExitSlipItemProgress(inv, slipLog, products);
                    const isDelivered = slipProgress.status === 'delivered';
                    const isPartial = slipProgress.status === 'partial';
                    const slipNumber = slipLog.slipNumber || inv.invoiceNumber;

                    return (
                      <div 
                        key={inv.id} 
                        onClick={() => setDetailSlipInvoice(inv)}
                        className="p-3.5 space-y-2.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer active:bg-slate-100"
                      >
                        {/* Row 1: Number, Date, and Delivery Status */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-black text-slate-900 dark:text-slate-100 text-sm bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700/80" title="شماره حواله">
                              {toPersianDigits(slipNumber)}
                            </span>
                            {slipLog.slipNumber && slipLog.slipNumber !== inv.invoiceNumber && (
                              <span className="text-[10px] text-slate-400 font-mono">
                                (فاکتور: {toPersianDigits(inv.invoiceNumber)})
                              </span>
                            )}
                            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                              {toPersianDigits(inv.date)}
                            </span>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded-full font-bold text-[10px] flex items-center gap-1 border shrink-0 ${
                              isDelivered
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80'
                                : isPartial
                                  ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-700/80'
                                  : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/80'
                            }`}
                          >
                            {isDelivered ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                <span>تحویل شد</span>
                              </>
                            ) : isPartial ? (
                              <>
                                <Layers className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                                <span>جزئی ({toPersianDigits(slipProgress.totalDelivered)}/{toPersianDigits(slipProgress.totalOrdered)})</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                <span>در انتظار تحویل</span>
                              </>
                            )}
                          </span>
                        </div>

                        {/* Row 2: Customer Name and Details Button */}
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-xs">
                          <div className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[200px]" title={inv.customerName}>
                            {inv.customerName}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDetailSlipInvoice(inv);
                              }}
                              className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>جزئیات</span>
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenExitSlip(inv);
                              }}
                              title="چاپ برگه خروج"
                              className="p-1 text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded-lg transition-colors cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop View: Ultra-Clean Single-Row Table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80 select-none">
                        <th className="py-3.5 px-3 font-bold text-center w-12">#</th>
                        <th className="py-3.5 px-3 font-bold">شماره حواله</th>
                        <th className="py-3.5 px-3 font-bold">خریدار / تحویل‌گیرنده</th>
                        <th className="py-3.5 px-3 font-bold">تاریخ صدور</th>
                        <th className="py-3.5 px-3 font-bold text-center">وضعیت تحویل بار</th>
                        <th className="py-3.5 px-3 font-bold text-center w-36">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paginateArray(filteredExitSlips, slipsPage, slipsPageSize).map((inv, index) => {
                        const globalIndex = slipsPageSize > 0 ? (slipsPage - 1) * slipsPageSize + index : index;
                        const slipLog = getResolvedSlipLog(inv);
                        const slipProgress = getExitSlipItemProgress(inv, slipLog, products);
                        const isDelivered = slipProgress.status === 'delivered';
                        const isPartial = slipProgress.status === 'partial';
                        const slipNumber = slipLog.slipNumber || inv.invoiceNumber;

                        return (
                          <tr 
                            key={inv.id} 
                            onClick={() => setDetailSlipInvoice(inv)}
                            className={`${globalIndex % 2 === 1 ? 'bg-slate-50/70 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'} hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer group`}
                          >
                            {/* Row index */}
                            <td className="py-3.5 px-3 text-center text-slate-400 font-mono font-bold text-[11px]">
                              {toPersianDigits(globalIndex + 1)}
                            </td>

                            {/* Slip Number */}
                            <td className="py-3.5 px-3">
                              <div className="flex items-center gap-1.5 font-mono font-black text-slate-900 dark:text-slate-100 text-xs">
                                <span className="bg-slate-100 dark:bg-slate-800 group-hover:bg-white dark:group-hover:bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700/80">
                                  {toPersianDigits(slipNumber)}
                                </span>
                                {slipLog.slipNumber && slipLog.slipNumber !== inv.invoiceNumber && (
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    (فاکتور: {toPersianDigits(inv.invoiceNumber)})
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Customer Name */}
                            <td className="py-3.5 px-3">
                              <div className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-xs" title={inv.customerName}>
                                {inv.customerName}
                              </div>
                            </td>

                            {/* Issue Date */}
                            <td className="py-3.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap text-xs">
                              {toPersianDigits(inv.date)}
                            </td>

                            {/* Delivery Status */}
                            <td className="py-3.5 px-3 text-center whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold text-[11px] border ${
                                  isDelivered
                                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80'
                                    : isPartial
                                      ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-700/80'
                                      : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/80'
                                }`}
                              >
                                {isDelivered ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                    <span>تحویل شد</span>
                                  </>
                                ) : isPartial ? (
                                  <>
                                    <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                                    <span>تحویل جزئی ({toPersianDigits(slipProgress.totalDelivered)} از {toPersianDigits(slipProgress.totalOrdered)})</span>
                                  </>
                                ) : (
                                  <>
                                    <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                    <span>در انتظار تحویل</span>
                                  </>
                                )}
                              </span>
                            </td>

                            {/* Actions */}
                            <td className="py-3.5 px-3 text-center whitespace-nowrap">
                              <div className="flex items-center justify-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={() => setDetailSlipInvoice(inv)}
                                  className="px-2.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                                  title="مشاهده جزئیات کامل، خودرو و اقلام حواله خروج"
                                >
                                  <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                  <span>مشاهده جزئیات</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleOpenExitSlip(inv)}
                                  className="p-2 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                                  title="چاپ برگه خروج"
                                >
                                  <Printer className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {filteredExitSlips.length > 0 && (
                  <div className="p-3 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40">
                    <SmartPagination
                      currentPage={slipsPage}
                      totalItems={filteredExitSlips.length}
                      pageSize={slipsPageSize}
                      onPageChange={setSlipsPage}
                      onPageSizeChange={setSlipsPageSize}
                      itemLabel="حواله خروج"
                    />
                  </div>
                )}
              </>
            )}
        </div>
      )}

      {/* SUBTAB: DIRECT TRANSFERS (خروج و ورود مستقیم کالا بدون فاکتور - امانی / تعمیرات) */}
      {activeSubTab === 'direct-transfers' && (
        <DirectTransfersList
          transfers={directTransfers}
          products={products}
          settings={settings}
          currentUserName={currentUser?.fullName || currentUser?.name || 'انباردار'}
          isReadOnly={!canOperateVouchers}
          canDelete={canMutateInventory}
          onSaveDispatch={handleSaveDirectDispatch}
          onUpdateTransfer={handleUpdateDirectTransfer}
          onCompleteWithoutReturn={handleCompleteDirectTransferWithoutReturn}
          onSaveReturn={handleSaveDirectReturn}
          onDeleteTransfer={handleDeleteDirectTransfer}
        />
      )}

      {/* MODAL: ADD / EDIT PRODUCT */}
      {canMutateInventory && isProductModalOpen && editingProduct && (
        <ProductModal
          product={editingProduct}
          categories={categories}
          currency={settings.currency}
          isAdmin={canUserViewBuyPrices(currentUser)}
          onSave={handleSaveProductForm}
          onClose={() => setIsProductModalOpen(false)}
          onRegenerateCode={handleRegenerateCode}
          onOpenCategoryManager={() => setIsCategoryModalOpen(true)}
          onOpenVariantManager={() => setIsVariantModalOpen(true)}
          onUpdateProduct={(updated) => {
            // برای کالای جدید هنگام تغییر دسته‌بندی، کد کالا به صورت خودکار بر اساس کد دسته جدید بروزرسانی شود
            if (!updated.id && editingProduct && updated.category !== editingProduct.category) {
              const autoPrevCode = generateNextProductCode(products, editingProduct.category, categories);
              if (!updated.code || updated.code.trim() === autoPrevCode) {
                const nextCode = generateNextProductCode(products, updated.category, categories);
                const nextBarcode = generateProductBarcode(nextCode, products);
                setEditingProduct({ ...updated, code: nextCode, barcode: nextBarcode });
                return;
              }
            }
            setEditingProduct(updated);
          }}
          onToggleHasVariants={handleToggleHasVariants}
        />
      )}

      {/* SUB-MODAL: MANAGE PRODUCT VARIANTS (پنجره اختصاصی مدیریت تنوع‌های کالا) */}
      {canMutateInventory && isVariantModalOpen && editingProduct && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="shrink-0 bg-gradient-to-r from-purple-900 to-indigo-900 text-white px-4 sm:px-6 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-purple-800/80 text-purple-200 flex items-center justify-center shrink-0 border border-purple-700">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-sm">مدیریت تنوع کالا (رنگ، مدل، سایز)</h3>
                  <div className="text-[11px] text-purple-200 flex items-center gap-1">
                    <span>کالا:</span>
                    <span className="font-bold text-white">{editingProduct.name || 'بدون نام'}</span>
                    <span className="text-purple-300">({toPersianDigits((editingProduct.variants || []).length)} تنوع)</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsVariantModalOpen(false)}
                className="text-purple-300 hover:text-white p-1 rounded-lg hover:bg-purple-800/50 transition-colors cursor-pointer"
                title="بستن و بازگشت به فرم کالا"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Content (Scrollable) */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* Quick color additions */}
              <div className="bg-purple-50/70 dark:bg-purple-950/45 p-3 rounded-2xl border border-purple-100 dark:border-purple-900/50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-purple-900 dark:text-purple-200 font-bold flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                    <span>افزودن سریع رنگ‌های پرکاربرد:</span>
                  </span>
                  <span className="text-[10px] text-purple-700 dark:text-purple-300 font-medium">با یک کلیک اضافه کنید</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {['طوسی', 'قرمز', 'سبز', 'زرد', 'آبی', 'مشکی', 'سفید', 'نچرال'].map((color) => {
                    const exists = (editingProduct.variants || []).some((v) => v.name.trim() === color);
                    return (
                      <button
                        key={color}
                        type="button"
                        disabled={exists}
                        onClick={() => handleAddQuickVariant(color)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                          exists
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700/80 cursor-not-allowed'
                            : 'bg-white dark:bg-slate-900 text-purple-900 dark:text-purple-200 border border-purple-200 dark:border-purple-800/70 hover:bg-purple-100 dark:hover:bg-purple-900/60 hover:border-purple-300 dark:hover:border-purple-700 cursor-pointer shadow-2xs active:scale-95'
                        }`}
                      >
                        + {color}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Variant Form */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  id="custom-variant-name-input"
                  placeholder="نام تنوع دلخواه (مثلاً: مدل Pro، سایز XL، رنگ خاکی)..."
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const val = (e.target as HTMLInputElement).value.trim();
                      if (val) {
                        handleAddQuickVariant(val);
                        (e.target as HTMLInputElement).value = '';
                      }
                    }
                  }}
                  className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3.5 py-2 text-xs outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20"
                />
                <button
                  type="button"
                  onClick={() => {
                    const inp = document.getElementById('custom-variant-name-input') as HTMLInputElement;
                    if (inp && inp.value.trim()) {
                      handleAddQuickVariant(inp.value.trim());
                      inp.value = '';
                    }
                  }}
                  className="px-3.5 py-2 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer shadow-xs active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                  <span>افزودن</span>
                </button>
              </div>

              {/* Variants List: Desktop Table + Mobile Cards */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 px-1">
                  <span>لیست تنوع‌های تعریف شده ({toPersianDigits((editingProduct.variants || []).length)} قلم):</span>
                  <span className="text-[11px] text-purple-800 dark:text-purple-300 font-medium">
                    مجموع موجودی: <strong className="font-mono text-purple-950 dark:text-purple-200 font-bold">{toPersianDigits(editingProduct.stock)} {editingProduct.unit}</strong>
                  </span>
                </div>

                {(editingProduct.variants || []).length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 dark:bg-slate-800/70 border-2 border-dashed border-slate-200 dark:border-slate-700/80 rounded-2xl text-slate-400 text-xs">
                    هنوز تنوعی اضافه نشده است. از رنگ‌های سریع یا کادر بالا برای ایجاد تنوع استفاده کنید.
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="hidden sm:block bg-white dark:bg-slate-900 rounded-2xl border border-purple-200/90 overflow-hidden shadow-2xs">
                      <table className="w-full text-right text-xs">
                        <thead className="bg-purple-50 dark:bg-purple-950/50 text-purple-900 dark:text-purple-200 border-b border-purple-100 dark:border-purple-900/50 font-bold">
                          <tr>
                            <th className="p-3">نام تنوع / رنگ *</th>
                            <th className="p-3">کد تنوع (سیستم)</th>
                            <th className="p-3 text-center w-24">موجودی</th>
                            {(currentUser?.role === 'admin' || currentUser?.permissions?.canAccessAdmin) && <th className="p-3 text-center w-28">قیمت فروش عادی</th>}
                            {(currentUser?.role === 'admin' || currentUser?.permissions?.canAccessAdmin) && <th className="p-3 text-center w-28">قیمت همکار</th>}
                            <th className="p-3 text-center w-10">حذف</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-purple-50 dark:divide-purple-900/40">
                          {(editingProduct.variants || []).map((v) => (
                            <tr key={v.id} className="hover:bg-purple-50/30 dark:hover:bg-purple-950/30 transition-colors">
                              <td className="p-2">
                                <input
                                  type="text"
                                  required
                                  placeholder="مثلاً: طوسی"
                                  value={v.name}
                                  onChange={(e) => handleUpdateVariantField(v.id, 'name', e.target.value)}
                                  className="w-full bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2.5 py-1.5 text-xs outline-none focus:border-purple-500 font-bold text-slate-800 dark:text-slate-100"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  placeholder={`${editingProduct.code || '101'}-${v.name}`}
                                  value={v.code || ''}
                                  onChange={(e) => handleUpdateVariantField(v.id, 'code', e.target.value)}
                                  className="w-full bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2.5 py-1.5 text-xs font-mono outline-none focus:border-purple-500 text-left font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <NumericInput
                                  min={0}
                                  value={v.stock}
                                  onChange={(num) => handleUpdateVariantField(v.id, 'stock', num)}
                                  textAlign="center"
                                  className="w-full bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2.5 py-1.5 text-xs text-center font-bold font-mono outline-none focus:border-purple-500"
                                />
                              </td>
                              {(currentUser?.role === 'admin' || currentUser?.permissions?.canAccessAdmin) && (
                                <td className="p-2">
                                  <NumericInput
                                    min={0}
                                    value={v.sellPrice || editingProduct.sellPrice || 0}
                                    onChange={(num) => handleUpdateVariantField(v.id, 'sellPrice', num)}
                                    textAlign="center"
                                    className="w-full bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2.5 py-1.5 text-xs text-center font-mono outline-none focus:border-purple-500"
                                  />
                                </td>
                              )}
                              {(currentUser?.role === 'admin' || currentUser?.permissions?.canAccessAdmin) && (
                                <td className="p-2">
                                  <NumericInput
                                    min={0}
                                    value={v.wholesalePrice || editingProduct.wholesalePrice || 0}
                                    onChange={(num) => handleUpdateVariantField(v.id, 'wholesalePrice', num)}
                                    textAlign="center"
                                    placeholder="نرخ همکار"
                                    className="w-full bg-indigo-50/40 dark:bg-indigo-950/30 focus:bg-white dark:focus:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 rounded-xl px-2.5 py-1.5 text-xs text-center font-mono text-indigo-700 dark:text-indigo-300 font-bold outline-none focus:border-indigo-500"
                                  />
                                </td>
                              )}
                              <td className="p-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveVariant(v.id)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                                  title="حذف تنوع"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Cards (no horizontal overflow) */}
                    <div className="sm:hidden space-y-2.5">
                      {(editingProduct.variants || []).map((v, idx) => (
                        <div key={v.id} className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-purple-200 dark:border-purple-800/70 shadow-2xs space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-purple-900 dark:text-purple-200">
                              تنوع {toPersianDigits(idx + 1)}:
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveVariant(v.id)}
                              className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 rounded-lg"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">نام تنوع / رنگ *</label>
                            <input
                              type="text"
                              value={v.name}
                              onChange={(e) => handleUpdateVariantField(v.id, 'name', e.target.value)}
                              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">موجودی ({editingProduct.unit})</label>
                              <NumericInput
                                min={0}
                                value={v.stock}
                                onChange={(num) => handleUpdateVariantField(v.id, 'stock', num)}
                                textAlign="center"
                                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-center"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">کد اختصاصی (سیستم)</label>
                              <input
                                type="text"
                                value={v.code || ''}
                                onChange={(e) => handleUpdateVariantField(v.id, 'code', e.target.value)}
                                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2 py-1.5 text-xs font-mono text-left font-bold"
                              />
                            </div>
                          </div>
                          {(currentUser?.role === 'admin' || currentUser?.permissions?.canAccessAdmin) && (
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">قیمت فروش عادی ({settings.currency})</label>
                                <NumericInput
                                  min={0}
                                  value={v.sellPrice || editingProduct.sellPrice || 0}
                                  onChange={(num) => handleUpdateVariantField(v.id, 'sellPrice', num)}
                                  textAlign="center"
                                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2.5 py-1.5 text-xs font-mono text-center"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-indigo-700 dark:text-indigo-300 mb-1">قیمت همکار ({settings.currency})</label>
                                <NumericInput
                                  min={0}
                                  value={v.wholesalePrice || editingProduct.wholesalePrice || 0}
                                  onChange={(num) => handleUpdateVariantField(v.id, 'wholesalePrice', num)}
                                  textAlign="center"
                                  className="w-full bg-indigo-50/40 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300 text-center"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="shrink-0 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 px-4 sm:px-6 py-3 flex items-center justify-between">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <span>تعداد تنوع‌ها: </span>
                <strong className="text-purple-900 dark:text-purple-200 font-bold font-mono">{toPersianDigits((editingProduct.variants || []).length)}</strong>
              </div>
              <button
                type="button"
                onClick={() => setIsVariantModalOpen(false)}
                className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-purple-700 hover:bg-purple-800 rounded-xl shadow-xs cursor-pointer active:scale-95"
              >
                <Check className="w-4 h-4" />
                <span>تایید و بازگشت به فرم کالا</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: STOCK ADJUSTMENT / INTAKE */}
      {canMutateInventory && adjustingProduct && (() => {
        const hasVars = !!adjustingProduct.hasVariants && Array.isArray(adjustingProduct.variants) && adjustingProduct.variants.length > 0;
        const currentTargetStock = hasVars && selectedVariantId
          ? (adjustingProduct.variants?.find((v) => v.id === selectedVariantId)?.stock || 0)
          : (adjustingProduct.stock || 0);

        const projectedStock = adjustType === 'set_stock'
          ? Math.max(0, exactStockTarget)
          : adjustType === 'purchase'
          ? currentTargetStock + Math.max(0, adjustQuantity)
          : Math.max(0, currentTargetStock - Math.max(0, adjustQuantity));

        const diff = projectedStock - currentTargetStock;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
              <div className="bg-slate-900 dark:bg-slate-800 text-white px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {adjustType === 'purchase' && <ArrowDownRight className="w-5 h-5 text-emerald-400" />}
                  {adjustType === 'set_stock' && <Boxes className="w-5 h-5 text-blue-400" />}
                  {adjustType === 'adjustment' && <ArrowUpLeft className="w-5 h-5 text-rose-400" />}
                  <h3 className="font-bold text-sm">
                    {adjustType === 'purchase'
                      ? 'ورود کالا به انبار (افزایش موجودی)'
                      : adjustType === 'set_stock'
                      ? 'انبارگردانی (شمارش فیزیکی و ثبت موجودی)'
                      : 'خروج کالا از انبار (کاهش موجودی)'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setAdjustingProduct(null)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSubmitStockAdjust} className="p-5 space-y-4">
                {/* Product Summary Card */}
                <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 text-xs flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-800 dark:text-slate-100 text-sm">{adjustingProduct.name}</div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">کد: {toPersianDigits(adjustingProduct.code)}</div>
                  </div>
                  <div className="text-left">
                    <span className="text-[10px] text-slate-400 block">موجودی کل فعلی</span>
                    <strong className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {formatNumber(adjustingProduct.stock)} {adjustingProduct.unit}
                    </strong>
                  </div>
                </div>

                {/* Variant Selector (if applicable) */}
                {hasVars && (
                  <div>
                    <label className="block text-xs font-bold text-purple-900 dark:text-purple-200 mb-1.5 flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                      <span>انتخاب تنوع کالا جهت عملیات:</span>
                    </label>
                    <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto p-1">
                      {adjustingProduct.variants!.map((v) => {
                        const isSelected = selectedVariantId === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              setSelectedVariantId(v.id);
                              if (adjustType === 'set_stock') {
                                setExactStockTarget(Number(v.stock) || 0);
                              }
                            }}
                            className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-purple-50 dark:bg-purple-950/50 border-purple-500 text-purple-950 dark:text-purple-200 font-bold ring-2 ring-purple-500/20 shadow-xs'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="text-xs font-bold">{v.name}</div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                              موجودی: <strong className="font-mono text-purple-700 dark:text-purple-300">{formatNumber(v.stock)}</strong> {adjustingProduct.unit}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Operation Type Switcher */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">نوع عملیات انبار:</label>
                  <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustType('purchase');
                        setAdjustNote('ورود کالای جدید به انبار (خرید)');
                      }}
                      className={`py-2 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                        adjustType === 'purchase'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      + ورود کالا
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustType('set_stock');
                        setExactStockTarget(currentTargetStock);
                        setAdjustNote('ثبت موجودی واقعی در انبارگردانی');
                      }}
                      className={`py-2 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                        adjustType === 'set_stock'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      📋 انبارگردانی
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustType('adjustment');
                        setAdjustNote('کاهش و خروج از انبار');
                      }}
                      className={`py-2 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                        adjustType === 'adjustment'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      - خروج / کاهش
                    </button>
                  </div>
                </div>

                {/* Main Input Field */}
                {adjustType === 'set_stock' ? (
                  <div className="bg-blue-50/60 dark:bg-blue-950/40 p-3 rounded-xl border border-blue-200 dark:border-blue-800/70 space-y-1">
                    <label className="block text-xs font-bold text-blue-900 dark:text-blue-200 mb-1">
                      موجودی فیزیکی شمارش‌شده در انبار ({adjustingProduct.unit}) *
                    </label>
                    <NumericInput
                      min={0}
                      required
                      id="stock-adjust-exact-input"
                      value={exactStockTarget}
                      onChange={(num) => setExactStockTarget(num)}
                      textAlign="center"
                      className="w-full bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700/80 rounded-xl px-3 py-2 text-sm font-bold text-center font-mono outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    />
                    <p className="text-[10px] text-blue-600 dark:text-blue-400 text-center mt-1">
                      موجودی انبار مستقیماً روی این عدد تنظیم خواهد شد.
                    </p>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                      {adjustType === 'purchase' ? 'تعداد ورودی به انبار' : 'تعداد خروجی از انبار'} ({adjustingProduct.unit}) *
                    </label>
                    <NumericInput
                      min={1}
                      required
                      id="stock-adjust-quantity-input"
                      value={adjustQuantity}
                      onChange={(num) => setAdjustQuantity(num || 1)}
                      textAlign="center"
                      className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-sm font-bold text-center font-mono outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    />
                  </div>
                )}

                {/* Calculation Preview Box */}
                <div className="bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs">
                  <div className="text-center flex-1">
                    <span className="text-[10px] text-slate-400 block">موجودی فعلی</span>
                    <strong className="text-slate-700 dark:text-slate-200 font-bold font-mono">
                      {toPersianDigits(currentTargetStock)}
                    </strong>
                  </div>
                  <div className="text-slate-300 font-bold text-lg">➔</div>
                  <div className="text-center flex-1">
                    <span className="text-[10px] text-slate-400 block">موجودی جدید نهایی</span>
                    <strong className="text-slate-900 dark:text-slate-100 font-black font-mono text-sm">
                      {toPersianDigits(projectedStock)} {adjustingProduct.unit}
                    </strong>
                  </div>
                  <div className="text-center flex-1">
                    <span className="text-[10px] text-slate-400 block">میزان تغییر</span>
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold font-mono ${
                        diff > 0
                          ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                          : diff < 0
                          ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {diff > 0 ? `+${toPersianDigits(diff)}` : toPersianDigits(diff)}
                    </span>
                  </div>
                </div>

                {/* Note */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">علت و یادداشت تراکنش</label>
                  <input
                    type="text"
                    id="stock-adjust-note-input"
                    value={adjustNote}
                    onChange={(e) => setAdjustNote(e.target.value)}
                    placeholder="خرید از تامین‌کننده، ضایعات، مغایرت انبارگردانی و..."
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setAdjustingProduct(null)}
                    className="px-4 py-2 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    id="confirm-stock-adjust-btn"
                    className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 rounded-xl shadow-xs cursor-pointer active:scale-98 transition-all"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>ثبت تغییر در انبار</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Delete Product Confirmation Modal */}
      {canMutateInventory && productToDelete && (
        <div 
          id="delete-product-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700/80 text-right">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center mb-4 mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 text-center mb-2">
              حذف کالا از انبار
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 text-center mb-6 leading-relaxed">
              آیا از حذف کالای <span className="font-bold text-slate-800 dark:text-slate-100">«{productToDelete.name}»</span> (کد کالا: {productToDelete.code}) اطمینان دارید؟
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                id="cancel-delete-product-btn"
                onClick={() => setProductToDelete(null)}
                className="flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                id="confirm-delete-product-btn"
                onClick={() => {
                  onDeleteProduct(productToDelete.id);
                  setProductToDelete(null);
                }}
                className="flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 shadow-sm shadow-rose-200 dark:shadow-rose-950/50 transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>بله، حذف شود</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXIT SLIP DETAILS MODAL */}
      {detailSlipInvoice && (
        <ErrorBoundary fallbackTitle="خطا در نمایش جزئیات حواله خروج" onReset={() => setDetailSlipInvoice(null)}>
          <ExitSlipDetailsModal
            isOpen={Boolean(detailSlipInvoice)}
            invoice={detailSlipInvoice}
            slipLog={getResolvedSlipLog(detailSlipInvoice)}
            settings={settings}
            currentUser={currentUser}
            onClose={() => setDetailSlipInvoice(null)}
            onPrint={(inv, batchId) => {
              setDetailSlipInvoice(null);
              handleOpenExitSlip(inv, batchId);
            }}
            onOpenDeliveryModal={(inv) => {
              setDetailSlipInvoice(null);
              setDeliveryModalInvoice(inv);
            }}
            onOpenHistoryModal={(inv) => {
              setDetailSlipInvoice(null);
              setHistoryModalInvoice(inv);
            }}
            onExportCustomer={
              isWarehouse
                ? undefined
                : (inv) => {
                    setDetailSlipInvoice(null);
                    const found = customersList.find((c) => c.id === inv.customerId || c.name.trim().toLowerCase() === inv.customerName.trim().toLowerCase());
                    setCustomerExportSelected(found || {
                      id: inv.customerId || `cust-${inv.customerName}`,
                      name: inv.customerName,
                      phone: inv.customerPhone || '',
                      createdAt: inv.date,
                    });
                    setIsCustomerExportModalOpen(true);
                  }
            }
            onToggleDelivery={canOperateVouchers ? (invId) => {
              handleQuickToggleDelivery(invId);
            } : undefined}
            onDeleteDeliveryBatch={canOperateVouchers ? handleDeleteDeliveryBatch : undefined}
          />
        </ErrorBoundary>
      )}

      {/* EXIT SLIP PRINT MODAL */}
      {selectedExitSlipInvoice && (
        <ErrorBoundary fallbackTitle="خطا در نمایش برگه چاپ حواله خروج" onReset={() => setSelectedExitSlipInvoice(null)}>
          <ExitSlipModal
            invoice={selectedExitSlipInvoice}
            settings={settings}
            currentUser={currentUser}
            slipLog={getResolvedSlipLog(selectedExitSlipInvoice)}
            initialBatchId={selectedExitSlipBatchId}
            onRecordPrint={(currentSlip) => handleRecordExitSlipPrint(selectedExitSlipInvoice.id, currentSlip)}
            onUpdateDelivery={canOperateVouchers ? (deliveryData) => handleSaveExitSlipDelivery(selectedExitSlipInvoice.id, deliveryData) : undefined}
            onUpdateSettings={canMutateInventory ? onUpdateSettings : undefined}
            onClose={() => {
              setSelectedExitSlipInvoice(null);
              setSelectedExitSlipBatchId(null);
            }}
          />
        </ErrorBoundary>
      )}

      {/* EXIT SLIP DELIVERY & VEHICLE MODAL */}
      {canOperateVouchers && deliveryModalInvoice && (
        <ErrorBoundary fallbackTitle="خطا در باز کردن پنجره ثبت راننده و خودرو" onReset={() => setDeliveryModalInvoice(null)}>
          <ExitSlipDeliveryModal
            isOpen={Boolean(deliveryModalInvoice)}
            invoice={deliveryModalInvoice}
            slipLog={getResolvedSlipLog(deliveryModalInvoice)}
            settings={settings}
            currentUser={currentUser}
            onClose={() => setDeliveryModalInvoice(null)}
            onSave={(deliveryData) => handleSaveExitSlipDelivery(deliveryModalInvoice.id, deliveryData)}
            onSaveAndPrint={(deliveryData) => {
              const savedSlip = handleSaveExitSlipDelivery(deliveryModalInvoice.id, deliveryData);
              const latestBatchId =
                savedSlip?.deliveryBatches && savedSlip.deliveryBatches.length > 0 && deliveryData.deliveryMode === 'partial'
                  ? savedSlip.deliveryBatches[savedSlip.deliveryBatches.length - 1].id
                  : null;
              const targetInv = deliveryModalInvoice;
              setDeliveryModalInvoice(null);
              handleOpenExitSlip(targetInv, latestBatchId);
            }}
          />
        </ErrorBoundary>
      )}

      {/* EXIT SLIP DETAILED PRINT HISTORY MODAL */}
      {historyModalInvoice && (() => {
        const slipLog = getResolvedSlipLog(historyModalInvoice);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-md overflow-hidden">
              <div className="bg-slate-900 dark:bg-slate-800 text-white px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-blue-400" />
                  <h3 className="font-bold text-sm">
                    سوابق چاپ حواله خروج فاکتور {toPersianDigits(historyModalInvoice.invoiceNumber)}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryModalInvoice(null)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">خریدار:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100">{historyModalInvoice.customerName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">تعداد کل دفعات چاپ شده:</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 text-sm">
                      {toPersianDigits(slipLog.printCount)} بار
                    </span>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">لیست جزئیات زمان و تاریخ هر نوبت چاپ:</h4>
                  {(!slipLog.history || slipLog.history.length === 0) ? (
                    <div className="text-center py-6 text-slate-400 text-xs bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-100 dark:border-slate-800">
                      هنوز هیچ پرینتی برای این برگه خروج ثبت نشده است.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {slipLog.history.map((record, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80"
                        >
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 text-[11px] font-bold flex items-center justify-center font-mono">
                              {toPersianDigits(slipLog.history.length - idx)}
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              نوبت چاپ {toPersianDigits(slipLog.history.length - idx)}
                            </span>
                          </div>
                          <div className="text-left font-mono text-slate-600 dark:text-slate-300 text-[11px]">
                            <div>{toPersianDigits(record.printedAt)}</div>
                            <div className="text-[10px] text-slate-400 font-sans">
                              کاربر: {record.printedBy || 'انباردار'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      const targetInv = historyModalInvoice;
                      setHistoryModalInvoice(null);
                      handleOpenExitSlip(targetInv);
                    }}
                    className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>باز کردن و چاپ حواله</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryModalInvoice(null)}
                    className="px-3.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                  >
                    بستن
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* EXCEL IMPORT MODAL */}
      {canMutateInventory && isImportModalOpen && (
        <ExcelImportModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          mode="products"
          currency={settings.currency}
          canViewBuyPrices={canUserViewBuyPrices(currentUser)}
          existingProducts={products}
          onImportProducts={(imported, importMode) => {
            if (!canMutateInventory) return;
            const actorCanViewBuy = !currentUser || canUserViewBuyPrices(currentUser);
            if (!actorCanViewBuy && importMode === 'replace') return;
            if (onImportProducts) {
              onImportProducts(imported, importMode);
            } else {
              let updated: Product[];
              if (importMode === 'replace') {
                updated = imported;
              } else {
                const map = new Map<string, Product>(products.map((p) => [p.code, p]));
                imported.forEach((p) => {
                  const existing = map.get(p.code);
                  if (existing && !actorCanViewBuy) {
                    const existingVariants = existing.variants || [];
                    map.set(p.code, {
                      ...p,
                      id: existing.id,
                      buyPrice: existing.buyPrice,
                      variants: p.variants?.map((nv) => {
                        const prevVar = existingVariants.find(
                          (ov) => (nv.code && ov.code === nv.code) || ov.name.trim() === nv.name.trim()
                        );
                        return prevVar
                          ? { ...nv, id: prevVar.id, buyPrice: prevVar.buyPrice }
                          : { ...nv, buyPrice: 0 };
                      }),
                    });
                  } else if (!actorCanViewBuy) {
                    map.set(p.code, {
                      ...p,
                      buyPrice: 0,
                      variants: p.variants?.map((nv) => ({ ...nv, buyPrice: 0 })),
                    });
                  } else {
                    map.set(p.code, existing ? { ...p, id: existing.id } : p);
                  }
                });
                updated = Array.from(map.values()) as Product[];
              }
              StorageService.saveProducts(updated);
            }
            setIsImportModalOpen(false);
          }}
        />
      )}

      {/* CUSTOMER INVOICES & EXIT SLIPS EXCEL EXPORT MODAL */}
      {isCustomerExportModalOpen && (
        <CustomerExportModal
          isOpen={isCustomerExportModalOpen}
          onClose={() => {
            setIsCustomerExportModalOpen(false);
            setCustomerExportSelected(null);
          }}
          initialCustomerId={customerExportSelected?.id}
          initialReportType="exit_slips"
          customers={customersList}
          invoices={invoices || []}
          products={products}
          settings={settings}
        />
      )}

      {/* CATEGORY MANAGER MODAL */}
      {isCategoryModalOpen && (
        <CategoryManagerModal
          categories={categories}
          products={products}
          currency={settings.currency}
          currentUser={currentUser}
          onAddCategory={handleAddCategory}
          onRenameCategory={handleRenameCategory}
          onDeleteCategory={handleDeleteCategory}
          onReorderCategories={(newOrder) => {
            if (!canMutateInventory) return;
            StorageService.reorderCategories(newOrder);
            setCategoriesList(newOrder);
          }}
          onReloadProducts={() => {
            setCategoriesList(StorageService.getCategories());
            onRefreshProducts?.();
          }}
          onSelectCategory={(cat) => setSelectedCategory(cat)}
          onClose={() => setIsCategoryModalOpen(false)}
        />
      )}

      {/* PRODUCT DETAILS MODAL (صفحه جداگانه / مودال مشخصات کامل کالا) */}
      {detailProduct && (
        <ProductDetailsModal
          isOpen={Boolean(detailProduct)}
          product={detailProduct}
          settings={settings}
          currentUser={currentUser}
          onClose={() => setDetailProduct(null)}
          onOpenEdit={(prod) => {
            setDetailProduct(null);
            handleOpenEditProduct(prod);
          }}
          onOpenStockIn={(prod) => {
            setDetailProduct(null);
            handleOpenAdjustStock(prod, 'purchase');
          }}
          onOpenInventoryCount={(prod) => {
            setDetailProduct(null);
            handleOpenAdjustStock(prod, 'set_stock');
          }}
          onDelete={(prod) => {
            setDetailProduct(null);
            setProductToDelete(prod);
          }}
        />
      )}

      {/* WAREHOUSE STATS & KPI MODAL (پنجره مستقل خلاصه آمار انبار) */}
      <WarehouseStatsModal
        isOpen={isStatsModalOpen}
        onClose={() => setIsStatsModalOpen(false)}
        products={products}
        invoices={invoices}
        inboundReceipts={inboundReceipts}
        directTransfers={directTransfers}
        currency={settings.currency}
        canViewBuyPrices={canUserViewBuyPrices(currentUser)}
        onNavigateSubTab={(subTab) => handleSelectSubTab(subTab)}
        onFilterLowStock={() => {
          handleSelectSubTab('items');
          setStockStatusFilter('low_stock');
        }}
      />
    </div>
  );
};
