import React, { useState, useRef, useEffect } from 'react';
import { StoreSettings, AppUser } from '../types';
import { StorageService, ROLE_LABELS } from '../utils/storage';
import { getCurrentJalaliDate, getCurrentJalaliTime } from '../utils/jalali';
import { isTabPermitted, getRoleBadgeConfig } from '../utils/permissions';
import { 
  LayoutDashboard,
  ReceiptText, 
  Boxes, 
  Users, 
  BarChart3, 
  FileSpreadsheet,
  ShieldCheck,
  Menu,
  ChevronDown,
  Check,
  X,
  User,
  UserCheck,
  ArrowRightLeft,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  ShoppingCart,
  AlertTriangle,
  Wifi,
  WifiOff,
  Database,
  RefreshCw,
  CheckCircle2,
  XCircle
} from 'lucide-react';
import { toPersianDigits } from '../utils/jalali';
import { ThemeToggle } from './ThemeToggle';

interface HeaderProps {
  settings?: StoreSettings;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  lowStockCount: number;
  unreadMessagesCount?: number;
  currentUser?: AppUser;
  users?: AppUser[];
  onSwitchUser?: (user: AppUser) => void;
  onRequestLogin?: (targetUser?: AppUser | null) => void;
  onLogout?: () => void;
  onOpenNewInvoice: () => void;
  onOpenSettings: () => void;
  onToggleSidebar?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  settings,
  activeTab,
  setActiveTab,
  lowStockCount,
  unreadMessagesCount = 0,
  currentUser,
  users = [],
  onSwitchUser,
  onRequestLogin,
  onLogout,
  onOpenNewInvoice,
  onOpenSettings,
  onToggleSidebar,
}) => {
  const safeSettings = settings || StorageService.getSettings();
  const currentDate = getCurrentJalaliDate();
  const currentTime = getCurrentJalaliTime();

  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Live Internet & Database Connection Status State
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [dbState, setDbState] = useState<{
    status: 'checking' | 'connected' | 'disconnected';
    engineLabel: string;
    pgConfigured: boolean;
    pgConnected: boolean;
    pgDatabase: string;
    localExists: boolean;
    latencyMs: number | null;
    lastCheckedTime: string;
  }>({
    status: 'checking',
    engineLabel: 'در حال بررسی...',
    pgConfigured: false,
    pgConnected: false,
    pgDatabase: 'mana_db',
    localExists: true,
    latencyMs: null,
    lastCheckedTime: getCurrentJalaliTime(),
  });
  const [isStatusMenuOpen, setIsStatusMenuOpen] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement>(null);

  const checkSystemConnection = async (isManual = false) => {
    const browserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    setIsOnline(browserOnline);
    if (isManual) setIsCheckingStatus(true);

    const start = Date.now();
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`/api/health?_t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      const latency = Date.now() - start;

      if (!res.ok) {
        setDbState((prev) => ({
          ...prev,
          status: 'disconnected',
          engineLabel: 'عدم پاسخ سرور',
          latencyMs: null,
          lastCheckedTime: getCurrentJalaliTime(),
        }));
        return;
      }

      const data = await res.json();
      setIsOnline(true);

      const pgConfigured = Boolean(data?.postgres?.configured);
      const pgConnected = Boolean(data?.postgres?.connected);
      const pgDatabase = data?.postgres?.database || 'mana_db';
      const localExists = Boolean(data?.database?.exists !== false);

      // Healthy if PostgreSQL is connected OR (when PG isn't configured or running in local storage mode) the server database file is active
      const isDbHealthy = Boolean(data?.ok && (pgConnected || localExists));
      const engineLabel = pgConnected
        ? `PostgreSQL (${pgDatabase})`
        : localExists
        ? 'دیتابیس سرور (فعال)'
        : 'قطع ارتباط با دیتابیس';

      setDbState({
        status: isDbHealthy ? 'connected' : 'disconnected',
        engineLabel,
        pgConfigured,
        pgConnected,
        pgDatabase,
        localExists,
        latencyMs: latency,
        lastCheckedTime: getCurrentJalaliTime(),
      });
    } catch {
      setDbState((prev) => ({
        ...prev,
        status: 'disconnected',
        engineLabel: 'قطع ارتباط با سرور',
        latencyMs: null,
        lastCheckedTime: getCurrentJalaliTime(),
      }));
    } finally {
      if (isManual) setIsCheckingStatus(false);
    }
  };

  useEffect(() => {
    checkSystemConnection();
    const intervalId = setInterval(() => {
      checkSystemConnection();
    }, 10000);

    const handleOnline = () => {
      setIsOnline(true);
      checkSystemConnection();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleSyncSuccess = () => {
      setIsOnline(true);
      setDbState((prev) =>
        prev.status === 'connected'
          ? { ...prev, lastCheckedTime: getCurrentJalaliTime() }
          : prev
      );
      checkSystemConnection();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('sepehr-server-sync-success', handleSyncSuccess);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('sepehr-server-sync-success', handleSyncSuccess);
    };
  }, []);

  // Close user menu or status menu on click outside or escape key
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
      if (statusMenuRef.current && !statusMenuRef.current.contains(event.target as Node)) {
        setIsStatusMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsUserMenuOpen(false);
        setIsStatusMenuOpen(false);
      }
    };

    if (isUserMenuOpen || isStatusMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUserMenuOpen, isStatusMenuOpen]);

  return (
    <header className={`no-print bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-30 shadow-xs transition-colors duration-200 ${activeTab === 'new-invoice' ? 'hidden lg:block' : ''}`}>
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-2 sm:gap-3">
          {/* Right Section: Hamburger Button + Logo & Store Info */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {/* Mobile & Quick Hamburger Button (دکمه همبرگری سایدبار) */}
            <button
              type="button"
              id="header-hamburger-btn"
              onClick={onToggleSidebar}
              title="باز کردن منوی سایدبار برنامه"
              aria-label="دکمه همبرگری منوی سایدبار"
              className="flex items-center justify-center w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 active:scale-95 transition-all cursor-pointer border border-slate-200/90 dark:border-slate-700 shadow-2xs shrink-0"
            >
              <Menu className="w-5 h-5 stroke-[2.3]" />
            </button>

            {/* Logo & Store Info */}
            <div 
              onClick={() => setActiveTab('dashboard')}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer" 
              title={safeSettings?.storeName || 'مافی'}
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-600 flex items-center justify-center text-white shadow-md shadow-emerald-200 dark:shadow-emerald-950/50 shrink-0">
                <FileSpreadsheet className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <h1 className="font-extrabold text-sm sm:text-base md:text-lg text-slate-800 dark:text-slate-100 tracking-tight truncate">
                    {safeSettings?.appName || safeSettings?.storeName || 'مافی'}
                  </h1>
                  {safeSettings?.showStoreEditionBadge !== false && (
                    <span className="hidden sm:inline-block text-[10px] sm:text-[11px] font-semibold px-1.5 sm:px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 shrink-0">
                      نسخه فروشگاهی
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 dark:text-slate-400 hidden md:block truncate">
                  {safeSettings?.tagline || 'صدور فاکتور رسمی و کنترل بلادرنگ موجودی انبار'}
                </p>
              </div>
            </div>
          </div>

          {/* Left Action Area: Connection Status, Low Stock Alert, Theme Toggle, Clock & User Switcher */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {/* Theme Quick Switcher */}
            <ThemeToggle variant="icon" />

            {/* Internet & Database Connection Status Indicator */}
            <div className="relative" ref={statusMenuRef}>
              <button
                type="button"
                id="header-connection-status-btn"
                onClick={() => setIsStatusMenuOpen((p) => !p)}
                title={`اینترنت: ${isOnline ? 'متصل' : 'قطع'} | دیتابیس: ${
                  dbState.status === 'connected'
                    ? `متصل (${dbState.engineLabel})`
                    : dbState.status === 'checking'
                    ? 'در حال بررسی...'
                    : 'قطع ارتباط'
                }`}
                className={`flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer shrink-0 shadow-2xs ${
                  !isOnline || dbState.status === 'disconnected'
                    ? 'bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100/80 dark:hover:bg-rose-900/60 border-rose-300 dark:border-rose-800/70 text-rose-800 dark:text-rose-200'
                    : dbState.status === 'checking'
                    ? 'bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100/80 dark:hover:bg-amber-900/60 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200'
                    : 'bg-emerald-50/80 dark:bg-emerald-950/50 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/60 border-emerald-200/90 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                {/* Internet Sub-Badge */}
                <span className="flex items-center gap-1">
                  {isOnline ? (
                    <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <WifiOff className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 animate-pulse shrink-0" />
                  )}
                  <span className="hidden md:inline text-[10.5px]">
                    {isOnline ? 'اینترنت' : 'آفلاین'}
                  </span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isOnline ? 'bg-emerald-500' : 'bg-rose-500 animate-ping'
                    }`}
                  />
                </span>

                <span className="text-slate-300 dark:text-slate-600 font-normal">|</span>

                {/* Database Sub-Badge */}
                <span className="flex items-center gap-1">
                  <Database
                    className={`w-3.5 h-3.5 shrink-0 ${
                      dbState.status === 'connected'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : dbState.status === 'checking'
                        ? 'text-amber-600 dark:text-amber-400 animate-pulse'
                        : 'text-rose-600 dark:text-rose-400 animate-pulse'
                    }`}
                  />
                  <span className="hidden sm:inline text-[10.5px]">
                    {dbState.status === 'connected'
                      ? 'دیتابیس'
                      : dbState.status === 'checking'
                      ? 'بررسی...'
                      : 'خطای دیتابیس'}
                  </span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      dbState.status === 'connected'
                        ? 'bg-emerald-500'
                        : dbState.status === 'checking'
                        ? 'bg-amber-500 animate-pulse'
                        : 'bg-rose-500 animate-ping'
                    }`}
                  />
                </span>
              </button>

              {/* Detailed Connection Popover */}
              {isStatusMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 bg-slate-900/30 dark:bg-black/60 backdrop-blur-2xs z-40 sm:hidden"
                    onClick={() => setIsStatusMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    className="fixed inset-x-3 top-[68px] sm:absolute sm:top-full sm:mt-2 sm:left-0 sm:right-auto sm:inset-x-auto w-auto max-w-sm sm:max-w-none sm:w-80 mx-auto sm:mx-0 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-3.5 z-50 text-right space-y-2.5 animate-in fade-in slide-in-from-top-2 duration-150"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-1.5 font-extrabold text-xs text-slate-800 dark:text-slate-100">
                        <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <span>وضعیت اتصال شبکه و دیتابیس</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => checkSystemConnection(true)}
                        disabled={isCheckingStatus}
                        className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 text-[10.5px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                        title="بررسی مجدد اتصال"
                      >
                        <RefreshCw className={`w-3 h-3 ${isCheckingStatus ? 'animate-spin text-emerald-600 dark:text-emerald-400' : ''}`} />
                        <span>بررسی مجدد</span>
                      </button>
                    </div>

                    {/* Row 1: Internet Status */}
                    <div
                      className={`p-2.5 rounded-xl border flex items-center justify-between ${
                        isOnline
                          ? 'bg-emerald-50/60 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-100'
                          : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/60 text-rose-950 dark:text-rose-100'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {isOnline ? (
                          <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <WifiOff className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        )}
                        <div>
                          <div className="text-xs font-bold">اتصال اینترنت و شبکه</div>
                          <div className="text-[10px] opacity-80">
                            {isOnline ? 'مرورگر به شبکه متصل است' : 'ارتباط اینترنت دستگاه قطع است'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          isOnline ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                        }`}
                      >
                        {isOnline ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>متصل</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3 h-3" />
                            <span>قطع</span>
                          </>
                        )}
                      </span>
                    </div>

                    {/* Row 2: Database Status */}
                    <div
                      className={`p-2.5 rounded-xl border flex items-center justify-between ${
                        dbState.status === 'connected'
                          ? 'bg-emerald-50/60 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-100'
                          : dbState.status === 'checking'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-950 dark:text-amber-100'
                          : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/60 text-rose-950 dark:text-rose-100'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Database
                          className={`w-4 h-4 shrink-0 ${
                            dbState.status === 'connected'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : dbState.status === 'checking'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold">اتصال به دیتابیس سرور</div>
                          <div className="text-[10px] opacity-80 truncate" dir="ltr">
                            {dbState.engineLabel}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${
                          dbState.status === 'connected'
                            ? 'bg-emerald-600 text-white'
                            : dbState.status === 'checking'
                            ? 'bg-amber-500 text-white'
                            : 'bg-rose-600 text-white'
                        }`}
                      >
                        {dbState.status === 'connected' ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>متصل</span>
                          </>
                        ) : dbState.status === 'checking' ? (
                          <span>بررسی...</span>
                        ) : (
                          <>
                            <XCircle className="w-3 h-3" />
                            <span>قطع</span>
                          </>
                        )}
                      </span>
                    </div>

                    {/* Diagnostics Footer */}
                    <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                      <span>
                        پینگ سرور:{' '}
                        <strong className="text-slate-700 dark:text-slate-200 font-mono">
                          {dbState.latencyMs !== null ? `${toPersianDigits(dbState.latencyMs)} ms` : '—'}
                        </strong>
                      </span>
                      <span>
                        آخرین بررسی: <strong className="text-slate-700 dark:text-slate-200">{dbState.lastCheckedTime}</strong>
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Low Stock Alert Indicator */}
            {safeSettings?.showLowStockAlerts !== false &&
              lowStockCount > 0 &&
              isTabPermitted('inventory', currentUser, safeSettings) && (
                <button
                  type="button"
                  id="header-low-stock-alert-btn"
                  onClick={() => setActiveTab('inventory')}
                  title={`${toPersianDigits(lowStockCount)} قلم کالا به حداقل موجودی رسیده است — کلیک جهت مشاهده در انبار`}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-300/90 dark:border-amber-700/70 text-xs font-extrabold transition-all cursor-pointer shadow-2xs shrink-0 animate-pulse"
                >
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span className="hidden md:inline">کمبود موجودی:</span>
                  <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-lg bg-amber-400 text-amber-950 font-black text-[11px] font-mono">
                    {toPersianDigits(lowStockCount)}
                  </span>
                </button>
              )}

            {/* Current Date & Clock (on wider screens) */}
            {safeSettings?.showHeaderClock !== false && (
              <div className="hidden xl:flex flex-col items-end text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 px-3 py-1.5 rounded-lg">
                <span className="font-medium text-slate-700 dark:text-slate-200">امروز: {currentDate}</span>
                <span>ساعت: {currentTime}</span>
              </div>
            )}

            {/* User Profile / Switcher Dropdown */}
            {currentUser && (
              <div className="relative flex items-center gap-1.5" ref={userMenuRef}>
                <button
                  type="button"
                  id="header-user-switcher-btn"
                  onClick={() => setIsUserMenuOpen((p) => !p)}
                  className={`flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
                    isUserMenuOpen
                      ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 ring-2 ring-slate-200 dark:ring-slate-700'
                      : 'bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100/90 dark:hover:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                  }`}
                  title={`کاربر: ${currentUser.fullName} (${currentUser.roleTitle || ROLE_LABELS[currentUser.role]})`}
                >
                  <div
                    className={`w-7 h-7 rounded-lg ${
                      currentUser.role === 'admin'
                        ? 'bg-emerald-600'
                        : currentUser.role === 'cashier'
                        ? 'bg-blue-600'
                        : currentUser.role === 'warehouse'
                        ? 'bg-amber-600'
                        : 'bg-purple-600'
                    } text-white flex items-center justify-center font-bold text-xs shrink-0`}
                  >
                    <User className="w-4 h-4 sm:hidden" />
                    <span className="hidden sm:inline">{currentUser.fullName.slice(0, 2)}</span>
                  </div>
                  <div className="hidden md:flex flex-col text-right leading-tight min-w-0 max-w-[130px]">
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate text-[11px]">
                      {currentUser.fullName}
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {currentUser.roleTitle || ROLE_LABELS[currentUser.role]}
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-3 h-3 sm:w-3.5 sm:h-3.5 transition-transform text-slate-400 dark:text-slate-400 shrink-0 ${
                      isUserMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {/* Mobile Direct Logout Button */}
                {onLogout && (
                  <button
                    type="button"
                    id="header-mobile-direct-logout"
                    onClick={onLogout}
                    title="خروج از حساب کاربری"
                    aria-label="خروج از حساب کاربری"
                    className="sm:hidden flex items-center justify-center w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/70 transition-colors cursor-pointer shrink-0"
                  >
                    <LogOut className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  </button>
                )}

                {/* User Dropdown Menu */}
                {isUserMenuOpen && (
                  <>
                    {/* Backdrop for Mobile */}
                    <div
                      className="fixed inset-0 bg-slate-900/40 dark:bg-black/60 backdrop-blur-2xs z-40 sm:hidden animate-in fade-in duration-150"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsUserMenuOpen(false);
                      }}
                      aria-hidden="true"
                    />
                    <div
                      id="header-user-dropdown-popover"
                      className="fixed inset-x-3 top-[68px] sm:absolute sm:top-full sm:mt-2 sm:left-0 sm:right-auto sm:inset-x-auto w-auto max-w-sm sm:max-w-none sm:w-80 mx-auto sm:mx-0 bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 p-2.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150 text-right flex flex-col max-h-[calc(100vh-84px)] overflow-hidden"
                    >
                      {/* Active User Header */}
                      <div className="p-3 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-100 dark:border-slate-700/80 mb-2 shrink-0">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[10px] text-slate-400 dark:text-slate-400 font-medium">حساب کاربری فعال فعلی</span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold px-1.5 py-0.2 bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 rounded-md">
                              آنلاین
                            </span>
                            <button
                              type="button"
                              onClick={() => setIsUserMenuOpen(false)}
                              className="sm:hidden p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                              title="بستن"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="font-bold text-xs text-slate-900 dark:text-slate-100">{currentUser.fullName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          سمت: {currentUser.roleTitle || ROLE_LABELS[currentUser.role]} (@{currentUser.username})
                        </div>
                      </div>

                      {(currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin) ? (
                        <>
                          {/* Switch User List for Admin */}
                          <div className="px-2 py-1 text-[11px] font-bold text-slate-400 dark:text-slate-400 flex items-center justify-between shrink-0">
                            <span>لیست کاربران (دسترسی مدیریت):</span>
                            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-1 rounded">ورود با رمز</span>
                          </div>
                          <div className="space-y-1 overflow-y-auto py-1 flex-1 min-h-0">
                            {users.map((u) => {
                              const isCurrent = u.id === currentUser.id;
                              return (
                                <button
                                  key={u.id}
                                  type="button"
                                  disabled={isCurrent || !u.isActive}
                                  onClick={() => {
                                    if (onRequestLogin) {
                                      onRequestLogin(u);
                                    } else if (onSwitchUser) {
                                      onSwitchUser(u);
                                    }
                                    setIsUserMenuOpen(false);
                                  }}
                                  className={`w-full flex items-center justify-between p-2 rounded-xl text-xs transition-all ${
                                    isCurrent
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70 font-bold'
                                      : !u.isActive
                                      ? 'text-slate-400 bg-slate-50 dark:bg-slate-800/50 opacity-60 cursor-not-allowed'
                                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div
                                      className={`w-6 h-6 rounded-md ${
                                        u.role === 'admin'
                                          ? 'bg-emerald-600'
                                          : u.role === 'supervisor'
                                          ? 'bg-teal-600'
                                          : u.role === 'cashier'
                                          ? 'bg-blue-600'
                                          : u.role === 'warehouse'
                                          ? 'bg-amber-600'
                                          : 'bg-purple-600'
                                      } text-white flex items-center justify-center font-bold text-[10px] shrink-0`}
                                    >
                                      {u.fullName.slice(0, 1)}
                                    </div>
                                    <div className="min-w-0 text-right">
                                      <span className="block truncate font-medium">{u.fullName}</span>
                                      <span className="text-[9px] text-slate-400 dark:text-slate-400 block truncate">
                                        {u.roleTitle || ROLE_LABELS[u.role]}
                                      </span>
                                    </div>
                                  </div>
                                  {isCurrent ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  ) : (
                                    <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </>
                      ) : (
                        /* Non-Admin View: No other user names are shown! */
                        <div className="p-3 bg-slate-50/90 dark:bg-slate-800/80 rounded-xl border border-slate-200/70 dark:border-slate-700 text-center my-1 shrink-0">
                          <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>حالت کاربری امن و اختصاصی</span>
                          </div>
                          <p className="text-[10px] text-slate-400 dark:text-slate-400 leading-relaxed">
                            جهت حفظ امنیت و محرمانگی، اسامی سایر کاربران برای شما نمایش داده نمی‌شود.
                          </p>
                        </div>
                      )}

                      {/* Login with another account button & Logout */}
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 mt-1 space-y-1.5 shrink-0">
                        <button
                          type="button"
                          id="header-switch-with-password-btn"
                          onClick={() => {
                            setIsUserMenuOpen(false);
                            if (onRequestLogin) {
                              onRequestLogin(null);
                            }
                          }}
                          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        >
                          <LogIn className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>تغییر حساب کاربری با رمز</span>
                        </button>

                        {/* Explicit Logout Button */}
                        <button
                          type="button"
                          id="header-logout-btn"
                          onClick={() => {
                            setIsUserMenuOpen(false);
                            if (onLogout) {
                              onLogout();
                            }
                          }}
                          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800/70 transition-colors cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                          <span>خروج از حساب و قفل برنامه</span>
                        </button>

                        {/* Direct link to Users management if permitted */}
                        {(currentUser.role === 'admin' || currentUser.permissions.canAccessAdmin || currentUser.permissions.canManageUsers) && (
                          <button
                            type="button"
                            id="header-user-manage-btn"
                            onClick={() => {
                              setActiveTab('admin');
                              setIsUserMenuOpen(false);
                            }}
                            className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 transition-colors cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>مدیریت و تعریف کاربران و رمزها</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};

