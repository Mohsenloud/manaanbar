import React, { useEffect, useState, useRef } from 'react';
import { StoreSettings, AppUser } from '../types';
import { StorageService } from '../utils/storage';
import { toPersianDigits, getCurrentJalaliDate } from '../utils/jalali';
import { APP_BRAND_NAME, APP_VERSION_FA } from '../utils/appInfo';
import { isTabPermitted, getRoleBadgeConfig } from '../utils/permissions';
import { clearAppCacheAndReload, checkForAppUpdate, getLastCacheUpdatedTime } from '../utils/appUpdater';
import {
  LayoutDashboard,
  ReceiptText,
  Boxes,
  Users,
  BarChart3,
  PlusCircle,
  FileSpreadsheet,
  ShieldCheck,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  X,
  User,
  LogOut,
  ArrowRightLeft,
  Settings,
  ShoppingCart,
  RefreshCw,
  Truck,
  History,
  ArrowDownRight,
  Wallet,
  MessageSquare,
  CheckCircle2,
  AlertCircle,
  Sun,
  Moon,
} from 'lucide-react';
import { useTheme } from '../utils/theme';

export type InventorySubTabKey =
  | 'items'
  | 'inbound-receipts'
  | 'exit-slips'
  | 'direct-transfers'
  | 'movements';

export interface SidebarProps {
  settings?: StoreSettings;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  inventorySubTab?: InventorySubTabKey;
  onSelectInventorySubTab?: (subTab: InventorySubTabKey) => void;
  lowStockCount?: number;
  pendingInboundCount?: number;
  pendingExitSlipCount?: number;
  unreadMessagesCount?: number;
  currentUser?: AppUser | null;
  users?: AppUser[];
  onSwitchUser?: (user: AppUser) => void;
  onRequestLogin?: (targetUser?: AppUser | null) => void;
  onLogout?: () => void;
  onOpenNewInvoice: () => void;
  onOpenSettings: () => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  isCollapsedDesktop: boolean;
  onToggleCollapseDesktop: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  settings,
  activeTab,
  setActiveTab,
  inventorySubTab = 'items',
  onSelectInventorySubTab,
  lowStockCount = 0,
  pendingInboundCount = 0,
  pendingExitSlipCount = 0,
  unreadMessagesCount = 0,
  currentUser,
  onRequestLogin,
  onLogout,
  onOpenNewInvoice,
  onOpenSettings,
  isOpenMobile,
  onCloseMobile,
  isCollapsedDesktop,
  onToggleCollapseDesktop,
}) => {
  const safeSettings = settings || StorageService.getSettings();
  const currentDate = getCurrentJalaliDate();
  const { isDark, toggleTheme } = useTheme();

  const [isInventoryExpanded, setIsInventoryExpanded] = useState<boolean>(
    () => activeTab === 'inventory'
  );
  const [isInventoryFlyoutOpen, setIsInventoryFlyoutOpen] = useState(false);
  const [isUpdatingApp, setIsUpdatingApp] = useState(false);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [hasAvailableUpdate, setHasAvailableUpdate] = useState(false);
  const [desktopUpdateNotice, setDesktopUpdateNotice] = useState<{
    type: 'info' | 'success' | 'error';
    message: string;
    canForceReload?: boolean;
  } | null>(null);
  const lastAutoCheckRef = useRef<number>(0);
  const flyoutRef = useRef<HTMLDivElement>(null);

  // Throttled passive check for new app deployments (initial + window focus >= 10 mins)
  useEffect(() => {
    let cancelled = false;
    const runPassiveCheck = async () => {
      const now = Date.now();
      if (now - lastAutoCheckRef.current < 10 * 60 * 1000) return;
      lastAutoCheckRef.current = now;
      const res = await checkForAppUpdate().catch(() => null);
      if (!cancelled && res?.hasUpdate) {
        setHasAvailableUpdate(true);
      }
    };

    const initTimer = window.setTimeout(() => {
      void runPassiveCheck();
    }, 4000);

    const onFocus = () => {
      void runPassiveCheck();
    };
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Auto-hide informational desktop update notice after 8 seconds
  useEffect(() => {
    if (!desktopUpdateNotice || isUpdatingApp) return;
    const timer = window.setTimeout(() => {
      setDesktopUpdateNotice(null);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [desktopUpdateNotice, isUpdatingApp]);

  useEffect(() => {
    if (activeTab === 'inventory') {
      setIsInventoryExpanded(true);
    }
  }, [activeTab]);

  useEffect(() => {
    if (!isCollapsedDesktop) {
      setIsInventoryFlyoutOpen(false);
    }
  }, [isCollapsedDesktop]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (flyoutRef.current && !flyoutRef.current.contains(e.target as Node)) {
        setIsInventoryFlyoutOpen(false);
      }
    };
    if (isInventoryFlyoutOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isInventoryFlyoutOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpenMobile) {
        onCloseMobile();
      }
    };
    if (isOpenMobile) {
      document.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [isOpenMobile, onCloseMobile]);

  const totalPendingSlips = pendingInboundCount + pendingExitSlipCount;

  const isWarehouse = currentUser?.role === 'warehouse';

  const allInventorySubItems: Array<{
    id: InventorySubTabKey;
    label: string;
    title: string;
    icon: React.ComponentType<{ className?: string }>;
    pendingCount?: number;
  }> = [
    {
      id: 'items',
      label: 'کالاها و موجودی',
      title:
        lowStockCount > 0
          ? `کالاها و موجودی (${toPersianDigits(lowStockCount)} قلم رو به اتمام یا ناموجود)`
          : 'کالاها و موجودی',
      icon: Boxes,
    },
    {
      id: 'inbound-receipts',
      label: 'حواله‌های ورود کالا',
      title:
        pendingInboundCount > 0
          ? `حواله‌های ورود کالا (${toPersianDigits(pendingInboundCount)} حواله تاییدنشده)`
          : 'حواله‌های ورود کالا',
      icon: ArrowDownRight,
      pendingCount: pendingInboundCount,
    },
    {
      id: 'exit-slips',
      label: 'برگه‌های خروج انبار',
      title:
        pendingExitSlipCount > 0
          ? `برگه‌های خروج انبار (${toPersianDigits(pendingExitSlipCount)} حواله تاییدنشده)`
          : 'برگه‌های خروج انبار',
      icon: Truck,
      pendingCount: pendingExitSlipCount,
    },
    ...(safeSettings?.enableDirectTransfers !== false
      ? [
          {
            id: 'direct-transfers' as InventorySubTabKey,
            label: 'امانی و تعمیرات',
            title: 'امانی و تعمیرات (بدون فاکتور)',
            icon: ArrowRightLeft,
          },
        ]
      : []),
    {
      id: 'movements',
      label: 'گردش و کاردکس انبار',
      title: 'گردش و کاردکس انبار',
      icon: History,
    },
  ];

  const inventorySubItems = isWarehouse
    ? allInventorySubItems.filter((sub) => sub.id !== 'items' && sub.id !== 'movements')
    : allInventorySubItems;

  const inventoryTooltipParts: string[] = [];
  if (pendingInboundCount > 0) {
    inventoryTooltipParts.push(`حواله ورود تاییدنشده: ${toPersianDigits(pendingInboundCount)}`);
  }
  if (pendingExitSlipCount > 0) {
    inventoryTooltipParts.push(`حواله خروج تاییدنشده: ${toPersianDigits(pendingExitSlipCount)}`);
  }
  if (!isWarehouse && lowStockCount > 0) {
    inventoryTooltipParts.push(`کمبود موجودی: ${toPersianDigits(lowStockCount)} کالا`);
  }
  const inventoryBaseLabel = isWarehouse ? 'حواله‌های ورود، خروج و امانی' : 'مدیریت انبار و کالا';
  const inventoryTooltip =
    inventoryTooltipParts.length > 0
      ? `${inventoryBaseLabel} (${inventoryTooltipParts.join(' • ')})`
      : inventoryBaseLabel;

  const navSections = [
    {
      title: 'عملیات روزانه',
      items: [
        {
          id: 'dashboard',
          label: 'پیشخوان',
          title: 'پیشخوان و داشبورد',
          icon: LayoutDashboard,
          enabled: isTabPermitted('dashboard', currentUser, safeSettings),
          onClick: () => {
            setActiveTab('dashboard');
            onCloseMobile();
          },
        },
        {
          id: 'invoices',
          label: 'فاکتورهای فروش',
          title: 'لیست و مدیریت فاکتورها',
          icon: ReceiptText,
          enabled: isTabPermitted('invoices', currentUser, safeSettings),
          onClick: () => {
            setActiveTab('invoices');
            onCloseMobile();
          },
        },
        {
          id: 'purchases',
          label: 'فاکتورهای خرید',
          title: 'فاکتورهای خرید کالا',
          icon: ShoppingCart,
          enabled: isTabPermitted('purchases', currentUser, safeSettings),
          onClick: () => {
            setActiveTab('purchases');
            onCloseMobile();
          },
        },
        {
          id: 'inventory',
          label: isWarehouse ? 'حواله‌ها و امانی' : 'انبار و کالا',
          title: inventoryTooltip,
          icon: Boxes,
          enabled: isTabPermitted('inventory', currentUser, safeSettings),
          onClick: () => {
            setActiveTab('inventory');
            onCloseMobile();
          },
        },
      ],
    },
    {
      title: 'مالی و مشتریان',
      items: [
        {
          id: 'customers',
          label: 'مشتریان و صورتحساب',
          title: 'مشتریان و صورتحساب',
          icon: Users,
          enabled: isTabPermitted('customers', currentUser, safeSettings),
          onClick: () => {
            setActiveTab('customers');
            onCloseMobile();
          },
        },
        {
          id: 'payments',
          label: 'دریافت و پرداخت',
          title: 'دریافت و پرداخت‌ها',
          icon: Wallet,
          enabled: isTabPermitted('payments', currentUser, safeSettings),
          onClick: () => {
            setActiveTab('payments');
            onCloseMobile();
          },
        },
        {
          id: 'reports',
          label: 'گزارشات و سود',
          title: 'گزارشات و سود و زیان',
          icon: BarChart3,
          enabled: isTabPermitted('reports', currentUser, safeSettings),
          onClick: () => {
            setActiveTab('reports');
            onCloseMobile();
          },
        },
      ],
    },
    {
      title: 'سیستم و ارتباطات',
      items: [
        {
          id: 'messages',
          label: 'پیام‌ها و اعلانات',
          title:
            unreadMessagesCount > 0
              ? `پیام‌ها و اعلانات (${toPersianDigits(unreadMessagesCount)} پیام خوانده‌نشده)`
              : 'پیام‌ها و اعلانات کاربران',
          icon: MessageSquare,
          badgeCount: unreadMessagesCount,
          enabled: isTabPermitted('messages', currentUser, safeSettings),
          onClick: () => {
            setActiveTab('messages');
            onCloseMobile();
          },
        },
        {
          id: 'admin',
          label: 'مدیریت و کاربران',
          title: 'پنل مدیریت و کاربران',
          icon: ShieldCheck,
          enabled: isTabPermitted('admin', currentUser, safeSettings),
          onClick: () => {
            setActiveTab('admin');
            onCloseMobile();
          },
        },
      ],
    },
  ];

  const roleBadge = currentUser?.role ? getRoleBadgeConfig(currentUser.role) : null;
  const canOpenSettings = Boolean(
    currentUser && (currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin)
  );
  const userDisplayName = currentUser?.fullName || currentUser?.name || '';
  const userInitial = userDisplayName ? userDisplayName.trim().charAt(0) : '';
  const brandTitle = safeSettings?.appName || safeSettings?.storeName || APP_BRAND_NAME;

  const handleUpdateAppCache = async () => {
    try {
      setIsUpdatingApp(true);
      const ok = await clearAppCacheAndReload();
      if (!ok) {
        setIsUpdatingApp(false);
      }
    } catch (err) {
      console.warn('Update app cache error:', err);
      setIsUpdatingApp(false);
    }
  };

  const handleDesktopUpdateClick = async () => {
    if (isUpdatingApp || isCheckingUpdate) return;
    setDesktopUpdateNotice(null);

    try {
      setIsCheckingUpdate(true);
      const checkResult = await checkForAppUpdate();
      setIsCheckingUpdate(false);

      if (!checkResult.serverReachable) {
        setDesktopUpdateNotice({
          type: 'error',
          message: 'سرور در دسترس نیست؛ کمی بعد دوباره تلاش کنید.',
          canForceReload: false,
        });
        return;
      }

      if (checkResult.hasUpdate) {
        setHasAvailableUpdate(true);
        setIsUpdatingApp(true);
        setDesktopUpdateNotice({
          type: 'info',
          message: 'نسخه جدید شناسایی شد؛ در حال دریافت...',
          canForceReload: false,
        });
        const started = await clearAppCacheAndReload((prog) => {
          if (prog.step === 'error') {
            setDesktopUpdateNotice({
              type: 'error',
              message: prog.message,
              canForceReload: false,
            });
          } else {
            setDesktopUpdateNotice({
              type: 'info',
              message: prog.message,
              canForceReload: false,
            });
          }
        });
        if (!started) {
          setIsUpdatingApp(false);
        }
        return;
      }

      setHasAvailableUpdate(false);
      const lastTime = getLastCacheUpdatedTime();
      setDesktopUpdateNotice({
        type: 'success',
        message: lastTime
          ? `برنامه به‌روز است (آخرین کش: ${toPersianDigits(lastTime)})`
          : 'شما در حال استفاده از آخرین نسخه هستید.',
        canForceReload: true,
      });
    } catch (err) {
      console.warn('Desktop update check error:', err);
      setIsCheckingUpdate(false);
      setIsUpdatingApp(false);
      setDesktopUpdateNotice({
        type: 'error',
        message: 'خطا در بررسی نسخه جدید.',
        canForceReload: true,
      });
    }
  };

  const handleForceDesktopReload = async () => {
    if (isUpdatingApp) return;
    setIsUpdatingApp(true);
    setDesktopUpdateNotice({
      type: 'info',
      message: 'در حال نوسازی کامل کش و بارگذاری مجدد...',
      canForceReload: false,
    });
    const started = await clearAppCacheAndReload(
      (prog) => {
        setDesktopUpdateNotice({
          type: prog.step === 'error' ? 'error' : 'info',
          message: prog.message,
          canForceReload: false,
        });
      },
      { force: true }
    );
    if (!started) {
      setIsUpdatingApp(false);
    }
  };

  return (
    <>
      {/* ========================================================================= */}
      {/* 1. DESKTOP SIDEBAR (Calm, Single-Elevation, Aligned with h-16 Header)     */}
      {/* ========================================================================= */}
      <aside
        id="desktop-sidebar"
        aria-label="سایدبار ناوبری اصلی"
        className={`no-print hidden md:flex flex-col bg-white dark:bg-slate-900 border-l border-slate-200/80 dark:border-slate-800 h-screen sticky top-0 z-40 transition-all duration-200 ease-out shrink-0 select-none ${
          isCollapsedDesktop ? 'w-[72px]' : 'w-[248px]'
        }`}
      >
        {/* Top Brand Header — Aligned to 64px (h-16) matching Top Header */}
        <div
          className={`h-16 border-b border-slate-100 dark:border-slate-800/80 flex items-center shrink-0 ${
            isCollapsedDesktop ? 'justify-center px-2' : 'justify-between px-4 gap-2'
          }`}
        >
          {isCollapsedDesktop ? (
            <button
              type="button"
              id="btn-toggle-sidebar-collapse"
              onClick={onToggleCollapseDesktop}
              title={`باز کردن سایدبار — ${brandTitle}`}
              aria-label="باز کردن سایدبار"
              className="group relative w-10 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
            >
              <FileSpreadsheet className="w-4.5 h-4.5 transition-opacity group-hover:opacity-0" />
              <ChevronLeft className="w-4.5 h-4.5 absolute opacity-0 group-hover:opacity-100 transition-opacity stroke-[2.4]" />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="flex items-center gap-2.5 min-w-0 text-right cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 rounded-lg"
                title={brandTitle}
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-600 group-hover:bg-emerald-700 transition-colors flex items-center justify-center text-white shrink-0">
                  <FileSpreadsheet className="w-4.5 h-4.5 stroke-[2.1]" />
                </div>
                <div className="min-w-0">
                  <h1 className="font-bold text-[13.5px] text-slate-900 dark:text-slate-100 truncate leading-tight">
                    {brandTitle}
                  </h1>
                  <p className="text-[11px] text-slate-400 dark:text-slate-400 truncate mt-0.5 leading-none">
                    {safeSettings?.storeName && safeSettings.storeName !== brandTitle
                      ? safeSettings.storeName
                      : 'فروش و انبارداری'}
                  </p>
                </div>
              </button>

              <button
                type="button"
                id="btn-toggle-sidebar-collapse"
                onClick={onToggleCollapseDesktop}
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                title="جمع کردن سایدبار"
                aria-label="جمع کردن سایدبار"
              >
                <ChevronRight className="w-4 h-4 stroke-[2.2]" />
              </button>
            </>
          )}
        </div>

        {/* Primary CTA: صدور فاکتور جدید */}
        {isTabPermitted('new-invoice', currentUser, safeSettings) && (
          <div className={`shrink-0 pt-3.5 pb-1 ${isCollapsedDesktop ? 'px-3' : 'px-3.5'}`}>
            <button
              type="button"
              id="sidebar-btn-new-invoice"
              onClick={onOpenNewInvoice}
              className={`w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 ${
                isCollapsedDesktop ? 'px-0' : 'px-4 text-[13px]'
              }`}
              title="صدور فاکتور جدید [F4]"
            >
              <PlusCircle className="w-4 h-4 shrink-0 stroke-[2.2]" />
              {!isCollapsedDesktop && <span className="truncate whitespace-nowrap">صدور فاکتور جدید</span>}
            </button>
          </div>
        )}

        {/* Navigation Groups */}
        <nav
          aria-label="بخش‌های برنامه"
          className={`flex-1 overflow-y-auto py-3 space-y-5 scrollbar-thin scrollbar-thumb-slate-200 dark:scrollbar-thumb-slate-700 ${
            isCollapsedDesktop ? 'px-3' : 'px-3.5'
          }`}
        >
          {navSections.map((section) => {
            const visibleItems = section.items.filter((it) => it.enabled);
            if (visibleItems.length === 0) return null;

            return (
              <div key={section.title} className="space-y-1">
                {!isCollapsedDesktop && (
                  <div className="px-2.5 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    {section.title}
                  </div>
                )}

                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const badgeCount = (item as { badgeCount?: number }).badgeCount || 0;

                  // Inventory Accordion / Flyout
                  if (item.id === 'inventory') {
                    if (isCollapsedDesktop) {
                      return (
                        <div
                          key={item.id}
                          className="relative"
                          ref={flyoutRef}
                          onMouseEnter={() => setIsInventoryFlyoutOpen(true)}
                          onMouseLeave={() => setIsInventoryFlyoutOpen(false)}
                        >
                          <button
                            type="button"
                            id="sidebar-item-inventory-collapsed"
                            aria-current={isActive ? 'page' : undefined}
                            onClick={() => {
                              item.onClick();
                              setIsInventoryFlyoutOpen((prev) => !prev);
                            }}
                            title={item.title}
                            className={`w-full h-10 flex items-center justify-center rounded-xl transition-colors cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
                              isActive
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                            }`}
                          >
                            <Icon className="w-[18px] h-[18px] stroke-[1.9]" />
                            {totalPendingSlips > 0 && (
                              <span className="absolute -top-0.5 -left-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-amber-500 text-white text-[9px] font-bold font-mono tabular-nums flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
                                {toPersianDigits(totalPendingSlips)}
                              </span>
                            )}
                          </button>

                          {isInventoryFlyoutOpen && (
                            <div className="absolute right-full top-0 pr-2.5 z-50">
                              <div className="w-56 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200/80 dark:border-slate-700/80 p-2 text-right">
                                <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 mb-1">
                                  {inventoryBaseLabel}
                                </div>
                                <div className="space-y-0.5">
                                  {inventorySubItems.map((sub) => {
                                    const isSubActive =
                                      activeTab === 'inventory' &&
                                      (inventorySubTab || 'items') === sub.id;
                                    const SubIcon = sub.icon;
                                    const pending = sub.pendingCount || 0;
                                    return (
                                      <button
                                        key={sub.id}
                                        type="button"
                                        id={`sidebar-flyout-sub-${sub.id}`}
                                        title={sub.title}
                                        onClick={() => {
                                          setActiveTab('inventory');
                                          onSelectInventorySubTab?.(sub.id);
                                          setIsInventoryFlyoutOpen(false);
                                        }}
                                        className={`w-full flex items-center justify-between gap-2 px-2.5 h-9 rounded-xl text-right text-[12.5px] transition-colors cursor-pointer ${
                                          isSubActive
                                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold'
                                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80 font-medium'
                                        }`}
                                      >
                                        <span className="flex items-center gap-2 min-w-0">
                                          <SubIcon
                                            className={`w-4 h-4 shrink-0 ${
                                              isSubActive
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : 'text-slate-400'
                                            }`}
                                          />
                                          <span className="truncate">{sub.label}</span>
                                        </span>
                                        {pending > 0 && (
                                          <span className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 text-[10px] font-bold font-mono tabular-nums inline-flex items-center justify-center">
                                            {toPersianDigits(pending)}
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div key={item.id} className="space-y-1">
                        <div
                          className={`w-full h-10 flex items-center justify-between rounded-xl transition-colors px-2.5 text-right ${
                            isActive
                              ? 'bg-emerald-50/90 dark:bg-emerald-950/55 text-emerald-800 dark:text-emerald-300 font-semibold'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/75 dark:hover:bg-slate-800/60 font-medium'
                          }`}
                        >
                          <button
                            type="button"
                            id="sidebar-item-inventory"
                            aria-current={isActive ? 'page' : undefined}
                            title={item.title}
                            onClick={() => {
                              if (activeTab !== 'inventory') {
                                setActiveTab('inventory');
                                setIsInventoryExpanded(true);
                              } else {
                                setIsInventoryExpanded(!isInventoryExpanded);
                              }
                            }}
                            className="flex items-center gap-2.5 flex-1 min-w-0 h-full text-right cursor-pointer focus-visible:outline-none"
                          >
                            <Icon
                              className={`w-[18px] h-[18px] shrink-0 stroke-[1.9] ${
                                isActive
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-slate-400'
                              }`}
                            />
                            <span className="text-[13px] truncate flex-1">{item.label}</span>
                            {totalPendingSlips > 0 && (
                              <span
                                className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-md bg-amber-100/90 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 text-[10.5px] font-bold font-mono tabular-nums inline-flex items-center justify-center"
                                title={`${toPersianDigits(totalPendingSlips)} حواله تاییدنشده`}
                              >
                                {toPersianDigits(totalPendingSlips)}
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            id="sidebar-inventory-accordion-toggle"
                            aria-expanded={isInventoryExpanded}
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsInventoryExpanded(!isInventoryExpanded);
                            }}
                            className="w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center transition-colors shrink-0 cursor-pointer mr-1"
                            title={isInventoryExpanded ? 'بستن زیرمنو' : 'باز کردن زیرمنو'}
                          >
                            <ChevronDown
                              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                                isInventoryExpanded ? 'rotate-180 text-emerald-600 dark:text-emerald-400' : ''
                              }`}
                            />
                          </button>
                        </div>

                        {isInventoryExpanded && (
                          <div className="mr-4 pr-3 border-r border-slate-200/80 dark:border-slate-800 space-y-0.5 py-0.5">
                            {inventorySubItems.map((sub) => {
                              const isSubActive =
                                activeTab === 'inventory' &&
                                (inventorySubTab || 'items') === sub.id;
                              const SubIcon = sub.icon;
                              const pending = sub.pendingCount || 0;
                              return (
                                <button
                                  key={sub.id}
                                  type="button"
                                  id={`sidebar-subitem-${sub.id}`}
                                  aria-current={isSubActive ? 'page' : undefined}
                                  title={sub.title}
                                  onClick={() => {
                                    setActiveTab('inventory');
                                    onSelectInventorySubTab?.(sub.id);
                                  }}
                                  className={`w-full h-9 flex items-center justify-between gap-2 px-2.5 rounded-lg text-right transition-colors cursor-pointer text-[12px] ${
                                    isSubActive
                                      ? 'bg-emerald-600/10 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 font-medium'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <SubIcon
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        isSubActive
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : 'text-slate-400'
                                      }`}
                                    />
                                    <span className="truncate">{sub.label}</span>
                                  </span>
                                  {pending > 0 && (
                                    <span
                                      className={`shrink-0 min-w-[18px] h-[18px] px-1 rounded-md text-[10px] font-bold font-mono tabular-nums inline-flex items-center justify-center ${
                                        isSubActive
                                          ? 'bg-amber-200/90 dark:bg-amber-900/80 text-amber-900 dark:text-amber-200'
                                          : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                      }`}
                                    >
                                      {toPersianDigits(pending)}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  }

                  // Standard Single-Line Nav Item
                  return (
                    <button
                      key={item.id}
                      type="button"
                      id={`sidebar-item-${item.id}`}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={item.onClick}
                      title={isCollapsedDesktop ? item.title : undefined}
                      className={`w-full h-10 flex items-center rounded-xl transition-colors cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
                        isCollapsedDesktop ? 'justify-center px-0' : 'gap-2.5 px-2.5 text-right'
                      } ${
                        isActive
                          ? 'bg-emerald-50/90 dark:bg-emerald-950/55 text-emerald-800 dark:text-emerald-300 font-semibold'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/75 dark:hover:bg-slate-800/60 font-medium'
                      }`}
                    >
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 stroke-[1.9] ${
                          isActive
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-400'
                        }`}
                      />

                      {isCollapsedDesktop && badgeCount > 0 && (
                        <span className="absolute -top-0.5 -left-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold font-mono tabular-nums flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
                          {toPersianDigits(badgeCount)}
                        </span>
                      )}

                      {!isCollapsedDesktop && (
                        <>
                          <span className="text-[13px] truncate flex-1">{item.label}</span>
                          {badgeCount > 0 && (
                            <span className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-md bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 text-[10.5px] font-bold font-mono tabular-nums inline-flex items-center justify-center">
                              {toPersianDigits(badgeCount)}
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Clean Unboxed Footer */}
        <div
          className={`border-t border-slate-100 dark:border-slate-800/80 shrink-0 space-y-2 relative ${
            isCollapsedDesktop ? 'p-2.5' : 'px-3.5 py-3'
          }`}
        >
          {/* Compact Update Status Banner */}
          {desktopUpdateNotice && (
            <div
              className={`rounded-xl border p-2.5 text-[11px] leading-relaxed shadow-sm transition-all ${
                isCollapsedDesktop
                  ? 'absolute bottom-full right-2 left-auto w-56 mb-2 z-50 shadow-xl'
                  : ''
              } ${
                desktopUpdateNotice.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : desktopUpdateNotice.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-sky-50 dark:bg-sky-950/90 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-start gap-1.5 min-w-0">
                  {desktopUpdateNotice.type === 'error' ? (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                  ) : desktopUpdateNotice.type === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5 animate-spin" />
                  )}
                  <span className="font-medium break-words">{desktopUpdateNotice.message}</span>
                </div>
                {!isUpdatingApp && (
                  <button
                    type="button"
                    onClick={() => setDesktopUpdateNotice(null)}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0 cursor-pointer"
                    aria-label="بستن پیام بروزرسانی"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {desktopUpdateNotice.canForceReload && !isUpdatingApp && (
                <button
                  type="button"
                  onClick={handleForceDesktopReload}
                  className="mt-2 w-full py-1.5 px-2 rounded-lg bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 border border-emerald-200/80 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 font-semibold text-[10.5px] transition-colors cursor-pointer"
                >
                  نوسازی کامل کش و بارگذاری مجدد
                </button>
              )}
            </div>
          )}

          {/* Minimal Utility Actions Row */}
          <div
            className={`grid gap-1 ${
              isCollapsedDesktop
                ? 'grid-cols-1'
                : canOpenSettings
                ? 'grid-cols-3'
                : 'grid-cols-2'
            }`}
          >
            {canOpenSettings && (
              <button
                type="button"
                id="sidebar-btn-settings"
                onClick={onOpenSettings}
                className="flex items-center justify-center gap-1.5 h-8 px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium transition-colors cursor-pointer"
                title="تنظیمات سیستم"
              >
                <Settings className="w-3.5 h-3.5 shrink-0" />
                {!isCollapsedDesktop && <span className="truncate">تنظیمات</span>}
              </button>
            )}

            <button
              type="button"
              id="sidebar-btn-update-desktop"
              onClick={handleDesktopUpdateClick}
              disabled={isUpdatingApp || isCheckingUpdate}
              className={`relative flex items-center justify-center gap-1.5 h-8 px-2 rounded-lg text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-60 ${
                hasAvailableUpdate
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                  : 'text-slate-600 dark:text-slate-300 hover:text-sky-700 dark:hover:text-sky-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={
                hasAvailableUpdate
                  ? 'نسخه جدید آماده است — برای بروزرسانی کلیک کنید'
                  : 'بررسی بروزرسانی نسخه جدید و نوسازی برنامه'
              }
            >
              {hasAvailableUpdate && !isUpdatingApp && (
                <span aria-hidden="true" className="absolute top-1 left-1 flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
              )}
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${
                  isUpdatingApp || isCheckingUpdate ? 'animate-spin' : ''
                }`}
              />
              {!isCollapsedDesktop && (
                <span className="truncate">
                  {isUpdatingApp
                    ? 'آپدیت...'
                    : isCheckingUpdate
                    ? 'بررسی...'
                    : hasAvailableUpdate
                    ? 'نسخه جدید'
                    : 'آپدیت'}
                </span>
              )}
            </button>

            <button
              type="button"
              id="sidebar-btn-theme-desktop"
              onClick={toggleTheme}
              title={isDark ? 'تغییر به تم روشن' : 'تغییر به تم تاریک'}
              className="flex items-center justify-center gap-1.5 h-8 px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-amber-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium transition-colors cursor-pointer"
            >
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 shrink-0" />
              )}
              {!isCollapsedDesktop && <span className="truncate">{isDark ? 'روشن' : 'تاریک'}</span>}
            </button>
          </div>

          {/* Unboxed User Profile Row */}
          {currentUser ? (
            <div
              className={`pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center ${
                isCollapsedDesktop ? 'justify-center' : 'justify-between gap-2'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-8 h-8 rounded-full bg-emerald-600/12 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-xs shrink-0"
                  title={isCollapsedDesktop ? `${userDisplayName}${roleBadge ? ` — ${roleBadge.label}` : ''}` : undefined}
                >
                  {userInitial || <User className="w-4 h-4" />}
                </div>

                {!isCollapsedDesktop && (
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-[12px] text-slate-800 dark:text-slate-100 block truncate leading-tight">
                      {userDisplayName}
                    </span>
                    {roleBadge && (
                      <span className="text-[10.5px] text-slate-400 dark:text-slate-400 block truncate leading-tight mt-0.5">
                        {roleBadge.label}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {!isCollapsedDesktop && (
                <div className="flex items-center gap-0.5 shrink-0">
                  {onRequestLogin && (
                    <button
                      type="button"
                      onClick={() => onRequestLogin(null)}
                      title="تغییر کاربر"
                      aria-label="تغییر کاربر"
                      className="w-7 h-7 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onLogout && (
                    <button
                      type="button"
                      onClick={onLogout}
                      title="خروج از حساب"
                      aria-label="خروج از حساب"
                      className="w-7 h-7 flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            onRequestLogin && (
              <button
                type="button"
                onClick={() => onRequestLogin(null)}
                className={`w-full h-9 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold flex items-center justify-center cursor-pointer transition-colors ${
                  isCollapsedDesktop ? 'px-0' : 'px-3 text-xs gap-1.5'
                }`}
                title="ورود کاربر"
              >
                <User className="w-3.5 h-3.5" />
                {!isCollapsedDesktop && <span>ورود کاربر</span>}
              </button>
            )
          )}

          {/* Quiet Unboxed Brand & Version Metadata */}
          {!isCollapsedDesktop && (
            <div
              className="flex items-center justify-center gap-1.5 text-[10.5px] text-slate-400 dark:text-slate-500 pt-0.5 tabular-nums"
              title={`${APP_BRAND_NAME} — نسخه ${APP_VERSION_FA}`}
            >
              <span className="font-medium text-slate-500 dark:text-slate-400">{APP_BRAND_NAME}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">نسخه {APP_VERSION_FA}</span>
            </div>
          )}
        </div>
      </aside>

      {/* ========================================================================= */}
      {/* 2. MOBILE SIDEBAR DRAWER (Touch-Friendly ≥44px Targets, Clean Hierarchy)  */}
      {/* ========================================================================= */}
      {isOpenMobile && (
        <div
          className="fixed inset-0 z-50 md:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="منوی سایدبار موبایل"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 dark:bg-black/70 backdrop-blur-xs transition-opacity"
            onClick={onCloseMobile}
            aria-hidden="true"
          />

          <div className="relative w-[288px] max-w-[85vw] h-full bg-white dark:bg-slate-900 shadow-2xl flex flex-col z-10 border-l border-slate-200/80 dark:border-slate-800 pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]">
            {/* Drawer Header */}
            <div className="h-16 px-4 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white shrink-0">
                  <FileSpreadsheet className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-bold text-[13.5px] text-slate-900 dark:text-slate-100 truncate leading-tight">
                    {brandTitle}
                  </h2>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5 tabular-nums">
                    {toPersianDigits(currentDate)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="w-9 h-9 rounded-xl text-slate-500 dark:text-amber-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors"
                  title={isDark ? 'تم روشن' : 'تم تاریک'}
                  aria-label={isDark ? 'تغییر به تم روشن' : 'تغییر به تم تاریک'}
                >
                  {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  id="btn-close-mobile-sidebar"
                  onClick={onCloseMobile}
                  className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors"
                  title="بستن منو"
                  aria-label="بستن منو"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>
            </div>

            {/* Primary Action: New Invoice */}
            {isTabPermitted('new-invoice', currentUser, safeSettings) && (
              <div className="px-4 pt-3.5 pb-1 shrink-0">
                <button
                  type="button"
                  id="mobile-drawer-new-invoice-btn"
                  onClick={() => {
                    onOpenNewInvoice();
                    onCloseMobile();
                  }}
                  className="w-full h-11 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[13px] px-4 rounded-xl transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2"
                >
                  <PlusCircle className="w-4.5 h-4.5 stroke-[2.2]" />
                  <span>صدور فاکتور جدید</span>
                </button>
              </div>
            )}

            {/* Navigation Links */}
            <nav aria-label="منوی اصلی موبایل" className="flex-1 overflow-y-auto px-4 py-3 space-y-5">
              {navSections.map((section) => {
                const visibleItems = section.items.filter((it) => it.enabled);
                if (visibleItems.length === 0) return null;

                return (
                  <div key={section.title} className="space-y-1">
                    <span className="px-2.5 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500 block">
                      {section.title}
                    </span>

                    {visibleItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      const badgeCount = (item as { badgeCount?: number }).badgeCount || 0;

                      if (item.id === 'inventory') {
                        return (
                          <div key={item.id} className="space-y-1">
                            <div
                              className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3 rounded-xl text-right transition-colors ${
                                isActive
                                  ? 'bg-emerald-50/90 dark:bg-emerald-950/55 text-emerald-800 dark:text-emerald-300 font-semibold'
                                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100/75 dark:hover:bg-slate-800/60 font-medium'
                              }`}
                            >
                              <button
                                type="button"
                                id="mobile-drawer-item-inventory"
                                aria-current={isActive ? 'page' : undefined}
                                title={item.title}
                                onClick={() => {
                                  if (activeTab !== 'inventory') {
                                    setActiveTab('inventory');
                                    setIsInventoryExpanded(true);
                                  } else {
                                    setIsInventoryExpanded(!isInventoryExpanded);
                                  }
                                }}
                                className="flex items-center gap-3 flex-1 min-w-0 min-h-[44px] text-right cursor-pointer"
                              >
                                <Icon
                                  className={`w-[18px] h-[18px] shrink-0 stroke-[1.9] ${
                                    isActive
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-400 dark:text-slate-400'
                                  }`}
                                />
                                <span className="text-[13px] truncate flex-1">{item.label}</span>
                                {totalPendingSlips > 0 && (
                                  <span className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 text-[10.5px] font-bold font-mono tabular-nums inline-flex items-center justify-center">
                                    {toPersianDigits(totalPendingSlips)}
                                  </span>
                                )}
                              </button>

                              <button
                                type="button"
                                id="mobile-drawer-inventory-accordion-toggle"
                                aria-expanded={isInventoryExpanded}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setIsInventoryExpanded(!isInventoryExpanded);
                                }}
                                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
                                aria-label={isInventoryExpanded ? 'بستن زیرمنو' : 'باز کردن زیرمنو'}
                              >
                                <ChevronDown
                                  className={`w-4 h-4 transition-transform duration-200 ${
                                    isInventoryExpanded ? 'rotate-180 text-emerald-600 dark:text-emerald-400' : ''
                                  }`}
                                />
                              </button>
                            </div>

                            {isInventoryExpanded && (
                              <div className="mr-4 pr-3 border-r border-slate-200/80 dark:border-slate-800 space-y-0.5 py-0.5">
                                {inventorySubItems.map((sub) => {
                                  const isSubActive =
                                    activeTab === 'inventory' &&
                                    (inventorySubTab || 'items') === sub.id;
                                  const SubIcon = sub.icon;
                                  const pending = sub.pendingCount || 0;
                                  return (
                                    <button
                                      key={sub.id}
                                      type="button"
                                      id={`mobile-drawer-subitem-${sub.id}`}
                                      aria-current={isSubActive ? 'page' : undefined}
                                      title={sub.title}
                                      onClick={() => {
                                        setActiveTab('inventory');
                                        onSelectInventorySubTab?.(sub.id);
                                        onCloseMobile();
                                      }}
                                      className={`w-full min-h-[40px] flex items-center justify-between gap-2 px-3 rounded-lg text-right text-[12.5px] transition-colors cursor-pointer ${
                                        isSubActive
                                          ? 'bg-emerald-600/10 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 font-medium'
                                      }`}
                                    >
                                      <span className="flex items-center gap-2.5 min-w-0">
                                        <SubIcon
                                          className={`w-4 h-4 shrink-0 ${
                                            isSubActive
                                              ? 'text-emerald-600 dark:text-emerald-400'
                                              : 'text-slate-400'
                                          }`}
                                        />
                                        <span className="truncate">{sub.label}</span>
                                      </span>
                                      {pending > 0 && (
                                        <span
                                          className={`shrink-0 min-w-[20px] h-5 px-1.5 rounded-md text-[10px] font-bold font-mono tabular-nums inline-flex items-center justify-center ${
                                            isSubActive
                                              ? 'bg-amber-200/90 dark:bg-amber-900/80 text-amber-900 dark:text-amber-200'
                                              : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                          }`}
                                        >
                                          {toPersianDigits(pending)}
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      }

                      return (
                        <button
                          key={item.id}
                          type="button"
                          id={`mobile-drawer-item-${item.id}`}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={item.onClick}
                          className={`w-full min-h-[44px] flex items-center gap-3 px-3 rounded-xl text-right transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-emerald-50/90 dark:bg-emerald-950/55 text-emerald-800 dark:text-emerald-300 font-semibold'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100/75 dark:hover:bg-slate-800/60 font-medium'
                          }`}
                        >
                          <Icon
                            className={`w-[18px] h-[18px] shrink-0 stroke-[1.9] ${
                              isActive
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400 dark:text-slate-400'
                            }`}
                          />
                          <span className="text-[13px] truncate flex-1">{item.label}</span>
                          {badgeCount > 0 && (
                            <span className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-md bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 text-[10.5px] font-bold font-mono tabular-nums inline-flex items-center justify-center">
                              {toPersianDigits(badgeCount)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </nav>

            {/* Mobile Drawer Footer — Clean Unboxed Style */}
            <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2.5 shrink-0">
              <div className={`grid gap-1.5 ${canOpenSettings ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {canOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onCloseMobile();
                      onOpenSettings();
                    }}
                    className="flex items-center justify-center gap-1.5 h-10 px-3 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                  >
                    <Settings className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    <span>تنظیمات</span>
                  </button>
                )}

                <button
                  type="button"
                  id="sidebar-btn-update-mobile"
                  onClick={handleUpdateAppCache}
                  disabled={isUpdatingApp}
                  className={`relative flex items-center justify-center gap-1.5 h-10 px-3 rounded-xl text-xs font-medium cursor-pointer transition-colors disabled:opacity-60 ${
                    hasAvailableUpdate
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {hasAvailableUpdate && !isUpdatingApp && (
                    <span aria-hidden="true" className="absolute top-1.5 left-1.5 flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                    </span>
                  )}
                  <RefreshCw
                    className={`w-3.5 h-3.5 shrink-0 ${
                      hasAvailableUpdate ? 'text-emerald-600 dark:text-emerald-400' : 'text-sky-600 dark:text-sky-400'
                    } ${isUpdatingApp ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {isUpdatingApp
                      ? 'در حال آپدیت'
                      : hasAvailableUpdate
                      ? 'نسخه جدید'
                      : 'آپدیت برنامه'}
                  </span>
                </button>
              </div>

              {currentUser && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-emerald-600/12 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-xs shrink-0">
                      {userInitial || <User className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[12.5px] font-semibold text-slate-900 dark:text-slate-100 block truncate leading-tight">
                        {userDisplayName}
                      </span>
                      {roleBadge && (
                        <span className="text-[10.5px] text-slate-400 dark:text-slate-400 block truncate leading-tight mt-0.5">
                          {roleBadge.label}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {onRequestLogin && (
                      <button
                        type="button"
                        onClick={() => {
                          onCloseMobile();
                          onRequestLogin(null);
                        }}
                        className="w-9 h-9 flex items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer transition-colors"
                        title="تعویض کاربر"
                        aria-label="تعویض کاربر"
                      >
                        <ArrowRightLeft className="w-4 h-4" />
                      </button>
                    )}
                    {onLogout && (
                      <button
                        type="button"
                        onClick={() => {
                          onCloseMobile();
                          onLogout();
                        }}
                        className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-xl cursor-pointer transition-colors"
                        title="خروج"
                        aria-label="خروج از حساب"
                      >
                        <LogOut className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Quiet Unboxed Brand & Version */}
              <div className="flex items-center justify-center gap-1.5 text-[10.5px] text-slate-400 dark:text-slate-500 pt-0.5 tabular-nums">
                <span className="font-medium text-slate-500 dark:text-slate-400">{APP_BRAND_NAME}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">نسخه {APP_VERSION_FA}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
