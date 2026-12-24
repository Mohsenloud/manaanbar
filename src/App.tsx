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

  // 1. INVOICE SAVE WITH AUTOMATIC STOCK DEDUCTION (پیش‌فاکتورها کسر از انبار ندارند)
  const handleSaveInvoice = (newInvoice: Invoice, shouldPrint: boolean) => {
    if (currentUser && !canUserCreateSalesInvoice(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز صدور فاکتور فروش را ندارد.');
      return;
    }
    const activeUserForInvoice = currentUser || StorageService.getLoggedInUser();
    const activeCreatorFields = getCreatorFieldsFromUser(activeUserForInvoice);
    const enrichedNewInvoice: Invoice = {
      ...newInvoice,
      createdById: newInvoice.createdById || activeCreatorFields.createdById,
      createdByName: newInvoice.createdByName || activeCreatorFields.createdByName,
      createdByRole: newInvoice.createdByRole || activeCreatorFields.createdByRole,
      createdByPhone: newInvoice.createdByPhone || activeCreatorFields.createdByPhone,
      createdByUsername: newInvoice.createdByUsername || activeCreatorFields.createdByUsername,
    };

    // 1. Update Invoices list
    const updatedInvoices = [enrichedNewInvoice, ...invoices];
    setInvoices(updatedInvoices);

    let currentProducts = [...products];
    let updatedMovements = [...movements];
    const newMovements: StockMovement[] = [];
    const skippedVariantProducts: string[] = [];
    const today = getCurrentJalaliDate();

    // 2. If auto-deduct is enabled and NOT a proforma, decrement inventory stock and record movements
    if (settings.autoDeductStock !== false && !newInvoice.isProforma) {
      newInvoice.items.forEach((item) => {
        if (!item.productId || isServiceItem(item, currentProducts)) return;
        const qty = Number(item.quantity) || 0;
        if (qty <= 0) return;
        const prodIndex = currentProducts.findIndex((p) => p.id === item.productId);
        if (prodIndex === -1) return;

        const prod = currentProducts[prodIndex];
        const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
        let updatedVariants = hasVariants ? [...(prod.variants || [])] : undefined;
        let matchedVariantName = '';
        let matchedVariantId: string | undefined;
        let appliedDelta = 0;

        if (hasVariants && updatedVariants) {
          const vIdx = resolveProductVariantIndex(updatedVariants, item.variantId, item.variantName);
          if (vIdx === -1) {
            if (!skippedVariantProducts.includes(prod.name)) {
              skippedVariantProducts.push(prod.name);
            }
            return;
          }
          const targetVar = updatedVariants[vIdx];
          const oldVarStock = Number(targetVar.stock) || 0;
          const rawVarStock = oldVarStock - qty;
          const newVarStock = settings.allowNegativeStock ? rawVarStock : Math.max(0, rawVarStock);
          appliedDelta = newVarStock - oldVarStock;
          matchedVariantId = targetVar.id;
          matchedVariantName = targetVar.name;
          updatedVariants[vIdx] = { ...targetVar, stock: newVarStock };
        }

        const oldProdStock = Number(prod.stock) || 0;
        const rawProdStock = oldProdStock - qty;
        const newStock =
          hasVariants && updatedVariants
            ? updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0)
            : settings.allowNegativeStock
            ? rawProdStock
            : Math.max(0, rawProdStock);

        if (!hasVariants) {
          appliedDelta = newStock - oldProdStock;
        }

        currentProducts[prodIndex] = {
          ...prod,
          variants: hasVariants ? updatedVariants : undefined,
          stock: newStock,
          updatedAt: today,
        };

        if (appliedDelta !== 0) {
          const variantLabel = matchedVariantName ? ` (${matchedVariantName})` : '';
          newMovements.push({
            id: `mov-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            productId: prod.id,
            productName: `${prod.name}${variantLabel}`,
            variantId: matchedVariantId,
            variantName: matchedVariantName || undefined,
            type: 'sale',
            quantity: appliedDelta,
            remainingStock: newStock,
            invoiceId: newInvoice.id,
            invoiceNumber: newInvoice.invoiceNumber,
            date: today,
            note: `کسر بابت فاکتور فروش شماره ${newInvoice.invoiceNumber}${matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''}`,
          });
        }
      });

      setProducts(currentProducts);
      updatedMovements = [...newMovements, ...movements];
      setMovements(updatedMovements);
    }

    // Atomic transaction save (invoices + products + movements + exitSlipLogs in ONE unified payload)
    StorageService.saveInvoiceTransaction({
      invoices: updatedInvoices,
      products: settings.autoDeductStock !== false && !newInvoice.isProforma ? currentProducts : undefined,
      movements: settings.autoDeductStock !== false && !newInvoice.isProforma && newMovements.length > 0 ? updatedMovements : undefined,
    });

    const hasGoods = hasPhysicalGoods(newInvoice, currentProducts);
    const savedInvoice = StorageService.getInvoices().find((inv) => inv.id === newInvoice.id) || enrichedNewInvoice;
    const assignedSlipLog = !newInvoice.isProforma && hasGoods ? (StorageService.getExitSlipLogs()[newInvoice.id] || savedInvoice.exitSlip || null) : null;

    const variantWarnSuffix =
      skippedVariantProducts.length > 0
        ? ` (⚠️ تنوع نامشخص برای: ${skippedVariantProducts.join('، ')} — موجودی تغییر نکرد)`
        : '';

    if (newInvoice.isProforma) {
      showToast(`پیش‌فاکتور شماره ${newInvoice.invoiceNumber} با موفقیت ثبت شد (بدون کسر از موجودی انبار).`);
    } else if (!hasGoods) {
      showToast(`فاکتور خدمات شماره ${newInvoice.invoiceNumber} با موفقیت ثبت شد (بدون نیاز به حواله خروج انبار).`);
    } else {
      showToast(
        (assignedSlipLog?.slipNumber
          ? `فاکتور شماره ${newInvoice.invoiceNumber} ثبت و حواله خروج (${assignedSlipLog.slipNumber}) صادر شد.`
          : `فاکتور شماره ${newInvoice.invoiceNumber} با موفقیت ثبت و از انبار کسر شد.`) + variantWarnSuffix
      );
    }

    // ارسال خودکار گزارش متنی یا فایل فاکتور / حواله خروج به تلگرام
    const liveSettings = StorageService.getSettings() || settings;
    if (liveSettings.telegramBotEnabled) {
      const isBothMode = liveSettings.telegramSendMode === 'both';
      const isFileMode = liveSettings.telegramSendMode === 'pdf_with_caption' || (liveSettings.telegramSendMode as string) === 'file';
      const modeLabel = isBothMode ? 'فایل PDF و متن' : isFileMode ? 'فایل PDF' : 'گزارش متنی';

      if (savedInvoice.isProforma) {
        const shouldSendProforma = liveSettings.telegramAutoSendProforma ?? (liveSettings.telegramAutoSendOnlyConfirmed === false);
        if (shouldSendProforma) {
          autoSendInvoiceReportToTelegram(savedInvoice, liveSettings, {
            onStart: () => showToast(`در حال ارسال ${modeLabel} پیش‌فاکتور به تلگرام...`),
            onSuccess: (msg) => showToast(msg || `✈️ ${modeLabel} پیش‌فاکتور به تلگرام ارسال گردید.`),
            onError: (err) => showToast('⚠️ خطا در ارسال پیش‌فاکتور به تلگرام: ' + err),
          });
        }
      } else {
        if (liveSettings.telegramAutoSendInvoice) {
          autoSendInvoiceReportToTelegram(savedInvoice, liveSettings, {
            onStart: () => showToast(`در حال ارسال ${modeLabel} فاکتور فروش به تلگرام...`),
            onSuccess: (msg) => showToast(msg || `✈️ ${modeLabel} فاکتور فروش به تلگرام ارسال گردید.`),
            onError: (err) => showToast('⚠️ خطا در ارسال فاکتور به تلگرام: ' + err),
          });
        }
        const shouldSendExitIssue =
          liveSettings.telegramAutoSendExitSlipIssue ??
          (Boolean(liveSettings.telegramAutoSendExitSlip) && liveSettings.telegramAutoSendOnlyConfirmed === false);
        if (hasGoods && shouldSendExitIssue) {
          autoSendExitSlipReportToTelegram(savedInvoice, assignedSlipLog, false, liveSettings, currentUser || undefined, {
            onStart: () => showToast('در حال ارسال گزارش صدور حواله خروج به تلگرام...'),
            onSuccess: (msg) => showToast(msg || '✈️ گزارش صدور حواله خروج به تلگرام ارسال شد.'),
            onError: (err) => showToast('⚠️ خطا در ارسال حواله خروج به تلگرام: ' + err),
          });
        }
      }
    }

    // Log user activity
    StorageService.logActivity({
      category: 'sales',
      actionType: savedInvoice.isProforma ? 'create_proforma' : 'create_invoice',
      actionTitle: savedInvoice.isProforma ? 'صدور پیش‌فاکتور' : 'صدور فاکتور فروش',
      details: `${savedInvoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} شماره ${savedInvoice.invoiceNumber} (${savedInvoice.items.length} قلم) به مبلغ ${savedInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency} برای مشتری «${savedInvoice.customerName}»${assignedSlipLog?.slipNumber ? ` — حواله خروج: ${assignedSlipLog.slipNumber}` : ''}`,
      severity: 'info',
      entityType: 'invoice',
      entityId: savedInvoice.id,
      entityLabel: `#${savedInvoice.invoiceNumber} (${savedInvoice.customerName})`,
      metadata: {
        invoiceNumber: savedInvoice.invoiceNumber,
        exitSlipNumber: assignedSlipLog?.slipNumber || null,
        customerName: savedInvoice.customerName,
        itemsCount: savedInvoice.items.length,
        subtotal: savedInvoice.subtotal,
        discount: savedInvoice.totalDiscount,
        taxAmount: savedInvoice.taxAmount,
        finalTotal: savedInvoice.finalTotal,
        paidAmount: savedInvoice.paidAmount,
        paymentStatus: savedInvoice.paymentStatus,
        paymentMethod: savedInvoice.paymentMethod,
        isProforma: Boolean(savedInvoice.isProforma),
      },
    });

    if (shouldPrint) {
      setViewingInvoice(savedInvoice);
    }

    setPreselectedCustomerForInvoice(null);
    setActiveTab('invoices');
  };

  // 1.0 EDIT INVOICE & PROFORMA (ویرایش فاکتور و پیش‌فاکتور)
  const handleStartEditInvoice = (invoice: Invoice) => {
    if (currentUser && currentUser.role !== 'admin' && !currentUser.permissions.canCreateInvoice) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ویرایش فاکتور فروش را ندارد.');
      return;
    }
    setPreselectedCustomerForInvoice(null);
    setEditingInvoice(invoice);
    setActiveTab('new-invoice');
  };

  const handleUpdateInvoice = (originalInvoice: Invoice, updatedInvoice: Invoice, shouldPrint: boolean) => {
    if (currentUser && !canUserCreateSalesInvoice(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ویرایش فاکتور فروش را ندارد.');
      return;
    }
    const today = getCurrentJalaliDate();
    let currentProducts = [...products];

    // If auto-deduct stock is enabled, adjust inventory stock based on quantity changes
    const skippedVariantProducts: string[] = [];
    if (settings.autoDeductStock !== false) {
      const newMovements: StockMovement[] = [];

      const applyItemStockDelta = (
        productId: string,
        variantId: string | undefined,
        variantName: string | undefined,
        qtySoldDelta: number,
        reasonPrefix: string
      ) => {
        if (!productId || qtySoldDelta === 0) return;
        const prodIndex = currentProducts.findIndex((p) => p.id === productId);
        if (prodIndex === -1) return;
        const prod = currentProducts[prodIndex];
        const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
        let updatedVariants = hasVariants ? [...(prod.variants || [])] : undefined;
        let matchedVariantId: string | undefined;
        let matchedVariantName = '';
        let appliedDelta = 0;

        if (hasVariants && updatedVariants) {
          const vIdx = resolveProductVariantIndex(updatedVariants, variantId, variantName);
          if (vIdx === -1) {
            if (!skippedVariantProducts.includes(prod.name)) {
              skippedVariantProducts.push(prod.name);
            }
            return;
          }
          const targetVar = updatedVariants[vIdx];
          const oldVarStock = Number(targetVar.stock) || 0;
          const rawVarStock = oldVarStock - qtySoldDelta;
          const newVarStock = settings.allowNegativeStock ? rawVarStock : Math.max(0, rawVarStock);
          appliedDelta = newVarStock - oldVarStock;
          matchedVariantId = targetVar.id;
          matchedVariantName = targetVar.name;
          updatedVariants[vIdx] = { ...targetVar, stock: newVarStock };
        }

        const oldProdStock = Number(prod.stock) || 0;
        const rawProdStock = oldProdStock - qtySoldDelta;
        const newStock =
          hasVariants && updatedVariants
            ? updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0)
            : settings.allowNegativeStock
            ? rawProdStock
            : Math.max(0, rawProdStock);

        if (!hasVariants) {
          appliedDelta = newStock - oldProdStock;
        }

        currentProducts[prodIndex] = {
          ...prod,
          variants: hasVariants ? updatedVariants : undefined,
          stock: newStock,
          updatedAt: today,
        };

        if (appliedDelta !== 0) {
          const variantLabel = matchedVariantName ? ` (${matchedVariantName})` : '';
          newMovements.push({
            id: `mov-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            productId: prod.id,
            productName: `${prod.name}${variantLabel}`,
            variantId: matchedVariantId,
            variantName: matchedVariantName || variantName || undefined,
            type: appliedDelta < 0 ? 'sale' : 'return',
            quantity: appliedDelta,
            remainingStock: newStock,
            invoiceId: updatedInvoice.id,
            invoiceNumber: updatedInvoice.invoiceNumber,
            date: today,
            note: `${reasonPrefix}${matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''}`,
          });
        }
      };

      if (!originalInvoice.isProforma && !updatedInvoice.isProforma) {
        // Both are regular invoices: compute stock differences per (productId, variantId)
        const keyMap = new Map<
          string,
          { productId: string; variantId?: string; variantName?: string; oldQty: number; newQty: number }
        >();

        originalInvoice.items.forEach((it) => {
          if (!it.productId || isServiceItem(it, currentProducts)) return;
          const key = `${it.productId}::${it.variantId || ''}`;
          const prev = keyMap.get(key) || {
            productId: it.productId,
            variantId: it.variantId,
            variantName: it.variantName,
            oldQty: 0,
            newQty: 0,
          };
          prev.oldQty += Number(it.quantity) || 0;
          keyMap.set(key, prev);
        });

        updatedInvoice.items.forEach((it) => {
          if (!it.productId || isServiceItem(it, currentProducts)) return;
          const key = `${it.productId}::${it.variantId || ''}`;
          const prev = keyMap.get(key) || {
            productId: it.productId,
            variantId: it.variantId,
            variantName: it.variantName,
            oldQty: 0,
            newQty: 0,
          };
          prev.newQty += Number(it.quantity) || 0;
          if (it.variantName) prev.variantName = it.variantName;
          keyMap.set(key, prev);
        });

        keyMap.forEach((entry) => {
          const diff = entry.newQty - entry.oldQty;
          if (diff !== 0) {
            const prod = currentProducts.find((p) => p.id === entry.productId);
            const unit = prod?.unit || 'عدد';
            applyItemStockDelta(
              entry.productId,
              entry.variantId,
              entry.variantName,
              diff,
              diff > 0
                ? `کسر بابت ویرایش فاکتور ${updatedInvoice.invoiceNumber} (افزایش ${diff} ${unit})`
                : `برگشت به انبار بابت ویرایش فاکتور ${updatedInvoice.invoiceNumber} (کاهش ${Math.abs(diff)} ${unit})`
            );
          }
        });
      } else if (originalInvoice.isProforma && !updatedInvoice.isProforma) {
        // Changed to official invoice during edit: deduct all physical items
        updatedInvoice.items.forEach((item) => {
          if (!item.productId || isServiceItem(item, currentProducts)) return;
          applyItemStockDelta(
            item.productId,
            item.variantId,
            item.variantName,
            Number(item.quantity) || 0,
            `کسر بابت تبدیل و ثبت فاکتور رسمی در ویرایش سند (${updatedInvoice.invoiceNumber})`
          );
        });
      } else if (!originalInvoice.isProforma && updatedInvoice.isProforma) {
        // Changed to proforma: restore all old physical items to stock
        originalInvoice.items.forEach((item) => {
          if (!item.productId || isServiceItem(item, currentProducts)) return;
          applyItemStockDelta(
            item.productId,
            item.variantId,
            item.variantName,
            -(Number(item.quantity) || 0),
            `برگشت به انبار بابت تبدیل فاکتور به پیش‌فاکتور در ویرایش`
          );
        });
      }

      let updatedMovements = [...movements];
      if (newMovements.length > 0) {
        setProducts(currentProducts);
        updatedMovements = [...newMovements, ...movements];
        setMovements(updatedMovements);
      }

      const updatedInvoices = invoices.map((inv) => (inv.id === updatedInvoice.id ? updatedInvoice : inv));
      setInvoices(updatedInvoices);

      StorageService.saveInvoiceTransaction({
        invoices: updatedInvoices,
        products: newMovements.length > 0 ? currentProducts : undefined,
        movements: newMovements.length > 0 ? updatedMovements : undefined,
      });
    } else {
      const updatedInvoices = invoices.map((inv) => (inv.id === updatedInvoice.id ? updatedInvoice : inv));
      setInvoices(updatedInvoices);
      StorageService.saveInvoiceTransaction({
        invoices: updatedInvoices,
      });
    }

    // حواله خروج به صورت اتمیک داخل saveInvoiceTransaction بروزرسانی و همگام‌سازی شده است
    const savedUpdatedInvoice = StorageService.getInvoices().find((inv) => inv.id === updatedInvoice.id) || updatedInvoice;

    setEditingInvoice(null);

    const editVariantWarn =
      skippedVariantProducts.length > 0
        ? ` (⚠️ تنوع نامشخص برای: ${skippedVariantProducts.join('، ')} — موجودی تغییر نکرد)`
        : '';
    showToast(`تغییرات ${updatedInvoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} شماره ${updatedInvoice.invoiceNumber} با موفقیت ثبت شد.${editVariantWarn}`);

    // ارسال خودکار گزارش یا فایل PDF فاکتور/پیش‌فاکتور ویرایش‌شده به تلگرام در صورت فعال بودن
    const liveSettings = StorageService.getSettings() || settings;
    const convertedFromProformaDuringEdit = Boolean(originalInvoice.isProforma && !savedUpdatedInvoice.isProforma);
    const shouldAutoSendEdited = savedUpdatedInvoice.isProforma
      ? Boolean(liveSettings.telegramBotEnabled && (liveSettings.telegramAutoSendProforma ?? (liveSettings.telegramAutoSendOnlyConfirmed === false)))
      : Boolean(
          liveSettings.telegramBotEnabled &&
            (liveSettings.telegramAutoSendInvoice ||
              (convertedFromProformaDuringEdit && liveSettings.telegramAutoSendOnProformaConvert !== false))
        );
    if (shouldAutoSendEdited) {
      autoSendInvoiceReportToTelegram(
        savedUpdatedInvoice,
        liveSettings,
        {
          onStart: () => showToast('در حال ارسال خودکار گزارش فاکتور به تلگرام...'),
          onSuccess: (msg) => showToast(msg || '✈️ گزارش فاکتور ویرایش‌شده با موفقیت به تلگرام ارسال شد.'),
          onError: (err) => showToast('⚠️ خطا در ارسال خودکار فاکتور به تلگرام: ' + err),
        },
        { forceProformaConvert: convertedFromProformaDuringEdit }
      );
    }

    if (convertedFromProformaDuringEdit && liveSettings.telegramBotEnabled) {
      const hasGoods = hasPhysicalGoods(savedUpdatedInvoice, currentProducts);
      const shouldSendExitIssue =
        liveSettings.telegramAutoSendExitSlipIssue ??
        (Boolean(liveSettings.telegramAutoSendExitSlip) && liveSettings.telegramAutoSendOnlyConfirmed === false);
      if (hasGoods && shouldSendExitIssue) {
        const assignedSlipLog = StorageService.getExitSlipLogs()[savedUpdatedInvoice.id] || savedUpdatedInvoice.exitSlip || null;
        autoSendExitSlipReportToTelegram(savedUpdatedInvoice, assignedSlipLog, false, liveSettings, currentUser || undefined, {
          onStart: () => showToast('در حال ارسال گزارش صدور حواله خروج به تلگرام...'),
          onSuccess: (msg) => showToast(msg || '✈️ گزارش صدور حواله خروج به تلگرام ارسال شد.'),
          onError: (err) => showToast('⚠️ خطا در ارسال حواله خروج به تلگرام: ' + err),
        });
      }
    }

    // Log user activity
    StorageService.logActivity({
      category: 'sales',
      actionType: savedUpdatedInvoice.isProforma ? 'edit_proforma' : 'edit_invoice',
      actionTitle: savedUpdatedInvoice.isProforma ? 'ویرایش پیش‌فاکتور' : 'ویرایش فاکتور فروش',
      details: `ویرایش ${savedUpdatedInvoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} شماره ${savedUpdatedInvoice.invoiceNumber} — مشتری: «${savedUpdatedInvoice.customerName}» | مبلغ قبلی: ${originalInvoice.finalTotal.toLocaleString('fa-IR')} ← جدید: ${savedUpdatedInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency}`,
      severity: 'warning',
      entityType: 'invoice',
      entityId: savedUpdatedInvoice.id,
      entityLabel: `#${savedUpdatedInvoice.invoiceNumber} (${savedUpdatedInvoice.customerName})`,
      metadata: {
        invoiceNumber: savedUpdatedInvoice.invoiceNumber,
        customerName: savedUpdatedInvoice.customerName,
        previousTotal: originalInvoice.finalTotal,
        newTotal: savedUpdatedInvoice.finalTotal,
        previousItemsCount: originalInvoice.items.length,
        newItemsCount: savedUpdatedInvoice.items.length,
        paymentStatus: savedUpdatedInvoice.paymentStatus,
      },
    });

    if (shouldPrint) {
      setViewingInvoice(savedUpdatedInvoice);
    }

    setActiveTab('invoices');
  };

  // 1.1 CONVERT PROFORMA TO OFFICIAL INVOICE (تبدیل پیش‌فاکتور به فاکتور قطعی و کسر از انبار)
  const handleConvertProforma = (proformaInvoice: Invoice, customInvoiceNumber?: string) => {
    if (currentUser && currentUser.role !== 'admin' && !currentUser.permissions.canCreateInvoice) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تبدیل پیش‌فاکتور به فاکتور فروش را ندارد.');
      return false;
    }
    const today = getCurrentJalaliDate();
    let convertedInvoice: Invoice;
    const finalNumber = customInvoiceNumber?.trim() || 
      (proformaInvoice.invoiceNumber.startsWith('PF-') 
        ? proformaInvoice.invoiceNumber.replace('PF-', 'INV-') 
        : StorageService.getNextInvoiceNumber(false));

    // Check stock warning if negative stock not allowed
    if (settings.autoDeductStock !== false && settings.allowNegativeStock === false) {
      const shortages: string[] = [];
      proformaInvoice.items.forEach((item) => {
        if (!item.productId || isServiceItem(item, products)) return;
        const prod = products.find((p) => p.id === item.productId);
        if (!prod) return;
        const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
        const vIdx = hasVariants && prod.variants
          ? resolveProductVariantIndex(prod.variants, item.variantId, item.variantName)
          : -1;
        const variant = vIdx !== -1 && prod.variants ? prod.variants[vIdx] : undefined;
        const currentStock = variant ? Number(variant.stock) || 0 : Number(prod.stock) || 0;
        if (currentStock < item.quantity) {
          shortages.push(`کالای "${item.productName}": موجودی فعلی ${currentStock} ${item.unit}، تعداد فاکتور ${item.quantity} ${item.unit}`);
        }
      });

      if (shortages.length > 0) {
        showToast(`خطای تبدیل: موجودی انبار کافی نیست و ثبت موجودی منفی در تنظیمات غیرفعال است.`);
        return false;
      }
    }

    // Deduct stock and record movements
    let currentProducts = [...products];
    const newMovements: StockMovement[] = [];
    const skippedVariantProducts: string[] = [];

    if (settings.autoDeductStock !== false) {
      proformaInvoice.items.forEach((item) => {
        if (!item.productId || isServiceItem(item, currentProducts)) return;
        const qty = Number(item.quantity) || 0;
        if (qty <= 0) return;
        const prodIndex = currentProducts.findIndex((p) => p.id === item.productId);
        if (prodIndex === -1) return;

        const prod = currentProducts[prodIndex];
        const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
        let updatedVariants = hasVariants ? [...(prod.variants || [])] : undefined;
        let matchedVariantId: string | undefined;
        let matchedVariantName = '';
        let appliedDelta = 0;

        if (hasVariants && updatedVariants) {
          const vIdx = resolveProductVariantIndex(updatedVariants, item.variantId, item.variantName);
          if (vIdx === -1) {
            if (!skippedVariantProducts.includes(prod.name)) {
              skippedVariantProducts.push(prod.name);
            }
            return;
          }
          const targetVar = updatedVariants[vIdx];
          const oldVarStock = Number(targetVar.stock) || 0;
          const rawVarStock = oldVarStock - qty;
          const newVarStock = settings.allowNegativeStock ? rawVarStock : Math.max(0, rawVarStock);
          appliedDelta = newVarStock - oldVarStock;
          matchedVariantId = targetVar.id;
          matchedVariantName = targetVar.name;
          updatedVariants[vIdx] = { ...targetVar, stock: newVarStock };
        }

        const oldStock = Number(prod.stock) || 0;
        const rawStock = oldStock - qty;
        const newStock =
          hasVariants && updatedVariants
            ? updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0)
            : settings.allowNegativeStock
            ? rawStock
            : Math.max(0, rawStock);

        if (!hasVariants) {
          appliedDelta = newStock - oldStock;
        }

        currentProducts[prodIndex] = {
          ...prod,
          variants: hasVariants ? updatedVariants : undefined,
          stock: newStock,
          updatedAt: today,
        };

        if (appliedDelta !== 0) {
          const variantLabel = matchedVariantName ? ` (${matchedVariantName})` : '';
          newMovements.push({
            id: `mov-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            productId: prod.id,
            productName: `${prod.name}${variantLabel}`,
            variantId: matchedVariantId,
            variantName: matchedVariantName || undefined,
            type: 'sale',
            quantity: appliedDelta,
            remainingStock: newStock,
            invoiceId: proformaInvoice.id,
            invoiceNumber: finalNumber,
            date: today,
            note: `کسر بابت تبدیل پیش‌فاکتور ${proformaInvoice.invoiceNumber} به فاکتور رسمی ${finalNumber}${matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''}`,
          });
        }
      });

      let updatedMovements = [...movements];
      if (newMovements.length > 0) {
        setProducts(currentProducts);
        updatedMovements = [...newMovements, ...movements];
        setMovements(updatedMovements);
      }

      // Update invoice record: change isProforma to false, new number, convertedAt, convertedFromProforma
      const activeConverter = currentUser || StorageService.getLoggedInUser() || StorageService.getCurrentUser();
      const converterFields = getCreatorFieldsFromUser(activeConverter);
      const hasOriginalCreator = Boolean(proformaInvoice.createdById || proformaInvoice.createdByName);
      const originalCreator = hasOriginalCreator
        ? resolveInvoiceCreatorInfo(proformaInvoice, users)
        : null;

      convertedInvoice = {
        ...proformaInvoice,
        isProforma: false,
        invoiceNumber: finalNumber,
        date: today,
        convertedAt: today,
        convertedFromProforma: proformaInvoice.invoiceNumber,
        createdById: hasOriginalCreator ? (originalCreator?.id || proformaInvoice.createdById) : converterFields.createdById,
        createdByName: hasOriginalCreator ? (originalCreator?.name || proformaInvoice.createdByName) : converterFields.createdByName,
        createdByRole: hasOriginalCreator ? (originalCreator?.role || proformaInvoice.createdByRole) : converterFields.createdByRole,
        createdByPhone: hasOriginalCreator ? (originalCreator?.phone || proformaInvoice.createdByPhone) : converterFields.createdByPhone,
        createdByUsername: hasOriginalCreator ? (originalCreator?.username || proformaInvoice.createdByUsername) : converterFields.createdByUsername,
        convertedById: converterFields.createdById,
        convertedByName: converterFields.createdByName,
        updatedAt: new Date().toISOString(),
        notes: proformaInvoice.notes ? proformaInvoice.notes.trim() : undefined,
      };

      const updatedInvoices = invoices.map((inv) => inv.id === proformaInvoice.id ? convertedInvoice : inv);
      setInvoices(updatedInvoices);

      StorageService.saveInvoiceTransaction({
        invoices: updatedInvoices,
        products: currentProducts,
        movements: newMovements.length > 0 ? updatedMovements : undefined,
      });

      // If modal was open viewing this invoice, update it
      if (viewingInvoice && viewingInvoice.id === proformaInvoice.id) {
        setViewingInvoice(convertedInvoice);
      }
    } else {
      const activeConverter = currentUser || StorageService.getLoggedInUser() || StorageService.getCurrentUser();
      const converterFields = getCreatorFieldsFromUser(activeConverter);
      const hasOriginalCreator = Boolean(proformaInvoice.createdById || proformaInvoice.createdByName);
      const originalCreator = hasOriginalCreator
        ? resolveInvoiceCreatorInfo(proformaInvoice, users)
        : null;

      convertedInvoice = {
        ...proformaInvoice,
        isProforma: false,
        invoiceNumber: finalNumber,
        date: today,
        convertedAt: today,
        convertedFromProforma: proformaInvoice.invoiceNumber,
        createdById: hasOriginalCreator ? (originalCreator?.id || proformaInvoice.createdById) : converterFields.createdById,
        createdByName: hasOriginalCreator ? (originalCreator?.name || proformaInvoice.createdByName) : converterFields.createdByName,
        createdByRole: hasOriginalCreator ? (originalCreator?.role || proformaInvoice.createdByRole) : converterFields.createdByRole,
        createdByPhone: hasOriginalCreator ? (originalCreator?.phone || proformaInvoice.createdByPhone) : converterFields.createdByPhone,
        createdByUsername: hasOriginalCreator ? (originalCreator?.username || proformaInvoice.createdByUsername) : converterFields.createdByUsername,
        convertedById: converterFields.createdById,
        convertedByName: converterFields.createdByName,
        updatedAt: new Date().toISOString(),
        notes: proformaInvoice.notes ? proformaInvoice.notes.trim() : undefined,
      };

      const updatedInvoices = invoices.map((inv) => inv.id === proformaInvoice.id ? convertedInvoice : inv);
      setInvoices(updatedInvoices);

      StorageService.saveInvoiceTransaction({
        invoices: updatedInvoices,
      });

      if (viewingInvoice && viewingInvoice.id === proformaInvoice.id) {
        setViewingInvoice(convertedInvoice);
      }
    }

    // Log user activity
    StorageService.logActivity({
      category: 'sales',
      actionType: 'convert_proforma',
      actionTitle: 'تبدیل پیش‌فاکتور به فاکتور قطعی',
      details: `تبدیل پیش‌فاکتور ${proformaInvoice.invoiceNumber} به فاکتور قطعی ${finalNumber} برای «${proformaInvoice.customerName}» به مبلغ ${proformaInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency}`,
      severity: 'warning',
      entityType: 'invoice',
      entityId: proformaInvoice.id,
      entityLabel: `${proformaInvoice.invoiceNumber} -> ${finalNumber}`,
      metadata: {
        fromProforma: proformaInvoice.invoiceNumber,
        toInvoiceNumber: finalNumber,
        customerName: proformaInvoice.customerName,
        finalTotal: proformaInvoice.finalTotal,
        itemsCount: proformaInvoice.items.length,
      },
    });

    // حواله خروج به صورت اتمیک داخل saveInvoiceTransaction صادر و همگام‌سازی شده است
    const savedConvertedInvoice = StorageService.getInvoices().find((inv) => inv.id === proformaInvoice.id) || convertedInvoice;
    const hasGoods = hasPhysicalGoods(savedConvertedInvoice, currentProducts);
    const assignedSlipLog = hasGoods ? (StorageService.getExitSlipLogs()[proformaInvoice.id] || savedConvertedInvoice.exitSlip || null) : null;

    const convertVariantWarn =
      skippedVariantProducts.length > 0
        ? ` (⚠️ تنوع نامشخص برای: ${skippedVariantProducts.join('، ')} — موجودی تغییر نکرد)`
        : '';

    showToast(
      (assignedSlipLog?.slipNumber
        ? `پیش‌فاکتور ${proformaInvoice.invoiceNumber} به فاکتور رسمی ${finalNumber} تبدیل و حواله خروج (${assignedSlipLog.slipNumber}) صادر شد.`
        : `پیش‌فاکتور ${proformaInvoice.invoiceNumber} با موفقیت به فاکتور رسمی ${finalNumber} تبدیل و اقلام از انبار کسر شد.`) + convertVariantWarn
    );

    // ارسال خودکار گزارش یا فایل PDF فاکتور رسمی تایید شده و حواله خروج به تلگرام پس از تبدیل
    const liveSettings = StorageService.getSettings() || settings;
    if (liveSettings.telegramBotEnabled) {
      if (liveSettings.telegramAutoSendInvoice || liveSettings.telegramAutoSendOnProformaConvert !== false) {
        const isBothMode = liveSettings.telegramSendMode === 'both';
        const isFileMode = liveSettings.telegramSendMode === 'pdf_with_caption' || (liveSettings.telegramSendMode as string) === 'file';
        const modeLabel = isBothMode ? 'فایل PDF و متن' : isFileMode ? 'فایل PDF' : 'گزارش متنی';

        autoSendInvoiceReportToTelegram(
          savedConvertedInvoice,
          liveSettings,
          {
            onStart: () => showToast(`در حال ارسال خودکار ${modeLabel} فاکتور تایید شده به تلگرام...`),
            onSuccess: (msg) => showToast(msg || `✈️ ${modeLabel} فاکتور تایید شده با موفقیت به تلگرام ارسال شد.`),
            onError: (err) => showToast('⚠️ خطا در ارسال خودکار فاکتور به تلگرام: ' + err),
          },
          { forceProformaConvert: true }
        );
      }
      const shouldSendExitIssue =
        liveSettings.telegramAutoSendExitSlipIssue ??
        (Boolean(liveSettings.telegramAutoSendExitSlip) && liveSettings.telegramAutoSendOnlyConfirmed === false);
      if (hasGoods && shouldSendExitIssue) {
        autoSendExitSlipReportToTelegram(savedConvertedInvoice, assignedSlipLog, false, liveSettings, currentUser || undefined, {
          onStart: () => showToast('در حال ارسال گزارش صدور حواله خروج به تلگرام...'),
          onSuccess: (msg) => showToast(msg || '✈️ گزارش صدور حواله خروج به تلگرام ارسال شد.'),
          onError: (err) => showToast('⚠️ خطا در ارسال حواله خروج به تلگرام: ' + err),
        });
      }
    }

    return true;
  };

  // 2. RETURN INVOICE TO INVENTORY (مرجوعی به انبار)
  const handleReturnInvoiceToStock = (invoice: Invoice) => {
    if (currentUser && (isReadOnlyUser(currentUser) || !canUserDeleteInvoice(currentUser))) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز مرجوعی یا ابطال فاکتور را ندارد.');
      return;
    }
    const today = getCurrentJalaliDate();
    let currentProducts = [...products];
    const returnMovements: StockMovement[] = [];
    const skippedVariantProducts: string[] = [];

    invoice.items.forEach((item) => {
      if (!item.productId || isServiceItem(item, currentProducts)) return;
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) return;
      const prodIndex = currentProducts.findIndex((p) => p.id === item.productId);
      if (prodIndex === -1) return;

      const prod = currentProducts[prodIndex];
      const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
      let updatedVariants = hasVariants ? [...(prod.variants || [])] : undefined;
      let matchedVariantId: string | undefined;
      let matchedVariantName = '';

      if (hasVariants && updatedVariants) {
        const vIdx = resolveProductVariantIndex(updatedVariants, item.variantId, item.variantName);
        if (vIdx === -1) {
          if (!skippedVariantProducts.includes(prod.name)) {
            skippedVariantProducts.push(prod.name);
          }
          return;
        }
        const targetVar = updatedVariants[vIdx];
        matchedVariantId = targetVar.id;
        matchedVariantName = targetVar.name;
        updatedVariants[vIdx] = { ...targetVar, stock: (Number(targetVar.stock) || 0) + qty };
      }

      const newStock =
        hasVariants && updatedVariants
          ? updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0)
          : (Number(prod.stock) || 0) + qty;

      currentProducts[prodIndex] = {
        ...prod,
        variants: hasVariants ? updatedVariants : undefined,
        stock: newStock,
        updatedAt: today,
      };

      const variantLabel = matchedVariantName ? ` (${matchedVariantName})` : '';
      returnMovements.push({
        id: `mov-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        productId: prod.id,
        productName: `${prod.name}${variantLabel}`,
        variantId: matchedVariantId,
        variantName: matchedVariantName || undefined,
        type: 'return',
        quantity: qty,
        remainingStock: newStock,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        date: today,
        note: `برگشت به انبار بابت مرجوعی فاکتور ${invoice.invoiceNumber}${matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''}`,
      });
    });

    // Mark invoice as deleted so background sync never resurrects it
    StorageService.markInvoiceDeleted(invoice.id);

    setProducts(currentProducts);
    const updatedMovements = [...returnMovements, ...movements];
    setMovements(updatedMovements);

    // Remove invoice
    const updatedInvoices = invoices.filter((i) => i.id !== invoice.id);
    setInvoices(updatedInvoices);

    StorageService.saveInvoiceTransaction({
      invoices: updatedInvoices,
      products: currentProducts,
      movements: updatedMovements,
    });

    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'return_stock',
      actionTitle: 'مرجوع اقلام فاکتور به انبار',
      details: `ابطال فاکتور شماره ${invoice.invoiceNumber} («${invoice.customerName}»، ${invoice.items.length} قلم، مبلغ ${invoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency}) و بازگرداندن اقلام به انبار`,
      severity: 'critical',
      entityType: 'invoice',
      entityId: invoice.id,
      entityLabel: `#${invoice.invoiceNumber} (${invoice.customerName})`,
      metadata: {
        invoiceNumber: invoice.invoiceNumber,
        customerName: invoice.customerName,
        itemsCount: invoice.items.length,
        finalTotal: invoice.finalTotal,
      },
    });

    const returnVariantWarn =
      skippedVariantProducts.length > 0
        ? ` (⚠️ تنوع نامشخص برای: ${skippedVariantProducts.join('، ')} — موجودی تغییر نکرد)`
        : '';
    showToast(`کالاهای فاکتور ${invoice.invoiceNumber} به انبار بازگردانده شدند.${returnVariantWarn}`);
  };

  // 3. DELETE INVOICE (بدون بازگردانی کالا)
  const handleDeleteInvoice = (invoiceId: string) => {
    if (currentUser && (isReadOnlyUser(currentUser) || !canUserDeleteInvoice(currentUser))) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف فاکتور را ندارد.');
      return;
    }
    const inv = invoices.find((i) => i.id === invoiceId);
    StorageService.markInvoiceDeleted(invoiceId);

    const updatedInvoices = invoices.filter((i) => i.id !== invoiceId);
    setInvoices(updatedInvoices);

    StorageService.logActivity({
      category: 'sales',
      actionType: 'delete_invoice',
      actionTitle: 'حذف فاکتور فروش',
      details: `حذف فاکتور شماره ${inv?.invoiceNumber || invoiceId} متعلق به «${inv?.customerName || '-'}» به مبلغ ${(inv?.finalTotal || 0).toLocaleString('fa-IR')} ${settings.currency}`,
      severity: 'critical',
      entityType: 'invoice',
      entityId: invoiceId,
      entityLabel: inv ? `#${inv.invoiceNumber} (${inv.customerName})` : invoiceId,
      metadata: {
        invoiceNumber: inv?.invoiceNumber || null,
        customerName: inv?.customerName || null,
        finalTotal: inv?.finalTotal ?? null,
      },
    });

    showToast('فاکتور مورد نظر حذف شد.');
  };

  // 4. UPDATE PAYMENT STATUS
  const handleUpdatePaymentStatus = (
    invoiceId: string,
    status: 'paid' | 'unpaid' | 'partial',
    paidAmount?: number,
    paymentDetails?: {
      paymentMethod?: PaymentMethod;
      chequeNumber?: string;
      chequeDueDate?: string;
      chequeName?: string;
      entryAmount?: number;
      isNewInstallment?: boolean;
      clearHistory?: boolean;
      notes?: string;
      trackingNumber?: string;
      replaceHistory?: Invoice['paymentHistory'];
    }
  ) => {
    if (currentUser && (isReadOnlyUser(currentUser) || !canUserSettleInvoice(currentUser))) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت دریافت و تسویه فاکتور را ندارد.');
      return;
    }
    const prevInv = invoices.find((i) => i.id === invoiceId);
    const nowIso = new Date().toISOString();
    const todayJalali = getCurrentJalaliDate();
    const actorName = currentUser?.fullName || currentUser?.username || 'مدیر سیستم';
    let lastRecordedDelta = 0;

    const updated = invoices.map((inv) => {
      if (inv.id === invoiceId) {
        const nextMethod: PaymentMethod =
          paymentDetails?.paymentMethod ??
          (status === 'unpaid' ? 'credit' : inv.paymentMethod);

        const isChequeMethod = nextMethod === 'cheque';
        const nextChequeNumber = isChequeMethod
          ? (paymentDetails?.chequeNumber !== undefined ? paymentDetails.chequeNumber.trim() || undefined : inv.chequeNumber)
          : (paymentDetails?.paymentMethod ? undefined : inv.chequeNumber);
        const nextChequeDueDate = isChequeMethod
          ? (paymentDetails?.chequeDueDate !== undefined ? paymentDetails.chequeDueDate.trim() || undefined : inv.chequeDueDate)
          : (paymentDetails?.paymentMethod ? undefined : inv.chequeDueDate);
        const nextChequeName = isChequeMethod
          ? (paymentDetails?.chequeName !== undefined ? paymentDetails.chequeName.trim() || undefined : inv.chequeName)
          : (paymentDetails?.paymentMethod ? undefined : inv.chequeName);

        const dueDateChanged = isChequeMethod && nextChequeDueDate !== inv.chequeDueDate;

        const prevPaidAmount = Math.max(0, Number(inv.paidAmount) || 0);
        const existingHistory = Array.isArray(inv.paymentHistory) ? [...inv.paymentHistory] : [];
        const existingHistorySum = existingHistory.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0);

        const buildSeededHistory = () => {
          const seeded = [...existingHistory];
          const baselineGap = Math.max(0, prevPaidAmount - existingHistorySum);
          if (baselineGap > 0.01) {
            seeded.unshift({
              id: `legacy-${inv.id}`,
              amount: baselineGap,
              date: inv.paidDate || inv.date,
              paymentMethod: inv.paymentMethod,
              chequeNumber: inv.chequeNumber,
              chequeDueDate: inv.chequeDueDate,
              chequeName: inv.chequeName,
              trackingNumber: inv.chequeNumber,
              notes: inv.transferDescription,
              recordedBy: inv.createdByName,
              createdAt: inv.createdAt || nowIso,
            });
          }
          return seeded;
        };

        let nextPaidAmount =
          status === 'paid' ? inv.finalTotal : paidAmount !== undefined ? paidAmount : inv.paidAmount;
        let nextHistory = inv.paymentHistory;

        if (paymentDetails?.clearHistory || status === 'unpaid' || nextPaidAmount <= 0) {
          nextPaidAmount = 0;
          nextHistory = [];
          lastRecordedDelta = 0;
        } else if (Array.isArray(paymentDetails?.replaceHistory)) {
          nextHistory = paymentDetails.replaceHistory;
          const sumFromHistory = nextHistory.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0);
          nextPaidAmount = Math.min(inv.finalTotal, sumFromHistory);
          lastRecordedDelta = Math.max(0, nextPaidAmount - prevPaidAmount);
        } else if (paymentDetails?.isNewInstallment) {
          const delta = Math.max(
            0,
            Math.min(
              inv.finalTotal - prevPaidAmount,
              Number(paymentDetails.entryAmount ?? (nextPaidAmount - prevPaidAmount)) || 0
            )
          );
          const seeded = buildSeededHistory();
          if (delta > 0) {
            seeded.push({
              id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              amount: delta,
              date: todayJalali,
              paymentMethod: nextMethod,
              chequeNumber: isChequeMethod ? nextChequeNumber : undefined,
              chequeDueDate: isChequeMethod ? nextChequeDueDate : undefined,
              chequeName: isChequeMethod ? nextChequeName : undefined,
              trackingNumber: paymentDetails.trackingNumber || (isChequeMethod ? nextChequeNumber : undefined),
              notes: paymentDetails.notes,
              recordedBy: actorName,
              createdAt: nowIso,
            });
          }
          nextHistory = seeded;
          nextPaidAmount = Math.min(inv.finalTotal, prevPaidAmount + delta);
          lastRecordedDelta = delta;
        } else if (nextPaidAmount > prevPaidAmount + 0.01) {
          const delta = nextPaidAmount - prevPaidAmount;
          const seeded = buildSeededHistory();
          seeded.push({
            id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            amount: delta,
            date: todayJalali,
            paymentMethod: nextMethod,
            chequeNumber: isChequeMethod ? nextChequeNumber : undefined,
            chequeDueDate: isChequeMethod ? nextChequeDueDate : undefined,
            chequeName: isChequeMethod ? nextChequeName : undefined,
            trackingNumber: paymentDetails?.trackingNumber || (isChequeMethod ? nextChequeNumber : undefined),
            notes: paymentDetails?.notes,
            recordedBy: actorName,
            createdAt: nowIso,
          });
          nextHistory = seeded;
          lastRecordedDelta = delta;
        }

        const resolvedStatus: 'paid' | 'unpaid' | 'partial' =
          nextPaidAmount >= inv.finalTotal
            ? 'paid'
            : nextPaidAmount > 0
            ? 'partial'
            : 'unpaid';

        const nextPaidDate =
          nextPaidAmount > prevPaidAmount
            ? todayJalali
            : nextPaidAmount === 0
            ? undefined
            : inv.paidDate;

        return {
          ...inv,
          paymentStatus: resolvedStatus,
          paymentMethod: nextMethod,
          paidAmount: nextPaidAmount,
          paidDate: nextPaidDate,
          paymentHistory: nextHistory,
          chequeNumber: nextChequeNumber,
          chequeDueDate: nextChequeDueDate,
          chequeName: nextChequeName,
          updatedAt: nowIso,
          ...(dueDateChanged
            ? { chequeReminderSentAt: undefined, chequeReminderSentForDate: undefined }
            : {}),
        };
      }
      return inv;
    });
    setInvoices(updated);
    StorageService.saveInvoices(updated);

    const updatedInv = updated.find((i) => i.id === invoiceId);
    const inv = updatedInv || prevInv;
    const nextPaid = updatedInv?.paidAmount ?? (status === 'paid' ? (inv?.finalTotal || 0) : (paidAmount !== undefined ? paidAmount : (inv?.paidAmount || 0)));
    const resolvedStatusForLog = updatedInv?.paymentStatus ?? status;
    const statusLabels: Record<string, string> = { paid: 'تسویه کامل', partial: 'پرداخت قسطی/بیعانه', unpaid: 'نسیه/پرداخت‌نشده' };
    const isChequeUpdate = inv?.paymentMethod === 'cheque';
    const chequeInfoText = isChequeUpdate
      ? ` [دریافت چک${inv?.chequeNumber ? ` ش: ${inv.chequeNumber}` : ''}${inv?.chequeDueDate ? ` - سررسید: ${inv.chequeDueDate}` : ''}${inv?.chequeName ? ` - ${inv.chequeName}` : ''}]`
      : '';

    StorageService.logActivity({
      category: 'sales',
      actionType: isChequeUpdate ? 'update_payment_cheque' : 'update_payment',
      actionTitle: isChequeUpdate ? 'ثبت دریافت چک و تسویه فاکتور' : 'تغییر وضعیت تسویه فاکتور',
      details: `تغییر وضعیت پرداخت فاکتور ${inv?.invoiceNumber || invoiceId} («${inv?.customerName || '-'}») به «${statusLabels[resolvedStatusForLog] || resolvedStatusForLog}»${chequeInfoText}${lastRecordedDelta > 0 ? ` — دریافت جدید: ${lastRecordedDelta.toLocaleString('fa-IR')} ${settings.currency}` : ''} — مجموع پرداختی: ${nextPaid.toLocaleString('fa-IR')} ${settings.currency}`,
      severity: 'warning',
      entityType: 'invoice',
      entityId: invoiceId,
      entityLabel: inv ? `#${inv.invoiceNumber} (${inv.customerName})` : invoiceId,
      metadata: {
        invoiceNumber: inv?.invoiceNumber || null,
        previousStatus: prevInv?.paymentStatus || null,
        newStatus: resolvedStatusForLog,
        paymentMethod: inv?.paymentMethod || null,
        chequeNumber: inv?.chequeNumber || null,
        chequeDueDate: inv?.chequeDueDate || null,
        chequeName: inv?.chequeName || null,
        previousPaidAmount: prevInv?.paidAmount ?? null,
        entryAmount: lastRecordedDelta || null,
        newPaidAmount: nextPaid,
        finalTotal: inv?.finalTotal ?? null,
      },
    });

    showToast(
      isChequeUpdate
        ? 'دریافت چک جدید با موفقیت ثبت و در صورتحساب مشتری درج شد.'
        : resolvedStatusForLog === 'unpaid'
        ? 'وضعیت فاکتور به نسیه بازگردانده شد.'
        : 'دریافت جدید با موفقیت ثبت و در صورتحساب مشتری درج شد.'
    );

    // ارسال خودکار رسید دریافت مبلغ از مشتری به تلگرام
    const liveSettings = StorageService.getSettings() || settings;
    if (liveSettings.telegramBotEnabled && liveSettings.telegramAutoSendCustomerPayment !== false && inv && (resolvedStatusForLog === 'paid' || resolvedStatusForLog === 'partial')) {
      const paymentVal = lastRecordedDelta > 0 ? lastRecordedDelta : (resolvedStatusForLog === 'paid' ? inv.finalTotal : nextPaid);
      if (paymentVal > 0) {
        const cust = customers.find((c) => c.id === inv.customerId);
        let balanceAfter: number | undefined = undefined;
        if (cust) {
          const ledger = StorageService.buildCustomerLedger(cust, updated, customerTransactions);
          balanceAfter = ledger.netBalance;
        }
        const extraChequeNotes = isChequeUpdate
          ? [
              inv.chequeNumber ? `شماره چک: ${inv.chequeNumber}` : '',
              inv.chequeDueDate ? `سررسید چک: ${inv.chequeDueDate}` : '',
              inv.chequeName ? `صاحب حساب/بانک: ${inv.chequeName}` : '',
            ]
              .filter(Boolean)
              .join(' | ')
          : '';
        autoSendCustomerPaymentReportToTelegram(
          {
            id: `ctxn-${Date.now()}`,
            customerId: inv.customerId,
            customerName: inv.customerName,
            type: 'deposit',
            amount: paymentVal,
            date: todayJalali,
            title: isChequeUpdate
              ? `دریافت چک بابت فاکتور فروش شماره ${inv.invoiceNumber}`
              : `تسویه/دریافت وجه فاکتور فروش شماره ${inv.invoiceNumber}`,
            paymentMethod: (inv.paymentMethod as any) || 'transfer',
            trackingNumber: inv.chequeNumber || undefined,
            chequeDueDate: inv.chequeDueDate || undefined,
            invoiceNumber: inv.invoiceNumber,
            notes: [extraChequeNotes, paymentDetails?.notes, inv.notes].filter(Boolean).join('\n') || undefined,
            recordedBy: actorName,
            createdAt: todayJalali,
          },
          cust,
          liveSettings,
          balanceAfter,
          {
            onSuccess: (msg) => showToast(msg || '✈️ رسید دریافت وجه فاکتور به تلگرام ارسال گردید.'),
            onError: (err) => showToast('⚠️ خطا در ارسال رسید دریافت وجه به تلگرام: ' + err),
          }
        ).catch((err) => console.warn('[Telegram Auto-Send] Invoice payment receipt error:', err));
      }
    }
  };

  // 4.1 BATCH UPDATE PAYMENT STATUS (Lump-sum payment across multiple customer invoices)
  const handleBatchUpdatePaymentStatus = (
    updates: { invoiceId: string; status: 'paid' | 'unpaid' | 'partial'; paidAmount: number }[],
    details?: string
  ) => {
    if (currentUser && (isReadOnlyUser(currentUser) || !canUserSettleInvoice(currentUser))) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تسویه تجمیعی فاکتورها را ندارد.');
      return;
    }
    const updateMap = new Map(updates.map((u) => [u.invoiceId, u]));
    const prevInvMap = new Map(invoices.map((inv) => [inv.id, inv]));
    const totalPaidInBatch = updates.reduce((sum, u) => {
      const prevPaid = Math.max(0, Number(prevInvMap.get(u.invoiceId)?.paidAmount) || 0);
      return sum + Math.max(0, (Number(u.paidAmount) || 0) - prevPaid);
    }, 0);
    const batchPayDate = getCurrentJalaliDate();
    const batchNowIso = new Date().toISOString();
    const batchActor = currentUser?.fullName || currentUser?.username || 'مدیر سیستم';
    const updated = invoices.map((inv) => {
      const up = updateMap.get(inv.id);
      if (up) {
        const prevPaid = Math.max(0, Number(inv.paidAmount) || 0);
        const delta = Math.max(0, (Number(up.paidAmount) || 0) - prevPaid);
        let nextHistory = inv.paymentHistory;
        if (up.paidAmount <= 0) {
          nextHistory = [];
        } else if (delta > 0.01) {
          const existing = Array.isArray(inv.paymentHistory) ? [...inv.paymentHistory] : [];
          const existingSum = existing.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0);
          const gap = Math.max(0, prevPaid - existingSum);
          if (gap > 0.01) {
            existing.unshift({
              id: `legacy-${inv.id}`,
              amount: gap,
              date: inv.paidDate || inv.date,
              paymentMethod: inv.paymentMethod,
              notes: inv.transferDescription,
              recordedBy: inv.createdByName,
              createdAt: inv.createdAt || batchNowIso,
            });
          }
          existing.push({
            id: `pay-batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            amount: delta,
            date: batchPayDate,
            paymentMethod: inv.paymentMethod && inv.paymentMethod !== 'credit' ? inv.paymentMethod : 'transfer',
            notes: details || 'تسویه تجمیعی فاکتورها',
            recordedBy: batchActor,
            createdAt: batchNowIso,
          });
          nextHistory = existing;
        }
        return {
          ...inv,
          paymentStatus: up.status,
          paidAmount: up.paidAmount,
          paidDate: up.paidAmount > prevPaid ? batchPayDate : up.paidAmount === 0 ? undefined : inv.paidDate,
          paymentHistory: nextHistory,
          updatedAt: batchNowIso,
        };
      }
      return inv;
    });

    setInvoices(updated);
    StorageService.saveInvoices(updated);

    StorageService.logActivity({
      category: 'sales',
      actionType: 'batch_update_payment',
      actionTitle: 'ثبت واریزی و تسویه تجمیعی فاکتورها',
      details: details || `تسویه تجمیعی ${updates.length} فاکتور`,
      severity: 'warning',
      entityType: 'invoice',
      metadata: {
        updatedInvoicesCount: updates.length,
        totalPaidAmount: totalPaidInBatch,
        totalCumulativePaidAmount: updates.reduce((s, u) => s + (u.paidAmount || 0), 0),
      },
    });

    showToast(`${updates.length} فاکتور با موفقیت تسویه و در حساب مشتری ثبت گردید.`);

    // ارسال خودکار رسید تسویه تجمیعی فاکتورهای مشتری به تلگرام
    const liveSettings = StorageService.getSettings() || settings;
    if (liveSettings.telegramBotEnabled && liveSettings.telegramAutoSendCustomerPayment !== false && updates.length > 0) {
      const sampleInv = invoices.find((i) => i.id === updates[0].invoiceId);
      if (sampleInv) {
        const cust = customers.find((c) => c.id === sampleInv.customerId);
        let balanceAfter: number | undefined = undefined;
        if (cust) {
          const ledger = StorageService.buildCustomerLedger(cust, updated, customerTransactions);
          balanceAfter = ledger.netBalance;
        }
        autoSendCustomerPaymentReportToTelegram(
          {
            id: `ctxn-${Date.now()}`,
            customerId: sampleInv.customerId,
            customerName: sampleInv.customerName,
            type: 'deposit',
            amount: totalPaidInBatch,
            date: getCurrentJalaliDate(),
            title: `تسویه تجمیعی ${updates.length} فاکتور فروش`,
            notes: details,
            recordedBy: currentUser?.fullName || currentUser?.username || 'مدیر سیستم',
            createdAt: getCurrentJalaliDate(),
          },
          cust,
          liveSettings,
          balanceAfter,
          {
            onSuccess: (msg) => showToast(msg || '✈️ رسید تسویه تجمیعی به تلگرام ارسال شد.'),
            onError: (err) => showToast('⚠️ خطا در ارسال رسید تسویه تجمیعی به تلگرام: ' + err),
          }
        ).catch((err) => console.warn('[Telegram Auto-Send] Batch payment receipt error:', err));
      }
    }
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

  const handleBulkUpdateProducts = (updatedProducts: Product[], summaryMessage?: string) => {
    if (!canCurrentUserManageInventory()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ویرایش کد کالاها را ندارد.');
      return;
    }
    setProducts(updatedProducts);
    StorageService.saveProducts(updatedProducts);
    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'edit_product',
      actionTitle: 'کدگذاری کالاها بر اساس دسته‌بندی',
      details: summaryMessage || `بروزرسانی دسته‌ای کد ${updatedProducts.length} کالا بر اساس دسته‌بندی`,
      severity: 'info',
      entityType: 'product',
    });
    if (summaryMessage) {
      showToast(summaryMessage);
    }
  };

  const handleSaveProduct = (rawProduct: Product) => {
    if (!canCurrentUserManageInventory()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تعریف یا ویرایش کالاها را ندارد.');
      return;
    }
    let product = { ...rawProduct };
    let updatedProducts: Product[];
    const exists = products.some((p) => p.id === product.id);

    if (exists) {
      const oldProd = products.find((p) => p.id === product.id);

      // ثبت خودکار تاریخچه تغییر قیمت خرید در طول زمان
      const history = Array.isArray(product.priceHistory)
        ? [...product.priceHistory]
        : Array.isArray(oldProd?.priceHistory)
        ? [...oldProd.priceHistory]
        : [];
      if (oldProd && Number(oldProd.buyPrice) !== Number(product.buyPrice) && Number(product.buyPrice) > 0) {
        if (history.length === 0 && Number(oldProd.buyPrice) > 0) {
          history.push({
            id: `ph-prev-${Date.now()}`,
            date: oldProd.updatedAt || getCurrentJalaliDate(),
            buyPrice: Number(oldProd.buyPrice),
            sellPrice: oldProd.sellPrice,
            wholesalePrice: oldProd.wholesalePrice,
            note: 'قیمت خرید قبلی',
          });
        }
        history.push({
          id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          date: getCurrentJalaliDate(),
          buyPrice: Number(product.buyPrice),
          sellPrice: product.sellPrice,
          wholesalePrice: product.wholesalePrice,
          note: 'ویرایش و بروزرسانی قیمت خرید کالا',
        });
      }
      product.priceHistory = history;

      updatedProducts = products.map((p) => (p.id === product.id ? product : p));

      // If user modified stock directly in the edit product modal, log Kardex movement
      if (oldProd && Number(oldProd.stock) !== Number(product.stock)) {
        const diff = Number(product.stock) - Number(oldProd.stock);
        const adjustMov: StockMovement = {
          id: `mov-${Date.now()}`,
          productId: product.id,
          productName: product.name,
          type: 'adjustment',
          quantity: diff,
          remainingStock: product.stock,
          date: getCurrentJalaliDate(),
          note: `اصلاح و تغییر موجودی از بخش ویرایش مشخصات کالا (قبلی: ${oldProd.stock}، جدید: ${product.stock})`,
        };
        const updatedMovements = [adjustMov, ...movements];
        setMovements(updatedMovements);
        StorageService.saveMovements(updatedMovements);
      }

      showToast(`مشخصات کالای "${product.name}" بروزرسانی شد.`);
    } else {
      if (Number(product.buyPrice) > 0 && (!product.priceHistory || product.priceHistory.length === 0)) {
        product.priceHistory = [
          {
            id: `ph-${Date.now()}`,
            date: product.updatedAt || getCurrentJalaliDate(),
            buyPrice: Number(product.buyPrice),
            sellPrice: product.sellPrice,
            wholesalePrice: product.wholesalePrice,
            note: 'ثبت اولیه قیمت خرید هنگام تعریف کالا',
          },
        ];
      }
      updatedProducts = [product, ...products];
      // If product has initial stock > 0, log an initial stock intake
      if (product.stock > 0) {
        const initialMov: StockMovement = {
          id: `mov-${Date.now()}`,
          productId: product.id,
          productName: product.name,
          type: 'purchase',
          quantity: product.stock,
          remainingStock: product.stock,
          date: getCurrentJalaliDate(),
          note: 'موجودی اولیه هنگام تعریف کالا',
        };
        const updatedMovements = [initialMov, ...movements];
        setMovements(updatedMovements);
        StorageService.saveMovements(updatedMovements);
      }
      showToast(`کالای "${product.name}" با موفقیت در انبار ثبت شد.`);
    }

    setProducts(updatedProducts);
    StorageService.saveProducts(updatedProducts);

    const oldProdForLog = exists ? products.find((p) => p.id === product.id) : undefined;
    StorageService.logActivity({
      category: 'warehouse',
      actionType: exists ? 'edit_product' : 'create_product',
      actionTitle: exists ? 'ویرایش مشخصات کالا' : 'تعریف کالای جدید',
      details: `${exists ? 'ویرایش مشخصات کالا' : 'تعریف کالای جدید'}: «${product.name}» (${product.code || '-'} • دسته: ${product.category || 'عمومی'} • موجودی: ${product.stock} ${product.unit} • فروش: ${Number(product.sellPrice || 0).toLocaleString('fa-IR')} ${settings.currency})`,
      severity: exists ? 'warning' : 'info',
      entityType: 'product',
      entityId: product.id,
      entityLabel: `${product.name} (${product.code || ''})`,
      metadata: {
        code: product.code || null,
        category: product.category || 'عمومی',
        previousStock: oldProdForLog ? oldProdForLog.stock : null,
        newStock: product.stock,
        previousBuyPrice: oldProdForLog ? oldProdForLog.buyPrice : null,
        newBuyPrice: product.buyPrice,
        previousSellPrice: oldProdForLog ? oldProdForLog.sellPrice : null,
        newSellPrice: product.sellPrice,
      },
    });
  };

  const handleDeleteProduct = (productId: string) => {
    if (!canCurrentUserManageInventory()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف کالا از انبار را ندارد.');
      return;
    }
    const prod = products.find((p) => p.id === productId);
    StorageService.deleteProduct(productId);
    const updated = StorageService.getProducts();
    setProducts(updated);

    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'delete_product',
      actionTitle: 'حذف کالا از انبار',
      details: `حذف کالای «${prod?.name || productId}» (کد: ${prod?.code || '-'} • آخرین موجودی: ${prod?.stock ?? 0} ${prod?.unit || ''})`,
      severity: 'critical',
      entityType: 'product',
      entityId: productId,
      entityLabel: prod?.name || productId,
      metadata: {
        code: prod?.code || null,
        lastStock: prod?.stock ?? null,
        category: prod?.category || null,
      },
    });

    showToast('کالای مورد نظر از انبار حذف شد.');
  };

  // 6. MANUAL STOCK ADJUSTMENT / INTAKE (با پشتیبانی از تنوع کالا و انبارگردانی شمارش فیزیکی)
  const handleAdjustStock = (
    productId: string,
    type: 'purchase' | 'adjustment' | 'return' | 'set_stock',
    quantity: number,
    note: string,
    variantId?: string,
    exactStock?: number
  ) => {
    if (!canCurrentUserManageInventory()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تعدیل موجودی انبار را ندارد.');
      return;
    }
    const prodIndex = products.findIndex((p) => p.id === productId);
    if (prodIndex === -1) return;

    const prod = products[prodIndex];
    const currentStock = Number(prod.stock) || 0;
    const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;

    let updatedVariants = hasVariants ? [...(prod.variants || [])] : undefined;
    let variantLabel = '';
    let delta = 0;
    let newStock = 0;

    if (type === 'set_stock' && exactStock !== undefined) {
      // انبارگردانی شمارش دقیق
      const targetExact = Math.max(0, Number(exactStock) || 0);
      if (hasVariants && updatedVariants && variantId) {
        updatedVariants = updatedVariants.map((v) => {
          if (v.id === variantId) {
            variantLabel = ` (${v.name})`;
            const oldVStock = Number(v.stock) || 0;
            delta = targetExact - oldVStock;
            return { ...v, stock: targetExact };
          }
          return v;
        });
        newStock = updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0);
      } else {
        delta = targetExact - currentStock;
        newStock = targetExact;
      }
    } else {
      // افزایش یا کاهش بر اساس تعداد
      const isAdding = type === 'purchase' || type === 'return';
      const cleanQty = Math.max(0, Number(quantity) || 0);
      delta = isAdding ? cleanQty : -cleanQty;

      if (hasVariants && updatedVariants && variantId) {
        updatedVariants = updatedVariants.map((v) => {
          if (v.id === variantId) {
            variantLabel = ` (${v.name})`;
            const curVStock = Number(v.stock) || 0;
            const updatedVStock = Math.max(0, curVStock + delta);
            return { ...v, stock: updatedVStock };
          }
          return v;
        });
        newStock = updatedVariants.reduce((s, v) => s + (Number(v.stock) || 0), 0);
      } else {
        newStock = Math.max(0, currentStock + delta);
      }
    }

    const updatedProd: Product = {
      ...prod,
      variants: hasVariants ? updatedVariants : undefined,
      stock: newStock,
      updatedAt: getCurrentJalaliDate(),
    };

    const updatedProducts = [...products];
    updatedProducts[prodIndex] = updatedProd;
    setProducts(updatedProducts);
    StorageService.saveProducts(updatedProducts);

    const movementType: 'purchase' | 'adjustment' | 'sale' | 'return' = 
      type === 'purchase' ? 'purchase' : type === 'return' ? 'return' : 'adjustment';

    const newMov: StockMovement = {
      id: `mov-${Date.now()}`,
      productId: prod.id,
      productName: `${prod.name}${variantLabel}`,
      type: movementType,
      quantity: delta,
      remainingStock: newStock,
      date: getCurrentJalaliDate(),
      note: note ? `${note}${variantLabel ? ` [تنوع: ${variantLabel.replace(/[()]/g, '')}]` : ''}` : (delta >= 0 ? 'ورود به انبار' : 'کاهش موجودی انبار'),
    };

    const updatedMovements = [newMov, ...movements];
    setMovements(updatedMovements);
    StorageService.saveMovements(updatedMovements);

    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'adjust_stock',
      actionTitle: type === 'purchase' ? 'ورود دستی به انبار' : type === 'set_stock' ? 'ثبت انبارگردانی واقعی' : type === 'return' ? 'مرجوعی به انبار' : 'تعدیل دستی موجودی',
      details: `تغییر موجودی «${prod.name}${variantLabel}» از ${currentStock} به ${newStock} ${prod.unit} (تغییر: ${delta >= 0 ? `+${delta}` : delta})${note ? ` — شرح: ${note}` : ''}`,
      severity: 'warning',
      entityType: 'product',
      entityId: prod.id,
      entityLabel: `${prod.name}${variantLabel}`,
      metadata: {
        adjustType: type,
        previousStock: currentStock,
        delta,
        newStock,
        unit: prod.unit,
        note: note || null,
      },
    });

    showToast(`موجودی انبار "${prod.name}${variantLabel}" به ${newStock} ${prod.unit} تغییر یافت.`);
  };

  // 6.1 IMPORT PRODUCTS FROM EXCEL
  const handleImportProducts = (importedProducts: Product[], mode: 'merge' | 'replace') => {
    if (!canCurrentUserManageInventory()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ایمپورت دسته‌جمعی کالاها را ندارد.');
      return;
    }
    const actorCanViewBuyPrices = !currentUser || canUserViewBuyPrices(currentUser);
    if (!actorCanViewBuyPrices && mode === 'replace') {
      showToast('دسترسی غیرمجاز: بدون مجوز مشاهده قیمت خرید، امکان جایگزینی کامل فهرست کالاها وجود ندارد.');
      return;
    }

    let updated: Product[];
    if (mode === 'replace') {
      updated = importedProducts;
    } else {
      const map = new Map<string, Product>(products.map((p) => [p.code, p]));
      importedProducts.forEach((p) => {
        const existing = map.get(p.code);
        if (existing) {
          const existingVariants = existing.variants || [];
          const mergedVariants = p.variants?.map((nv) => {
            const prevVar = existingVariants.find(
              (ov) => (nv.code && ov.code === nv.code) || ov.name.trim() === nv.name.trim()
            );
            if (!actorCanViewBuyPrices) {
              return prevVar
                ? { ...nv, id: prevVar.id, buyPrice: prevVar.buyPrice }
                : { ...nv, buyPrice: 0 };
            }
            return prevVar ? { ...nv, id: prevVar.id } : nv;
          });
          map.set(p.code, {
            ...p,
            id: existing.id,
            buyPrice: actorCanViewBuyPrices ? p.buyPrice : existing.buyPrice,
            variants: mergedVariants,
          });
        } else if (!actorCanViewBuyPrices) {
          map.set(p.code, {
            ...p,
            buyPrice: 0,
            variants: p.variants?.map((nv) => ({ ...nv, buyPrice: 0 })),
          });
        } else {
          map.set(p.code, p);
        }
      });
      updated = Array.from(map.values()) as Product[];
    }
    setProducts(updated);
    StorageService.saveProducts(updated);

    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'import_products_excel',
      actionTitle: 'ایمپورت اکسل کالاها',
      details: `ورود ${importedProducts.length} کالا از فایل اکسل به شیوه ${mode === 'replace' ? 'جایگزینی کل' : 'ترکیب و بروزرسانی'}`,
      severity: mode === 'replace' ? 'critical' : 'warning',
      entityType: 'product',
      metadata: {
        importedCount: importedProducts.length,
        mode,
        totalAfterImport: updated.length,
      },
    });

    showToast(`تعداد ${importedProducts.length.toLocaleString('fa-IR')} کالا با موفقیت از فایل اکسل وارد انبار شد.`);
  };

  // 6.2 IMPORT CUSTOMERS FROM EXCEL
  const handleImportCustomers = (importedCustomers: Customer[], mode: 'merge' | 'replace') => {
    if (currentUser && !canUserModifyCustomers(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ایمپورت مشتریان را ندارد.');
      return;
    }
    let updated: Customer[];
    if (mode === 'replace') {
      updated = importedCustomers;
    } else {
      const map = new Map<string, Customer>(customers.map((c) => [c.name.trim().toLowerCase(), c]));
      importedCustomers.forEach((c) => map.set(c.name.trim().toLowerCase(), c));
      updated = Array.from(map.values()) as Customer[];
    }
    setCustomers(updated);
    StorageService.saveCustomers(updated);

    StorageService.logActivity({
      category: 'customer',
      actionType: 'import_customers_excel',
      actionTitle: 'ایمپورت اکسل مشتریان',
      details: `ورود ${importedCustomers.length} طرف‌حساب از فایل اکسل به شیوه ${mode === 'replace' ? 'جایگزینی کل' : 'ترکیب و بروزرسانی'}`,
      severity: mode === 'replace' ? 'critical' : 'warning',
      entityType: 'customer',
      metadata: {
        importedCount: importedCustomers.length,
        mode,
        totalAfterImport: updated.length,
      },
    });

    showToast(`تعداد ${importedCustomers.length.toLocaleString('fa-IR')} مشتری با موفقیت از فایل اکسل وارد سامانه شد.`);
  };

  // 7. CUSTOMERS MANAGEMENT
  const handleSaveCustomer = (customer: Customer) => {
    if (currentUser && !canUserModifyCustomers(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت یا ویرایش مشتریان را ندارد.');
      return;
    }
    let updated: Customer[];
    const exists = customers.some((c) => c.id === customer.id);
    if (exists) {
      updated = customers.map((c) => (c.id === customer.id ? customer : c));
    } else {
      updated = [customer, ...customers];
    }
    setCustomers(updated);
    StorageService.saveCustomers(updated);

    StorageService.logActivity({
      category: 'customer',
      actionType: exists ? 'edit_customer' : 'create_customer',
      actionTitle: exists ? 'ویرایش طرف‌حساب' : 'تعریف مشتری جدید',
      details: `ذخیره اطلاعات مشتری «${customer.name}» (${customer.phone || 'بدون تماس'}${customer.address ? ` • ${customer.address}` : ''})`,
      severity: exists ? 'warning' : 'info',
      entityType: 'customer',
      entityId: customer.id,
      entityLabel: customer.name,
      metadata: {
        phone: customer.phone || null,
        nationalId: customer.nationalId || null,
        customerType: customer.customerType || 'regular',
      },
    });

    showToast(`اطلاعات مشتری "${customer.name}" ذخیره شد.`);
  };

  const handleAddNewCustomerQuick = (customerData: Omit<Customer, 'id' | 'createdAt'>): Customer => {
    const newCust: Customer = {
      ...customerData,
      id: `cust-${Date.now()}`,
      createdAt: getCurrentJalaliDate(),
    };
    if (
      currentUser &&
      !canUserModifyCustomers(currentUser) &&
      !canUserCreateSalesInvoice(currentUser)
    ) {
      return newCust;
    }
    const updated = [newCust, ...customers];
    setCustomers(updated);
    StorageService.saveCustomers(updated);
    StorageService.logActivity({
      category: 'customer',
      actionType: 'create_customer',
      actionTitle: 'ثبت سریع مشتری جدید (حین صدور فاکتور)',
      details: `تعریف سریع مشتری «${newCust.name}» (${newCust.phone || 'بدون تماس'})`,
      severity: 'info',
      entityType: 'customer',
      entityId: newCust.id,
      entityLabel: newCust.name,
      metadata: {
        phone: newCust.phone || null,
        quickAdd: true,
      },
    });
    showToast(`مشتری "${newCust.name}" در دفترچه مشتریان ذخیره شد.`);
    return newCust;
  };

  const handleDeleteCustomer = (customerId: string) => {
    if (currentUser && !canUserModifyCustomers(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف مشتریان را ندارد.');
      return;
    }
    const cust = customers.find((c) => c.id === customerId);
    StorageService.deleteCustomer(customerId);
    const updated = StorageService.getCustomers();
    setCustomers(updated);

    StorageService.logActivity({
      category: 'customer',
      actionType: 'delete_customer',
      actionTitle: 'حذف طرف‌حساب/مشتری',
      details: `حذف مشتری «${cust?.name || customerId}» (${cust?.phone || 'بدون تماس'}) از دفترچه طرف‌حساب‌ها`,
      severity: 'critical',
      entityType: 'customer',
      entityId: customerId,
      entityLabel: cust?.name || customerId,
      metadata: {
        phone: cust?.phone || null,
      },
    });

    showToast('مشتری حذف شد.');
  };

  const handleSelectCustomerForInvoice = (customer: Customer) => {
    if (currentUser && !canUserCreateSalesInvoice(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز صدور فاکتور فروش را ندارد.');
      return;
    }
    setEditingInvoice(null);
    setPreselectedCustomerForInvoice(customer);
    setActiveTab('new-invoice');
  };

  // 7.1 CUSTOMER TRANSACTIONS (صورتحساب، ثبت واریزی و بدهی مشتری)
  const handleSaveCustomerTransaction = (txn: CustomerTransaction) => {
    if (
      currentUser &&
      (isReadOnlyUser(currentUser) ||
        isWarehouseUser(currentUser) ||
        (!canUserModifyCustomers(currentUser) && !canUserSettleInvoice(currentUser)))
    ) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت تراکنش مالی را ندارد.');
      return;
    }
    StorageService.addCustomerTransaction(txn);
    const updatedTxns = StorageService.getCustomerTransactions();
    setCustomerTransactions(updatedTxns);

    StorageService.logActivity({
      category: 'customer',
      actionType: txn.type === 'deposit' ? 'customer_deposit' : 'customer_debt',
      actionTitle: txn.type === 'deposit' ? 'ثبت واریزی طرف‌حساب' : 'ثبت سند بدهی مشتری',
      details: `${txn.type === 'deposit' ? 'واریز' : 'بدهی'} به مبلغ ${txn.amount.toLocaleString('fa-IR')} ${settings.currency} برای «${txn.customerName}» (${txn.title || 'سند مالی'})`,
      severity: 'info',
      entityType: 'transaction',
      entityId: txn.id,
      entityLabel: `${txn.customerName} (${txn.amount.toLocaleString('fa-IR')})`,
      metadata: {
        type: txn.type,
        amount: txn.amount,
        paymentMethod: txn.paymentMethod || null,
        customerName: txn.customerName,
        title: txn.title || null,
      },
    });

    showToast(
      txn.type === 'deposit'
        ? `واریزی به مبلغ ${txn.amount.toLocaleString('fa-IR')} ${settings.currency} در حساب «${txn.customerName}» ثبت شد.`
        : `سند بدهی به مبلغ ${txn.amount.toLocaleString('fa-IR')} ${settings.currency} برای «${txn.customerName}» ثبت شد.`
    );
  };

  const handleDeleteCustomerTransaction = (txnId: string) => {
    if (
      currentUser &&
      (isReadOnlyUser(currentUser) ||
        isWarehouseUser(currentUser) ||
        (!canUserModifyCustomers(currentUser) && !canUserSettleInvoice(currentUser)))
    ) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف تراکنش مالی را ندارد.');
      return;
    }
    const txn = customerTransactions.find((t) => t.id === txnId);
    StorageService.deleteCustomerTransaction(txnId);
    const updated = StorageService.getCustomerTransactions();
    setCustomerTransactions(updated);

    StorageService.logActivity({
      category: 'customer',
      actionType: 'delete_customer_transaction',
      actionTitle: 'حذف تراکنش مالی مشتری',
      details: `حذف سند مالی به مبلغ ${txn?.amount.toLocaleString('fa-IR') || '-'} ${settings.currency} از پرونده «${txn?.customerName || '-'}»`,
      severity: 'critical',
      entityType: 'transaction',
      entityId: txnId,
      entityLabel: txn?.customerName || txnId,
      metadata: {
        type: txn?.type || null,
        amount: txn?.amount ?? null,
        customerName: txn?.customerName || null,
      },
    });

    showToast('سند مالی مورد نظر حذف شد.');
  };

  // 7.5 PURCHASE INVOICES & WAREHOUSE INBOUND RECEIPTS
  const handleSavePurchaseInvoice = (
    newPurchaseInvoice: PurchaseInvoice,
    newInboundReceipt: InboundReceipt | null,
    newProductsCreated: Product[]
  ) => {
    const existingPurchase = purchaseInvoices.find((p) => p.id === newPurchaseInvoice.id);
    const isEdit = Boolean(existingPurchase);

    // بررسی سطح دسترسی: ثبت فاکتور خرید جدید نیازمند canCreatePurchaseInvoice است.
    // اگر صرفاً تغییر وضعیت تسویه فاکتور موجود باشد، دسترسی canSettleInvoices نیز مجاز است.
    if (currentUser && currentUser.role !== 'admin') {
      if (isReadOnlyUser(currentUser) || isWarehouseUser(currentUser)) {
        showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت یا ویرایش فاکتور خرید کالا و خدمات را ندارد.');
        return;
      }
      const canCreatePurchase = Boolean(currentUser.permissions.canCreatePurchaseInvoice);
      const canSettle = Boolean(
        currentUser.permissions.canSettleInvoices ??
          (currentUser.permissions.canCreateInvoice || currentUser.permissions.canViewReports)
      );

      const isOnlySettlementUpdate =
        isEdit &&
        existingPurchase &&
        existingPurchase.finalTotal === newPurchaseInvoice.finalTotal &&
        existingPurchase.items.length === newPurchaseInvoice.items.length &&
        newProductsCreated.length === 0;

      if (!canCreatePurchase && !(isOnlySettlementUpdate && canSettle)) {
        showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت یا ویرایش فاکتور خرید کالا و خدمات را ندارد.');
        return;
      }
    }

    const draftState = {
      products: StorageService.getProducts(),
      categories: StorageService.getCategories(),
      movements: StorageService.getMovements(),
      revivedCategoryNames: [] as string[],
    };
    let productsModified = false;
    let stockModified = false;

    if (newProductsCreated && newProductsCreated.length > 0) {
      newProductsCreated.forEach((p) => {
        StorageService.prepareProductUpsert(draftState, p, 'ثبت اولیه قیمت خرید کالا');
        productsModified = true;
      });
    }

    // Update buyPrice / purchasePrice of existing physical products (and variant buyPrice) if a new positive buyPrice was entered
    try {
      newPurchaseInvoice.items.forEach((item) => {
        if (item.isService || item.itemType === 'service' || !item.productId || (item.buyPrice || 0) <= 0) return;
        const existingProd = draftState.products.find((p) => p.id === item.productId);
        if (!existingProd) return;

        if (item.variantId && existingProd.hasVariants && Array.isArray(existingProd.variants)) {
          const targetVar = existingProd.variants.find((v) => v.id === item.variantId);
          if (targetVar && targetVar.buyPrice !== item.buyPrice) {
            StorageService.prepareProductUpsert(draftState, {
              ...existingProd,
              variants: existingProd.variants.map((v) =>
                v.id === item.variantId ? { ...v, buyPrice: item.buyPrice } : v
              ),
              updatedAt: getCurrentJalaliDate(),
            });
            productsModified = true;
          }
        } else if (existingProd.buyPrice !== item.buyPrice) {
          StorageService.prepareProductUpsert(draftState, {
            ...existingProd,
            buyPrice: item.buyPrice,
            purchasePrice: item.buyPrice,
            updatedAt: getCurrentJalaliDate(),
          });
          productsModified = true;
        }
      });
    } catch (e) {
      console.warn('Could not sync product buyPrice from purchase invoice:', e);
    }

    const activeUser = currentUser || StorageService.getLoggedInUser();
    const activeUserName = activeUser ? (activeUser.fullName || activeUser.name || activeUser.username) : 'مدیر سیستم';
    const activeUserRole = activeUser ? (activeUser.roleTitle || activeUser.role) : 'مدیر کل سیستم';

    const enrichedPurchaseInvoice: PurchaseInvoice = {
      ...newPurchaseInvoice,
      createdById: isEdit
        ? existingPurchase?.createdById || newPurchaseInvoice.createdById || activeUser?.id
        : newPurchaseInvoice.createdById || activeUser?.id,
      createdByName: isEdit
        ? existingPurchase?.createdByName || newPurchaseInvoice.createdByName || activeUserName
        : newPurchaseInvoice.createdByName || activeUserName,
      createdByRole: isEdit
        ? existingPurchase?.createdByRole || newPurchaseInvoice.createdByRole || activeUserRole
        : newPurchaseInvoice.createdByRole || activeUserRole,
      updatedById: isEdit ? activeUser?.id : newPurchaseInvoice.updatedById,
      updatedByName: isEdit ? activeUserName : newPurchaseInvoice.updatedByName,
    };

    const currentReceipts = StorageService.getInboundReceipts();
    const existingInboundReceipt = newInboundReceipt
      ? currentReceipts.find((r) => r.id === newInboundReceipt.id)
      : isEdit && existingPurchase?.inboundReceiptId
      ? currentReceipts.find((r) => r.id === existingPurchase.inboundReceiptId)
      : undefined;

    const enrichedInboundReceipt: InboundReceipt | undefined = newInboundReceipt
      ? {
          ...newInboundReceipt,
          createdById: isEdit
            ? existingInboundReceipt?.createdById || newInboundReceipt.createdById || activeUser?.id
            : newInboundReceipt.createdById || activeUser?.id,
          createdByName: isEdit
            ? existingInboundReceipt?.createdByName || newInboundReceipt.createdByName || activeUserName
            : newInboundReceipt.createdByName || activeUserName,
          createdByRole: isEdit
            ? existingInboundReceipt?.createdByRole || newInboundReceipt.createdByRole || activeUserRole
            : newInboundReceipt.createdByRole || activeUserRole,
        }
      : undefined;

    if (
      isEdit &&
      existingInboundReceipt &&
      existingInboundReceipt.status !== 'pending_verification' &&
      existingInboundReceipt.status !== 'rejected' &&
      Array.isArray(existingInboundReceipt.items)
    ) {
      const keptIds = new Set(
        (enrichedInboundReceipt?.items || []).map((ri) => ri.id).filter(Boolean)
      );
      existingInboundReceipt.items.forEach((oldItem) => {
        if (enrichedInboundReceipt && keptIds.has(oldItem.id)) return;
        const revertQty = Math.max(0, Number(oldItem.receivedQuantity) || 0);
        if (oldItem.productId && revertQty > 0) {
          const adjusted = StorageService.prepareStockAdjustment(
            draftState,
            oldItem.productId,
            'adjustment',
            -revertQty,
            `برگشت موجودی قلم حذف‌شده در ویرایش فاکتور خرید ${enrichedPurchaseInvoice.invoiceNumber}${oldItem.variantName ? ` [تنوع: ${oldItem.variantName}]` : ''} (حواله ورود ${existingInboundReceipt.receiptNumber})`,
            enrichedPurchaseInvoice.invoiceNumber,
            oldItem.variantId,
            oldItem.variantName
          );
          if (adjusted) stockModified = true;
        }
      });
    }

    const nextPurchases = StorageService.getPurchaseInvoices();
    const pIdx = nextPurchases.findIndex((i) => i.id === enrichedPurchaseInvoice.id);
    if (pIdx >= 0) {
      nextPurchases[pIdx] = enrichedPurchaseInvoice;
    } else {
      nextPurchases.unshift(enrichedPurchaseInvoice);
    }

    let nextReceipts: InboundReceipt[] | undefined;
    let deletedReceiptIds: string[] | undefined;
    if (isEdit && existingPurchase?.inboundReceiptId && !newInboundReceipt) {
      deletedReceiptIds = [existingPurchase.inboundReceiptId];
      nextReceipts = currentReceipts.filter((r) => r.id !== existingPurchase.inboundReceiptId);
    } else if (enrichedInboundReceipt) {
      nextReceipts = [...currentReceipts];
      const rIdx = nextReceipts.findIndex((r) => r.id === enrichedInboundReceipt.id);
      if (rIdx >= 0) {
        nextReceipts[rIdx] = enrichedInboundReceipt;
      } else {
        nextReceipts.unshift(enrichedInboundReceipt);
      }
    }

    StorageService.saveInboundTransaction({
      ...(draftState.revivedCategoryNames.length > 0
        ? {
            categories: draftState.categories,
            revivedCategoryNames: draftState.revivedCategoryNames,
          }
        : {}),
      ...(productsModified || stockModified ? { products: draftState.products } : {}),
      ...(stockModified ? { movements: draftState.movements } : {}),
      ...(nextReceipts ? { inboundReceipts: nextReceipts } : {}),
      ...(deletedReceiptIds ? { deletedInboundReceiptIds: deletedReceiptIds } : {}),
      purchaseInvoices: nextPurchases,
    });
    loadData(true);

    const isServiceOnly = Boolean(newPurchaseInvoice.isServiceOnly || !newInboundReceipt);

    StorageService.logActivity({
      category: 'purchase',
      actionType: isEdit ? 'edit_purchase_invoice' : 'create_purchase_invoice',
      actionTitle: isEdit
        ? 'ویرایش فاکتور خرید'
        : isServiceOnly
        ? 'ثبت فاکتور خرید خدمات و هزینه'
        : 'ثبت فاکتور خرید و صدور حواله ورود',
      details: isEdit
        ? `ویرایش فاکتور خرید ${newPurchaseInvoice.invoiceNumber} از «${newPurchaseInvoice.supplierName}» به مبلغ ${newPurchaseInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency}`
        : isServiceOnly
        ? `ثبت فاکتور خرید خدمات ${newPurchaseInvoice.invoiceNumber} از «${newPurchaseInvoice.supplierName}» به مبلغ ${newPurchaseInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency}`
        : `ثبت فاکتور خرید ${newPurchaseInvoice.invoiceNumber} از «${newPurchaseInvoice.supplierName}» به مبلغ ${newPurchaseInvoice.finalTotal.toLocaleString('fa-IR')} ${settings.currency} و صدور حواله ورود ${newInboundReceipt?.receiptNumber || ''}`,
      severity: isEdit ? 'warning' : 'info',
      entityType: 'purchase',
      entityId: newPurchaseInvoice.id,
      entityLabel: `#${newPurchaseInvoice.invoiceNumber} (${newPurchaseInvoice.supplierName})`,
      metadata: {
        invoiceNumber: newPurchaseInvoice.invoiceNumber,
        supplierName: newPurchaseInvoice.supplierName,
        itemsCount: newPurchaseInvoice.items.length,
        finalTotal: newPurchaseInvoice.finalTotal,
        paidAmount: newPurchaseInvoice.paidAmount,
        isServiceOnly,
        inboundReceiptNumber: newInboundReceipt?.receiptNumber || null,
      },
    });

    showToast(
      isEdit
        ? `تغییرات فاکتور خرید شماره ${newPurchaseInvoice.invoiceNumber} با موفقیت ذخیره شد.`
        : isServiceOnly
        ? `فاکتور خرید خدمات شماره ${newPurchaseInvoice.invoiceNumber} و وضعیت پرداخت هزینه با موفقیت ثبت گردید.`
        : existingInboundReceipt
        ? `فاکتور خرید شماره ${newPurchaseInvoice.invoiceNumber} ثبت و به حواله ورود ${newInboundReceipt?.receiptNumber || ''} متصل شد.`
        : `فاکتور خرید شماره ${newPurchaseInvoice.invoiceNumber} ثبت شد و حواله ورود ${newInboundReceipt?.receiptNumber || ''} به انبار ارسال گردید.`
    );

    // ارسال خودکار گزارش فاکتور خرید و حواله ورود کالا به تلگرام
    const liveSettings = StorageService.getSettings() || settings;
    const actorCanViewBuyPrices = !activeUser || canUserViewBuyPrices(activeUser);
    if (liveSettings.telegramBotEnabled) {
      if (!isEdit) {
        if (liveSettings.telegramAutoSendPurchaseInvoice && actorCanViewBuyPrices) {
          autoSendPurchaseInvoiceReportToTelegram(enrichedPurchaseInvoice, liveSettings, {
            onStart: () => showToast('در حال ارسال گزارش فاکتور خرید به تلگرام...'),
            onSuccess: (msg) => showToast(msg || '✈️ گزارش فاکتور خرید به تلگرام ارسال گردید.'),
            onError: (err) => showToast('⚠️ خطا در ارسال فاکتور خرید به تلگرام: ' + err),
          });
        }
        const shouldSendInboundIssue =
          liveSettings.telegramAutoSendInboundReceiptIssue ??
          Boolean(liveSettings.telegramAutoSendInboundReceipt);
        if (enrichedInboundReceipt && !existingInboundReceipt && shouldSendInboundIssue) {
          autoSendInboundReceiptReportToTelegram(enrichedInboundReceipt, false, liveSettings, {
            onStart: () => showToast('در حال ارسال خودکار گزارش حواله ورود به تلگرام...'),
            onSuccess: (msg) => showToast(msg || '✈️ گزارش حواله ورود به تلگرام ارسال گردید.'),
            onError: (err) => showToast('⚠️ خطا در ارسال گزارش حواله ورود به تلگرام: ' + err),
          });
        }
        if (actorCanViewBuyPrices && enrichedPurchaseInvoice.paidAmount > 0 && liveSettings.telegramAutoSendSupplierPayment !== false) {
          autoSendSupplierPaymentReportToTelegram(
            {
              supplierName: enrichedPurchaseInvoice.supplierName,
              supplierPhone: enrichedPurchaseInvoice.supplierPhone,
              amount: enrichedPurchaseInvoice.paidAmount,
              paymentMethod: enrichedPurchaseInvoice.paymentMethod,
              trackingNumber: enrichedPurchaseInvoice.transferDescription,
              bankName: undefined,
              chequeDueDate: enrichedPurchaseInvoice.chequeDueDate,
              invoiceNumber: enrichedPurchaseInvoice.invoiceNumber,
              date: enrichedPurchaseInvoice.date,
              title: `پرداخت وجه فاکتور خرید ${enrichedPurchaseInvoice.invoiceNumber}`,
              notes: enrichedPurchaseInvoice.notes,
              recordedBy: activeUserName,
            },
            liveSettings,
            {
              onSuccess: (msg) => showToast(msg || '✈️ رسید پرداخت به تامین‌کننده به تلگرام ارسال گردید.'),
              onError: (err) => showToast('⚠️ خطا در ارسال رسید پرداخت به تلگرام: ' + err),
            }
          ).catch((err) => console.warn('[Telegram Auto-Send] Purchase invoice payment report error:', err));
        }
      } else if (actorCanViewBuyPrices && existingPurchase && liveSettings.telegramAutoSendSupplierPayment !== false) {
        const oldPaid =
          existingPurchase.paymentStatus === 'paid'
            ? existingPurchase.finalTotal
            : existingPurchase.paymentStatus === 'unpaid'
            ? 0
            : Math.max(0, existingPurchase.paidAmount || 0);
        const newPaid =
          enrichedPurchaseInvoice.paymentStatus === 'paid'
            ? enrichedPurchaseInvoice.finalTotal
            : enrichedPurchaseInvoice.paymentStatus === 'unpaid'
            ? 0
            : Math.max(0, enrichedPurchaseInvoice.paidAmount || 0);
        const paidDelta = Math.max(0, newPaid - oldPaid);
        if (paidDelta > 0) {
          autoSendSupplierPaymentReportToTelegram(
            {
              supplierName: enrichedPurchaseInvoice.supplierName,
              supplierPhone: enrichedPurchaseInvoice.supplierPhone,
              amount: paidDelta,
              paymentMethod: enrichedPurchaseInvoice.paymentMethod,
              trackingNumber: enrichedPurchaseInvoice.transferDescription,
              chequeDueDate: enrichedPurchaseInvoice.chequeDueDate,
              invoiceNumber: enrichedPurchaseInvoice.invoiceNumber,
              date: getCurrentJalaliDate(),
              title: `پرداخت / تسویه فاکتور خرید ${enrichedPurchaseInvoice.invoiceNumber}`,
              notes: enrichedPurchaseInvoice.notes,
              recordedBy: activeUserName,
            },
            liveSettings,
            {
              onSuccess: (msg) => showToast(msg || '✈️ رسید پرداخت به تامین‌کننده به تلگرام ارسال گردید.'),
              onError: (err) => showToast('⚠️ خطا در ارسال رسید پرداخت به تلگرام: ' + err),
            }
          ).catch((err) => console.warn('[Telegram Auto-Send] Purchase settlement payment report error:', err));
        }
      }
    }
  };

  const handleDeletePurchaseInvoice = (invoiceId: string) => {
    if (
      currentUser &&
      (isReadOnlyUser(currentUser) ||
        isWarehouseUser(currentUser) ||
        (currentUser.role !== 'admin' &&
          !currentUser.permissions?.canAccessAdmin &&
          !currentUser.permissions?.canDeleteInvoice))
    ) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف فاکتور خرید را ندارد.');
      return;
    }
    const inv = StorageService.getPurchaseInvoices().find((p) => p.id === invoiceId) ||
      purchaseInvoices.find((p) => p.id === invoiceId);
    const stockState = {
      products: StorageService.getProducts(),
      movements: StorageService.getMovements(),
    };
    let reversedConfirmedStock = false;
    let deletedReceiptId: string | undefined;

    if (inv?.inboundReceiptId) {
      const receipt =
        StorageService.getInboundReceipts().find((r) => r.id === inv.inboundReceiptId) ||
        inboundReceipts.find((r) => r.id === inv.inboundReceiptId);
      if (receipt && receipt.status !== 'pending_verification' && Array.isArray(receipt.items)) {
        receipt.items.forEach((it) => {
          const qty = Math.max(0, Number(it.receivedQuantity) || 0);
          if (it.productId && qty > 0) {
            const adjusted = StorageService.prepareStockAdjustment(
              stockState,
              it.productId,
              'adjustment',
              -qty,
              `برگشت موجودی بابت حذف فاکتور خرید ${inv.invoiceNumber}${it.variantName ? ` [تنوع: ${it.variantName}]` : ''} (حواله ورود ${receipt.receiptNumber})`,
              inv.invoiceNumber,
              it.variantId
            );
            if (adjusted) reversedConfirmedStock = true;
          }
        });
      }
      deletedReceiptId = inv.inboundReceiptId;
    }

    const remainingPurchases = StorageService.getPurchaseInvoices().filter((p) => p.id !== invoiceId);
    const remainingReceipts = deletedReceiptId
      ? StorageService.getInboundReceipts().filter((r) => r.id !== deletedReceiptId)
      : undefined;

    StorageService.saveInboundTransaction({
      ...(reversedConfirmedStock ? { products: stockState.products, movements: stockState.movements } : {}),
      ...(remainingReceipts ? { inboundReceipts: remainingReceipts } : {}),
      ...(deletedReceiptId ? { deletedInboundReceiptIds: [deletedReceiptId] } : {}),
      purchaseInvoices: remainingPurchases,
      deletedPurchaseInvoiceIds: [invoiceId],
    });
    loadData(true);

    StorageService.logActivity({
      category: 'purchase',
      actionType: 'delete_purchase_invoice',
      actionTitle: 'حذف فاکتور خرید',
      details: `حذف فاکتور خرید شماره ${inv?.invoiceNumber || invoiceId} تامین‌کننده «${inv?.supplierName || '-'}» به مبلغ ${(inv?.finalTotal || 0).toLocaleString('fa-IR')} ${settings.currency}${reversedConfirmedStock ? ' (همراه با برگشت موجودی حواله تاییدشده)' : ''}`,
      severity: 'critical',
      entityType: 'purchase',
      entityId: invoiceId,
      entityLabel: inv ? `#${inv.invoiceNumber} (${inv.supplierName})` : invoiceId,
      metadata: {
        invoiceNumber: inv?.invoiceNumber || null,
        supplierName: inv?.supplierName || null,
        finalTotal: inv?.finalTotal ?? null,
        reversedConfirmedStock,
      },
    });

    showToast(
      reversedConfirmedStock
        ? 'فاکتور خرید حذف و موجودی حواله تاییدشده از انبار کسر (برگشت) شد.'
        : 'فاکتور خرید حذف گردید.'
    );
  };

  const handleConfirmInboundReceipt = (
    receiptId: string,
    verifiedItems: InboundReceiptItem[],
    warehouseNotes: string,
    verifiedBy: string,
    receiptUpdates?: InboundReceiptVerificationUpdates
  ) => {
    if (!canCurrentUserOperateWarehouse()) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز تایید حواله ورود به انبار را ندارد.');
      return;
    }
    const receipt =
      StorageService.getInboundReceipts().find((r) => r.id === receiptId) ||
      inboundReceipts.find((r) => r.id === receiptId);
    if (!receipt) return;

    const alreadyVerified = receipt.status !== 'pending_verification';
    const actorCanViewBuyPrices = !currentUser || canUserViewBuyPrices(currentUser);
    const txState = {
      products: StorageService.getProducts(),
      categories: StorageService.getCategories(),
      movements: StorageService.getMovements(),
      revivedCategoryNames: [] as string[],
    };
    const createdProductMap = new Map<string, Product>();
    let createdProductsCount = 0;

    // 1. Resolve/create categories and create or update catalog products for edited items in memory
    const resolvedItems: InboundReceiptItem[] = verifiedItems.map((rawItem) => {
      const cleanName = String(rawItem.productName || '').replace(/\s+/g, ' ').trim();
      const cleanUnit = String(rawItem.unit || 'عدد').trim() || 'عدد';
      const rawCat = normalizeCategoryName(rawItem.category || '') || 'عمومی';

      let canonicalCat = txState.categories.find((c) => categoryKey(c) === categoryKey(rawCat));
      if (!canonicalCat) {
        txState.categories = [...txState.categories, rawCat];
        canonicalCat = rawCat;
      }
      if (!txState.revivedCategoryNames.some((c) => categoryKey(c) === categoryKey(canonicalCat!))) {
        txState.revivedCategoryNames = [...txState.revivedCategoryNames, canonicalCat];
      }

      const rawCode = String(rawItem.productCode || '').trim();
      const cleanCode = /^NEW-(PHOTO|VOICE|MANUAL)$/i.test(rawCode) ? '' : rawCode;
      const expectedQty = Math.max(0, Number(rawItem.expectedQuantity) || 0);
      const receivedQty = Math.max(0, Number(rawItem.receivedQuantity) || 0);
      const discrepancy = receivedQty - expectedQty;

      const isTempId =
        !rawItem.productId ||
        rawItem.productId.startsWith('voice-prod-') ||
        rawItem.productId.startsWith('photo-prod-') ||
        rawItem.productId.startsWith('manual-prod-');
      const existingProd = !isTempId
        ? txState.products.find((p) => p.id === rawItem.productId)
        : undefined;

      if (existingProd) {
        const nextName = cleanName || existingProd.name;
        const nextCode = cleanCode || existingProd.code;
        const nextBuy =
          actorCanViewBuyPrices && Number(rawItem.buyPrice) > 0
            ? Number(rawItem.buyPrice)
            : Number(existingProd.buyPrice) || 0;
        const nextSell =
          Number(rawItem.sellPrice) > 0
            ? Number(rawItem.sellPrice)
            : Number(existingProd.sellPrice) || 0;

        const changedCatalogFields =
          nextName !== existingProd.name ||
          canonicalCat !== existingProd.category ||
          nextCode !== existingProd.code ||
          cleanUnit !== existingProd.unit ||
          (actorCanViewBuyPrices && nextBuy !== (Number(existingProd.buyPrice) || 0)) ||
          nextSell !== (Number(existingProd.sellPrice) || 0);

        if (changedCatalogFields && !existingProd.hasVariants) {
          StorageService.prepareProductUpsert(
            txState,
            {
              id: existingProd.id,
              name: nextName,
              code: nextCode,
              category: canonicalCat,
              unit: cleanUnit,
              buyPrice: nextBuy,
              sellPrice: nextSell,
              stock: existingProd.stock,
            },
            'ویرایش سریع در تایید حواله ورود'
          );
        } else if (existingProd.hasVariants) {
          const targetVarIdx = Array.isArray(existingProd.variants)
            ? existingProd.variants.findIndex(
                (v) =>
                  (rawItem.variantId && v.id === rawItem.variantId) ||
                  (!rawItem.variantId && existingProd.variants!.length === 1) ||
                  (rawItem.variantName &&
                    v.name.trim().toLowerCase() === rawItem.variantName.trim().toLowerCase())
              )
            : -1;
          const targetVar = targetVarIdx >= 0 ? existingProd.variants![targetVarIdx] : undefined;
          const nextVarBuy =
            actorCanViewBuyPrices && Number(rawItem.buyPrice) > 0
              ? Number(rawItem.buyPrice)
              : Number(targetVar?.buyPrice) || 0;
          const nextVarSell =
            Number(rawItem.sellPrice) > 0
              ? Number(rawItem.sellPrice)
              : Number(targetVar?.sellPrice) || 0;
          const variantPriceChanged =
            Boolean(targetVar) &&
            ((actorCanViewBuyPrices && nextVarBuy > 0 && nextVarBuy !== (Number(targetVar?.buyPrice) || 0)) ||
              (nextVarSell > 0 && nextVarSell !== (Number(targetVar?.sellPrice) || 0)));

          if (
            variantPriceChanged ||
            nextName !== existingProd.name ||
            canonicalCat !== existingProd.category ||
            cleanUnit !== existingProd.unit ||
            nextCode !== existingProd.code
          ) {
            const nextVariants =
              variantPriceChanged && Array.isArray(existingProd.variants)
                ? existingProd.variants.map((v, vIdx) =>
                    vIdx === targetVarIdx
                      ? {
                          ...v,
                          ...(actorCanViewBuyPrices && nextVarBuy > 0 ? { buyPrice: nextVarBuy } : {}),
                          ...(nextVarSell > 0 ? { sellPrice: nextVarSell } : {}),
                        }
                      : v
                  )
                : existingProd.variants;
            StorageService.prepareProductUpsert(
              txState,
              {
                id: existingProd.id,
                name: nextName,
                code: nextCode,
                category: canonicalCat,
                unit: cleanUnit,
                variants: nextVariants,
                stock: existingProd.stock,
              },
              'ویرایش سریع در تایید حواله ورود'
            );
          }
        }

        return {
          ...rawItem,
          productId: existingProd.id,
          productName: nextName,
          productCode: nextCode || existingProd.code || '',
          category: canonicalCat,
          unit: cleanUnit,
          expectedQuantity: expectedQty,
          receivedQuantity: receivedQty,
          discrepancy,
          buyPrice: nextBuy,
          sellPrice: nextSell,
          matchConfidence: 'exact',
        };
      }

      // Unmatched / newly added item: create catalog product cleanly (deduplicated within same receipt)
      if (cleanName) {
        const dedupKey = `${cleanName.toLowerCase()}::${categoryKey(canonicalCat)}`;
        let targetProduct = createdProductMap.get(dedupKey);
        if (!targetProduct) {
          targetProduct = StorageService.prepareProductUpsert(txState, {
            name: cleanName,
            code: cleanCode,
            category: canonicalCat,
            unit: cleanUnit,
            buyPrice: actorCanViewBuyPrices ? Math.max(0, Number(rawItem.buyPrice) || 0) : 0,
            sellPrice: Math.max(0, Number(rawItem.sellPrice) || 0),
            stock: 0,
          });
          createdProductMap.set(dedupKey, targetProduct);
          createdProductsCount += 1;
        }

        return {
          ...rawItem,
          productId: targetProduct.id,
          productName: targetProduct.name,
          productCode: targetProduct.code || cleanCode,
          category: targetProduct.category || canonicalCat,
          unit: targetProduct.unit || cleanUnit,
          expectedQuantity: expectedQty,
          receivedQuantity: receivedQty,
          discrepancy,
          buyPrice: Number(rawItem.buyPrice) || Number(targetProduct.buyPrice) || 0,
          sellPrice: Number(rawItem.sellPrice) || Number(targetProduct.sellPrice) || 0,
          matchConfidence: 'exact',
        };
      }

      return {
        ...rawItem,
        category: canonicalCat,
        unit: cleanUnit,
        expectedQuantity: expectedQty,
        receivedQuantity: receivedQty,
        discrepancy,
      };
    });

    const hasDiscrepancy = resolvedItems.some((i) => i.discrepancy !== 0);
    const newStatus: InboundReceiptStatus = hasDiscrepancy ? 'has_discrepancy' : 'confirmed';

    const nextSupplierName =
      receiptUpdates?.supplierName !== undefined && receiptUpdates.supplierName.trim()
        ? receiptUpdates.supplierName.trim()
        : receipt.supplierName;
    const nextPurchaseInvoiceNumber =
      receiptUpdates?.purchaseInvoiceNumber !== undefined
        ? receiptUpdates.purchaseInvoiceNumber.trim()
        : receipt.purchaseInvoiceNumber;
    const nextDate =
      receiptUpdates?.date !== undefined && receiptUpdates.date.trim()
        ? receiptUpdates.date.trim()
        : receipt.date;

    const updatedReceipt: InboundReceipt = {
      ...receipt,
      supplierName: nextSupplierName,
      purchaseInvoiceNumber: nextPurchaseInvoiceNumber,
      date: nextDate,
      items: resolvedItems,
      totalExpectedQuantity: resolvedItems.reduce((sum, i) => sum + i.expectedQuantity, 0),
      totalReceivedQuantity: resolvedItems.reduce((sum, i) => sum + i.receivedQuantity, 0),
      totalDiscrepancy: resolvedItems.reduce((sum, i) => sum + i.discrepancy, 0),
      status: newStatus,
      warehouseNotes,
      verifiedBy,
      verifiedDate: receipt.verifiedDate || getCurrentJalaliDate(),
    };

    // 2. Adjust inventory stock in memory using delta against previously confirmed quantities
    const stockDeltaMap = new Map<
      string,
      {
        productId: string;
        variantId?: string;
        variantName?: string;
        oldQty: number;
        newQty: number;
        discrepancy: number;
        discrepancyReason?: string;
      }
    >();

    if (alreadyVerified && Array.isArray(receipt.items)) {
      receipt.items.forEach((oldItem) => {
        if (!oldItem.productId) return;
        const key = `${oldItem.productId}::${oldItem.variantId || ''}`;
        const prev = stockDeltaMap.get(key) || {
          productId: oldItem.productId,
          variantId: oldItem.variantId,
          variantName: oldItem.variantName,
          oldQty: 0,
          newQty: 0,
          discrepancy: 0,
        };
        prev.oldQty += Math.max(0, Number(oldItem.receivedQuantity) || 0);
        stockDeltaMap.set(key, prev);
      });
    }

    resolvedItems.forEach((newItem) => {
      if (!newItem.productId) return;
      const key = `${newItem.productId}::${newItem.variantId || ''}`;
      const prev = stockDeltaMap.get(key) || {
        productId: newItem.productId,
        variantId: newItem.variantId,
        variantName: newItem.variantName,
        oldQty: 0,
        newQty: 0,
        discrepancy: newItem.discrepancy,
        discrepancyReason: newItem.discrepancyReason,
      };
      prev.newQty += Math.max(0, Number(newItem.receivedQuantity) || 0);
      if (newItem.variantName) prev.variantName = newItem.variantName;
      prev.discrepancy = newItem.discrepancy;
      prev.discrepancyReason = newItem.discrepancyReason;
      stockDeltaMap.set(key, prev);
    });

    const skippedStockProducts: string[] = [];
    stockDeltaMap.forEach((entry) => {
      const delta = entry.newQty - entry.oldQty;
      if (delta === 0) return;

      let adjusted = false;
      if (delta > 0) {
        adjusted = StorageService.prepareStockAdjustment(
          txState,
          entry.productId,
          'purchase',
          delta,
          `${alreadyVerified ? 'اصلاح شمارش و افزایش موجودی حواله' : 'ورود به انبار طی حواله'} ${receipt.receiptNumber}${entry.variantName ? ` [تنوع: ${entry.variantName}]` : ''} (${nextSupplierName}${nextPurchaseInvoiceNumber ? ` • مرجع: ${nextPurchaseInvoiceNumber}` : ''})${
            entry.discrepancy !== 0
              ? ` [مغایرت: ${entry.discrepancy > 0 ? '+' : ''}${entry.discrepancy} ${entry.discrepancyReason || ''}]`
              : ''
          }`,
          nextPurchaseInvoiceNumber,
          entry.variantId,
          entry.variantName
        );
      } else {
        adjusted = StorageService.prepareStockAdjustment(
          txState,
          entry.productId,
          'adjustment',
          delta,
          `اصلاح کاهشی شمارش حواله ورود ${receipt.receiptNumber}${entry.variantName ? ` [تنوع: ${entry.variantName}]` : ''} (${nextSupplierName})`,
          nextPurchaseInvoiceNumber,
          entry.variantId,
          entry.variantName
        );
      }
      if (!adjusted) {
        const skippedProd = txState.products.find((p) => p.id === entry.productId);
        if (skippedProd) {
          skippedStockProducts.push(skippedProd.name);
        }
      }
    });

    // 3. Prepare Inbound Receipt list & corresponding Purchase Invoice status update
    const nextReceipts = StorageService.getInboundReceipts();
    const recIdx = nextReceipts.findIndex((r) => r.id === updatedReceipt.id);
    if (recIdx >= 0) {
      nextReceipts[recIdx] = updatedReceipt;
    } else {
      nextReceipts.unshift(updatedReceipt);
    }

    const currentPurchases = StorageService.getPurchaseInvoices();
    const purIdx = currentPurchases.findIndex((p) => p.id === receipt.purchaseInvoiceId);
    let nextPurchases: PurchaseInvoice[] | undefined;
    if (purIdx >= 0) {
      nextPurchases = currentPurchases.map((p, idx) =>
        idx === purIdx
          ? {
              ...p,
              supplierName: nextSupplierName || p.supplierName,
              status: hasDiscrepancy ? 'has_discrepancy' : 'completed',
            }
          : p
      );
    }

    // 4. Commit all changes atomically in one localStorage + server push batch
    StorageService.saveInboundTransaction({
      categories: txState.categories,
      revivedCategoryNames: txState.revivedCategoryNames,
      products: txState.products,
      movements: txState.movements,
      inboundReceipts: nextReceipts,
      ...(nextPurchases ? { purchaseInvoices: nextPurchases } : {}),
    });

    loadData(true);

    StorageService.logActivity({
      category: 'warehouse',
      actionType: hasDiscrepancy ? 'verify_inbound_discrepancy' : 'verify_inbound_success',
      actionTitle: hasDiscrepancy ? 'تایید حواله ورود با مغایرت' : 'تایید حواله ورود به انبار',
      details: `تایید حواله ورود ${receipt.receiptNumber} (${nextSupplierName} • مرجع: ${nextPurchaseInvoiceNumber}) توسط ${verifiedBy}${createdProductsCount > 0 ? ` • تعریف ${createdProductsCount} کالای جدید` : ''}${hasDiscrepancy ? ' (همراه با ثبت مغایرت)' : ''}`,
      severity: hasDiscrepancy ? 'warning' : 'info',
      entityType: 'inbound_receipt',
      entityId: receipt.id,
      entityLabel: receipt.receiptNumber,
      metadata: {
        receiptNumber: receipt.receiptNumber,
        purchaseInvoiceNumber: nextPurchaseInvoiceNumber,
        supplierName: nextSupplierName,
        verifiedBy,
        createdProductsCount,
        totalReceivedQuantity: updatedReceipt.totalReceivedQuantity,
        totalDiscrepancy: updatedReceipt.totalDiscrepancy,
        hasDiscrepancy,
      },
    });

    const createdNotice = createdProductsCount > 0 ? ` و ${createdProductsCount} کالای جدید در انبار تعریف شد` : '';
    const skippedNotice =
      skippedStockProducts.length > 0
        ? ` (⚠️ به دلیل نامشخص بودن تنوع، موجودی ${Array.from(new Set(skippedStockProducts)).join('، ')} تغییر نکرد)`
        : '';
    showToast(
      (hasDiscrepancy
        ? `حواله ورود ${receipt.receiptNumber} با ثبت مغایرت تایید شد${createdNotice} و موجودی انبار به‌روزرسانی گردید.`
        : `حواله ورود ${receipt.receiptNumber} تایید شد${createdNotice} و موجودی انبار افزایش یافت.`) + skippedNotice
    );

    // حذف پیام «در انتظار بررسی» در تلگرام و ارسال پیام تایید ورود کالا
    const liveSettings = StorageService.getSettings() || settings;
    const shouldSendInboundConfirm =
      liveSettings.telegramAutoSendInboundReceiptConfirm ??
      Boolean(liveSettings.telegramAutoSendInboundReceipt);
    const isTelegramInbound =
      updatedReceipt.source === 'telegram_photo' ||
      updatedReceipt.source === 'telegram_voice' ||
      (Array.isArray(updatedReceipt.telegramPendingMessages) &&
        updatedReceipt.telegramPendingMessages.length > 0);
    const defaultTgChatId = String(liveSettings.telegramChatId || '').trim();
    const sendMode = liveSettings.telegramSendMode || 'text_only';
    const isTextOnlyMode = sendMode === 'text_only' || (sendMode as string) === 'text';

    if (isTelegramInbound) {
      completeInboundReceiptTelegramNotification(updatedReceipt, liveSettings).then((tgRes) => {
        const latestStoredReceipt =
          StorageService.getInboundReceipts().find((r) => r.id === updatedReceipt.id) || updatedReceipt;
        let receiptForReport = latestStoredReceipt;

        if (tgRes.success && !tgRes.skipped) {
          const clearedReceipt: InboundReceipt = {
            ...latestStoredReceipt,
            telegramPendingMessages: [],
            telegramPendingMessagesCleared: true,
          };
          receiptForReport = clearedReceipt;
          StorageService.saveInboundReceipt(clearedReceipt);
          loadData(true);
          if (tgRes.deletedCount > 0) {
            showToast('✈️ پیام «در انتظار بررسی» از تلگرام حذف شد و تاییدیه ورود کالا ارسال گردید.');
          } else if (tgRes.sentChatIds.length > 0) {
            showToast('✈️ پیام تایید ورود کالا با موفقیت به تلگرام ارسال شد.');
          }
        } else if (tgRes.error && !tgRes.skipped) {
          showToast('⚠️ خطا در بروزرسانی پیام تلگرام: ' + tgRes.error);
        }

        // اگر ارسال خودکار گزارش تایید ورود فعال است و هنوز به کانال پیش‌فرض (یا در حالت PDF) ارسال نشده باشد
        const alreadySentDefault = Boolean(defaultTgChatId && tgRes.sentChatIds.includes(defaultTgChatId));
        if (liveSettings.telegramBotEnabled && shouldSendInboundConfirm && (!alreadySentDefault || !isTextOnlyMode)) {
          autoSendInboundReceiptReportToTelegram(receiptForReport, true, liveSettings, {
            onStart: () => showToast('در حال ارسال خودکار گزارش تایید ورود به تلگرام...'),
            onSuccess: (msg) => showToast(msg || '✈️ گزارش تایید ورود کالا با موفقیت به تلگرام ارسال شد.'),
            onError: (err) => showToast('⚠️ خطا در ارسال گزارش تایید ورود به تلگرام: ' + err),
          });
        }
      });
    } else if (liveSettings.telegramBotEnabled && shouldSendInboundConfirm) {
      autoSendInboundReceiptReportToTelegram(updatedReceipt, true, liveSettings, {
        onStart: () => showToast('در حال ارسال خودکار گزارش تایید ورود به تلگرام...'),
        onSuccess: (msg) => showToast(msg || '✈️ گزارش تایید ورود کالا با موفقیت به تلگرام ارسال شد.'),
        onError: (err) => showToast('⚠️ خطا در ارسال گزارش تایید ورود به تلگرام: ' + err),
      });
    }

    if (
      receiptUpdates?.openPurchaseInvoiceAfterConfirm &&
      canUserCreatePurchase(currentUser) &&
      !updatedReceipt.purchaseInvoiceId
    ) {
      setPurchaseDraftFromReceipt(updatedReceipt);
    }
  };

  const handleCreatePurchaseFromReceipt = (receipt: InboundReceipt) => {
    if (!canUserCreatePurchase(currentUser)) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز ثبت فاکتور خرید را ندارد.');
      return;
    }
    const latestReceipt =
      StorageService.getInboundReceipts().find((r) => r.id === receipt.id) || receipt;
    const latestPurchases = StorageService.getPurchaseInvoices();
    const alreadyLinked = Boolean(
      (latestReceipt.purchaseInvoiceId && latestReceipt.purchaseInvoiceId.trim()) ||
        latestPurchases.some((p) => p.inboundReceiptId === latestReceipt.id)
    );
    if (alreadyLinked) {
      showToast('برای این حواله ورود قبلاً فاکتور خرید ثبت شده است.');
      return;
    }
    setPurchaseDraftFromReceipt(latestReceipt);
  };

  const handleDeleteInboundReceipt = (receiptId: string) => {
    const canDeleteReceipt =
      currentUser &&
      !isReadOnlyUser(currentUser) &&
      currentUser.role !== 'warehouse' &&
      (currentUser.role === 'admin' ||
        currentUser.permissions?.canAccessAdmin ||
        currentUser.permissions?.canManageInventory ||
        currentUser.permissions?.canDeleteInvoice);
    if (!canDeleteReceipt) {
      showToast('دسترسی غیرمجاز: سمت کاربری شما مجوز حذف حواله ورود را ندارد.');
      return;
    }

    const receipt =
      StorageService.getInboundReceipts().find((r) => r.id === receiptId) ||
      inboundReceipts.find((r) => r.id === receiptId);
    if (!receipt) return;

    const stockState = {
      products: StorageService.getProducts(),
      movements: StorageService.getMovements(),
    };
    let reversedConfirmedStock = false;
    if (
      receipt.status !== 'pending_verification' &&
      receipt.status !== 'rejected' &&
      Array.isArray(receipt.items)
    ) {
      receipt.items.forEach((it) => {
        const qty = Math.max(0, Number(it.receivedQuantity) || 0);
        if (it.productId && qty > 0) {
          const adjusted = StorageService.prepareStockAdjustment(
            stockState,
            it.productId,
            'adjustment',
            -qty,
            `برگشت موجودی بابت حذف حواله ورود ${receipt.receiptNumber}${it.variantName ? ` [تنوع: ${it.variantName}]` : ''} (${receipt.supplierName})`,
            receipt.purchaseInvoiceNumber || receipt.receiptNumber,
            it.variantId
          );
          if (adjusted) reversedConfirmedStock = true;
        }
      });
    }

    const currentPurchases = StorageService.getPurchaseInvoices();
    const linkedPurchase =
      currentPurchases.find((p) => p.id === receipt.purchaseInvoiceId || p.inboundReceiptId === receipt.id) ||
      purchaseInvoices.find((p) => p.id === receipt.purchaseInvoiceId || p.inboundReceiptId === receipt.id);

    const nextPurchases = linkedPurchase
      ? currentPurchases.map((p) =>
          p.id === linkedPurchase.id
            ? {
                ...p,
                inboundReceiptId: undefined,
                status: reversedConfirmedStock ? ('pending_receipt' as const) : p.status,
              }
            : p
        )
      : undefined;

    if (purchaseDraftFromReceipt?.id === receipt.id) {
      setPurchaseDraftFromReceipt(null);
    }

    const remainingReceipts = StorageService.getInboundReceipts().filter((r) => r.id !== receipt.id);
    StorageService.saveInboundTransaction({
      ...(reversedConfirmedStock ? { products: stockState.products, movements: stockState.movements } : {}),
      inboundReceipts: remainingReceipts,
      deletedInboundReceiptIds: [receipt.id],
      ...(nextPurchases ? { purchaseInvoices: nextPurchases } : {}),
    });
    loadData(true);

    StorageService.logActivity({
      category: 'warehouse',
      actionType: 'delete_inbound_receipt',
      actionTitle: 'حذف حواله ورود به انبار',
      details: `حذف حواله ورود ${receipt.receiptNumber} (${receipt.supplierName})${reversedConfirmedStock ? ' همراه با کسر موجودی اعمال‌شده از انبار' : ''}`,
      severity: 'critical',
      entityType: 'inbound_receipt',
      entityId: receipt.id,
      entityLabel: receipt.receiptNumber,
      metadata: {
        receiptNumber: receipt.receiptNumber,
        supplierName: receipt.supplierName,
        status: receipt.status,
        reversedConfirmedStock,
        linkedPurchaseNumber: linkedPurchase?.invoiceNumber || null,
      },
    });

    showToast(
      reversedConfirmedStock
        ? `حواله ورود ${receipt.receiptNumber} حذف و موجودی اعمال‌شده از انبار کسر گردید.`
        : `حواله ورود ${receipt.receiptNumber} حذف گردید.`
    );
  };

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
            onSavePurchase={(savedInv, savedRec, newProds) => {
              handleSavePurchaseInvoice(savedInv, savedRec, newProds);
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
