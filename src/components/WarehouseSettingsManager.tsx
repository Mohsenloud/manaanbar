import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { StoreSettings, WarehouseInfo, Product, StockMovement, SavedVehicle } from '../types';
import { toPersianDigits, toEnglishDigits } from '../utils/jalali';
import { StorageService } from '../utils/storage';
import { confirmAction } from '../utils/confirmDialog';
import { getProductEffectiveStock, isProductLowStock } from '../utils/productVariants';
import {
  Warehouse,
  Plus,
  Edit2,
  Trash2,
  Check,
  CheckCircle2,
  AlertTriangle,
  MapPin,
  Phone,
  User,
  Tag,
  Boxes,
  SlidersHorizontal,
  ExternalLink,
  Info,
  Building2,
  Save,
  RotateCcw,
  Sparkles,
  Truck,
  Car,
} from 'lucide-react';
import { VehicleFleetModal } from './VehicleFleetModal';
import { MiniIranPlate } from './IranPlatePicker';

interface WarehouseSettingsManagerProps {
  settings: StoreSettings;
  products: Product[];
  movements?: StockMovement[];
  onSaveSettings: (newSettings: StoreSettings) => void;
  onNavigateToTab?: (tab: string) => void;
}

const normalizeWarehouseKey = (val?: string) =>
  toEnglishDigits(String(val || ''))
    .replace(/[يیى]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const generateNextWarehouseCode = (list: WarehouseInfo[]): string => {
  let maxNum = 0;
  for (const w of list) {
    const match = toEnglishDigits(w.code || '').match(/(\d+)/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!Number.isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  const nextNum = Math.max(list.length + 1, maxNum + 1);
  return `WH-${String(nextNum).padStart(2, '0')}`;
};

export const WarehouseSettingsManager: React.FC<WarehouseSettingsManagerProps> = ({
  settings,
  products,
  movements = [],
  onSaveSettings,
  onNavigateToTab,
}) => {
  // Ensure we have a valid warehouses array
  const initialWarehouses: WarehouseInfo[] = useMemo(() => {
    if (settings.warehouses && settings.warehouses.length > 0) {
      return settings.warehouses;
    }
    return [
      {
        id: 'wh-1',
        name: 'انبار مرکزی',
        code: 'WH-01',
        address: 'تهران، جاده مخصوص، کیلومتر ۱۲، سوله شماره ۴',
        phone: '۰۲۱-۵۵۴۴۳۳۲۲',
        managerName: 'مرتضی اکبری',
        isDefault: true,
      },
      {
        id: 'wh-2',
        name: 'انبار شعبه ۱',
        code: 'WH-02',
        address: 'تهران، خیابان امیرکبیر، کوچه بهار، پلاک ۲۴',
        phone: '۰۲۱-۳۳۴۴۵۵۶۶',
        managerName: 'علی رضایی',
        isDefault: false,
      },
      {
        id: 'wh-3',
        name: 'انبار ضایعات و رزرو',
        code: 'WH-03',
        address: 'تهران، انتهای جاده قدیم، پلاک ۸',
        phone: '۰۲۱-۲۲۳۳۴۴۵۵',
        managerName: 'حسن مرادی',
        isDefault: false,
      },
    ];
  }, [settings.warehouses]);

  const [warehouseList, setWarehouseList] = useState<WarehouseInfo[]>(initialWarehouses);
  const [defaultWarehouseId, setDefaultWarehouseId] = useState<string>(
    settings.defaultWarehouseId || initialWarehouses.find((w) => w.isDefault)?.id || 'wh-1'
  );

  // Origin Warehouse form state
  const [originWarehouseFormData, setOriginWarehouseFormData] = useState({
    originWarehouseName: settings.originWarehouseName || 'انبار مرکزی سپهر',
    originWarehouseCode: settings.originWarehouseCode || 'WH-01',
    originWarehouseAddress: settings.originWarehouseAddress || '',
    originWarehousePhone: settings.originWarehousePhone || '',
    originWarehouseManager: settings.originWarehouseManager || '',
  });

  // Operational inventory rules state
  const [inventoryRules, setInventoryRules] = useState({
    enableInventory: settings.enableInventory ?? true,
    autoDeductStock: settings.autoDeductStock ?? true,
    allowNegativeStock: settings.allowNegativeStock ?? false,
    showLowStockAlerts: settings.showLowStockAlerts ?? true,
  });

  // Modal State for Add / Edit Warehouse
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingWarehouseId, setEditingWarehouseId] = useState<string | null>(null);
  const [modalFormData, setModalFormData] = useState<Omit<WarehouseInfo, 'id'>>({
    name: '',
    code: '',
    address: '',
    phone: '',
    managerName: '',
    isDefault: false,
  });

  // Modal State for Delete Confirmation
  const [warehouseToDelete, setWarehouseToDelete] = useState<WarehouseInfo | null>(null);

  // Fleet and registered vehicles state
  const [savedVehicles, setSavedVehicles] = useState<Array<SavedVehicle & { sourceLabel?: string }>>(() =>
    StorageService.getExitSlipVehicles()
  );
  const [isFleetModalOpen, setIsFleetModalOpen] = useState(false);

  useEffect(() => {
    const unsub = StorageService.subscribe(() => {
      setSavedVehicles(StorageService.getExitSlipVehicles());
    });
    return () => unsub();
  }, []);

  // Form dirty flag to prevent background sync from wiping in-progress changes
  const isFormDirty = React.useRef(false);
  const [hasPendingChanges, setHasPendingChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  // Notification / Feedback message
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showNotification = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setNotification({ type, text });
    setTimeout(() => {
      setNotification(null);
    }, 3200);
  }, []);

  // Build full settings payload preserving all active edits
  const buildMergedSettings = useCallback(
    (overrideWarehouses?: WarehouseInfo[], overrideDefaultId?: string): StoreSettings => {
      const targetWarehouses = overrideWarehouses || warehouseList;
      const targetDefaultId = overrideDefaultId || defaultWarehouseId;
      const normalizedWarehouses = targetWarehouses.map((w) => ({
        ...w,
        isDefault: w.id === targetDefaultId,
      }));
      return {
        ...settings,
        warehouses: normalizedWarehouses,
        defaultWarehouseId: targetDefaultId,
        originWarehouseName: originWarehouseFormData.originWarehouseName.trim(),
        originWarehouseCode: originWarehouseFormData.originWarehouseCode.trim(),
        originWarehouseAddress: originWarehouseFormData.originWarehouseAddress.trim(),
        originWarehousePhone: originWarehouseFormData.originWarehousePhone.trim(),
        originWarehouseManager: originWarehouseFormData.originWarehouseManager.trim(),
        enableInventory: inventoryRules.enableInventory,
        autoDeductStock: inventoryRules.autoDeductStock,
        allowNegativeStock: inventoryRules.allowNegativeStock,
        showLowStockAlerts: inventoryRules.showLowStockAlerts,
      };
    },
    [warehouseList, defaultWarehouseId, settings, originWarehouseFormData, inventoryRules]
  );

  // Helper to update origin warehouse form with dirty flag
  const updateOriginField = (field: keyof typeof originWarehouseFormData, val: string) => {
    isFormDirty.current = true;
    setHasPendingChanges(true);
    setOriginWarehouseFormData((prev) => ({
      ...prev,
      [field]: val,
    }));
  };

  // Helper to toggle inventory rules with dirty flag
  const toggleRule = (field: keyof typeof inventoryRules) => {
    isFormDirty.current = true;
    setHasPendingChanges(true);
    setInventoryRules((prev) => ({
      ...prev,
      [field]: !prev[field],
    }));
  };

  const handleDiscardChanges = () => {
    isFormDirty.current = false;
    setHasPendingChanges(false);
    setWarehouseList(initialWarehouses);
    setDefaultWarehouseId(
      settings.defaultWarehouseId || initialWarehouses.find((w) => w.isDefault)?.id || 'wh-1'
    );
    setOriginWarehouseFormData({
      originWarehouseName: settings.originWarehouseName || 'انبار مرکزی سپهر',
      originWarehouseCode: settings.originWarehouseCode || 'WH-01',
      originWarehouseAddress: settings.originWarehouseAddress || '',
      originWarehousePhone: settings.originWarehousePhone || '',
      originWarehouseManager: settings.originWarehouseManager || '',
    });
    setInventoryRules({
      enableInventory: settings.enableInventory ?? true,
      autoDeductStock: settings.autoDeductStock ?? true,
      allowNegativeStock: settings.allowNegativeStock ?? false,
      showLowStockAlerts: settings.showLowStockAlerts ?? true,
    });
    showNotification('تغییرات ذخیره‌نشده به آخرین وضعیت ذخیره‌شده بازگردانده شد.');
  };

  // Keep state synchronized if settings prop changes externally, unless user is currently editing
  React.useEffect(() => {
    if (isFormDirty.current || isModalOpen) {
      return;
    }
    if (settings.warehouses && settings.warehouses.length > 0) {
      setWarehouseList(settings.warehouses);
    }
    if (settings.defaultWarehouseId) {
      setDefaultWarehouseId(settings.defaultWarehouseId);
    }
    setOriginWarehouseFormData({
      originWarehouseName: settings.originWarehouseName || 'انبار مرکزی سپهر',
      originWarehouseCode: settings.originWarehouseCode || 'WH-01',
      originWarehouseAddress: settings.originWarehouseAddress || '',
      originWarehousePhone: settings.originWarehousePhone || '',
      originWarehouseManager: settings.originWarehouseManager || '',
    });
    setInventoryRules({
      enableInventory: settings.enableInventory ?? true,
      autoDeductStock: settings.autoDeductStock ?? true,
      allowNegativeStock: settings.allowNegativeStock ?? false,
      showLowStockAlerts: settings.showLowStockAlerts ?? true,
    });
  }, [settings, isModalOpen]);

  // Close modals on Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (warehouseToDelete) setWarehouseToDelete(null);
        else if (isModalOpen) setIsModalOpen(false);
      }
    };
    if (isModalOpen || warehouseToDelete) {
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
  }, [isModalOpen, warehouseToDelete]);

  // Handle Set Default Warehouse
  const handleSetDefault = (id: string) => {
    setDefaultWarehouseId(id);
    const updated = warehouseList.map((w) => ({
      ...w,
      isDefault: w.id === id,
    }));
    setWarehouseList(updated);

    const targetWh = updated.find((w) => w.id === id);
    if (targetWh) {
      showNotification(`انبار «${targetWh.name}» به عنوان انبار پیش‌فرض سامانه تعیین شد.`);
    }

    const updatedSettings = buildMergedSettings(updated, id);
    if (!updatedSettings.originWarehouseName) {
      updatedSettings.originWarehouseName = settings.originWarehouseName || targetWh?.name || 'انبار مرکزی';
    }
    isFormDirty.current = false;
    setHasPendingChanges(false);
    onSaveSettings(updatedSettings);
    StorageService.saveSettings(updatedSettings);
  };

  // Open modal to add new warehouse
  const handleOpenAddModal = () => {
    setEditingWarehouseId(null);
    setModalError('');
    setModalFormData({
      name: '',
      code: generateNextWarehouseCode(warehouseList),
      address: '',
      phone: '',
      managerName: '',
      isDefault: warehouseList.length === 0,
    });
    setIsModalOpen(true);
  };

  // Open modal to edit existing warehouse
  const handleOpenEditModal = (wh: WarehouseInfo) => {
    setEditingWarehouseId(wh.id);
    setModalError('');
    setModalFormData({
      name: wh.name,
      code: wh.code || '',
      address: wh.address || '',
      phone: wh.phone || '',
      managerName: wh.managerName || '',
      isDefault: wh.id === defaultWarehouseId,
    });
    setIsModalOpen(true);
  };

  // Save warehouse (Add or Edit)
  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = modalFormData.name.trim();
    const trimmedCode = (modalFormData.code || '').trim();
    if (!trimmedName) {
      setModalError('لطفاً نام انبار را وارد نمایید.');
      return;
    }

    const nameKey = normalizeWarehouseKey(trimmedName);
    const duplicateName = warehouseList.find(
      (w) => w.id !== editingWarehouseId && normalizeWarehouseKey(w.name) === nameKey
    );
    if (duplicateName) {
      setModalError(`انبار دیگری با نام «${duplicateName.name}» قبلاً تعریف شده است.`);
      return;
    }

    if (trimmedCode) {
      const codeKey = normalizeWarehouseKey(trimmedCode);
      const duplicateCode = warehouseList.find(
        (w) => w.id !== editingWarehouseId && w.code && normalizeWarehouseKey(w.code) === codeKey
      );
      if (duplicateCode) {
        setModalError(`کد انبار «${trimmedCode}» قبلاً برای انبار «${duplicateCode.name}» ثبت شده است.`);
        return;
      }
    }

    setModalError('');
    let updatedList: WarehouseInfo[];
    let targetDefaultId = defaultWarehouseId;
    let syncedOrigin = originWarehouseFormData;

    if (editingWarehouseId) {
      const prevWh = warehouseList.find((item) => item.id === editingWarehouseId);
      // Edit existing
      updatedList = warehouseList.map((item) => {
        if (item.id === editingWarehouseId) {
          return {
            ...item,
            name: trimmedName,
            code: trimmedCode,
            address: modalFormData.address?.trim() || '',
            phone: modalFormData.phone?.trim() || '',
            managerName: modalFormData.managerName?.trim() || '',
          };
        }
        return item;
      });

      // Keep origin warehouse synced if it was referencing this edited warehouse
      if (
        prevWh &&
        normalizeWarehouseKey(originWarehouseFormData.originWarehouseName) === normalizeWarehouseKey(prevWh.name)
      ) {
        syncedOrigin = {
          originWarehouseName: trimmedName,
          originWarehouseCode: trimmedCode,
          originWarehouseAddress: modalFormData.address?.trim() || '',
          originWarehousePhone: modalFormData.phone?.trim() || '',
          originWarehouseManager: modalFormData.managerName?.trim() || '',
        };
        setOriginWarehouseFormData(syncedOrigin);
      }

      if (modalFormData.isDefault) {
        targetDefaultId = editingWarehouseId;
        setDefaultWarehouseId(editingWarehouseId);
      }
      showNotification(`مشخصات انبار «${trimmedName}» با موفقیت ویرایش شد.`);
    } else {
      // Add new
      const newId = `wh-${Date.now()}`;
      const shouldBeDefault = modalFormData.isDefault || warehouseList.length === 0;

      const newWh: WarehouseInfo = {
        id: newId,
        name: trimmedName,
        code: trimmedCode || generateNextWarehouseCode(warehouseList),
        address: modalFormData.address?.trim() || '',
        phone: modalFormData.phone?.trim() || '',
        managerName: modalFormData.managerName?.trim() || '',
        isDefault: shouldBeDefault,
      };

      if (shouldBeDefault) {
        targetDefaultId = newId;
        setDefaultWarehouseId(newId);
        updatedList = warehouseList.map((w) => ({ ...w, isDefault: false }));
        updatedList.push(newWh);
      } else {
        updatedList = [...warehouseList, newWh];
      }
      showNotification(`انبار جدید «${trimmedName}» با موفقیت ایجاد گردید.`);
    }

    const finalWarehouses = updatedList.map((w) => ({
      ...w,
      isDefault: w.id === targetDefaultId,
    }));

    setWarehouseList(finalWarehouses);
    setIsModalOpen(false);

    const updatedSettings: StoreSettings = {
      ...buildMergedSettings(finalWarehouses, targetDefaultId),
      originWarehouseName: syncedOrigin.originWarehouseName.trim() || settings.originWarehouseName || trimmedName,
      originWarehouseCode: syncedOrigin.originWarehouseCode.trim(),
      originWarehouseAddress: syncedOrigin.originWarehouseAddress.trim(),
      originWarehousePhone: syncedOrigin.originWarehousePhone.trim(),
      originWarehouseManager: syncedOrigin.originWarehouseManager.trim(),
    };
    isFormDirty.current = false;
    setHasPendingChanges(false);
    onSaveSettings(updatedSettings);
    StorageService.saveSettings(updatedSettings);
  };

  // Trigger Delete Warehouse (opens in-app confirmation modal)
  const handlePromptDelete = (wh: WarehouseInfo) => {
    if (warehouseList.length <= 1) {
      showNotification('حداقل یک انبار باید در سامانه فعال باقی بماند و امکان حذف آن وجود ندارد.', 'error');
      return;
    }
    setWarehouseToDelete(wh);
  };

  // Confirm Delete Warehouse
  const handleConfirmDelete = () => {
    if (!warehouseToDelete) return;
    const id = warehouseToDelete.id;
    const name = warehouseToDelete.name;

    if (warehouseList.length <= 1) {
      showNotification('حداقل یک انبار باید در سامانه فعال باقی بماند و امکان حذف آن وجود ندارد.', 'error');
      setWarehouseToDelete(null);
      return;
    }

    const updated = warehouseList.filter((w) => w.id !== id);
    let newDefault = defaultWarehouseId;
    if (defaultWarehouseId === id) {
      newDefault = updated[0].id;
      setDefaultWarehouseId(newDefault);
    }

    const finalWarehouses = updated.map((w) => ({
      ...w,
      isDefault: w.id === newDefault,
    }));

    // If origin warehouse pointed to deleted warehouse, fall back to the new default warehouse
    let nextOrigin = originWarehouseFormData;
    if (normalizeWarehouseKey(originWarehouseFormData.originWarehouseName) === normalizeWarehouseKey(name)) {
      const replacementWh = finalWarehouses.find((w) => w.id === newDefault) || finalWarehouses[0];
      if (replacementWh) {
        nextOrigin = {
          originWarehouseName: replacementWh.name,
          originWarehouseCode: replacementWh.code || '',
          originWarehouseAddress: replacementWh.address || '',
          originWarehousePhone: replacementWh.phone || '',
          originWarehouseManager: replacementWh.managerName || '',
        };
        setOriginWarehouseFormData(nextOrigin);
      }
    }

    setWarehouseList(finalWarehouses);
    setWarehouseToDelete(null);

    const newSettings: StoreSettings = {
      ...buildMergedSettings(finalWarehouses, newDefault),
      originWarehouseName: nextOrigin.originWarehouseName.trim() || finalWarehouses[0]?.name || 'انبار مرکزی',
      originWarehouseCode: nextOrigin.originWarehouseCode.trim(),
      originWarehouseAddress: nextOrigin.originWarehouseAddress.trim(),
      originWarehousePhone: nextOrigin.originWarehousePhone.trim(),
      originWarehouseManager: nextOrigin.originWarehouseManager.trim(),
    };
    isFormDirty.current = false;
    setHasPendingChanges(false);
    onSaveSettings(newSettings);
    StorageService.saveSettings(newSettings);

    showNotification(`انبار «${name}» با موفقیت از سامانه حذف گردید.`);
  };

  // Quick Copy from a warehouse into Origin Warehouse Settings
  const handleCopyWarehouseToOrigin = (wh: WarehouseInfo) => {
    isFormDirty.current = true;
    setHasPendingChanges(true);
    setOriginWarehouseFormData({
      originWarehouseName: wh.name,
      originWarehouseCode: wh.code || '',
      originWarehouseAddress: wh.address || '',
      originWarehousePhone: wh.phone || '',
      originWarehouseManager: wh.managerName || '',
    });
    showNotification(`مشخصات انبار «${wh.name}» در فیلدهای انبار مبدأ جایگذاری شد (برای ثبت نهایی ذخیره را بزنید).`);
  };

  // Master Save Function (Saves everything into StoreSettings)
  const handleMasterSave = () => {
    if (!originWarehouseFormData.originWarehouseName.trim()) {
      showNotification('نام انبار مبدأ بارگیری نمی‌تواند خالی باشد.', 'error');
      return;
    }

    setIsSaving(true);
    const newSettings = buildMergedSettings();

    isFormDirty.current = false;
    setHasPendingChanges(false);
    onSaveSettings(newSettings);
    StorageService.saveSettings(newSettings);
    showNotification('کلیه تنظیمات و پیکربندی انبارها با موفقیت در سیستم ذخیره شد.');
    setTimeout(() => {
      setIsSaving(false);
    }, 450);
  };

  const defaultWh = warehouseList.find((w) => w.id === defaultWarehouseId) || warehouseList[0];
  const lowStockCount = products.filter((p) => isProductLowStock(p)).length;
  const totalStockUnits = products.reduce((sum, p) => sum + getProductEffectiveStock(p), 0);
  const latestMovementDate = movements.length > 0 ? movements[0]?.date : '';

  return (
    <div id="warehouse-settings-manager" className="space-y-6">
      {/* Toast Notification */}
      {notification && (
        <div
          id="warehouse-settings-toast"
          className={`fixed top-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-xl text-xs font-bold transition-all animate-bounce ${
            notification.type === 'success'
              ? 'bg-emerald-800 text-white border border-emerald-600'
              : 'bg-rose-800 text-white border border-rose-600'
          }`}
        >
          {notification.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
          )}
          <span>{notification.text}</span>
        </div>
      )}

      {/* Top Banner / Metrics Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-amber-600 text-white flex items-center justify-center shadow-md shadow-amber-600/20 shrink-0">
            <Warehouse className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100">
                تنظیمات و تعریف انبارهای سامانه
              </h3>
              <span className="bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                {toPersianDigits(warehouseList.length)} انبار فعال
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              پیکربندی هویت انبارها، انبار مبدأ بارگیری حواله‌های خروج کالا و قوانین گردش موجودی
            </p>
          </div>
        </div>

        {/* Master Save & Discard Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onNavigateToTab && (
            <button
              type="button"
              id="goto-inventory-tab-btn"
              onClick={() => onNavigateToTab('inventory')}
              className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <Boxes className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>ورود به کاردکس کالا</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-60" />
            </button>
          )}

          {hasPendingChanges && (
            <button
              type="button"
              id="warehouse-discard-btn"
              onClick={handleDiscardChanges}
              className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>بازگردانی</span>
            </button>
          )}

          <button
            type="button"
            id="warehouse-master-save-btn"
            onClick={handleMasterSave}
            disabled={isSaving}
            className={`flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer ${
              hasPendingChanges
                ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-200 dark:shadow-amber-950/50 ring-2 ring-amber-300/60'
                : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-200 dark:shadow-emerald-950/50'
            }`}
          >
            <Save className={`w-4 h-4 ${isSaving ? 'animate-spin' : ''}`} />
            <span>
              {isSaving
                ? 'در حال ذخیره‌سازی...'
                : hasPendingChanges
                ? 'ذخیره تغییرات ذخیره‌نشده'
                : 'ذخیره تنظیمات انبار'}
            </span>
          </button>
        </div>
      </div>

      {/* Pending Unsaved Banner */}
      {hasPendingChanges && (
        <div
          id="warehouse-unsaved-banner"
          className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/80 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-200"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="font-bold">تغییراتی در مشخصات انبار مبدأ یا قوانین انبارداری ایجاد شده و هنوز ذخیره نشده است.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDiscardChanges}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 hover:bg-amber-100 dark:hover:bg-amber-900/60 font-bold text-[11px] cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={handleMasterSave}
              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
            >
              ذخیره اکنون
            </button>
          </div>
        </div>
      )}

      {/* Mini Stats Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-slate-400 text-[11px] block">انبار پیش‌فرض فعال:</span>
            <span className="text-sm font-black text-slate-800 dark:text-slate-100 mt-0.5 block truncate max-w-[170px]">
              {defaultWh?.name || 'تعریف نشده'}
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
              کد: {defaultWh?.code ? toPersianDigits(defaultWh.code) : 'WH-01'}
            </span>
          </div>
          <div className="p-2.5 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 rounded-xl">
            <Warehouse className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-slate-400 text-[11px] block">تنوع اقلام در سیستم:</span>
            <span className="text-sm font-black text-slate-800 dark:text-slate-100 mt-0.5 block">
              {toPersianDigits(products.length)} کالا
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              موجودی فیزیکی: {toPersianDigits(totalStockUnits)} واحد
            </span>
          </div>
          <div className="p-2.5 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 rounded-xl">
            <Boxes className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-slate-400 text-[11px] block">کالاهای نیازمند شارژ:</span>
            <span
              className={`text-sm font-black mt-0.5 block ${
                lowStockCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {lowStockCount > 0 ? `${toPersianDigits(lowStockCount)} کالا کمبود` : 'موجودی ایده‌آل'}
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">بر اساس حداقل نقطه سفارش</span>
          </div>
          <div
            className={`p-2.5 rounded-xl ${
              lowStockCount > 0 ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400' : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-slate-400 text-[11px] block">وضعیت کسر موجودی و کاردکس:</span>
            <span
              className={`text-sm font-black mt-0.5 block ${
                inventoryRules.autoDeductStock ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {inventoryRules.autoDeductStock ? 'کسر خودکار فعال' : 'کسر دستی'}
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              {movements.length > 0
                ? `${toPersianDigits(movements.length)} گردش ثبت‌شده${latestMovementDate ? ` (آخرین: ${toPersianDigits(latestMovementDate)})` : ''}`
                : 'بدون گردش ثبت‌شده'}
            </span>
          </div>
          <div
            className={`p-2.5 rounded-xl ${
              inventoryRules.autoDeductStock
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                : 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
            }`}
          >
            <SlidersHorizontal className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* SECTION 1: WAREHOUSE DEFINITIONS (تعریف و مدیریت انبارها) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h4 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <span>لیست و تعریف انبارهای سازمانی</span>
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              در این بخش می‌توانید انبارهای اصلی، شعب، سوله‌ها و انبارهای پشتیبان را تعریف و مدیریت نمایید.
            </p>
          </div>

          <button
            type="button"
            id="add-warehouse-btn"
            onClick={handleOpenAddModal}
            className="flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>تعریف انبار جدید</span>
          </button>
        </div>

        {/* Warehouses Grid List */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
          {warehouseList.map((wh) => {
            const isDef = wh.id === defaultWarehouseId;
            return (
              <div
                key={wh.id}
                className={`rounded-2xl p-4 border-2 transition-all flex flex-col justify-between ${
                  isDef
                    ? 'border-amber-500 bg-amber-50/20 dark:bg-amber-950/20 shadow-xs'
                    : 'border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40 hover:border-slate-300'
                }`}
              >
                <div>
                  {/* Top Header of Card */}
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs ${
                          isDef ? 'bg-amber-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <Warehouse className="w-4 h-4" />
                      </div>
                      <div>
                        <h5 className="font-bold text-sm text-slate-900 dark:text-slate-100">{wh.name}</h5>
                        {wh.code && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                            کد: {toPersianDigits(wh.code)}
                          </span>
                        )}
                      </div>
                    </div>

                    {isDef ? (
                      <span className="bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Check className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                        <span>انبار پیش‌فرض</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSetDefault(wh.id)}
                        className="text-[10px] font-bold text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/60 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer"
                        title="تنظیم به عنوان انبار پیش‌فرض سیستم"
                      >
                        انتخاب پیش‌فرض
                      </button>
                    )}
                  </div>

                  {/* Warehouse Meta Details */}
                  <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 my-3">
                    {wh.managerName ? (
                      <div className="flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="text-slate-400 text-[11px]">مسئول انبار:</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100">{wh.managerName}</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
                        <User className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                        <span>مسئول انبار: تعیین نشده</span>
                      </div>
                    )}

                    {wh.phone ? (
                      <div className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="text-slate-400 text-[11px]">شماره تماس:</span>
                        <span className="font-mono font-medium text-slate-800 dark:text-slate-100">
                          {toPersianDigits(wh.phone)}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
                        <Phone className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                        <span>تلفن تماس: تعیین نشده</span>
                      </div>
                    )}

                    {wh.address && (
                      <div className="flex items-start gap-1.5 pt-1 text-[11px]">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <span className="text-slate-700 dark:text-slate-200 line-clamp-2 leading-relaxed">
                          {wh.address}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Actions Footer */}
                <div className="pt-3 border-t border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-1 text-xs">
                  <button
                    type="button"
                    onClick={() => handleCopyWarehouseToOrigin(wh)}
                    className="text-[11px] text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-950/60 font-bold px-2 py-1 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                    title="کپی کردن مشخصات این انبار در فیلدهای حواله خروج کالا"
                  >
                    <Sparkles className="w-3 h-3 text-amber-500" />
                    <span>تنظیم به عنوان انبار مبدأ</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(wh)}
                      className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/60 rounded-lg transition-colors cursor-pointer"
                      title="ویرایش مشخصات انبار"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      id={`delete-warehouse-${wh.id}`}
                      disabled={warehouseList.length <= 1}
                      onClick={() => handlePromptDelete(wh)}
                      className={`p-1.5 rounded-lg transition-colors ${
                        warehouseList.length <= 1
                          ? 'text-slate-300 cursor-not-allowed'
                          : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer'
                      }`}
                      title={
                        warehouseList.length <= 1
                          ? 'امکان حذف تنها انبار باقی‌مانده وجود ندارد'
                          : `حذف انبار «${wh.name}»`
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION 2: ORIGIN WAREHOUSE SETTINGS (مشخصات انبار مبدأ جهت حواله خروج و بارگیری) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h4 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Warehouse className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <span>مشخصات انبار مبدأ بارگیری (مندرج در حواله خروج و تحویل کالا)</span>
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              اطلاعاتی که در برگه خروج رسمی، حواله تحویل فیزیکی، رسید انباردار و متن اشتراک‌گذاری رانندگان درج می‌گردد.
            </p>
          </div>

          {/* Quick Sync Selector */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap hidden sm:inline">
              جایگذاری سریع از:
            </span>
            <select
              value=""
              id="origin-warehouse-quick-sync-select"
              onChange={(e) => {
                const targetId = e.target.value;
                const wh = warehouseList.find((w) => w.id === targetId);
                if (wh) {
                  handleCopyWarehouseToOrigin(wh);
                }
              }}
              className="bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-amber-500 cursor-pointer"
            >
              <option value="">-- انتخاب انبار تعریف‌شده --</option>
              {warehouseList.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} {w.id === defaultWarehouseId ? '(پیش‌فرض)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Origin Warehouse Form Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
              نام انبار مبدأ بارگیری <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={originWarehouseFormData.originWarehouseName}
              onChange={(e) => updateOriginField('originWarehouseName', e.target.value)}
              placeholder="مثال: انبار مرکزی سپهر"
              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-bold outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500"
            />
            <p className="text-[10px] text-slate-400 mt-1">عنوان چاپ شده در سربرگ حواله خروج کالا</p>
          </div>

          <div>
            <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">کد یا شناسه انبار مبدأ</label>
            <input
              type="text"
              value={originWarehouseFormData.originWarehouseCode}
              onChange={(e) => updateOriginField('originWarehouseCode', e.target.value)}
              placeholder="مثال: WH-01"
              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500 text-left"
              dir="ltr"
            />
            <p className="text-[10px] text-slate-400 mt-1">شناسه یکتای سوله یا انبار</p>
          </div>

          <div>
            <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">نام متصدی / سرپرست انبار</label>
            <input
              type="text"
              value={originWarehouseFormData.originWarehouseManager}
              onChange={(e) => updateOriginField('originWarehouseManager', e.target.value)}
              placeholder="مثال: مرتضی اکبری"
              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-semibold outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500"
            />
            <p className="text-[10px] text-slate-400 mt-1">در بخش امضا و تایید خروج بار درج می‌شود</p>
          </div>

          <div>
            <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
              شماره تلفن مستقیم / داخلی انبار
            </label>
            <input
              type="text"
              value={originWarehouseFormData.originWarehousePhone}
              onChange={(e) => updateOriginField('originWarehousePhone', e.target.value)}
              placeholder="مثال: ۰۲۱-۵۵۴۴۳۳۲۲"
              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500 text-left"
              dir="ltr"
            />
            <p className="text-[10px] text-slate-400 mt-1">جهت تماس راننده و هماهنگی بارگیری</p>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
              نشانی دقیق محل بارگیری کالا و راهنمای راننده
            </label>
            <input
              type="text"
              value={originWarehouseFormData.originWarehouseAddress}
              onChange={(e) => updateOriginField('originWarehouseAddress', e.target.value)}
              placeholder="تهران، جاده مخصوص، کیلومتر ۱۲، خیابان بهار، سوله شماره ۴"
              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-medium outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500"
            />
            <p className="text-[10px] text-slate-400 mt-1">آدرس فیزیکی چاپ شده در پایین مشخصات حواله</p>
          </div>
        </div>

        {/* Live Preview Box of Origin Warehouse on Exit Slip */}
        <div className="bg-slate-50 dark:bg-slate-800/70 rounded-xl p-4 border border-slate-200 dark:border-slate-700/80 mt-2 text-xs">
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-bold mb-2">
            <Info className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>پیش‌نمایش کادر مشخصات انبار مبدأ در برگه چاپی حواله خروج کالا:</span>
          </div>

          <div className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="font-black text-slate-900 dark:text-slate-100">
                  {originWarehouseFormData.originWarehouseName.trim() || 'نام انبار مبدأ وارد نشده'}
                </span>
                {originWarehouseFormData.originWarehouseCode.trim() && (
                  <span className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-mono px-1.5 py-0.5 rounded">
                    کد: {toPersianDigits(originWarehouseFormData.originWarehouseCode.trim())}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                مسئول انبار:{' '}
                <strong>{originWarehouseFormData.originWarehouseManager.trim() || 'متصدی انبار / کاربر ثبت‌کننده'}</strong>
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  نشانی:{' '}
                  {originWarehouseFormData.originWarehouseAddress.trim() ||
                    settings.address ||
                    'ثبت نشده'}
                </span>
              </div>
              <div className="flex items-center gap-1 font-mono shrink-0">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  تلفن:{' '}
                  {originWarehouseFormData.originWarehousePhone.trim()
                    ? toPersianDigits(originWarehouseFormData.originWarehousePhone.trim())
                    : settings.phone
                    ? toPersianDigits(settings.phone)
                    : '---'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION: FLEET AND CARRIER VEHICLES (مدیریت ناوگان و خودروهای حمل بار) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h4 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Truck className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <span>مدیریت ناوگان و خودروهای حمل بار (حواله‌های خروج و امانی)</span>
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              خودروهای ثبت‌شده در حواله‌های خروج فاکتور و امانی در این بخش ذخیره شده و با یک کلیک در فرم‌ها پر می‌شوند. شما می‌توانید هر خودرو را ویرایش یا به کلی حذف نمایید.
            </p>
          </div>

          <button
            type="button"
            id="manage-fleet-global-btn"
            onClick={() => setIsFleetModalOpen(true)}
            className="flex items-center justify-center gap-1.5 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 active:scale-95 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer shrink-0"
          >
            <Truck className="w-4 h-4 text-amber-400" />
            <span>مدیریت و حذف خودروها ({toPersianDigits(savedVehicles.length)})</span>
          </button>
        </div>

        {savedVehicles.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-400 bg-slate-50/50 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700/80 p-6 space-y-2">
            <Car className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="font-bold text-slate-700 dark:text-slate-200">هیچ خودرویی تاکنون در ناوگان ثبت نشده است.</p>
            <p className="text-slate-400">با زدن دکمه «مدیریت و حذف خودروها» می‌توانید ناوگان باربری خود را تعریف کنید.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {savedVehicles.slice(0, 6).map((veh) => (
              <div
                key={veh.id}
                className="bg-slate-50/60 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-amber-400 dark:hover:border-amber-600 transition-all flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-slate-800 dark:text-slate-100 text-xs truncate">
                      {veh.vehicleType}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const confirmed = await confirmAction(
                          `آیا از حذف خودروی «${veh.vehicleType || veh.vehicleInfo}» اطمینان دارید؟`,
                          {
                            title: 'حذف خودرو از ناوگان',
                            confirmLabel: 'بله، حذف شود',
                            variant: 'danger',
                          }
                        );
                        if (confirmed) {
                          StorageService.deleteSavedVehicle(veh.id, veh.vehicleInfo);
                          setSavedVehicles(StorageService.getExitSlipVehicles());
                          showNotification('خودروی مورد نظر با موفقیت از ناوگان حذف گردید.');
                        }
                      }}
                      className="text-slate-300 hover:text-rose-600 p-1 rounded-md transition-colors cursor-pointer"
                      title="حذف این خودرو از ناوگان"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="mt-1.5">
                    <MiniIranPlate plateInfo={veh.vehicleInfo} />
                  </div>

                  {(veh.driverName || veh.driverPhone) && (
                    <div className="mt-2 text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                      {veh.driverName && (
                        <div className="flex items-center gap-1">
                          <User className="w-3 h-3 text-slate-400" />
                          <span>راننده: {veh.driverName}</span>
                        </div>
                      )}
                      {veh.driverPhone && (
                        <div className="flex items-center gap-1 font-mono text-[10px]">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span dir="ltr">{toPersianDigits(veh.driverPhone)}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between text-[10px] text-slate-400">
                  <span>{veh.sourceLabel || 'ناوگان ثبت‌شده'}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const confirmed = await confirmAction(
                        `آیا از حذف خودروی «${veh.vehicleType || veh.vehicleInfo}» اطمینان دارید؟`,
                        {
                          title: 'حذف خودرو از ناوگان',
                          confirmLabel: 'بله، حذف شود',
                          variant: 'danger',
                        }
                      );
                      if (confirmed) {
                        StorageService.deleteSavedVehicle(veh.id, veh.vehicleInfo);
                        setSavedVehicles(StorageService.getExitSlipVehicles());
                        showNotification('خودروی مورد نظر با موفقیت از ناوگان حذف گردید.');
                      }
                    }}
                    className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 font-bold cursor-pointer"
                  >
                    حذف ماشین
                  </button>
                </div>
              </div>
            ))}
          </div>
          {savedVehicles.length > 6 && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => setIsFleetModalOpen(true)}
                className="text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800/70 px-4 py-1.5 rounded-xl transition-colors cursor-pointer"
              >
                مشاهده و مدیریت همه خودروها ({toPersianDigits(savedVehicles.length)} مورد) ←
              </button>
            </div>
          )}
          </>
        )}
      </div>

      {/* SECTION 3: INVENTORY OPERATIONAL RULES (قوانین و رفتار انبارداری در فاکتورساز) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-5">
        <div>
          <h4 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>قوانین و رفتارهای عملیاتی انبارداری در سیستم</span>
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            تعیین سازوکار کسر موجودی، اجازه فروش منفی و هشدارهای کمبود انبار در زمان صدور فاکتور
          </p>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 space-y-4 pt-1">
          {/* Rule 1: Enable Inventory Module */}
          <div className="pt-3 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                فعال‌سازی ماژول مدیریت انبارداری و کاردکس کالا
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                در صورت خاموش بودن، تب انبارداری در منوی اصلی مخفی شده و محاسبه موجودی متوقف می‌شود.
              </p>
            </div>
            <button
              type="button"
              onClick={() => toggleRule('enableInventory')}
              className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                inventoryRules.enableInventory ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <div
                className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                  inventoryRules.enableInventory ? '-translate-x-5.5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Rule 2: Auto Deduct Stock */}
          <div className="pt-4 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                کسر خودکار موجودی از انبار همزمان با ثبت فاکتور فروش
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                با صدور و ذخیره فاکتور، به تعداد اقلام از موجودی کالا در انبار کسر و گردش در کاردکس ثبت می‌گردد.
              </p>
            </div>
            <button
              type="button"
              onClick={() => toggleRule('autoDeductStock')}
              className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                inventoryRules.autoDeductStock ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <div
                className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                  inventoryRules.autoDeductStock ? '-translate-x-5.5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Rule 3: Allow Negative Stock */}
          <div className="pt-4 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                مجوز فروش کالا در صورت عدم موجودی کافی (موجودی منفی)
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                در صورت فعال بودن، حتی اگر موجودی کالا در انبار صفر یا منفی باشد، صدور فاکتور متوقف نخواهد شد.
              </p>
            </div>
            <button
              type="button"
              onClick={() => toggleRule('allowNegativeStock')}
              className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                inventoryRules.allowNegativeStock ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <div
                className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                  inventoryRules.allowNegativeStock ? '-translate-x-5.5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Rule 4: Show Low Stock Alerts */}
          <div className="pt-4 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                نمایش نشانگر هشدار کمبود موجودی در نوار بالای سامانه
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                به محض رسیدن موجودی هر کالا به حد هشدار، علامت هشدار کمبود کالا در هدر سیستم نمایان خواهد شد.
              </p>
            </div>
            <button
              type="button"
              onClick={() => toggleRule('showLowStockAlerts')}
              className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                inventoryRules.showLowStockAlerts ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <div
                className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                  inventoryRules.showLowStockAlerts ? '-translate-x-5.5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Save Action Bar */}
      <div className="bg-slate-900 dark:bg-slate-800 text-white rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            <Warehouse className="w-5 h-5" />
          </div>
          <div>
            <span className="font-bold text-sm block">تثبیت و ذخیره‌سازی پیکربندی انبارها</span>
            <span className="text-slate-400 text-xs">
              تغییرات شما در پایگاه‌داده محلی و کلیه حواله‌ها، فاکتورها و کاردکس‌ها اعمال می‌شود.
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleMasterSave}
          disabled={isSaving}
          className="flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-600 active:scale-95 disabled:opacity-50 text-slate-950 dark:text-slate-50 px-6 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer shadow-md"
        >
          <Check className={`w-4 h-4 ${isSaving ? 'animate-spin' : ''}`} />
          <span>{isSaving ? 'در حال ذخیره‌سازی...' : 'ذخیره نهایی تنظیمات انبار'}</span>
        </button>
      </div>

      {/* MODAL: ADD / EDIT WAREHOUSE */}
      {isModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsModalOpen(false);
          }}
          className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs font-['Vazirmatn']"
        >
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-700/80 animate-scaleUp">
            <div className="bg-slate-900 dark:bg-slate-800 text-white px-5 py-3.5 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Warehouse className="w-5 h-5 text-amber-400" />
                <h4 className="font-bold text-sm text-white">
                  {editingWarehouseId ? 'ویرایش مشخصات انبار' : 'تعریف انبار جدید'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="p-4 sm:p-5 space-y-3.5 text-xs">
              {modalError && (
                <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300 px-3 py-2 rounded-xl font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                  نام انبار <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={modalFormData.name}
                  onChange={(e) => setModalFormData({ ...modalFormData, name: e.target.value })}
                  placeholder="مثال: انبار مرکزی، سوله شماره ۳، انبار فروشگاه"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">کد یا شناسه انبار</label>
                  <input
                    type="text"
                    value={modalFormData.code}
                    onChange={(e) => setModalFormData({ ...modalFormData, code: e.target.value })}
                    placeholder="WH-01"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-amber-500"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">شماره تماس انبار</label>
                  <input
                    type="text"
                    value={modalFormData.phone}
                    onChange={(e) => setModalFormData({ ...modalFormData, phone: e.target.value })}
                    placeholder="۰۲۱-۵۵۴۴۳۳۲۲"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-amber-500"
                    dir="ltr"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">نام مسئول / انباردار</label>
                <input
                  type="text"
                  value={modalFormData.managerName}
                  onChange={(e) =>
                    setModalFormData({ ...modalFormData, managerName: e.target.value })
                  }
                  placeholder="مثال: مرتضی اکبری"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">نشانی دقیق فیزیکی</label>
                <textarea
                  rows={2}
                  value={modalFormData.address}
                  onChange={(e) => setModalFormData({ ...modalFormData, address: e.target.value })}
                  placeholder="نشانی، سوله، کوچه و پلاک انبار..."
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-amber-500 resize-none"
                />
              </div>

              <div className="pt-2">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={modalFormData.isDefault}
                    onChange={(e) =>
                      setModalFormData({ ...modalFormData, isDefault: e.target.checked })
                    }
                    className="w-4 h-4 text-amber-600 dark:text-amber-400 rounded"
                  />
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    تعیین به عنوان انبار پیش‌فرض سامانه
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-xl shadow-md cursor-pointer transition-all"
                >
                  {editingWarehouseId ? 'ذخیره تغییرات انبار' : 'افزودن انبار'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DELETE WAREHOUSE CONFIRMATION */}
      {warehouseToDelete && (
        <div
          id="delete-warehouse-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWarehouseToDelete(null);
          }}
          className="fixed inset-0 z-70 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs font-['Vazirmatn']"
        >
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-700/80">
            <div className="bg-rose-600 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4 text-white" />
                </div>
                <div>
                  <h4 className="font-black text-sm text-white">حذف انبار سازمانی</h4>
                  <span className="text-[11px] text-rose-100 block">تایید حذف انبار از سامانه</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWarehouseToDelete(null)}
                className="text-white/80 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-xl p-3.5 text-rose-900 dark:text-rose-200 leading-relaxed">
                <p className="font-bold text-sm text-rose-950 dark:text-rose-200 mb-1">
                  آیا از حذف انبار «{warehouseToDelete.name}» اطمینان دارید؟
                </p>
                {warehouseToDelete.code && (
                  <p className="text-slate-600 dark:text-slate-300 font-mono text-[11px] mt-1">
                    کد انبار: {toPersianDigits(warehouseToDelete.code)}
                  </p>
                )}
                {warehouseToDelete.managerName && (
                  <p className="text-slate-600 dark:text-slate-300 text-[11px] mt-0.5">
                    مسئول: {warehouseToDelete.managerName}
                  </p>
                )}
              </div>

              {warehouseToDelete.id === defaultWarehouseId && (
                <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 rounded-xl p-3 text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed">
                    <strong>هشدار:</strong> این انبار، انبار پیش‌فرض سامانه است. پس از حذف، انبار فعال دیگری به عنوان انبار پیش‌فرض جدید جایگزین خواهد شد.
                  </p>
                </div>
              )}

              <p className="text-slate-500 dark:text-slate-400 text-[11px]">
                توجه: اطلاعات فاکتورها و کاردکس‌های قبلی حفظ خواهد شد، اما این انبار از لیست انبارهای انتخابی حذف خواهد شد.
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  id="cancel-delete-warehouse-btn"
                  onClick={() => setWarehouseToDelete(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer transition-colors"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  id="confirm-delete-warehouse-btn"
                  onClick={handleConfirmDelete}
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold bg-rose-600 hover:bg-rose-700 active:scale-95 text-white rounded-xl shadow-md shadow-rose-200 dark:shadow-rose-950/50 cursor-pointer transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>بله، حذف قطعی انبار</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* مودال جامع مدیریت ناوگان و حذف خودروهای ثبت‌شده */}
      <VehicleFleetModal
        isOpen={isFleetModalOpen}
        onClose={() => setIsFleetModalOpen(false)}
      />
    </div>
  );
};
