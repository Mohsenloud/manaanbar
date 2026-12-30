/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import { Product, Customer, Invoice, ExitSlipData, StockMovement, StoreSettings, AppUser, PurchaseInvoice, InboundReceipt, InboundReceiptItem, InboundReceiptStatus, InboundReceiptVerificationUpdates, CustomerTransaction, PaymentMethod, UserMessage, MessageRecipientOption } from './types';
import { StorageService, canUserViewBuyPrices, normalizeCategoryName, categoryKey } from './utils/storage';
import {
  canCurrentUserSendMessages,
  fetchUserMessages,
  getUnreadMessagesForUser,
  markAllUserMessagesRead,
  markUserMessageRead,
} from './utils/messagesClient';
import { getCreatorFieldsFromUser, resolveInvoiceCreatorInfo } from './utils/invoiceCreator';
import {
  AUTH_EXPIRED_EVENT,
  fetchAuthBootstrap,
  hasAuthToken,
  logoutFromServer,
  markSessionBootstrapSettled,
  verifySessionWithServer,
  waitForSessionReady,
} from './utils/authClient';
import { getCurrentJalaliDate } from './utils/jalali';
import {
  isTabPermitted,
  getDefaultTabForUser,
  getRoleBadgeConfig,
  isReadOnlyUser,
  isWarehouseUser,
  canUserOperateWarehouseVouchers,
  canUserCreateSalesInvoice,
  canUserCreatePurchase,
  canUserDeleteInvoice,
  canUserSettleInvoice,
  canUserModifyCustomers,
} from './utils/permissions';
import { ConfirmDialogHost } from './components/ConfirmDialogHost';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { QuickDashboard } from './components/QuickDashboard';
import { MobileBottomNav } from './components/MobileBottomNav';
import { UserLoginModal } from './components/UserLoginModal';
import { LoginScreen } from './components/LoginScreen';
import { ForcePasswordChangeScreen } from './components/ForcePasswordChangeScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { MobileFloatingPWAInstall } from './components/MobileFloatingPWAInstall';
import { ErrorBoundary } from './components/ErrorBoundary';
import { 
  autoSendInvoiceReportToTelegram, 
  autoSendInvoicePdfToTelegram,
  autoSendInboundReceiptReportToTelegram, 
  completeInboundReceiptTelegramNotification,
  autoSendExitSlipReportToTelegram,
  autoSendPurchaseInvoiceReportToTelegram,
  autoSendCustomerPaymentReportToTelegram,
  autoSendSupplierPaymentReportToTelegram
} from './utils/telegramService';
import { InvoiceShareLinkModal } from './components/InvoiceShareLinkModal';
import type { ComposeRequestState } from './components/MessagesCenter';
import { LoginMessagesModal } from './components/LoginMessagesModal';
import { CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { isPureServiceInvoice, hasPhysicalGoods, isServiceItem } from './utils/serviceHelper';
import { useTheme } from './utils/theme';
import { createInvoiceHandlers } from './app/createInvoiceHandlers';
import { createInventoryCustomerHandlers } from './app/createInventoryCustomerHandlers';
import { createPurchaseAndInboundHandlers } from './app/createPurchaseAndInboundHandlers';

const InvoiceBuilder = lazy(() => import('./components/InvoiceBuilder').then((m) => ({ default: m.InvoiceBuilder })));
const InvoicesList = lazy(() => import('./components/InvoicesList').then((m) => ({ default: m.InvoicesList })));
const InventoryManager = lazy(() => import('./components/InventoryManager').then((m) => ({ default: m.InventoryManager })));
const PurchaseInvoiceManager = lazy(() => import('./components/PurchaseInvoiceManager').then((m) => ({ default: m.PurchaseInvoiceManager })));
const NewPurchaseInvoiceModal = lazy(() => import('./components/NewPurchaseInvoiceModal').then((m) => ({ default: m.NewPurchaseInvoiceModal })));
const CustomersManager = lazy(() => import('./components/CustomersManager').then((m) => ({ default: m.CustomersManager })));
const CustomerPaymentsLedger = lazy(() => import('./components/CustomerPaymentsLedger').then((m) => ({ default: m.CustomerPaymentsLedger })));
const ReportsDashboard = lazy(() => import('./components/ReportsDashboard').then((m) => ({ default: m.ReportsDashboard })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const AdminPanel = lazy(() => import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel })));
const PublicWebInvoiceView = lazy(() => import('./components/PublicWebInvoiceView').then((m) => ({ default: m.PublicWebInvoiceView })));
const StandaloneLivePreviewView = lazy(() => import('./components/StandaloneLivePreviewView').then((m) => ({ default: m.StandaloneLivePreviewView })));
const MessagesCenter = lazy(() => import('./components/MessagesCenter').then((m) => ({ default: m.MessagesCenter })));
const InvoiceViewModal = lazy(() => import('./components/InvoiceViewModal').then((m) => ({ default: m.InvoiceViewModal })));

function LazySectionFallback() {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-500 dark:text-slate-400">
      <Loader2 className="w-7 h-7 animate-spin text-emerald-600 dark:text-emerald-400" />
      <span className="text-xs font-medium">در حال بارگذاری بخش...</span>
    </div>
  );
}

export default function App() {
  useTheme();
  // Detection for Public Customer Web Invoice view (/v/:token or ?v=:token or #/v/:token)
  const detectPublicToken = (): string | null => {
    if (typeof window === 'undefined') return null;
    const pathname = window.location.pathname;
    const matchPath = pathname.match(/^\/(?:v|invoice)\/([a-zA-Z0-9_-]+)/);
    if (matchPath && matchPath[1]) return matchPath[1];

    const urlParams = new URLSearchParams(window.location.search);
    const paramToken = urlParams.get('v') || urlParams.get('inv') || urlParams.get('token');
    if (paramToken) return paramToken.trim();

    const matchHash = window.location.hash.match(/^#\/(?:v|invoice)\/([a-zA-Z0-9_-]+)/);
    if (matchHash && matchHash[1]) return matchHash[1];

    return null;
  };

  // Detection for Standalone Live Preview in separate window / tab (?live-preview=1 or #live-preview)
  const detectLivePreview = (): boolean => {
    if (typeof window === 'undefined') return false;
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('live-preview') || urlParams.get('preview-window')) return true;
    if (window.location.hash.includes('live-preview')) return true;
    if (window.location.pathname.includes('/live-preview')) return true;
    return false;
  };

  const [publicInvoiceToken, setPublicInvoiceToken] = useState<string | null>(detectPublicToken);
  const [isStandalonePreview, setIsStandalonePreview] = useState<boolean>(detectLivePreview);
  const [appShareLinkInvoice, setAppShareLinkInvoice] = useState<Invoice | null>(null);

  useEffect(() => {
    const handlePopState = () => {
      setPublicInvoiceToken(detectPublicToken());
      setIsStandalonePreview(detectLivePreview());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  // Application Data States
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [customerTransactions, setCustomerTransactions] = useState<CustomerTransaction[]>([]);
  const [purchaseInvoices, setPurchaseInvoices] = useState<PurchaseInvoice[]>([]);
  const [inboundReceipts, setInboundReceipts] = useState<InboundReceipt[]>([]);
  const [exitSlipLogs, setExitSlipLogs] = useState<Record<string, ExitSlipData>>(() => StorageService.getExitSlipLogs());
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(StorageService.getSettings());
  const [users, setUsers] = useState<AppUser[]>([]);
  const [userMessages, setUserMessages] = useState<UserMessage[]>(() => StorageService.getUserMessages());
  const [messageRecipients, setMessageRecipients] = useState<MessageRecipientOption[]>(() => StorageService.getMessageRecipients());
  const [currentUser, setCurrentUser] = useState<AppUser | null>(() => StorageService.getLoggedInUser());
  const [isLoginMessagesModalOpen, setIsLoginMessagesModalOpen] = useState<boolean>(false);
  const [composeMessageRequest, setComposeMessageRequest] = useState<ComposeRequestState | null>(null);
  const lastPopupUserIdRef = useRef<string | null>(null);
  const lastAutoPopupMessageIdsRef = useRef<Set<string>>(new Set());

  // UI State
  const [activeTab, setActiveTab] = useState<string>(() => {
    const saved = localStorage.getItem('sepehr_last_tab');
    return saved || 'dashboard';
  });
  const [inventorySubTab, setInventorySubTab] = useState<'items' | 'inbound-receipts' | 'exit-slips' | 'direct-transfers' | 'movements'>(() => {
    const saved = localStorage.getItem('sepehr_inventory_subtab');
    return (saved as any) || 'items';
  });
  const [selectedInboundReceiptId, setSelectedInboundReceiptId] = useState<string | null>(null);
  const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(() => {
    try {
      const savedId = localStorage.getItem('sepehr_editing_invoice_id');
      if (savedId) {
        const allInvs = StorageService.getInvoices();
        const found = allInvs.find((i) => i.id === savedId);
        if (found) return found;
      }
    } catch {}
    return null;
  });
  const [preselectedCustomerForInvoice, setPreselectedCustomerForInvoice] = useState<Customer | null>(null);
  const [purchaseDraftFromReceipt, setPurchaseDraftFromReceipt] = useState<InboundReceipt | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState<boolean>(false);
  const [loginTargetUser, setLoginTargetUser] = useState<AppUser | null>(null);
  const [toastMessage, setToastMessage] = useState<string>('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sepehr_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsMobileSidebarOpen((prev) => !prev);
    } else {
      setIsDesktopSidebarCollapsed((prev) => {
        const next = !prev;
        try {
          localStorage.setItem('sepehr_sidebar_collapsed', String(next));
        } catch {}
        return next;
      });
    }
  };

  const handleToggleDesktopSidebarCollapse = () => {
    setIsDesktopSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sepehr_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  // Load initial data - preserves authenticated user session across page reloads
  const loadData = (preserveCurrentUser = true) => {
    setProducts(StorageService.getProducts());
    setCustomers(StorageService.getCustomers());
    setInvoices(StorageService.getInvoices());
    setCustomerTransactions(StorageService.getCustomerTransactions());
    setPurchaseInvoices(StorageService.getPurchaseInvoices());
    setInboundReceipts(StorageService.getInboundReceipts());
    setExitSlipLogs(StorageService.getExitSlipLogs());
    setMovements(StorageService.getMovements());
    const nextSettings = StorageService.getSettings();
    setSettings((prev) => {
      try {
        if (JSON.stringify(prev) === JSON.stringify(nextSettings)) return prev;
      } catch {}
      return nextSettings;
    });
    setUserMessages(StorageService.getUserMessages());
    setMessageRecipients(StorageService.getMessageRecipients());
    const loadedUsers = StorageService.getUsers();
    setUsers(loadedUsers);

    if (preserveCurrentUser) {
      const activeId = localStorage.getItem('factor_app_current_user_id_v1');
      if (!activeId) {
        setCurrentUser(null);
      } else {
        setCurrentUser((prev) => {
          const target = prev && prev.id === activeId ? prev : StorageService.getLoggedInUser();
          if (!target) return null;
          return loadedUsers.find((u) => u.id === target.id && u.isActive) || null;
        });
      }
    }
  };

  // Sync active tab to localStorage for seamless refresh restoration
  useEffect(() => {
    if (activeTab) {
      localStorage.setItem('sepehr_last_tab', activeTab);
    }
  }, [activeTab]);

  // Redirect away cleanly if an active module/tab becomes disabled or unpermitted
  useEffect(() => {
    if (!currentUser) return;
    if (!isTabPermitted(activeTab, currentUser, settings)) {
      const fallback = getDefaultTabForUser(currentUser, settings);
      if (fallback !== activeTab) {
        setActiveTab(fallback);
      }
    }
  }, [activeTab, currentUser, settings]);

  useEffect(() => {
    if (inventorySubTab) {
      localStorage.setItem('sepehr_inventory_subtab', inventorySubTab);
    }
  }, [inventorySubTab]);

  // Clamp warehouse user strictly to allowed operational inventory subtabs
  useEffect(() => {
    if (!currentUser) return;
    if (isWarehouseUser(currentUser)) {
      if (inventorySubTab === 'items' || inventorySubTab === 'movements') {
        setInventorySubTab('exit-slips');
      } else if (inventorySubTab === 'direct-transfers' && settings?.enableDirectTransfers === false) {
        setInventorySubTab('exit-slips');
      }
    } else if (inventorySubTab === 'direct-transfers' && settings?.enableDirectTransfers === false) {
      setInventorySubTab('items');
    }
  }, [currentUser, inventorySubTab, settings?.enableDirectTransfers]);

  useEffect(() => {
    if (editingInvoice) {
      localStorage.setItem('sepehr_editing_invoice_id', editingInvoice.id);
    } else {
      localStorage.removeItem('sepehr_editing_invoice_id');
    }
  }, [editingInvoice]);

  useEffect(() => {
    // Initial app opening: load cached data & verify server auth session
    loadData(true);

    // Subscribe to all local/sync changes
    const unsubStorage = StorageService.subscribe(() => {
      loadData(true);
    });

    const triggerSync = async () => {
      if (!hasAuthToken()) {
        const ready = await waitForSessionReady();
        if (!ready) return;
      }
      const updated = await StorageService.syncFromServer();
      if (updated) loadData(true);
    };

    // Listen for server 401 session expiration events
    const onAuthExpired = () => {
      StorageService.logout();
      lastPopupUserIdRef.current = null;
      lastAutoPopupMessageIdsRef.current = new Set();
      setIsLoginMessagesModalOpen(false);
      setUserMessages([]);
      setMessageRecipients([]);
      setComposeMessageRequest(null);
      setUsers([]);
      setViewingInvoice(null);
      setEditingInvoice(null);
      setIsSettingsOpen(false);
      setIsMobileSidebarOpen(false);
      setCurrentUser(null);
      setIsLoginModalOpen(false);
      setLoginTargetUser(null);
      showToast('نشست کاربری شما منقضی شده است. لطفاً مجدداً وارد شوید.');
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);

    const onServerSyncError = (ev: Event) => {
      const detail = (ev as CustomEvent<{ status?: number; message?: string }>)?.detail;
      if (detail?.message) {
        showToast(detail.message);
      }
      StorageService.syncFromServer(true).then(() => loadData(true));
    };
    window.addEventListener('sepehr-server-sync-error', onServerSyncError);

    const onCustomToast = (ev: Event) => {
      const detail = (ev as CustomEvent<{ message?: string }>)?.detail;
      if (detail?.message) {
        showToast(detail.message);
      }
    };
    window.addEventListener('sepehr-toast', onCustomToast);

    // Verify existing session with server (or load public branding for login screen)
    const cachedUser = StorageService.getLoggedInUser();
    if (cachedUser) {
      const mountEpoch = StorageService.getSessionEpoch();
      verifySessionWithServer().then((res) => {
        if (StorageService.getSessionEpoch() !== mountEpoch) return;
        if (res.valid && res.user) {
          const normalized = StorageService.setCurrentUser(res.user);
          setCurrentUser(normalized);
          const verifySyncEpoch = StorageService.getSessionEpoch();
          StorageService.syncFromServer(true).then(() => {
            if (StorageService.getSessionEpoch() === verifySyncEpoch) {
              loadData(true);
            }
          });
          fetchUserMessages().catch(() => {});
        } else if (!res.networkError) {
          // Stale or pre-hardening localStorage session without valid server token
          StorageService.logout();
          setUsers([]);
          setCurrentUser(null);
          fetchAuthBootstrap().then((branding) => {
            if (branding) {
              setSettings((prev) => ({ ...prev, ...branding }));
            }
          });
        }
      });
    } else {
      markSessionBootstrapSettled();
      fetchAuthBootstrap().then((branding) => {
        if (branding) {
          setSettings((prev) => ({ ...prev, ...branding }));
        }
      });
    }

    // Fast background synchronization every 4 seconds for instant multi-device collaboration
    const syncInterval = setInterval(triggerSync, 4000);

    const onFocus = () => triggerSync();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerSync();
      }
    };
    const onOnline = () => triggerSync();

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);

    return () => {
      unsubStorage();
      clearInterval(syncInterval);
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      window.removeEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
      window.removeEventListener('sepehr-server-sync-error', onServerSyncError);
      window.removeEventListener('sepehr-toast', onCustomToast);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage('');
      toastTimerRef.current = null;
    }, 3500);
  };

  const resolveProductVariantIndex = (
    variants: { id: string; name: string }[],
    variantId?: string,
    variantName?: string
  ): number => {
    if (variantId) {
      const byId = variants.findIndex((v) => v.id === variantId);
      if (byId !== -1) return byId;
    }
    if (!variantId && variants.length === 1) {
      return 0;
    }
    if (variantName && variantName.trim()) {
      const normalized = variantName.trim().toLowerCase();
      const byName = variants.findIndex((v) => String(v.name || '').trim().toLowerCase() === normalized);
      if (byName !== -1) return byName;
    }
    return -1;
  };


  // 5. INVENTORY PRODUCT MANAGEMENT
  const canCurrentUserManageInventory = (): boolean => {
    if (!currentUser) return true;
    if (isReadOnlyUser(currentUser) || isWarehouseUser(currentUser)) return false;
    return (
      currentUser.role === 'admin' ||
      Boolean(currentUser.permissions?.canAccessAdmin || currentUser.permissions?.canManageInventory)
    );
  };

  const canCurrentUserOperateWarehouse = (): boolean => {
    return canUserOperateWarehouseVouchers(currentUser);
  };


  const appHandlersCtx = {
    canCurrentUserManageInventory,
    canCurrentUserOperateWarehouse,
    currentUser,
    customerTransactions,
    customers,
    exitSlipLogs,
    inboundReceipts,
    invoices,
    loadData,
    movements,
    products,
    purchaseDraftFromReceipt,
    purchaseInvoices,
    resolveProductVariantIndex,
    setActiveTab,
    setCustomerTransactions,
    setCustomers,
    setEditingInvoice,
    setInvoices,
    setMovements,
    setPreselectedCustomerForInvoice,
    setProducts,
    setPurchaseDraftFromReceipt,
    setViewingInvoice,
    settings,
    showToast,
    users,
    viewingInvoice,
  };

  const {
    handleSaveInvoice,
    handleStartEditInvoice,
    handleUpdateInvoice,
    handleConvertProforma,
    handleReturnInvoiceToStock,
    handleDeleteInvoice,
    handleUpdatePaymentStatus,
    handleBatchUpdatePaymentStatus,
  } = createInvoiceHandlers(appHandlersCtx);

  const {
    handleBulkUpdateProducts,
    handleSaveProduct,
    handleDeleteProduct,
    handleAdjustStock,
    handleImportProducts,
    handleImportCustomers,
    handleSaveCustomer,
    handleAddNewCustomerQuick,
    handleDeleteCustomer,
    handleSelectCustomerForInvoice,
    handleSaveCustomerTransaction,
    handleDeleteCustomerTransaction,
  } = createInventoryCustomerHandlers(appHandlersCtx);

  const {
    handleSavePurchaseInvoice,
    handleDeletePurchaseInvoice,
    handleConfirmInboundReceipt,
    handleCreatePurchaseFromReceipt,
    handleDeleteInboundReceipt,
  } = createPurchaseAndInboundHandlers(appHandlersCtx);


  // 8. USERS & ACCESS MANAGEMENT
  const handleAddUser = (userData: Omit<AppUser, 'id' | 'createdAt'>): { success: boolean; message?: string } => {
    const callerIsFullAdmin = Boolean(currentUser && (currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin));
    const callerCanManage = Boolean(currentUser && (callerIsFullAdmin || currentUser.permissions?.canManageUsers));
    if (!callerCanManage || isReadOnlyUser(currentUser)) {
      const msg = 'دسترسی غیرمجاز: شما مجوز تعریف کاربر جدید را ندارید.';
      showToast(msg);
      return { success: false, message: msg };
    }
    if (!callerIsFullAdmin && (userData.role === 'admin' || userData.permissions?.canAccessAdmin)) {
      const msg = 'تعریف کاربر مدیر کل فقط توسط مدیر سیستم مجاز است.';
      showToast(msg);
      return { success: false, message: msg };
    }

    const sanitizedInput = callerIsFullAdmin
      ? userData
      : {
          ...userData,
          permissions: { ...userData.permissions, canAccessAdmin: false },
        };

    const newUser = StorageService.addUser(sanitizedInput);
    const updatedUsers = StorageService.getUsers();
    setUsers(updatedUsers);

    StorageService.logActivity({
      category: 'users',
      actionType: 'create_user',
      actionTitle: 'تعریف کاربر جدید',
      details: `تعریف حساب کاربری جدید برای «${newUser.fullName}» (${newUser.username}) با نقش ${newUser.roleTitle || newUser.role}`,
      severity: 'warning',
      entityType: 'user',
      entityId: newUser.id,
      entityLabel: `${newUser.fullName} (${newUser.username})`,
      metadata: {
        role: newUser.role,
        roleTitle: newUser.roleTitle || newUser.role,
        isActive: newUser.isActive !== false,
      },
    });

    showToast(`کاربر جدید «${newUser.fullName}» با موفقیت ثبت شد.`);
    return { success: true };
  };

  const handleUpdateUser = (user: AppUser): { success: boolean; message?: string } => {
    const callerIsFullAdmin = Boolean(currentUser && (currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin));
    const callerCanManage = Boolean(currentUser && (callerIsFullAdmin || currentUser.permissions?.canManageUsers));
    if (!callerCanManage || isReadOnlyUser(currentUser)) {
      const msg = 'دسترسی غیرمجاز: شما مجوز ویرایش کاربران را ندارید.';
      showToast(msg);
      return { success: false, message: msg };
    }

    const prevUser = users.find((u) => u.id === user.id);
    if (!callerIsFullAdmin) {
      if (prevUser && (prevUser.role === 'admin' || prevUser.permissions?.canAccessAdmin)) {
        const msg = 'تغییر یا مدیریت حساب‌های مدیر کل فقط برای مدیر سیستم مجاز است.';
        showToast(msg);
        return { success: false, message: msg };
      }
      if (user.role === 'admin' || user.permissions?.canAccessAdmin) {
        const msg = 'ارتقاء سطح دسترسی به مدیر کل فقط برای مدیر سیستم مجاز است.';
        showToast(msg);
        return { success: false, message: msg };
      }
    }

    if (currentUser?.id === user.id && !user.isActive) {
      const msg = 'امکان غیرفعال‌سازی حساب کاربری فعال فعلی وجود ندارد.';
      showToast(msg);
      return { success: false, message: msg };
    }

    if (
      currentUser?.id === user.id &&
      callerIsFullAdmin &&
      (!user.permissions?.canAccessAdmin || (prevUser?.role === 'admin' && user.role !== 'admin'))
    ) {
      const msg = 'امکان سلب دسترسی مدیر کل از حساب کاربری فعلی خودتان وجود ندارد.';
      showToast(msg);
      return { success: false, message: msg };
    }

    if (
      currentUser?.id === user.id &&
      !callerIsFullAdmin &&
      prevUser?.permissions?.canManageUsers &&
      !user.permissions?.canManageUsers
    ) {
      const msg = 'امکان سلب دسترسی مدیریت کاربران از حساب کاربری فعلی خودتان وجود ندارد.';
      showToast(msg);
      return { success: false, message: msg };
    }

    const activeAdminsBefore = users.filter((u) => u.role === 'admin' && u.isActive !== false);
    const prevWasAdmin = Boolean(prevUser && prevUser.role === 'admin' && prevUser.isActive !== false);
    const nextIsAdmin = Boolean(user.role === 'admin' && user.isActive !== false);
    if (prevWasAdmin && !nextIsAdmin && activeAdminsBefore.length <= 1) {
      const msg = 'حداقل یک کاربر مدیر کل فعال باید در سیستم باقی بماند.';
      showToast(msg);
      return { success: false, message: msg };
    }

    const sanitizedUser: AppUser = callerIsFullAdmin
      ? user
      : {
          ...user,
          permissions: { ...user.permissions, canAccessAdmin: false },
        };

    const passwordChanged = Boolean((sanitizedUser.password && sanitizedUser.password.trim()) || (sanitizedUser.pin && sanitizedUser.pin.trim()));

    StorageService.updateUser(sanitizedUser);
    const updatedUsers = StorageService.getUsers();
    setUsers(updatedUsers);

    if (currentUser?.id === sanitizedUser.id) {
      const { password: _p, pin: _pin, ...safeFallback } = sanitizedUser;
      const refreshedSelf = updatedUsers.find((u) => u.id === sanitizedUser.id) || {
        ...safeFallback,
        hasPassword: Boolean(safeFallback.hasPassword || passwordChanged),
      };
      setCurrentUser(refreshedSelf);
      StorageService.setCurrentUser(refreshedSelf);
    }

    const changeNotes: string[] = [];
    if (prevUser && prevUser.role !== sanitizedUser.role) {
      changeNotes.push(`تغییر نقش از «${prevUser.roleTitle || prevUser.role}» به «${sanitizedUser.roleTitle || sanitizedUser.role}»`);
    }
    if (prevUser && prevUser.isActive !== sanitizedUser.isActive) {
      changeNotes.push(sanitizedUser.isActive ? 'فعال‌سازی حساب' : 'غیرفعال‌سازی حساب');
    }
    if (passwordChanged) {
      changeNotes.push('تغییر رمز عبور');
    }

    StorageService.logActivity({
      category: 'users',
      actionType: 'edit_user',
      actionTitle: 'ویرایش اطلاعات و دسترسی کاربر',
      details: `به‌روزرسانی اطلاعات و دسترسی‌های کاربر «${sanitizedUser.fullName}» (${sanitizedUser.username})${changeNotes.length > 0 ? ` — ${changeNotes.join('، ')}` : ''}`,
      severity: passwordChanged || (prevUser && prevUser.role !== sanitizedUser.role) ? 'critical' : 'warning',
      entityType: 'user',
      entityId: sanitizedUser.id,
      entityLabel: `${sanitizedUser.fullName} (${sanitizedUser.username})`,
      metadata: {
        role: sanitizedUser.role,
        isActive: sanitizedUser.isActive !== false,
        passwordChanged,
      },
    });

    showToast(`اطلاعات کاربر «${sanitizedUser.fullName}» به‌روزرسانی شد.`);
    return { success: true };
  };

  const handleDeleteUser = (userId: string): { success: boolean; message?: string } => {
    const callerIsFullAdmin = Boolean(currentUser && (currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin));
    const callerCanManage = Boolean(currentUser && (callerIsFullAdmin || currentUser.permissions?.canManageUsers));
    if (!callerCanManage || isReadOnlyUser(currentUser)) {
      const msg = 'دسترسی غیرمجاز: شما مجوز حذف کاربران را ندارید.';
      showToast(msg);
      return { success: false, message: msg };
    }
    if (currentUser?.id === userId) {
      showToast('امکان حذف کاربر فعال فعلی وجود ندارد.');
      return { success: false, message: 'امکان حذف کاربر فعال فعلی وجود ندارد.' };
    }
    const targetUser = users.find((u) => u.id === userId);
    if (!callerIsFullAdmin && targetUser && (targetUser.role === 'admin' || targetUser.permissions?.canAccessAdmin)) {
      const msg = 'حذف حساب‌های مدیر کل فقط برای مدیر سیستم مجاز است.';
      showToast(msg);
      return { success: false, message: msg };
    }
    const result = StorageService.deleteUser(userId);
    if (result.success) {
      const updatedUsers = StorageService.getUsers();
      setUsers(updatedUsers);
      const active = StorageService.getLoggedInUser() || StorageService.getCurrentUser();
      setCurrentUser(active);

      StorageService.logActivity({
        category: 'users',
        actionType: 'delete_user',
        actionTitle: 'حذف حساب کاربری',
        details: `حذف حساب کاربری «${targetUser?.fullName || userId}» (${targetUser?.username || ''})`,
        severity: 'critical',
        entityType: 'user',
        entityId: userId,
        entityLabel: targetUser ? `${targetUser.fullName} (${targetUser.username})` : userId,
      });

      showToast('کاربر با موفقیت حذف شد.');
    }
    return result;
  };

  const handleRequestLogin = (targetUser?: AppUser | null) => {
    setLoginTargetUser(targetUser || null);
    setIsLoginModalOpen(true);
  };

  const handleLoginSuccess = (user: AppUser) => {
    const normalizedUser = StorageService.setCurrentUser(user);
    const loginEpoch = StorageService.getSessionEpoch();

    lastPopupUserIdRef.current = normalizedUser.id;
    lastAutoPopupMessageIdsRef.current = new Set();
    setIsLoginMessagesModalOpen(false);
    setUserMessages([]);
    setMessageRecipients([]);
    setComposeMessageRequest(null);
    setViewingInvoice(null);
    setEditingInvoice(null);
    setIsSettingsOpen(false);
    setIsMobileSidebarOpen(false);
    setUsers([normalizedUser]);
    setCurrentUser(normalizedUser);
    setIsLoginModalOpen(false);
    setLoginTargetUser(null);

    // Pull authoritative server state (including server-recorded login audit entry & user messages) right after login
    StorageService.syncFromServer(true).then(() => {
      if (StorageService.getSessionEpoch() === loginEpoch) {
        loadData(true);
      }
    });
    fetchUserMessages().catch(() => {});

    // Intelligently route user to the primary view matching their granted permissions
    const landingTab = getDefaultTabForUser(normalizedUser, settings);
    setActiveTab(landingTab);

    showToast(`ورود موفقیت‌آمیز بود. خوش آمدید «${normalizedUser.fullName}» (${normalizedUser.roleTitle || normalizedUser.role}).`);
  };

  const handleLogout = () => {
    logoutFromServer();
    StorageService.logout();
    lastPopupUserIdRef.current = null;
    lastAutoPopupMessageIdsRef.current = new Set();
    setIsLoginMessagesModalOpen(false);
    setUserMessages([]);
    setMessageRecipients([]);
    setComposeMessageRequest(null);
    setUsers([]);
    setViewingInvoice(null);
    setEditingInvoice(null);
    setIsSettingsOpen(false);
    setIsMobileSidebarOpen(false);
    setCurrentUser(null);
    setLoginTargetUser(null);
    setIsLoginModalOpen(false);
    showToast('شما با موفقیت از حساب کاربری خارج شدید.');
  };

  const handleSwitchUser = (user: AppUser) => {
    handleRequestLogin(user);
  };

  // 9. SETTINGS
  const handleSaveSettings = (newSettings: StoreSettings) => {
    if (isReadOnlyUser(currentUser) || isWarehouseUser(currentUser)) {
      showToast(
        isReadOnlyUser(currentUser)
          ? 'دسترسی غیرمجاز: حساب کاربری حسابدار فقط امکان مشاهده دارد.'
          : 'دسترسی غیرمجاز: انباردار مجوز تغییر تنظیمات سامانه را ندارد.'
      );
      return;
    }

    const callerIsFullAdmin = !currentUser || currentUser.role === 'admin' || Boolean(currentUser.permissions?.canAccessAdmin);
    let effectiveSettings = newSettings;

    if (!callerIsFullAdmin) {
      if (!currentUser?.permissions?.canManageInventory) {
        showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تغییر تنظیمات سامانه را ندارد.');
        return;
      }
      // Inventory managers may only save warehouse definitions, origin warehouse info, and exit slip layout
      effectiveSettings = {
        ...settings,
        warehouses: newSettings.warehouses,
        defaultWarehouseId: newSettings.defaultWarehouseId,
        originWarehouseName: newSettings.originWarehouseName,
        originWarehouseCode: newSettings.originWarehouseCode,
        originWarehouseAddress: newSettings.originWarehouseAddress,
        originWarehousePhone: newSettings.originWarehousePhone,
        originWarehouseManager: newSettings.originWarehouseManager,
        updatedAt: newSettings.updatedAt || new Date().toISOString(),
      };
    }

    const changedSections: string[] = [];
    if (settings.storeName !== effectiveSettings.storeName) changedSections.push('نام فروشگاه');
    if ((settings.autoDeductStock !== false) !== (effectiveSettings.autoDeductStock !== false)) {
      changedSections.push(`کسر خودکار انبار (${effectiveSettings.autoDeductStock !== false ? 'فعال' : 'غیرفعال'})`);
    }
    if (Boolean(settings.allowNegativeStock) !== Boolean(effectiveSettings.allowNegativeStock)) {
      changedSections.push(`مجوز موجودی منفی (${effectiveSettings.allowNegativeStock ? 'فعال' : 'غیرفعال'})`);
    }
    if (settings.taxPercent !== effectiveSettings.taxPercent || settings.taxEnabled !== effectiveSettings.taxEnabled) {
      changedSections.push(`مالیات عادی (${effectiveSettings.taxEnabled ? `${effectiveSettings.taxPercent}٪` : 'غیرفعال'})`);
    }
    if (
      settings.officialTaxPercent !== effectiveSettings.officialTaxPercent ||
      (settings.autoApplyOfficialTax !== false) !== (effectiveSettings.autoApplyOfficialTax !== false)
    ) {
      changedSections.push(`مالیات فاکتور رسمی (${effectiveSettings.officialTaxPercent ?? 10}٪)`);
    }
    if (Boolean(settings.autoPrintAfterSave) !== Boolean(effectiveSettings.autoPrintAfterSave)) {
      changedSections.push(`چاپ خودکار (${effectiveSettings.autoPrintAfterSave ? 'فعال' : 'غیرفعال'})`);
    }
    if (
      (settings.enableItemDiscount !== false) !== (effectiveSettings.enableItemDiscount !== false) ||
      (settings.enableInvoiceDiscount !== false) !== (effectiveSettings.enableInvoiceDiscount !== false) ||
      (settings.enableDueDate !== false) !== (effectiveSettings.enableDueDate !== false) ||
      (settings.enableInvoiceNotes !== false) !== (effectiveSettings.enableInvoiceNotes !== false)
    ) {
      changedSections.push('فیلدهای فرم فاکتور');
    }
    if (settings.telegramBotToken !== effectiveSettings.telegramBotToken || settings.telegramChatId !== effectiveSettings.telegramChatId) {
      changedSections.push('تنظیمات ربات تلگرام');
    }
    if ((settings.warehouses?.length || 0) !== (effectiveSettings.warehouses?.length || 0)) {
      changedSections.push('ساختار انبارها');
    }

    setSettings(effectiveSettings);
    StorageService.saveSettings(effectiveSettings);

    StorageService.logActivity({
      category: 'settings',
      actionType: 'update_settings',
      actionTitle: callerIsFullAdmin ? 'به‌روزرسانی تنظیمات سامانه' : 'به‌روزرسانی تنظیمات انبار و حواله',
      details: `ذخیره پیکربندی سامانه${changedSections.length > 0 ? `: ${changedSections.join('، ')}` : ' (قوانین فاکتور و اطلاعات فروشگاه)'}`,
      severity: 'warning',
      entityType: 'settings',
      entityLabel: effectiveSettings.storeName || 'تنظیمات کلی',
      metadata: {
        autoDeductStock: effectiveSettings.autoDeductStock !== false,
        allowNegativeStock: Boolean(effectiveSettings.allowNegativeStock),
        taxEnabled: Boolean(effectiveSettings.taxEnabled),
        taxPercent: Number(effectiveSettings.taxPercent || 0),
        officialTaxPercent: Number(effectiveSettings.officialTaxPercent ?? effectiveSettings.taxPercent ?? 10),
        autoApplyOfficialTax: effectiveSettings.autoApplyOfficialTax !== false,
        autoPrintAfterSave: Boolean(effectiveSettings.autoPrintAfterSave),
        warehousesCount: Array.isArray(effectiveSettings.warehouses) ? effectiveSettings.warehouses.length : 0,
      },
    });

    showToast('تنظیمات فروشگاه با موفقیت ذخیره شد.');
  };

  // Low stock count & pending warehouse vouchers for counters
  const lowStockCount = products.filter((p) => p.stock <= p.minStockAlert).length;
  const pendingInboundCount = inboundReceipts.filter((r) => r.status === 'pending_verification').length;
  const pendingExitSlipCount = invoices.filter((inv) => {
    if (inv.isProforma || !hasPhysicalGoods(inv, products)) return false;
    const slip = exitSlipLogs[inv.id] || inv.exitSlip;
    return !Boolean(slip?.isDelivered);
  }).length;

  const unreadMessages = useMemo(
    () => getUnreadMessagesForUser(userMessages, currentUser?.id),
    [userMessages, currentUser?.id]
  );
  const unreadLoginMessages = useMemo(
    () => unreadMessages.filter((m) => m.showOnLogin !== false),
    [unreadMessages]
  );

  useEffect(() => {
    if (!currentUser || settings?.enableUserMessaging === false) {
      setIsLoginMessagesModalOpen(false);
      return;
    }
    if (lastPopupUserIdRef.current !== currentUser.id) {
      lastPopupUserIdRef.current = currentUser.id;
      lastAutoPopupMessageIdsRef.current = new Set();
    }
    if (unreadLoginMessages.length === 0) {
      setIsLoginMessagesModalOpen(false);
      return;
    }
    const hasNewUnreadLoginMsg = unreadLoginMessages.some(
      (m) => !lastAutoPopupMessageIdsRef.current.has(m.id)
    );
    if (hasNewUnreadLoginMsg) {
      unreadLoginMessages.forEach((m) => lastAutoPopupMessageIdsRef.current.add(m.id));
      setIsLoginMessagesModalOpen(true);
    }
  }, [currentUser?.id, settings?.enableUserMessaging, unreadLoginMessages]);

  // 0. Dedicated Customer Public Web Invoice view (Zero login required for customers)
  if (publicInvoiceToken) {
    return (
      <Suspense fallback={<LazySectionFallback />}>
        <PublicWebInvoiceView
          token={publicInvoiceToken}
          onBackToApp={() => {
            window.history.pushState({}, '', '/');
            setPublicInvoiceToken(null);
          }}
        />
      </Suspense>
    );
  }

  // 0.1 Dedicated Standalone Live Preview in separate window / browser tab
  if (isStandalonePreview) {
    return (
      <Suspense fallback={<LazySectionFallback />}>
        <StandaloneLivePreviewView
          onBackToApp={() => {
            window.history.pushState({}, '', '/');
            setIsStandalonePreview(false);
          }}
        />
      </Suspense>
    );
  }

  // MANDATORY AUTHENTICATION: Prompt for username and password when opening the application
  if (!currentUser) {
    return (
      <div className="relative">
        {toastMessage && (
          <div className="no-print fixed bottom-6 right-6 z-50 flex items-center gap-2.5 bg-slate-900 text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-xl border border-slate-700 animate-bounce max-w-[90vw]">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}
        <LoginScreen
          settings={settings}
          users={users}
          onLoginSuccess={handleLoginSuccess}
        />
        <ConfirmDialogHost />
      </div>
    );
  }

  if (currentUser.mustChangePassword) {
    return (
      <div className="relative">
        <ForcePasswordChangeScreen
          currentUser={currentUser}
          onPasswordChanged={(updatedUser) => {
            const normalized = StorageService.setCurrentUser({
              ...updatedUser,
              mustChangePassword: false,
            });
            setCurrentUser(normalized);
            setUsers((prev) =>
              prev.map((u) => (u.id === normalized.id ? { ...u, ...normalized } : u))
            );
            showToast('رمز عبور شما با موفقیت به‌روزرسانی شد.');
          }}
          onLogout={handleLogout}
        />
        <ConfirmDialogHost />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100/70 dark:bg-slate-950 text-slate-800 dark:text-slate-100 flex flex-row selection:bg-emerald-500 selection:text-white transition-colors duration-200">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="no-print fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-50 flex items-center gap-2.5 bg-slate-900 text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-xl border border-slate-700 animate-bounce max-w-[90vw]">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Main App Navigation Sidebar (Desktop sticky & Mobile Drawer) */}
      <Sidebar
        settings={settings}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        inventorySubTab={inventorySubTab}
        onSelectInventorySubTab={(sub) => setInventorySubTab(sub)}
        lowStockCount={lowStockCount}
        pendingInboundCount={pendingInboundCount}
        pendingExitSlipCount={pendingExitSlipCount}
        unreadMessagesCount={unreadMessages.length}
        currentUser={currentUser}
        users={users}
        onSwitchUser={handleSwitchUser}
        onRequestLogin={handleRequestLogin}
        onLogout={handleLogout}
        onOpenNewInvoice={() => {
          setEditingInvoice(null);
          setPreselectedCustomerForInvoice(null);
          setActiveTab('new-invoice');
        }}
        onOpenSettings={() => {
          if (currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin) {
            setIsSettingsOpen(true);
          }
        }}
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        isCollapsedDesktop={isDesktopSidebarCollapsed}
        onToggleCollapseDesktop={handleToggleDesktopSidebarCollapse}
      />

      {/* Main Application Area (Header + Content Views + Modals) */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        {/* Main App Header */}
        <Header
          settings={settings}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          lowStockCount={lowStockCount}
          unreadMessagesCount={unreadMessages.length}
          currentUser={currentUser || undefined}
          users={users}
          onSwitchUser={handleSwitchUser}
          onRequestLogin={handleRequestLogin}
          onLogout={handleLogout}
          onOpenNewInvoice={() => {
            setEditingInvoice(null);
            setPreselectedCustomerForInvoice(null);
            setActiveTab('new-invoice');
          }}
          onOpenSettings={() => {
            if (currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin) {
              setIsSettingsOpen(true);
            }
          }}
          onToggleSidebar={handleToggleSidebar}
        />

      {/* Main Body Content View - Consistent Layout & Padding Across All Tabs */}
      <main className={`flex-1 max-w-7xl w-full mx-auto ${
        activeTab === 'new-invoice'
          ? 'pb-16 sm:pb-12 px-2 sm:px-6 lg:px-8 pt-2 sm:pt-6 flex flex-col'
          : 'pb-24 sm:pb-12 px-3 sm:px-6 lg:px-8 pt-3 sm:pt-6'
      }`}>
        <OfflineIndicator />

        {activeTab === 'dashboard' && isTabPermitted('dashboard', currentUser, settings) && (
          <QuickDashboard
            products={products}
            invoices={invoices}
            customers={customers}
            purchaseInvoices={purchaseInvoices}
            inboundReceipts={inboundReceipts}
            transactions={customerTransactions}
            settings={settings}
            currentUser={currentUser}
            onNavigate={(tab) => {
              if (tab === 'direct-transfers' || tab === 'inbound-receipts' || tab === 'exit-slips') {
                if (
                  (tab !== 'direct-transfers' || settings?.enableDirectTransfers !== false) &&
                  isTabPermitted('inventory', currentUser, settings)
                ) {
                  setInventorySubTab(tab);
                  setActiveTab('inventory');
                }
              } else if (isTabPermitted(tab, currentUser, settings)) {
                if (tab === 'inventory') {
                  setInventorySubTab(isWarehouseUser(currentUser) ? 'exit-slips' : 'items');
                }
                setActiveTab(tab);
              }
            }}
            onNewInvoice={() => {
              if (currentUser?.permissions.canCreateInvoice) {
                setEditingInvoice(null);
                setPreselectedCustomerForInvoice(null);
                setActiveTab('new-invoice');
              }
            }}
            onViewInvoice={(inv) => setViewingInvoice(inv)}
            onOpenSettings={() => {
              if (currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin) {
                setIsSettingsOpen(true);
              }
            }}
            onUpdateSettings={handleSaveSettings}
            onLogout={handleLogout}
            onRequestLogin={handleRequestLogin}
            onSaveTransaction={handleSaveCustomerTransaction}
          />
        )}

        <Suspense fallback={<LazySectionFallback />}>
        {activeTab === 'new-invoice' && isTabPermitted('new-invoice', currentUser, settings) && (
          <InvoiceBuilder
            key={
              editingInvoice
                ? `edit-${editingInvoice.id}`
                : preselectedCustomerForInvoice
                ? `new-invoice-cust-${preselectedCustomerForInvoice.id}`
                : 'new-invoice'
            }
            products={products}
            customers={customers}
            settings={settings}
            editingInvoice={editingInvoice}
            initialCustomer={editingInvoice ? null : preselectedCustomerForInvoice}
            currentUser={currentUser || undefined}
            onToggleSidebar={handleToggleSidebar}
            onSaveInvoice={handleSaveInvoice}
            onUpdateInvoice={handleUpdateInvoice}
            onAddNewCustomer={handleAddNewCustomerQuick}
            onSaveProduct={handleSaveProduct}
            onBulkUpdateProducts={handleBulkUpdateProducts}
            onCancel={() => {
              setEditingInvoice(null);
              setPreselectedCustomerForInvoice(null);
              setActiveTab(getDefaultTabForUser(currentUser, settings));
            }}
          />
        )}

        {activeTab === 'invoices' && isTabPermitted('invoices', currentUser, settings) && (
          <InvoicesList
            invoices={invoices}
            products={products}
            customers={customers}
            customerTransactions={customerTransactions}
            purchaseInvoices={purchaseInvoices}
            settings={settings}
            currentUser={currentUser || undefined}
            onViewInvoice={(inv) => setViewingInvoice(inv)}
            onEditInvoice={isReadOnlyUser(currentUser) ? undefined : handleStartEditInvoice}
            onDeleteInvoice={handleDeleteInvoice}
            onReturnInvoiceToStock={handleReturnInvoiceToStock}
            onUpdatePaymentStatus={handleUpdatePaymentStatus}
            onNewInvoice={() => {
              if (!isReadOnlyUser(currentUser) && currentUser?.permissions.canCreateInvoice) {
                setEditingInvoice(null);
                setPreselectedCustomerForInvoice(null);
                setActiveTab('new-invoice');
              }
            }}
            onConvertProforma={handleConvertProforma}
            onOpenShareLinkModal={
              isReadOnlyUser(currentUser) || settings?.webInvoiceEnabled === false
                ? undefined
                : (inv) => setAppShareLinkInvoice(inv)
            }
            onBatchUpdatePaymentStatus={handleBatchUpdatePaymentStatus}
          />
        )}

        {activeTab === 'purchases' && isTabPermitted('purchases', currentUser, settings) && (
          <PurchaseInvoiceManager
            purchaseInvoices={purchaseInvoices}
            inboundReceipts={inboundReceipts}
            products={products}
            customers={customers}
            invoices={invoices}
            transactions={customerTransactions}
            settings={settings}
            currentUser={currentUser || undefined}
            onSavePurchaseInvoice={handleSavePurchaseInvoice}
            onDeletePurchaseInvoice={handleDeletePurchaseInvoice}
            onNavigateToWarehouseReceipt={(receiptId) => {
              setSelectedInboundReceiptId(receiptId);
              setInventorySubTab('inbound-receipts');
              setActiveTab('inventory');
            }}
          />
        )}

        {activeTab === 'inventory' && isTabPermitted('inventory', currentUser, settings) && (
          <ErrorBoundary fallbackTitle="خطا در بخش انبارداری و حواله‌ها">
            <InventoryManager
              products={products}
              movements={movements}
              invoices={invoices}
              purchaseInvoices={purchaseInvoices}
              inboundReceipts={inboundReceipts}
              settings={settings}
              currentUser={currentUser || undefined}
              onSaveProduct={handleSaveProduct}
              onDeleteProduct={handleDeleteProduct}
              onAdjustStock={handleAdjustStock}
              onImportProducts={handleImportProducts}
              onRefreshProducts={() => setProducts(StorageService.getProducts())}
              onConfirmInboundReceipt={handleConfirmInboundReceipt}
              onCreatePurchaseFromReceipt={handleCreatePurchaseFromReceipt}
              onDeleteInboundReceipt={handleDeleteInboundReceipt}
              selectedInboundReceiptId={selectedInboundReceiptId}
              initialSubTab={inventorySubTab}
              onSubTabChange={setInventorySubTab}
              onUpdateSettings={handleSaveSettings}
              onToast={showToast}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'customers' && isTabPermitted('customers', currentUser, settings) && (
          <CustomersManager
            customers={customers}
            invoices={invoices}
            purchaseInvoices={purchaseInvoices}
            transactions={customerTransactions}
            settings={settings}
            currentUser={currentUser || undefined}
            onSaveCustomer={handleSaveCustomer}
            onDeleteCustomer={handleDeleteCustomer}
            onSelectCustomerForInvoice={handleSelectCustomerForInvoice}
            onImportCustomers={handleImportCustomers}
            onBatchUpdatePaymentStatus={handleBatchUpdatePaymentStatus}
            onSaveTransaction={handleSaveCustomerTransaction}
            onDeleteTransaction={handleDeleteCustomerTransaction}
            onViewInvoice={(inv) => setViewingInvoice(inv)}
            onEditInvoice={isReadOnlyUser(currentUser) ? undefined : handleStartEditInvoice}
            onDeleteInvoice={handleDeleteInvoice}
            onUpdatePaymentStatus={handleUpdatePaymentStatus}
            onUpdatePurchaseInvoice={(updatedPi) => {
              if (isReadOnlyUser(currentUser)) return;
              const prevPi = purchaseInvoices.find((p) => p.id === updatedPi.id);
              StorageService.savePurchaseInvoice(updatedPi);
              setPurchaseInvoices(StorageService.getPurchaseInvoices());
              showToast(`وضعیت پرداخت فاکتور خرید «${updatedPi.invoiceNumber}» بروزرسانی شد.`);

              const liveSettings = StorageService.getSettings() || settings;
              if (liveSettings.telegramBotEnabled && liveSettings.telegramAutoSendSupplierPayment !== false) {
                const oldPaid =
                  prevPi?.paymentStatus === 'paid'
                    ? prevPi.finalTotal
                    : prevPi?.paymentStatus === 'unpaid'
                    ? 0
                    : Math.max(0, prevPi?.paidAmount || 0);
                const newPaid =
                  updatedPi.paymentStatus === 'paid'
                    ? updatedPi.finalTotal
                    : updatedPi.paymentStatus === 'unpaid'
                    ? 0
                    : Math.max(0, updatedPi.paidAmount || 0);
                const paidDelta = Math.max(0, newPaid - oldPaid);
                if (paidDelta > 0) {
                  autoSendSupplierPaymentReportToTelegram(
                    {
                      supplierName: updatedPi.supplierName,
                      supplierPhone: updatedPi.supplierPhone,
                      amount: paidDelta,
                      paymentMethod: updatedPi.paymentMethod,
                      trackingNumber: updatedPi.transferDescription,
                      chequeDueDate: updatedPi.chequeDueDate,
                      invoiceNumber: updatedPi.invoiceNumber,
                      date: getCurrentJalaliDate(),
                      title: `پرداخت / تسویه فاکتور خرید ${updatedPi.invoiceNumber}`,
                      notes: updatedPi.notes,
                      recordedBy: currentUser?.fullName || currentUser?.username || 'مدیر سیستم',
                    },
                    liveSettings,
                    {
                      onSuccess: (msg) => showToast(msg || '✈️ رسید پرداخت به تامین‌کننده به تلگرام ارسال گردید.'),
                      onError: (err) => showToast('⚠️ خطا در ارسال رسید پرداخت به تلگرام: ' + err),
                    }
                  ).catch((err) => console.warn('[Telegram Auto-Send] Customer ledger purchase settlement error:', err));
                }
              }
            }}
          />
        )}

        {activeTab === 'payments' && isTabPermitted('payments', currentUser, settings) && (
          <ErrorBoundary fallbackTitle="خطا در بخش دریافت و پرداخت مشتریان">
            <CustomerPaymentsLedger
              customers={customers}
              products={products}
              invoices={invoices}
              purchaseInvoices={purchaseInvoices}
              transactions={customerTransactions}
              settings={settings}
              currentUser={currentUser || undefined}
              onSaveTransaction={handleSaveCustomerTransaction}
              onDeleteTransaction={handleDeleteCustomerTransaction}
              onViewInvoice={(inv) => setViewingInvoice(inv)}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'reports' && isTabPermitted('reports', currentUser, settings) && (
          <ReportsDashboard
            products={products}
            invoices={invoices}
            purchaseInvoices={purchaseInvoices}
            customers={customers}
            transactions={customerTransactions}
            settings={settings}
            currentUser={currentUser || undefined}
            onOpenNewInvoice={() => {
              if (currentUser?.permissions.canCreateInvoice) {
                setEditingInvoice(null);
                setPreselectedCustomerForInvoice(null);
                setActiveTab('new-invoice');
              }
            }}
            onOpenInventory={() => {
              if (isTabPermitted('inventory', currentUser, settings)) {
                setActiveTab('inventory');
              }
            }}
            onViewInvoice={(inv) => setViewingInvoice(inv)}
          />
        )}

        {activeTab === 'messages' && isTabPermitted('messages', currentUser, settings) && (
          <ErrorBoundary fallbackTitle="خطا در بخش پیام‌رسان داخلی کاربران">
            <MessagesCenter
              currentUser={currentUser}
              settings={settings}
              messages={userMessages}
              recipients={messageRecipients}
              composeRequest={composeMessageRequest}
              onClearComposeRequest={() => setComposeMessageRequest(null)}
              onToast={showToast}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'admin' && isTabPermitted('admin', currentUser, settings) && (
          <AdminPanel
            settings={settings}
            products={products}
            customers={customers}
            invoices={invoices}
            movements={movements}
            users={users}
            currentUser={currentUser || undefined}
            onAddUser={handleAddUser}
            onUpdateUser={handleUpdateUser}
            onDeleteUser={handleDeleteUser}
            onSwitchUser={handleSwitchUser}
            onSaveSettings={handleSaveSettings}
            onReloadData={() => loadData(true)}
            onNavigateToTab={(tab) => {
              if (isTabPermitted(tab, currentUser, settings)) {
                setActiveTab(tab);
              }
            }}
            onSendMessageToUser={(targetUser) => {
              if (!isTabPermitted('messages', currentUser, settings)) {
                showToast('ماژول پیام‌رسان داخلی غیرفعال است.');
                return;
              }
              setComposeMessageRequest({
                recipientType: 'specific',
                recipientIds: [targetUser.id],
                nonce: Date.now(),
              });
              setActiveTab('messages');
            }}
          />
        )}
        </Suspense>

        {/* Fallback unauthorized notice if a tab is not permitted for this user */}
        {!isTabPermitted(activeTab, currentUser, settings) && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-amber-200/90 dark:border-amber-800/60 shadow-sm text-center max-w-lg mx-auto my-12">
            <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto mb-4">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-1.5">
              عدم دسترسی به این بخش از سیستم
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-6">
              سمت شما در سیستم «<b className="text-slate-800 dark:text-slate-200">{currentUser.roleTitle || currentUser.role}</b>» است و دسترسی لازم برای این صفحه تعریف نشده است.
            </p>
            <button
              type="button"
              id="restricted-tab-redirect-btn"
              onClick={() => setActiveTab(getDefaultTabForUser(currentUser, settings))}
              className="bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white text-xs font-bold px-5 py-2.5 rounded-xl cursor-pointer shadow-sm transition-all"
            >
              انتقال به بخش پیش‌فرض و مجاز
            </button>
          </div>
        )}
      </main>

      {/* Printable Invoice Modal */}
      {viewingInvoice && (
        <Suspense fallback={<LazySectionFallback />}>
          <InvoiceViewModal
            invoice={viewingInvoice}
            settings={settings}
            onClose={() => setViewingInvoice(null)}
            onEditInvoice={
              !isReadOnlyUser(currentUser) && (currentUser?.role === 'admin' || currentUser?.permissions.canCreateInvoice)
                ? handleStartEditInvoice
                : undefined
            }
            onConvertProforma={
              !isReadOnlyUser(currentUser) && (currentUser?.role === 'admin' || currentUser?.permissions.canCreateInvoice)
                ? (inv) => {
                    const success = handleConvertProforma(inv);
                    if (success !== false) {
                      setViewingInvoice(null);
                    }
                  }
                : undefined
            }
          />
        </Suspense>
      )}

      {/* Settings & Quick Branding Modal */}
      {isSettingsOpen && (currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin) && (
        <Suspense fallback={null}>
          <SettingsModal
            settings={settings}
            isOpen={isSettingsOpen}
            onClose={() => setIsSettingsOpen(false)}
            onSaveSettings={handleSaveSettings}
            onReloadData={() => loadData(true)}
            onNavigateToAdminSection={(section) => {
              try {
                localStorage.setItem('sepehr_admin_active_section', section);
              } catch {}
              setActiveTab('admin');
              window.dispatchEvent(
                new CustomEvent('sepehr-admin-navigate-section', { detail: section })
              );
              setIsSettingsOpen(false);
            }}
          />
        </Suspense>
      )}

      {/* Purchase Invoice Modal triggered from Verified Inbound Receipt */}
      {purchaseDraftFromReceipt && canUserCreatePurchase(currentUser) && (
        <Suspense fallback={null}>
          <NewPurchaseInvoiceModal
            products={products}
            settings={settings}
            currentUser={currentUser || undefined}
            sourceInboundReceipt={purchaseDraftFromReceipt}
            onClose={() => setPurchaseDraftFromReceipt(null)}
            onSavePurchase={(savedInv, savedRec, newProds, updatedProds) => {
              handleSavePurchaseInvoice(savedInv, savedRec, newProds, updatedProds);
              setPurchaseDraftFromReceipt(null);
            }}
          />
        </Suspense>
      )}

      {/* Password Authentication Modal */}
      {isLoginModalOpen && (
        <UserLoginModal
          isOpen={isLoginModalOpen}
          onClose={() => {
            setIsLoginModalOpen(false);
            setLoginTargetUser(null);
          }}
          onLoginSuccess={handleLoginSuccess}
          users={users}
          targetUser={loginTargetUser}
          currentUser={currentUser || undefined}
        />
      )}

      {/* Invoice Public Web Share Link Modal */}
      {appShareLinkInvoice && (
        <InvoiceShareLinkModal
          isOpen={!!appShareLinkInvoice}
          invoice={appShareLinkInvoice}
          settings={settings}
          onClose={() => setAppShareLinkInvoice(null)}
          onUpdateInvoice={(updated) => {
            setAppShareLinkInvoice(updated);
            setInvoices((prev) => prev.map((inv) => (inv.id === updated.id ? updated : inv)));
          }}
        />
      )}

      {/* Automatic Login Messages Popup */}
      {settings?.enableUserMessaging !== false && (
        <LoginMessagesModal
          isOpen={isLoginMessagesModalOpen}
          currentUser={currentUser}
          messages={unreadLoginMessages}
          canSend={canCurrentUserSendMessages(currentUser, settings)}
          onMarkRead={async (messageId) => {
            const res = await markUserMessageRead(messageId);
            if (!res.success && res.message) {
              showToast(res.message);
            }
          }}
          onMarkAllRead={async () => {
            const res = await markAllUserMessagesRead();
            if (res.success) {
              setIsLoginMessagesModalOpen(false);
              showToast('همه پیغام‌های ورود تایید شدند.');
            } else if (res.message) {
              showToast(res.message);
            }
          }}
          onReply={(msg) => {
            setIsLoginMessagesModalOpen(false);
            markUserMessageRead(msg.id).catch(() => {});
            setComposeMessageRequest({
              recipientType: 'specific',
              recipientIds: msg.senderId ? [msg.senderId] : [],
              title: msg.title?.startsWith('پاسخ:') ? msg.title : `پاسخ: ${msg.title || 'پیام'}`,
              replyToMessageId: msg.id,
              replyToTitle: msg.title || msg.body.slice(0, 60),
              nonce: Date.now(),
            });
            setActiveTab('messages');
          }}
          onOpenMessagesCenter={() => {
            setIsLoginMessagesModalOpen(false);
            setActiveTab('messages');
          }}
          onDismissForSession={() => {
            setIsLoginMessagesModalOpen(false);
          }}
        />
      )}

      {/* Mobile Floating PWA Install Widget (Shown only on mobile for 7 seconds) */}
      <MobileFloatingPWAInstall />

      {/* Mobile Bottom Navigation Bar */}
      <MobileBottomNav
        settings={settings}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        lowStockCount={lowStockCount}
        unreadMessagesCount={unreadMessages.length}
        currentUser={currentUser || undefined}
        onNewInvoice={() => {
          setEditingInvoice(null);
          setPreselectedCustomerForInvoice(null);
          setActiveTab('new-invoice');
        }}
        onLogout={handleLogout}
        onOpenSidebar={() => setIsMobileSidebarOpen(true)}
        onOpenSettings={() => {
          if (currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin) {
            setIsSettingsOpen(true);
          }
        }}
        onOpenDirectTransfers={() => {
          if (
            settings?.enableDirectTransfers !== false &&
            isTabPermitted('inventory', currentUser, settings)
          ) {
            setInventorySubTab('direct-transfers');
            setActiveTab('inventory');
          }
        }}
      />
      </div>
      <ConfirmDialogHost />
    </div>
  );
}
