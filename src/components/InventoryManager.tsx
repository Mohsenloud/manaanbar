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
import { renderInventoryItemsTab } from './inventory/InventoryItemsTab';
import { renderInventoryMovementsTab } from './inventory/InventoryMovementsTab';
import { renderInventoryExitSlipsTab } from './inventory/InventoryExitSlipsTab';
import { renderInventoryProductModals } from './inventory/InventoryProductModals';
import { renderInventoryAuxiliaryModals } from './inventory/InventoryAuxiliaryModals';
import { ProductModal } from './ProductModal';
import { WarehouseStatsModal } from './WarehouseStatsModal';
import { SmartPagination, paginateArray } from './SmartPagination';
import { autoSendExitSlipReportToTelegram } from '../utils/telegramService';
import { hasPhysicalGoods } from '../utils/serviceHelper';
import { getExitSlipItemProgress } from '../utils/exitSlipHelper';
import { confirmAction } from '../utils/confirmDialog';
import {
  compareExitSlipItemsDesc,
  compareStockMovementsDesc,
  compareProductsByNewestDesc,
  compareProductsByUpdatedDesc,
} from '../utils/voucherSort';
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

  const [productSort, setProductSort] = useState<
    'default' | 'newest' | 'oldest' | 'updated' | 'name_asc' | 'name_desc' | 'stock_desc' | 'stock_asc' | 'code_asc'
  >(() => {
    try {
      const saved = localStorage.getItem('sepehr_inventory_product_sort');
      const allowed = ['default', 'newest', 'oldest', 'updated', 'name_asc', 'name_desc', 'stock_desc', 'stock_asc', 'code_asc'];
      return allowed.includes(saved || '') ? (saved as any) : 'default';
    } catch {
      return 'default';
    }
  });

  const [exitSlipSort, setExitSlipSort] = useState<
    'newest' | 'oldest' | 'slip_desc' | 'slip_asc' | 'customer_asc' | 'qty_desc' | 'prints_desc'
  >(() => {
    try {
      const saved = localStorage.getItem('sepehr_inventory_exitslip_sort');
      const allowed = ['newest', 'oldest', 'slip_desc', 'slip_asc', 'customer_asc', 'qty_desc', 'prints_desc'];
      return allowed.includes(saved || '') ? (saved as any) : 'newest';
    } catch {
      return 'newest';
    }
  });

  const [movementSort, setMovementSort] = useState<
    'newest' | 'oldest' | 'product_asc' | 'qty_desc' | 'qty_asc' | 'stock_desc' | 'type_asc'
  >(() => {
    try {
      const saved = localStorage.getItem('sepehr_inventory_movement_sort');
      const allowed = ['newest', 'oldest', 'product_asc', 'qty_desc', 'qty_asc', 'stock_desc', 'type_asc'];
      return allowed.includes(saved || '') ? (saved as any) : 'newest';
    } catch {
      return 'newest';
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

  useEffect(() => {
    try {
      localStorage.setItem('sepehr_inventory_product_sort', productSort);
    } catch {}
  }, [productSort]);

  useEffect(() => {
    try {
      localStorage.setItem('sepehr_inventory_exitslip_sort', exitSlipSort);
    } catch {}
  }, [exitSlipSort]);

  useEffect(() => {
    try {
      localStorage.setItem('sepehr_inventory_movement_sort', movementSort);
    } catch {}
  }, [movementSort]);

  // Smart Pagination states
  const [itemsPage, setItemsPage] = useState(1);
  const [itemsPageSize, setItemsPageSize] = useState(50);
  const [movementsPage, setMovementsPage] = useState(1);
  const [movementsPageSize, setMovementsPageSize] = useState(50);
  const [slipsPage, setSlipsPage] = useState(1);
  const [slipsPageSize, setSlipsPageSize] = useState(50);

  useEffect(() => {
    setItemsPage(1);
  }, [searchQuery, selectedCategory, stockStatusFilter, productSort]);

  useEffect(() => {
    setMovementsPage(1);
  }, [movementSort]);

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
  }, [exitSlipSearch, exitSlipFilter, exitSlipSort]);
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

  // Filtered & sorted products
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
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

    if (productSort === 'newest') {
      return [...list].sort(compareProductsByNewestDesc);
    }
    if (productSort === 'oldest') {
      return [...list].sort((a, b) => compareProductsByNewestDesc(b, a));
    }
    if (productSort === 'updated') {
      return [...list].sort(compareProductsByUpdatedDesc);
    }
    if (productSort === 'name_asc') {
      return [...list].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'fa', { numeric: true, sensitivity: 'base' }));
    }
    if (productSort === 'name_desc') {
      return [...list].sort((a, b) => String(b.name || '').localeCompare(String(a.name || ''), 'fa', { numeric: true, sensitivity: 'base' }));
    }
    if (productSort === 'stock_desc') {
      return [...list].sort((a, b) => (Number(b.stock) || 0) - (Number(a.stock) || 0));
    }
    if (productSort === 'stock_asc') {
      return [...list].sort((a, b) => (Number(a.stock) || 0) - (Number(b.stock) || 0));
    }
    if (productSort === 'code_asc') {
      return [...list].sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), 'en', { numeric: true, sensitivity: 'base' }));
    }
    return list;
  }, [products, searchQuery, selectedCategory, stockStatusFilter, productSort]);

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
      createdAt: editingProduct.createdAt || (!editingProduct.id ? new Date().toISOString() : undefined),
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

  const sortedMovements = useMemo(() => {
    const list = [...movements];
    if (movementSort === 'oldest') {
      return list.sort((a, b) => compareStockMovementsDesc(b, a));
    }
    if (movementSort === 'product_asc') {
      return list.sort((a, b) => String(a.productName || '').localeCompare(String(b.productName || ''), 'fa', { numeric: true, sensitivity: 'base' }));
    }
    if (movementSort === 'qty_desc') {
      return list.sort((a, b) => Math.abs(Number(b.quantity) || 0) - Math.abs(Number(a.quantity) || 0));
    }
    if (movementSort === 'qty_asc') {
      return list.sort((a, b) => Math.abs(Number(a.quantity) || 0) - Math.abs(Number(b.quantity) || 0));
    }
    if (movementSort === 'stock_desc') {
      return list.sort((a, b) => (Number(b.remainingStock) || 0) - (Number(a.remainingStock) || 0));
    }
    if (movementSort === 'type_asc') {
      return list.sort((a, b) => String(a.type || '').localeCompare(String(b.type || ''), 'fa'));
    }
    return list.sort(compareStockMovementsDesc);
  }, [movements, movementSort]);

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

  const filteredExitSlips = useMemo(() => {
    const list = regularInvoices.filter((inv) => {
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

    if (exitSlipSort === 'oldest') {
      return [...list].reverse();
    }
    if (exitSlipSort === 'slip_desc' || exitSlipSort === 'slip_asc') {
      return [...list].sort((a, b) => {
        const numA = String((exitSlipLogs[a.id] || a.exitSlip)?.slipNumber || a.invoiceNumber || '');
        const numB = String((exitSlipLogs[b.id] || b.exitSlip)?.slipNumber || b.invoiceNumber || '');
        return exitSlipSort === 'slip_desc'
          ? numB.localeCompare(numA, 'en', { numeric: true })
          : numA.localeCompare(numB, 'en', { numeric: true });
      });
    }
    if (exitSlipSort === 'customer_asc') {
      return [...list].sort((a, b) =>
        String(a.customerName || '').localeCompare(String(b.customerName || ''), 'fa', { numeric: true, sensitivity: 'base' })
      );
    }
    if (exitSlipSort === 'qty_desc') {
      return [...list].sort((a, b) => {
        const qtyA = a.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
        const qtyB = b.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
        return qtyB - qtyA;
      });
    }
    if (exitSlipSort === 'prints_desc') {
      return [...list].sort((a, b) => {
        const pA = (exitSlipLogs[a.id] || a.exitSlip)?.printCount || 0;
        const pB = (exitSlipLogs[b.id] || b.exitSlip)?.printCount || 0;
        return pB - pA;
      });
    }
    return list;
  }, [regularInvoices, exitSlipFilter, exitSlipSearch, exitSlipSort, exitSlipLogs, products]);

  const invCtx = {
    activeSubTab,
    adjustNote,
    adjustQuantity,
    adjustType,
    adjustingProduct,
    canMutateInventory,
    canOperateVouchers,
    categories,
    categoryCountsMap,
    currentUser,
    customerExportSelected,
    customersList,
    deliveredSlipsCount,
    deliveryModalInvoice,
    detailProduct,
    detailSlipInvoice,
    directTransfers,
    editingProduct,
    exactStockTarget,
    exitSlipFilter,
    exitSlipLogs,
    exitSlipSearch,
    exitSlipSort,
    filteredExitSlips,
    filteredProducts,
    getResolvedSlipLog,
    handleAddCategory,
    handleAddQuickVariant,
    handleDeleteCategory,
    handleDeleteDeliveryBatch,
    handleOpenAdjustStock,
    handleOpenEditProduct,
    handleOpenExitSlip,
    handleQuickToggleDelivery,
    handleRecordExitSlipPrint,
    handleRegenerateCode,
    handleRemoveVariant,
    handleRenameCategory,
    handleSaveExitSlipDelivery,
    handleSaveProductForm,
    handleSelectSubTab,
    handleSetProductTableView,
    handleSubmitStockAdjust,
    handleToggleHasVariants,
    handleUpdateVariantField,
    historyModalInvoice,
    inboundReceipts,
    invoices,
    isCategoryModalOpen,
    isCustomerExportModalOpen,
    isImportModalOpen,
    isMobileFilterDropdownOpen,
    isProductModalOpen,
    isStatsModalOpen,
    isVariantModalOpen,
    isWarehouse,
    itemsPage,
    itemsPageSize,
    lowStockCount,
    mobileFilterDropdownRef,
    movements,
    movementsPage,
    movementsPageSize,
    movementSort,
    onDeleteProduct,
    onImportProducts,
    onRefreshProducts,
    onUpdateSettings,
    outOfStockCount,
    partialDeliverySlipsCount,
    pendingDeliverySlipsCount,
    productSort,
    productTableView,
    productToDelete,
    products,
    regularInvoices,
    searchQuery,
    selectedCategory,
    selectedExitSlipBatchId,
    selectedExitSlipInvoice,
    selectedVariantId,
    setAdjustNote,
    setAdjustQuantity,
    setAdjustType,
    setAdjustingProduct,
    setCategoriesList,
    setCustomerExportSelected,
    setDeliveryModalInvoice,
    setDetailProduct,
    setDetailSlipInvoice,
    setEditingProduct,
    setExactStockTarget,
    setExitSlipFilter,
    setExitSlipSearch,
    setExitSlipSort,
    setHistoryModalInvoice,
    setIsCategoryModalOpen,
    setIsCustomerExportModalOpen,
    setIsImportModalOpen,
    setIsMobileFilterDropdownOpen,
    setIsProductModalOpen,
    setIsStatsModalOpen,
    setIsVariantModalOpen,
    setItemsPage,
    setItemsPageSize,
    setMovementSort,
    setMovementsPage,
    setMovementsPageSize,
    setProductSort,
    setProductToDelete,
    setSearchQuery,
    setSelectedCategory,
    setSelectedExitSlipBatchId,
    setSelectedExitSlipInvoice,
    setSelectedVariantId,
    setSlipsPage,
    setSlipsPageSize,
    setStockStatusFilter,
    settings,
    slipsPage,
    slipsPageSize,
    sortedMovements,
    stockStatusFilter,
    unprintedSlipsCount,
  };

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
      {renderInventoryItemsTab(invCtx)}

      {/* SUBTAB 2: STOCK MOVEMENTS (KARDEX LOG) */}
      {renderInventoryMovementsTab(invCtx)}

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
      {renderInventoryExitSlipsTab(invCtx)}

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
      {renderInventoryProductModals(invCtx)}

      {/* EXIT SLIP DETAILS MODAL */}
      {renderInventoryAuxiliaryModals(invCtx)}
    </div>
  );
};
