import React, { useEffect, useRef, useState } from 'react';
import { StoreSettings } from '../types';
import { StorageService } from '../utils/storage';
import { optimizeLogoDataUrl } from '../utils/imageOptimize';
import {
  Settings as SettingsIcon,
  X,
  Save,
  CheckCircle2,
  SlidersHorizontal,
  Warehouse,
  ReceiptText,
  Printer,
  Bot,
  Globe,
  Building2,
  Database,
  Clock,
  AlertTriangle,
  Upload,
  Trash2,
  ArrowLeft,
  Sparkles,
  Palette,
} from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';

interface SettingsModalProps {
  settings: StoreSettings;
  isOpen: boolean;
  onClose: () => void;
  onSaveSettings: (newSettings: StoreSettings) => void;
  onReloadData: () => void;
  onNavigateToAdminSection?: (
    section:
      | 'modules'
      | 'warehouses'
      | 'invoice'
      | 'templates'
      | 'telegram'
      | 'weblink'
      | 'store'
      | 'data'
  ) => void;
}

const ADMIN_SHORTCUTS: Array<{
  id:
    | 'modules'
    | 'warehouses'
    | 'invoice'
    | 'templates'
    | 'telegram'
    | 'weblink'
    | 'store'
    | 'data';
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeColor: string;
}> = [
  {
    id: 'modules',
    title: 'کنترل ماژول‌های سیستم',
    subtitle: 'فعال/غیرفعال‌سازی بخش‌ها و پیش‌نمایش سایدبار',
    icon: SlidersHorizontal,
    badgeColor: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60',
  },
  {
    id: 'warehouses',
    title: 'تنظیمات و تعریف انبارها',
    subtitle: 'انبار مبدأ حواله خروج و کنترل موجودی',
    icon: Warehouse,
    badgeColor: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60',
  },
  {
    id: 'invoice',
    title: 'قوانین فاکتورساز و پرداخت',
    subtitle: 'مالیات، تخفیف، روش‌های تسویه و پیش‌شماره',
    icon: ReceiptText,
    badgeColor: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60',
  },
  {
    id: 'templates',
    title: 'چاپ، قالب‌ها و کیفیت PDF',
    subtitle: 'چیدمان فاکتور، فیش‌پرینتر و خروجی PDF',
    icon: Printer,
    badgeColor: 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/60',
  },
  {
    id: 'telegram',
    title: 'ربات تلگرام و هوش مصنوعی',
    subtitle: 'اعلان‌های خودکار و ثبت فاکتور صوتی/متنی',
    icon: Bot,
    badgeColor: 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800/60',
  },
  {
    id: 'weblink',
    title: 'نسخه آنلاین و لینک مشتری',
    subtitle: 'مدیریت لینک‌های اشتراک فاکتور و پورتال مشتری',
    icon: Globe,
    badgeColor: 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/60',
  },
  {
    id: 'store',
    title: 'مشخصات رسمی فروشنده و دارایی',
    subtitle: 'اطلاعات تماس، شماره حساب، آدرس و مهر و امضا',
    icon: Building2,
    badgeColor: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700',
  },
  {
    id: 'data',
    title: 'پایگاه داده، بکاپ و بازیابی',
    subtitle: 'پشتیبان‌گیری JSON، بازیابی اطلاعات و پاکسازی',
    icon: Database,
    badgeColor: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60',
  },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  isOpen,
  onClose,
  onSaveSettings,
  onReloadData: _onReloadData,
  onNavigateToAdminSection,
}) => {
  const [formData, setFormData] = useState<StoreSettings>({ ...settings });
  const [savedNotice, setSavedNotice] = useState(false);
  const [logoError, setLogoError] = useState('');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (isOpen && settings) {
      setFormData({ ...settings });
      setSavedNotice(false);
      setLogoError('');
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
      ...(name === 'invoiceFooterText' && prev.printLayout
        ? {
            printLayout: {
              ...prev.printLayout,
              customFooterNotes: value,
            },
          }
        : {}),
    }));
  };

  const handleToggleDefaultTrue = (
    key: 'showStoreEditionBadge' | 'showHeaderClock' | 'showLowStockAlerts'
  ) => {
    setFormData((prev) => ({
      ...prev,
      [key]: prev[key] === false,
    }));
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setLogoError('فایل انتخاب‌شده تصویر نیست.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setLogoError('حجم لوگو نباید بیشتر از ۲ مگابایت باشد.');
      return;
    }
    setLogoError('');
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const optimized = await optimizeLogoDataUrl(reader.result);
        setFormData((prev) => ({
          ...prev,
          logo: optimized,
          printLayout: prev.printLayout
            ? { ...prev.printLayout, customLogoUrl: optimized }
            : prev.printLayout,
        }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(formData);
    StorageService.saveSettings(formData);
    setSavedNotice(true);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      setSavedNotice(false);
      onClose();
    }, 650);
  };

  return (
    <div
      id="quick-settings-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/70 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto"
    >
      <div
        id="quick-settings-modal"
        className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="bg-slate-900 dark:bg-slate-950 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <SettingsIcon className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black truncate">
                تنظیمات سریع کاربری و ظاهری
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                شخصی‌سازی سریع تم ظاهری، عنوان برنامه، سربرگ و دسترسی مستقیم به مرجع تنظیمات سیستم
              </p>
            </div>
          </div>
          <button
            type="button"
            id="quick-settings-close-btn"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSave} className="overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* Theme Mode Selector */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-black text-xs sm:text-sm">
                <Palette className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>تم ظاهری برنامه (حالت روز / شب)</span>
              </div>
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                ذخیره فوری در مرورگر شما
              </span>
            </div>
            <ThemeToggle variant="segmented" />
          </div>

          {/* Quick Branding & Header Display Section */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-black text-xs sm:text-sm">
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>ظاهر نرم‌افزار، سربرگ و برندینگ</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl p-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  نام برنامه در سربرگ و سایدبار
                </label>
                <input
                  type="text"
                  name="appName"
                  id="quick-settings-appname-input"
                  value={formData.appName || ''}
                  onChange={handleInputChange}
                  placeholder="مافی"
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  نام فروشگاه / کسب‌وکار در فاکتور
                </label>
                <input
                  type="text"
                  name="storeName"
                  id="quick-settings-storename-input"
                  value={formData.storeName || ''}
                  onChange={handleInputChange}
                  placeholder="فروشگاه مافی"
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  شعار یا زیرعنوان (Tagline)
                </label>
                <input
                  type="text"
                  name="tagline"
                  id="quick-settings-tagline-input"
                  value={formData.tagline || ''}
                  onChange={handleInputChange}
                  placeholder="فاکتور فروش و مدیریت انبار"
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  متن پایین فاکتور (Footer)
                </label>
                <input
                  type="text"
                  name="invoiceFooterText"
                  id="quick-settings-footer-input"
                  value={formData.invoiceFooterText || ''}
                  onChange={handleInputChange}
                  placeholder="از خرید شما سپاسگزاریم"
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Logo Upload */}
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-700/80">
                <div className="flex items-center gap-3">
                  {(formData.printLayout?.customLogoUrl || formData.logo) ? (
                    <img
                      src={formData.printLayout?.customLogoUrl || formData.logo}
                      alt="لوگو"
                      className="w-11 h-11 rounded-xl object-contain bg-white border border-slate-200 dark:border-slate-700 p-1"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-[10px] text-slate-400 font-bold">
                      بدون لوگو
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">لوگوی فروشگاه</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">نمایش در سربرگ فاکتورهای چاپی و PDF (حداکثر ۲ مگابایت)</p>
                    {logoError && (
                      <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400 mt-0.5">{logoError}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>انتخاب تصویر</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  {(formData.printLayout?.customLogoUrl || formData.logo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setLogoError('');
                        setFormData((prev) => ({
                          ...prev,
                          logo: '',
                          printLayout: prev.printLayout
                            ? { ...prev.printLayout, customLogoUrl: '' }
                            : prev.printLayout,
                        }));
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Header Visibility Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                id="quick-toggle-edition-badge"
                onClick={() => handleToggleDefaultTrue('showStoreEditionBadge')}
                className={`p-3 rounded-2xl border text-right transition-all cursor-pointer flex items-center justify-between gap-2 ${
                  formData.showStoreEditionBadge !== false
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-950 dark:text-emerald-100'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">نشان نسخه فروشگاهی</p>
                  <p className="text-[10px] opacity-75">
                    {formData.showStoreEditionBadge !== false ? 'نمایش در سربرگ' : 'مخفی'}
                  </p>
                </div>
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    formData.showStoreEditionBadge !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
              </button>

              <button
                type="button"
                id="quick-toggle-header-clock"
                onClick={() => handleToggleDefaultTrue('showHeaderClock')}
                className={`p-3 rounded-2xl border text-right transition-all cursor-pointer flex items-center justify-between gap-2 ${
                  formData.showHeaderClock !== false
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-950 dark:text-emerald-100'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Clock className="w-4 h-4 shrink-0 opacity-75" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">ساعت و تاریخ سربرگ</p>
                    <p className="text-[10px] opacity-75">
                      {formData.showHeaderClock !== false ? 'نمایش زنده' : 'مخفی'}
                    </p>
                  </div>
                </div>
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    formData.showHeaderClock !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
              </button>

              <button
                type="button"
                id="quick-toggle-lowstock-alert"
                onClick={() => handleToggleDefaultTrue('showLowStockAlerts')}
                className={`p-3 rounded-2xl border text-right transition-all cursor-pointer flex items-center justify-between gap-2 ${
                  formData.showLowStockAlerts !== false
                    ? 'bg-amber-50/80 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70 text-amber-950 dark:text-amber-100'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">هشدار کمبود موجودی</p>
                    <p className="text-[10px] opacity-75">
                      {formData.showLowStockAlerts !== false ? 'فعال در سربرگ' : 'مخفی'}
                    </p>
                  </div>
                </div>
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    formData.showLowStockAlerts !== false ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Direct Links to Single Source of Truth in AdminPanel */}
          {onNavigateToAdminSection && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100">
                  تنظیمات تخصصی سیستم (مرجع واحد در پنل مدیریت)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  برای جلوگیری از تداخل تنظیمات، پیکربندی ماژول‌ها، انبارها، فاکتورساز، چاپ و پشتیبان‌گیری به‌صورت متمرکز در پنل مدیریت انجام می‌شود:
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ADMIN_SHORTCUTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      id={`quick-settings-goto-${item.id}`}
                      onClick={() => onNavigateToAdminSection(item.id)}
                      className="group flex items-center justify-between gap-3 p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/50 hover:border-emerald-300 dark:hover:border-emerald-600/70 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 transition-all text-right cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${item.badgeColor}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-black text-slate-800 dark:text-slate-100 group-hover:text-emerald-800 dark:group-hover:text-emerald-300 truncate">
                            {item.title}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{item.subtitle}</p>
                        </div>
                      </div>
                      <ArrowLeft className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 group-hover:-translate-x-0.5 transition-transform shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              {savedNotice && (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تنظیمات ظاهری ذخیره شد</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                بستن
              </button>
              <button
                type="submit"
                id="quick-settings-save-btn"
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>ذخیره تنظیمات ظاهری</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
