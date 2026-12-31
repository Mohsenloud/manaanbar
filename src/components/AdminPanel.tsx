import React, { useState, useEffect, useRef, useMemo } from 'react';
import { StoreSettings, SavedAiProfile, Product, Customer, Invoice, StockMovement, AppUser, PdfQualityPreset, DEFAULT_PRINT_LAYOUT } from '../types';
import { StorageService } from '../utils/storage';
import { apiFetch } from '../utils/authClient';
import { confirmAction } from '../utils/confirmDialog';
import { formatPrice, toPersianDigits, toEnglishDigits } from '../utils/jalali';
import { exportInvoicesToCsv } from '../utils/csvExport';
import { PDF_QUALITY_PRESETS } from '../utils/pdfPresets';
import { hasPhysicalGoods } from '../utils/serviceHelper';
import { optimizeLogoDataUrl } from '../utils/imageOptimize';
import { UsersManager } from './UsersManager';
import { ActivityLogsViewer } from './ActivityLogsViewer';
import { BackupManager } from './BackupManager';
import { WarehouseSettingsManager } from './WarehouseSettingsManager';
import { CategoryManagerModal } from './CategoryManagerModal';
import { PrintLayoutCustomizer } from './PrintLayoutCustomizer';
import { InvoiceShareLinkModal } from './InvoiceShareLinkModal';
import { ThemeToggle } from './ThemeToggle';
import { renderAdminOverviewSection } from './admin/AdminOverviewSection';
import { renderAdminInvoicesArchiveSection } from './admin/AdminInvoicesArchiveSection';
import { renderAdminModulesSection } from './admin/AdminModulesSection';
import { renderAdminInvoiceSettingsSection } from './admin/AdminInvoiceSettingsSection';
import { renderAdminTemplatesSection } from './admin/AdminTemplatesSection';
import { renderAdminStoreSection } from './admin/AdminStoreSection';
import { renderAdminTelegramSection } from './admin/AdminTelegramSection';
import { renderAdminAiVoiceSection } from './admin/AdminAiVoiceSection';
import { renderAdminWeblinkSection } from './admin/AdminWeblinkSection';
import {
  testTelegramBotConnection,
  testTelegramMessage,
  testAiConnection,
  getAiVoiceStatus,
  downloadTinyAsrModel,
  processVoiceDirectly,
  setTelegramWebhook,
  deleteTelegramWebhook,
  getTelegramWebhookInfo,
  sanitizeTelegramToken,
  AiVoiceSystemStatus,
  VoiceAnalysisResult,
} from '../utils/telegramService';
import {
  ShieldCheck,
  SlidersHorizontal,
  LayoutGrid,
  Boxes,
  Warehouse,
  FolderTree,
  Users,
  BarChart3,
  ReceiptText,
  Printer,
  CreditCard,
  Building2,
  Database,
  Save,
  Download,
  Upload,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Clock,
  DollarSign,
  Percent,
  Check,
  FileText,
  Receipt,
  Eye,
  EyeOff,
  Settings,
  HelpCircle,
  UserCheck,
  Search,
  FileSpreadsheet,
  ExternalLink,
  Filter,
  History,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Sparkles,
  Sliders,
  Send,
  Bot,
  Zap,
  Loader2,
  MessageSquare,
  Globe,
  Mic,
  Cpu,
  Radio,
  KeyRound,
  RefreshCw,
  Square,
  FileAudio,
  Copy,
  Lock,
  Power,
  QrCode,
  ShoppingCart,
  Wallet,
  FileCheck,
  ArrowRightLeft,
  LayoutDashboard,
  Image as ImageIcon,
  Phone,
  MapPin,
  Plus,
} from 'lucide-react';

interface AdminPanelProps {
  settings: StoreSettings;
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  movements: StockMovement[];
  users: AppUser[];
  currentUser?: AppUser;
  onSaveSettings: (newSettings: StoreSettings) => void;
  onReloadData: () => void;
  onNavigateToTab: (tab: string) => void;
  onAddUser: (userData: Omit<AppUser, 'id' | 'createdAt'>) => { success: boolean; message?: string } | void;
  onUpdateUser: (user: AppUser) => { success: boolean; message?: string } | void;
  onDeleteUser: (userId: string) => { success: boolean; message?: string };
  onSwitchUser: (user: AppUser) => void;
  onSendMessageToUser?: (user: AppUser) => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  settings,
  products,
  customers,
  invoices,
  movements,
  users,
  currentUser,
  onSaveSettings,
  onReloadData,
  onNavigateToTab,
  onAddUser,
  onUpdateUser,
  onDeleteUser,
  onSwitchUser,
  onSendMessageToUser,
}) => {
  const safeInitialSettings = settings || StorageService.getSettings();
  const [formData, setFormData] = useState<StoreSettings>({ ...safeInitialSettings });
  const lastSyncedSettingsJsonRef = useRef<string>(JSON.stringify(safeInitialSettings));

  const canAccessFullAdmin = Boolean(
    currentUser && (currentUser.role === 'admin' || currentUser.permissions?.canAccessAdmin)
  );
  const canManageUsers = Boolean(
    currentUser && (canAccessFullAdmin || currentUser.permissions?.canManageUsers)
  );

  const [activeSection, setActiveSection] = useState<'overview' | 'invoices' | 'logs' | 'warehouses' | 'categories' | 'modules' | 'invoice' | 'templates' | 'telegram' | 'ai-voice' | 'weblink' | 'store' | 'users' | 'data'>(() => {
    try {
      const saved = localStorage.getItem('sepehr_admin_active_section');
      if (saved) {
        if (canAccessFullAdmin) return saved as any;
        if (canManageUsers && saved === 'users') return 'users';
      }
    } catch {}
    return canAccessFullAdmin ? 'overview' : 'users';
  });

  const [adminCategories, setAdminCategories] = useState<string[]>(() => StorageService.getCategories());
  const copyLinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const importStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyLinkTimerRef.current) clearTimeout(copyLinkTimerRef.current);
      if (saveSuccessTimerRef.current) clearTimeout(saveSuccessTimerRef.current);
      if (importStatusTimerRef.current) clearTimeout(importStatusTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const unsub = StorageService.subscribe(() => {
      setAdminCategories(StorageService.getCategories());
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!canAccessFullAdmin && activeSection !== 'users') {
      if (canManageUsers) {
        setActiveSection('users');
      }
      return;
    }
    if (activeSection === 'users' && !canManageUsers && canAccessFullAdmin) {
      setActiveSection('overview');
    }
  }, [canAccessFullAdmin, canManageUsers, activeSection]);

  useEffect(() => {
    try {
      if (activeSection) {
        localStorage.setItem('sepehr_admin_active_section', activeSection);
      }
    } catch {}
  }, [activeSection]);

  useEffect(() => {
    const handleNavigateSection = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      const target = customEvent.detail;
      if (!target) return;
      if (canAccessFullAdmin) {
        setActiveSection(target as any);
      } else if (canManageUsers && target === 'users') {
        setActiveSection('users');
      }
    };
    window.addEventListener('sepehr-admin-navigate-section', handleNavigateSection);
    return () => window.removeEventListener('sepehr-admin-navigate-section', handleNavigateSection);
  }, [canAccessFullAdmin, canManageUsers]);

  useEffect(() => {
    if (!settings) return;
    let incomingJson = '';
    try {
      incomingJson = JSON.stringify(settings);
    } catch {
      return;
    }
    if (incomingJson === lastSyncedSettingsJsonRef.current) {
      return;
    }
    setFormData((prev) => {
      let isDirty = false;
      try {
        isDirty = JSON.stringify(prev) !== lastSyncedSettingsJsonRef.current;
      } catch {
        isDirty = false;
      }
      lastSyncedSettingsJsonRef.current = incomingJson;
      return isDirty ? prev : { ...settings };
    });
  }, [settings]);
  const [adminInvoiceSearch, setAdminInvoiceSearch] = useState('');
  const [adminInvoiceStatus, setAdminInvoiceStatus] = useState<'all' | 'paid' | 'partial' | 'unpaid'>('all');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [importStatus, setImportStatus] = useState<string>('');
  const [storeLogoError, setStoreLogoError] = useState<string>('');

  const hasUnsavedChanges = useMemo(() => {
    try {
      const baseline = settings || StorageService.getSettings();
      return JSON.stringify(formData) !== JSON.stringify(baseline);
    } catch {
      return false;
    }
  }, [formData, settings]);

  const handleDiscardChanges = () => {
    const baseline = settings || StorageService.getSettings();
    lastSyncedSettingsJsonRef.current = JSON.stringify(baseline);
    setFormData({ ...baseline });
  };

  // Weblink / Customer Portal centralized manager states
  const [weblinkSearch, setWeblinkSearch] = useState('');
  const [weblinkFilter, setWeblinkFilter] = useState<'all' | 'active' | 'disabled' | 'expired' | 'pin'>('all');
  const [editingShareLinkInvoice, setEditingShareLinkInvoice] = useState<Invoice | null>(null);
  const [copiedLinkToken, setCopiedLinkToken] = useState<string | null>(null);
  const [togglingLinkId, setTogglingLinkId] = useState<string | null>(null);

  const allShareLinks = useMemo(() => {
    const now = Date.now();
    const list: Array<{
      id: string;
      kind: 'invoice' | 'customer';
      targetId: string;
      title: string;
      customerName: string;
      customerPhone: string;
      token: string;
      enabled: boolean;
      isExpired: boolean;
      isLimitReached: boolean;
      isOneTime: boolean;
      maxViews: number | null;
      pinRequired: boolean;
      allowPdfDownload: boolean;
      viewCount: number;
      createdAt: string;
      lastViewedAt?: string;
      expiresAt?: string | null;
      invoiceObject: Invoice;
    }> = [];

    (customers || []).forEach((cust) => {
      const link = cust.shareLink;
      if (!link?.token) return;
      const isExpired = Boolean(link.expiresAt && new Date(link.expiresAt).getTime() < now);
      const viewCount = Number(link.viewCount) || 0;
      const maxViews = link.maxViews && link.maxViews > 0 ? link.maxViews : null;
      const isLimitReached = Boolean((link.isOneTime && viewCount >= 1) || (maxViews && viewCount >= maxViews));
      const syntheticInvoice: Invoice = {
        id: `cust-portal-${cust.id}`,
        invoiceNumber: 'PORTAL',
        date: '',
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone || '',
        customerAddress: cust.address || '',
        customerNationalId: cust.nationalId || '',
        items: [],
        subtotal: 0,
        totalDiscount: 0,
        taxRate: 0,
        taxAmount: 0,
        finalTotal: 0,
        paidAmount: 0,
        paymentStatus: 'paid',
        paymentMethod: 'cash',
        type: 'standard',
        notes: '',
        createdAt: link.createdAt || new Date().toISOString(),
        shareLink: link,
      };
      list.push({
        id: `cust-${cust.id}`,
        kind: 'customer',
        targetId: `cust-portal-${cust.id}`,
        title: 'پورتال و صورتحساب مشتری',
        customerName: cust.name || 'مشتری',
        customerPhone: cust.phone || '',
        token: link.token,
        enabled: link.enabled !== false,
        isExpired,
        isLimitReached,
        isOneTime: Boolean(link.isOneTime),
        maxViews,
        pinRequired: Boolean(link.pinRequired),
        allowPdfDownload: link.allowPdfDownload !== false,
        viewCount,
        createdAt: link.createdAt || '',
        lastViewedAt: link.lastViewedAt,
        expiresAt: link.expiresAt,
        invoiceObject: syntheticInvoice,
      });
    });

    (invoices || []).forEach((inv) => {
      const link = inv.shareLink;
      if (!link?.token) return;
      const isExpired = Boolean(link.expiresAt && new Date(link.expiresAt).getTime() < now);
      const viewCount = Number(link.viewCount) || 0;
      const maxViews = link.maxViews && link.maxViews > 0 ? link.maxViews : null;
      const isLimitReached = Boolean((link.isOneTime && viewCount >= 1) || (maxViews && viewCount >= maxViews));
      list.push({
        id: `inv-${inv.id}`,
        kind: 'invoice',
        targetId: inv.id,
        title: inv.isProforma ? `پیش‌فاکتور #${toPersianDigits(inv.invoiceNumber)}` : `فاکتور #${toPersianDigits(inv.invoiceNumber)}`,
        customerName: inv.customerName || 'مشتری آزاد',
        customerPhone: inv.customerPhone || '',
        token: link.token,
        enabled: link.enabled !== false,
        isExpired,
        isLimitReached,
        isOneTime: Boolean(link.isOneTime),
        maxViews,
        pinRequired: Boolean(link.pinRequired),
        allowPdfDownload: link.allowPdfDownload !== false,
        viewCount,
        createdAt: link.createdAt || '',
        lastViewedAt: link.lastViewedAt,
        expiresAt: link.expiresAt,
        invoiceObject: inv,
      });
    });

    return list.sort((a, b) => {
      const tA = new Date(a.lastViewedAt || a.createdAt || 0).getTime();
      const tB = new Date(b.lastViewedAt || b.createdAt || 0).getTime();
      return tB - tA;
    });
  }, [customers, invoices]);

  const weblinkStats = useMemo(() => {
    let active = 0;
    let totalViews = 0;
    let pinProtected = 0;
    let blockedOrExpired = 0;
    allShareLinks.forEach((item) => {
      totalViews += item.viewCount;
      if (item.pinRequired) pinProtected += 1;
      if (!item.enabled || item.isExpired || item.isLimitReached) {
        blockedOrExpired += 1;
      } else {
        active += 1;
      }
    });
    return { total: allShareLinks.length, active, totalViews, pinProtected, blockedOrExpired };
  }, [allShareLinks]);

  const filteredShareLinks = useMemo(() => {
    const q = weblinkSearch.trim().toLowerCase();
    return allShareLinks.filter((item) => {
      if (weblinkFilter === 'active' && (!item.enabled || item.isExpired || item.isLimitReached)) return false;
      if (weblinkFilter === 'disabled' && item.enabled) return false;
      if (weblinkFilter === 'expired' && !item.isExpired && !item.isLimitReached) return false;
      if (weblinkFilter === 'pin' && !item.pinRequired) return false;
      if (!q) return true;
      const hay = `${item.title} ${item.customerName} ${item.customerPhone} ${item.token}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allShareLinks, weblinkSearch, weblinkFilter]);

  const handleCopyShareLinkRow = (token: string) => {
    const url = StorageService.buildInvoicePublicUrl(token, formData.webInvoiceCustomDomain);
    if (!url) return;
    navigator.clipboard.writeText(url).then(() => {
      if (copyLinkTimerRef.current) clearTimeout(copyLinkTimerRef.current);
      setCopiedLinkToken(token);
      copyLinkTimerRef.current = setTimeout(() => setCopiedLinkToken((prev) => (prev === token ? null : prev)), 2200);
    });
  };

  const handleToggleShareLinkRow = async (item: (typeof allShareLinks)[number]) => {
    if (togglingLinkId) return;
    try {
      setTogglingLinkId(item.id);
      const res = await StorageService.generateOrUpdateShareLink(item.targetId, {
        enabled: !item.enabled,
      });
      if (res.success) {
        onReloadData();
      }
    } finally {
      setTogglingLinkId(null);
    }
  };

  // Telegram Bot configuration testing states
  const [showBotToken, setShowBotToken] = useState(false);
  const [isTestingBot, setIsTestingBot] = useState(false);
  const [botTestResult, setBotTestResult] = useState<{ success: boolean; message: string; botInfo?: any } | null>(null);
  const [isTestingMsg, setIsTestingMsg] = useState(false);
  const [msgTestResult, setMsgTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // Proforma 7-day reminder manual check states
  const [isCheckingProformaReminders, setIsCheckingProformaReminders] = useState(false);
  const [proformaReminderCheckMsg, setProformaReminderCheckMsg] = useState<{ success: boolean; text: string } | null>(null);

  // Cheque 7-day advance reminder manual check states
  const [isCheckingChequeReminders, setIsCheckingChequeReminders] = useState(false);
  const [chequeReminderCheckMsg, setChequeReminderCheckMsg] = useState<{ success: boolean; text: string } | null>(null);

  // AI & Voice Assistant states
  const [showAiApiKey, setShowAiApiKey] = useState(false);
  const [isTestingAi, setIsTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ success: boolean; message: string; details?: any } | null>(null);
  const [aiSystemStatus, setAiSystemStatus] = useState<AiVoiceSystemStatus | null>(null);
  const [isLoadingAiStatus, setIsLoadingAiStatus] = useState(false);
  const [webhookUrlInput, setWebhookUrlInput] = useState('');
  const [isSettingWebhook, setIsSettingWebhook] = useState(false);
  const [webhookStatus, setWebhookStatus] = useState<{ ok: boolean; message: string; info?: any } | null>(null);
  const [newAiProfileLabel, setNewAiProfileLabel] = useState('');
  const [aiProfileNotice, setAiProfileNotice] = useState('');
  const [isDownloadingTinyAsr, setIsDownloadingTinyAsr] = useState(false);
  const [tinyAsrDownloadResult, setTinyAsrDownloadResult] = useState<{ success: boolean; message: string } | null>(null);

  // Live AI Voice & Text Test Studio states
  const [testVoiceText, setTestVoiceText] = useState(
    'سلام، امروز ۱۵ پاکت سیمان تیپ ۲ و ۸ شاخه میلگرد ۱۴ از آقای رضایی وارد کارگاه شد.'
  );
  const [isAnalyzingVoice, setIsAnalyzingVoice] = useState(false);
  const [voiceAnalysisResult, setVoiceAnalysisResult] = useState<VoiceAnalysisResult | null>(null);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);

  // Print & PDF Layout Customization sub-tab
  const [templatesSubTab, setTemplatesSubTab] = useState<'dimensions' | 'templates' | 'quality'>('dimensions');

  const fetchAiStatus = async () => {
    setIsLoadingAiStatus(true);
    try {
      const status = await getAiVoiceStatus();
      if (status?.success) {
        setAiSystemStatus(status);
      }
    } finally {
      setIsLoadingAiStatus(false);
    }
  };

  const handleDownloadTinyAsrModel = async (force = false) => {
    setIsDownloadingTinyAsr(true);
    setTinyAsrDownloadResult(null);
    try {
      const res = await downloadTinyAsrModel(force);
      if (res.success) {
        setTinyAsrDownloadResult({
          success: true,
          message: res.message || 'مدل محلی en-fa.tzf با موفقیت دانلود و آماده شد.',
        });
        if (res.tinyAsr) {
          setAiSystemStatus((prev) => (prev ? { ...prev, tinyAsr: res.tinyAsr } : prev));
        }
        await fetchAiStatus();
      } else {
        setTinyAsrDownloadResult({
          success: false,
          message: res.error || 'خطا در دانلود مدل محلی TinyASR.',
        });
      }
    } finally {
      setIsDownloadingTinyAsr(false);
    }
  };

  useEffect(() => {
    if (activeSection === 'ai-voice') {
      fetchAiStatus();
    }
  }, [activeSection]);

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
          mediaRecorderRef.current.stream.getTracks().forEach((t) => t.stop());
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  const buildAiProfileDefaultLabel = (
    provider: 'gemini' | 'openai' | 'custom',
    model: string,
    baseUrl?: string
  ): string => {
    const cleanUrl = String(baseUrl || '').trim();
    const cleanModel = String(model || '').trim();
    let hostLabel = '';
    if (cleanUrl) {
      try {
        hostLabel = new URL(cleanUrl).hostname.replace(/^www\./i, '');
      } catch {
        hostLabel = cleanUrl.replace(/^https?:\/\//i, '').split('/')[0];
      }
    }
    const providerTitle = provider === 'gemini' ? 'Gemini' : provider === 'openai' ? 'OpenAI' : 'سرور اختصاصی';
    const basePart = hostLabel || providerTitle;
    return cleanModel ? `${basePart} • ${cleanModel}` : basePart;
  };

  const maskAiApiKeyPreview = (key?: string): string => {
    const clean = String(key || '').trim();
    if (!clean) return 'کلید پیش‌فرض سرور / بدون کلید';
    if (clean.length >= 10) return `${clean.slice(0, 5)}••••${clean.slice(-4)}`;
    return '••••••';
  };

  const findMatchingAiProfile = (
    profiles: SavedAiProfile[],
    provider: 'gemini' | 'openai' | 'custom',
    model: string,
    baseUrl: string,
    apiKey: string
  ) => {
    const normBase = String(baseUrl || '').trim().replace(/\/+$/, '');
    const normModel = String(model || '').trim();
    const normKey = String(apiKey || '').trim();
    return profiles.find(
      (p) =>
        p.provider === provider &&
        String(p.baseUrl || '').trim().replace(/\/+$/, '') === normBase &&
        String(p.model || '').trim() === normModel &&
        String(p.apiKey || '').trim() === normKey
    );
  };

  const upsertAiProfileIntoSettings = (
    baseSettings: StoreSettings,
    customLabel?: string
  ): { nextSettings: StoreSettings; profile: SavedAiProfile } => {
    const provider = (baseSettings.aiProvider || 'gemini') as 'gemini' | 'openai' | 'custom';
    const apiKey = String(baseSettings.aiApiKey || '').trim();
    const baseUrl = String(baseSettings.aiBaseUrl || '').trim();
    const model =
      String(baseSettings.aiModel || '').trim() ||
      (provider === 'gemini' ? 'gemini-4-hydrogen' : provider === 'openai' ? 'gpt-4o-mini' : 'custom-model');
    const existingProfiles = Array.isArray(baseSettings.aiProfiles) ? [...baseSettings.aiProfiles] : [];
    const matched = findMatchingAiProfile(existingProfiles, provider, model, baseUrl, apiKey);
    const nowIso = new Date().toISOString();

    if (matched) {
      const updatedProfile: SavedAiProfile = {
        ...matched,
        label: String(customLabel || '').trim() || matched.label,
        updatedAt: nowIso,
      };
      const updatedList = existingProfiles.map((p) => (p.id === matched.id ? updatedProfile : p));
      return {
        profile: updatedProfile,
        nextSettings: {
          ...baseSettings,
          aiProfiles: updatedList,
          activeAiProfileId: updatedProfile.id,
        },
      };
    }

    const newProfile: SavedAiProfile = {
      id: `ai-prof-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: String(customLabel || '').trim() || buildAiProfileDefaultLabel(provider, model, baseUrl),
      provider,
      apiKey,
      model,
      baseUrl,
      updatedAt: nowIso,
    };
    const updatedList = [newProfile, ...existingProfiles].slice(0, 20);
    return {
      profile: newProfile,
      nextSettings: {
        ...baseSettings,
        aiProfiles: updatedList,
        activeAiProfileId: newProfile.id,
      },
    };
  };

  const handleSaveCurrentAiProfile = () => {
    const { nextSettings, profile } = upsertAiProfileIntoSettings(formData, newAiProfileLabel);
    setFormData(nextSettings);
    onSaveSettings(nextSettings);
    setNewAiProfileLabel('');
    setAiProfileNotice(`پروفایل «${profile.label}» ذخیره و فعال شد.`);
    setTimeout(() => setAiProfileNotice(''), 3500);
  };

  const handleSelectAiProfile = (profile: SavedAiProfile) => {
    const nextSettings: StoreSettings = {
      ...formData,
      aiProvider: profile.provider,
      aiApiKey: profile.apiKey || '',
      aiModel: profile.model || (profile.provider === 'gemini' ? 'gemini-4-hydrogen' : 'gpt-4o-mini'),
      aiBaseUrl: profile.baseUrl || '',
      activeAiProfileId: profile.id,
    };
    setFormData(nextSettings);
    onSaveSettings(nextSettings);
    setAiTestResult(null);
    setAiProfileNotice(`پروفایل «${profile.label}» انتخاب و روی سرور فعال شد.`);
    setTimeout(() => {
      fetchAiStatus();
    }, 250);
    setTimeout(() => setAiProfileNotice(''), 3500);
  };

  const handleDeleteAiProfile = (profileId: string) => {
    const existing = Array.isArray(formData.aiProfiles) ? formData.aiProfiles : [];
    const remaining = existing.filter((p) => p.id !== profileId);
    const nextSettings: StoreSettings = {
      ...formData,
      aiProfiles: remaining,
      activeAiProfileId: formData.activeAiProfileId === profileId ? '' : formData.activeAiProfileId,
    };
    setFormData(nextSettings);
    onSaveSettings(nextSettings);
    setAiProfileNotice('پروفایل انتخاب‌شده از لیست حذف شد.');
    setTimeout(() => setAiProfileNotice(''), 3000);
  };

  const handleTestAiConnection = async () => {
    setIsTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await testAiConnection({
        provider: formData.aiProvider || 'gemini',
        apiKey: formData.aiApiKey,
        model: formData.aiModel,
        baseUrl: formData.aiBaseUrl,
      });

      if (res.success) {
        setAiTestResult({
          success: true,
          message: res.message || 'اتصال به سرویس هوش مصنوعی با موفقیت برقرار شد.',
          details: res,
        });
        fetchAiStatus();
      } else {
        setAiTestResult({
          success: false,
          message: res.error || 'برقراری ارتباط با سرویس هوش مصنوعی ناموفق بود.',
        });
      }
    } catch (err: any) {
      setAiTestResult({
        success: false,
        message: 'خطا در ارتباط با سرور: ' + (err?.message || ''),
      });
    } finally {
      setIsTestingAi(false);
    }
  };

  const handleAnalyzeAudioBlob = async (blob: Blob, mimeType: string) => {
    if (blob.size > 15 * 1024 * 1024) {
      setVoiceAnalysisResult({ success: false, error: 'حجم فایل صوتی نباید بیشتر از ۱۵ مگابایت باشد.' });
      return;
    }
    setIsAnalyzingVoice(true);
    setVoiceAnalysisResult(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('خطا در خواندن فایل صوتی'));
        reader.readAsDataURL(blob);
      });
      const res = await processVoiceDirectly({ audioBase64: base64, mimeType });
      setVoiceAnalysisResult(res);
      fetchAiStatus();
    } catch (err: any) {
      setVoiceAnalysisResult({ success: false, error: err?.message || 'خطا در تحلیل فایل صوتی' });
    } finally {
      setIsAnalyzingVoice(false);
    }
  };

  const handleToggleMicRecording = async () => {
    if (isRecordingVoice) {
      if (recordingTimerRef.current) {
        window.clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      setIsRecordingVoice(false);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceAnalysisResult({
        success: false,
        error: 'مرورگر یا محیط فعلی از ضبط مستقیم میکروفون پشتیبانی نمی‌کند. می‌توانید فایل صوتی آپلود کنید یا تست متنی بزنید.',
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidateMimes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const supportedMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? candidateMimes.find((m) => MediaRecorder.isTypeSupported(m)) || ''
          : '';

      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const rawRecorderMime = recorder.mimeType || supportedMime || 'audio/webm';
        const cleanMime = rawRecorderMime.split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, { type: cleanMime });
        if (blob.size < 400) {
          setVoiceAnalysisResult({
            success: false,
            error: 'مدت ضبط صدا بسیار کوتاه یا خالی بود. لطفاً چند ثانیه صحبت کنید و سپس توقف ضبط را بزنید.',
          });
          return;
        }
        handleAnalyzeAudioBlob(blob, cleanMime);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecordingSeconds(0);
      setIsRecordingVoice(true);
      setVoiceAnalysisResult(null);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err: any) {
      setVoiceAnalysisResult({
        success: false,
        error: 'دسترسی به میکروفون تایید نشد یا میکروفون در دسترس نیست.',
      });
    }
  };

  const handleUploadTestAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    handleAnalyzeAudioBlob(file, file.type || 'audio/ogg');
  };

  const handleAnalyzeSampleText = async () => {
    if (!testVoiceText.trim()) return;
    setIsAnalyzingVoice(true);
    setVoiceAnalysisResult(null);
    try {
      const res = await processVoiceDirectly({ text: testVoiceText.trim() });
      setVoiceAnalysisResult(res);
      fetchAiStatus();
    } catch (err: any) {
      setVoiceAnalysisResult({ success: false, error: err?.message || 'خطا در پردازش متن نمونه' });
    } finally {
      setIsAnalyzingVoice(false);
    }
  };

  const handleRegisterTelegramWebhook = async () => {
    if (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured) {
      setWebhookStatus({ ok: false, message: 'لطفاً ابتدا توکن ربات تلگرام را در بخش تنظیمات تلگرام ثبت کنید.' });
      return;
    }
    const finalUrl = webhookUrlInput.trim() || `${window.location.origin}/api/telegram/webhook`;
    setIsSettingWebhook(true);
    setWebhookStatus(null);
    try {
      const res = await setTelegramWebhook(formData.telegramBotToken || '', finalUrl);
      if (res.ok) {
        setWebhookStatus({
          ok: true,
          message: `وبهوک تلگرام با محافظت Secret Token روی آدرس زیر فعال شد:\n${finalUrl}`,
          info: res,
        });
        fetchAiStatus();
      } else {
        setWebhookStatus({
          ok: false,
          message: res.description || 'ثبت وبهوک در تلگرام با خطا مواجه شد.',
        });
      }
    } catch (err: any) {
      setWebhookStatus({
        ok: false,
        message: 'خطا در برقراری ارتباط با سرور تلگرام: ' + (err?.message || ''),
      });
    } finally {
      setIsSettingWebhook(false);
    }
  };

  const handleDeleteTelegramWebhook = async () => {
    if (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured) {
      setWebhookStatus({ ok: false, message: 'لطفاً ابتدا توکن ربات تلگرام را ثبت فرمایید.' });
      return;
    }
    setIsSettingWebhook(true);
    try {
      const res = await deleteTelegramWebhook(formData.telegramBotToken || '');
      if (res.ok) {
        setWebhookStatus({
          ok: true,
          message: 'وبهوک تلگرام با موفقیت حذف و غیرفعال شد.',
        });
        fetchAiStatus();
      } else {
        setWebhookStatus({
          ok: false,
          message: res.description || 'حذف وبهوک با خطا مواجه شد.',
        });
      }
    } catch (err: any) {
      setWebhookStatus({ ok: false, message: err?.message || 'خطا در حذف وبهوک' });
    } finally {
      setIsSettingWebhook(false);
    }
  };

  const handleCheckWebhookInfo = async () => {
    if (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured) {
      setWebhookStatus({ ok: false, message: 'لطفاً ابتدا توکن ربات تلگرام را ثبت فرمایید.' });
      return;
    }
    setIsSettingWebhook(true);
    try {
      const res = await getTelegramWebhookInfo(formData.telegramBotToken || '');
      if (res.ok && res.result) {
        const lastErr = res.result.last_error_message
          ? `\nآخرین خطای تلگرام: ${res.result.last_error_message}`
          : '';
        setWebhookStatus({
          ok: true,
          message: res.result.url
            ? `وبهوک فعال روی: ${res.result.url}\nپیام‌های در صف: ${toPersianDigits(res.result.pending_update_count || 0)}${lastErr}`
            : 'هیچ وبهوکی برای این ربات ثبت نشده است.',
          info: res.result,
        });
      } else {
        setWebhookStatus({
          ok: false,
          message: res.description || 'دریافت وضعیت وبهوک با شکست مواجه شد.',
        });
      }
    } catch (err: any) {
      setWebhookStatus({ ok: false, message: err?.message || 'خطا در دریافت وضعیت' });
    } finally {
      setIsSettingWebhook(false);
    }
  };

  const handleTestBotConnection = async () => {
    const rawToken = formData.telegramBotToken || '';
    const cleanToken = sanitizeTelegramToken(rawToken);
    if (!cleanToken && !formData.telegramBotTokenConfigured) {
      setBotTestResult({ success: false, message: 'لطفاً ابتدا توکن ربات تلگرام را وارد فرمایید.' });
      return;
    }
    if (cleanToken && cleanToken !== rawToken) {
      setFormData(prev => ({ ...prev, telegramBotToken: cleanToken }));
    }
    setIsTestingBot(true);
    setBotTestResult(null);
    try {
      const res = await testTelegramBotConnection(
        cleanToken,
        formData.telegramApiUrl,
        formData.telegramProxyUrl
      );
      if (res.success) {
        setBotTestResult({
          success: true,
          message: res.message || 'اتصال به ربات با موفقیت برقرار شد.',
          botInfo: res.bot,
        });
      } else {
        setBotTestResult({
          success: false,
          message: res.error || 'خطا در اتصال به ربات تلگرام. توکن را بررسی نمایید.',
        });
      }
    } catch (err: any) {
      setBotTestResult({
        success: false,
        message: 'خطا در برقراری ارتباط با سرور: ' + (err?.message || ''),
      });
    } finally {
      setIsTestingBot(false);
    }
  };

  const handleTestTelegramMessage = async () => {
    const cleanToken = sanitizeTelegramToken(formData.telegramBotToken);
    if (!cleanToken && !formData.telegramBotTokenConfigured) {
      setMsgTestResult({ success: false, message: 'لطفاً ابتدا توکن ربات تلگرام را وارد فرمایید.' });
      return;
    }
    if (!formData.telegramChatId?.trim()) {
      setMsgTestResult({ success: false, message: 'لطفاً ابتدا شناسه چت، گروه یا کانال را وارد فرمایید.' });
      return;
    }
    setIsTestingMsg(true);
    setMsgTestResult(null);
    try {
      const res = await testTelegramMessage(
        cleanToken,
        formData.telegramChatId,
        undefined,
        formData.telegramApiUrl,
        formData.telegramProxyUrl
      );
      if (res.success) {
        setMsgTestResult({
          success: true,
          message: res.message || 'پیام تستی با موفقیت به تلگرام ارسال گردید.',
        });
      } else {
        setMsgTestResult({
          success: false,
          message: res.error || 'ارسال پیام به چت تلگرام با خطا مواجه شد.',
        });
      }
    } catch (err: any) {
      setMsgTestResult({
        success: false,
        message: 'خطا در ارسال پیام: ' + (err?.message || ''),
      });
    } finally {
      setIsTestingMsg(false);
    }
  };

  const handleCheckProformaReminders = async () => {
    setIsCheckingProformaReminders(true);
    setProformaReminderCheckMsg(null);
    try {
      const res = await apiFetch('/api/telegram/check-proforma-reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botToken: formData.telegramBotToken,
          chatId: formData.telegramChatId,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setProformaReminderCheckMsg({ success: true, text: data.message });
        if (data.result?.sentCount > 0 && onReloadData) {
          onReloadData();
        }
      } else {
        setProformaReminderCheckMsg({ success: false, text: data.error || 'خطا در بررسی پیش‌فاکتورها' });
      }
    } catch (err: any) {
      setProformaReminderCheckMsg({ success: false, text: err?.message || 'خطا در برقراری ارتباط با سرور' });
    } finally {
      setIsCheckingProformaReminders(false);
    }
  };

  const handleCheckChequeReminders = async () => {
    setIsCheckingChequeReminders(true);
    setChequeReminderCheckMsg(null);
    try {
      const res = await apiFetch('/api/telegram/check-cheque-reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botToken: formData.telegramBotToken,
          chatId: formData.telegramChatId,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setChequeReminderCheckMsg({ success: true, text: data.message });
        if (data.result?.sentCount > 0 && onReloadData) {
          onReloadData();
        }
      } else {
        setChequeReminderCheckMsg({
          success: false,
          text: data.error || 'خطا در بررسی سررسید چک‌ها',
        });
      }
    } catch (err: any) {
      setChequeReminderCheckMsg({
        success: false,
        text: err?.message || 'خطا در برقراری ارتباط با سرور',
      });
    } finally {
      setIsCheckingChequeReminders(false);
    }
  };


  const [isQuickOptimizingStorage, setIsQuickOptimizingStorage] = useState(false);
  const [storageRefreshTick, setStorageRefreshTick] = useState(0);
  const [quickOptimizeNote, setQuickOptimizeNote] = useState('');

  const handleQuickOptimizeStorage = async () => {
    if (isQuickOptimizingStorage) return;
    setIsQuickOptimizingStorage(true);
    setQuickOptimizeNote('');
    try {
      const res = await StorageService.optimizeDatabase();
      setStorageRefreshTick((t) => t + 1);
      setQuickOptimizeNote(`${res.sizeBeforeKB} ← ${res.sizeAfterKB} KB`);
      onReloadData();
    } catch {
      setQuickOptimizeNote('خطا در بهینه‌سازی');
    } finally {
      setIsQuickOptimizingStorage(false);
    }
  };

  const storageStats = useMemo(() => StorageService.getStorageStats(), [storageRefreshTick, invoices.length, products.length, customers.length, settings.updatedAt]);
  const storageSizeKBNum = parseFloat(storageStats.sizeKB) || 0;
  const storagePercent = Math.min(100, Math.max(storageSizeKBNum > 0 ? 1 : 0, Math.round((storageSizeKBNum / 5120) * 100)));
  const storageBarWidthClass =
    storagePercent >= 85
      ? 'w-full bg-rose-500'
      : storagePercent >= 65
      ? 'w-3/4 bg-amber-500'
      : storagePercent >= 45
      ? 'w-1/2 bg-emerald-500'
      : storagePercent >= 25
      ? 'w-1/3 bg-emerald-500'
      : storagePercent >= 12
      ? 'w-1/6 bg-emerald-500'
      : 'w-1/12 bg-emerald-500';

  const salesInvoices = useMemo(() => invoices.filter((inv) => !inv.isProforma), [invoices]);
  const proformaInvoices = useMemo(() => invoices.filter((inv) => inv.isProforma), [invoices]);
  const totalRevenue = useMemo(
    () => salesInvoices.reduce((sum, inv) => sum + inv.finalTotal, 0),
    [salesInvoices]
  );
  const totalReceivables = useMemo(
    () =>
      salesInvoices.reduce((sum, inv) => {
        if (inv.paymentStatus === 'paid') return sum;
        const paid = inv.paymentStatus === 'partial' ? inv.paidAmount || 0 : 0;
        return sum + Math.max(0, inv.finalTotal - paid);
      }, 0),
    [salesInvoices]
  );
  const lowStockProducts = useMemo(
    () => products.filter((p) => p.stock <= p.minStockAlert),
    [products]
  );
  const overviewStats = useMemo(() => {
    const exitLogs = StorageService.getExitSlipLogs();
    const inbounds = StorageService.getInboundReceipts();
    const purchases = StorageService.getPurchaseInvoices();
    const activityLogs = StorageService.getActivityLogs();
    const pendingInboundCount = inbounds.filter((r) => r.status === 'pending_verification').length;
    const pendingExitSlipCount = salesInvoices.filter((inv) => {
      if (!hasPhysicalGoods(inv, products)) return false;
      const slip = exitLogs[inv.id] || inv.exitSlip;
      return !Boolean(slip?.isDelivered);
    }).length;
    const activeUsersCount = users.filter((u) => u.isActive !== false).length;
    const latestLog = activityLogs[0] || null;
    return {
      pendingInboundCount,
      pendingExitSlipCount,
      purchaseCount: purchases.length,
      activityLogsCount: activityLogs.length,
      latestLog,
      activeUsersCount,
    };
  }, [salesInvoices, products, users]);

  const filteredAdminInvoices = invoices.filter((inv) => {
    const matchesSearch =
      inv.invoiceNumber.toLowerCase().includes(adminInvoiceSearch.toLowerCase()) ||
      inv.customerName.toLowerCase().includes(adminInvoiceSearch.toLowerCase()) ||
      (inv.customerPhone && inv.customerPhone.includes(adminInvoiceSearch));
    const matchesStatus = adminInvoiceStatus === 'all' || inv.paymentStatus === adminInvoiceStatus;
    return matchesSearch && matchesStatus;
  });

  const DEFAULT_TRUE_BOOLEAN_KEYS: Array<keyof StoreSettings> = [
    'showStoreEditionBadge',
    'enableInventory',
    'enableCustomers',
    'enableReports',
    'enablePurchases',
    'enablePayments',
    'enableProforma',
    'enableDirectTransfers',
    'enableUserMessaging',
    'allowAllUsersToSendMessages',
    'webInvoiceEnabled',
    'showLowStockAlerts',
    'showHeaderClock',
    'autoDeductStock',
    'enableItemDiscount',
    'enableInvoiceDiscount',
    'enableDueDate',
    'enableInvoiceNotes',
    'autoApplyOfficialTax',
    'enableSimpleTemplate',
    'enableCashPayment',
    'enablePosPayment',
    'enableChequePayment',
    'enableTransferPayment',
    'enableCreditPayment',
  ];

  const handleToggle = (key: keyof StoreSettings) => {
    setFormData((prev) => {
      const currentVal = DEFAULT_TRUE_BOOLEAN_KEYS.includes(key)
        ? prev[key] !== false
        : Boolean(prev[key]);
      return {
        ...prev,
        [key]: !currentVal,
      };
    });
  };

  const clampTaxPercent = (rawValue: number) => {
    if (!Number.isFinite(rawValue)) return 0;
    return Math.min(100, Math.max(0, Math.round(rawValue * 100) / 100));
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value, type } = e.target;
    let nextValue: string | number = type === 'number' ? parseFloat(value) || 0 : value;
    if (name === 'taxPercent' || name === 'officialTaxPercent') {
      nextValue = clampTaxPercent(Number(nextValue));
    }
    setFormData((prev) => ({
      ...prev,
      [name]: nextValue,
      ...(name === 'invoiceFooterText' && prev.printLayout
        ? {
            printLayout: {
              ...prev.printLayout,
              customFooterNotes: String(nextValue),
            },
          }
        : {}),
    }));
  };

  const handleStoreLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStoreLogoError('فرمت فایل انتخابی معتبر نیست. لطفاً یک تصویر (PNG، JPG یا SVG) انتخاب کنید.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setStoreLogoError('حجم تصویر لوگو نباید بیشتر از ۲ مگابایت باشد.');
      return;
    }
    setStoreLogoError('');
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

  const handleRemoveStoreLogo = () => {
    setStoreLogoError('');
    setFormData((prev) => ({
      ...prev,
      logo: '',
      printLayout: prev.printLayout
        ? { ...prev.printLayout, customLogoUrl: '' }
        : prev.printLayout,
    }));
  };

  const handleSave = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    let payloadToSave = formData;
    const hasCustomAiFields = Boolean(
      String(formData.aiApiKey || '').trim() || String(formData.aiBaseUrl || '').trim()
    );
    if (hasCustomAiFields) {
      const { nextSettings } = upsertAiProfileIntoSettings(formData);
      payloadToSave = nextSettings;
      setFormData(nextSettings);
    }
    onSaveSettings(payloadToSave);
    setSaveSuccess(true);
    if (saveSuccessTimerRef.current) clearTimeout(saveSuccessTimerRef.current);
    saveSuccessTimerRef.current = setTimeout(() => setSaveSuccess(false), 2500);
  };

  // Export JSON backup file
  const handleExportBackup = () => {
    const jsonStr = StorageService.exportAllData();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const fileName = `backup-${new Date().toISOString().slice(0, 10)}.json`;
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    StorageService.logActivity({
      actionType: 'create_backup',
      actionTitle: 'دریافت فایل پشتیبان سیستم (JSON)',
      details: `فایل پشتیبان کامل سامانه با نام «${fileName}» دانلود شد.`,
      category: 'system',
      severity: 'warning',
      entityType: 'backup',
      entityLabel: fileName,
      metadata: {
        fileName,
        sizeBytes: jsonStr.length,
      },
    });
  };

  // Import JSON backup file
  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const content = evt.target?.result as string;
        const success = StorageService.importAllData(content);
        if (success) {
          setImportStatus('پشتیبان با موفقیت بازیابی شد.');
          onReloadData();
          const importedSettings = StorageService.getSettings();
          lastSyncedSettingsJsonRef.current = JSON.stringify(importedSettings);
          setFormData(importedSettings);
          if (importStatusTimerRef.current) clearTimeout(importStatusTimerRef.current);
          importStatusTimerRef.current = setTimeout(() => setImportStatus(''), 3000);
        } else {
          setImportStatus('خطا: قالب فایل پشتیبان معتبر نیست.');
        }
      } catch (err) {
        setImportStatus('خطا در خواندن فایل.');
      }
    };
    reader.readAsText(file);
  };

  // Clear invoices only
  const handleClearInvoices = async () => {
    const confirmed = await confirmAction(
      'آیا از حذف تمامی فاکتورهای صادر شده اطمینان دارید؟ (کالاها و مشتریان حفظ خواهند شد)',
      { title: 'حذف کلیه فاکتورها', variant: 'danger', confirmLabel: 'حذف فاکتورها' }
    );
    if (confirmed) {
      StorageService.clearInvoices();
      onReloadData();
      setImportStatus('تمامی فاکتورها پاک شدند.');
      if (importStatusTimerRef.current) clearTimeout(importStatusTimerRef.current);
      importStatusTimerRef.current = setTimeout(() => setImportStatus(''), 2500);
    }
  };

  // Reset to initial store demo
  const handleResetDemoData = async () => {
    const confirmed = await confirmAction(
      'آیا مطمئن هستید؟ تمامی داده‌ها با اطلاعات نمونه اولیه فروشگاه جایگزین خواهد شد.',
      { title: 'بازنشانی به داده‌های نمونه', variant: 'warning', confirmLabel: 'جایگزینی داده‌ها' }
    );
    if (confirmed) {
      StorageService.resetToDefaults();
      onReloadData();
      const resetSettings = StorageService.getSettings();
      lastSyncedSettingsJsonRef.current = JSON.stringify(resetSettings);
      setFormData(resetSettings);
      setImportStatus('سامانه با داده‌های پیش‌فرض بارگذاری شد.');
      if (importStatusTimerRef.current) clearTimeout(importStatusTimerRef.current);
      importStatusTimerRef.current = setTimeout(() => setImportStatus(''), 2500);
    }
  };

  // Factory reset
  const handleFactoryReset = async () => {
    const confirmed = await confirmAction(
      'هشدار قطعی: کلیه اطلاعات کالاها، مشتریان و فاکتورها به طور کامل پاک خواهند شد. آیا ادامه می‌دهید؟',
      { title: 'بازنشانی کارخانه (پاکسازی کامل)', variant: 'danger', confirmLabel: 'پاکسازی کامل' }
    );
    if (confirmed) {
      StorageService.clearAllData();
      const defaultSettings = StorageService.resetSettingsToDefault();
      lastSyncedSettingsJsonRef.current = JSON.stringify(defaultSettings);
      setFormData(defaultSettings);
      onReloadData();
      setImportStatus('تنظیمات کارخانه اعمال شد و کلیه اطلاعات پاک گردید.');
      if (importStatusTimerRef.current) clearTimeout(importStatusTimerRef.current);
      importStatusTimerRef.current = setTimeout(() => setImportStatus(''), 2500);
    }
  };

  const sections = [
    ...(canAccessFullAdmin
      ? [
          { id: 'overview', label: 'داشبورد و وضعیت اجزا', icon: LayoutGrid },
          { id: 'warehouses', label: 'تنظیمات و تعریف انبارها', icon: Warehouse },
          { id: 'categories', label: 'مدیریت و دسته‌بندی کالاها', icon: FolderTree },
          { id: 'invoices', label: 'لیست فاکتورها و خروجی CSV', icon: FileSpreadsheet },
          { id: 'logs', label: 'لاگ فعالیت و ردگیری رویدادها', icon: History },
          { id: 'modules', label: 'کنترل ماژول‌های سیستم', icon: SlidersHorizontal },
          { id: 'invoice', label: 'قوانین و رفتار فاکتورساز', icon: ReceiptText },
          { id: 'templates', label: 'تنظیمات چاپ و خروجی PDF', icon: Printer },
          { id: 'telegram', label: 'ربات تلگرام (ارسال PDF)', icon: Send },
          { id: 'ai-voice', label: 'هوش مصنوعی و ویس تلگرام', icon: Mic },
          { id: 'weblink', label: 'نسخه آنلاین و لینک مشتری', icon: Globe },
          { id: 'store', label: 'مشخصات فروشگاه و برند', icon: Building2 },
        ]
      : []),
    ...(canManageUsers
      ? [{ id: 'users', label: 'کاربران و سطوح دسترسی', icon: UserCheck }]
      : []),
    ...(canAccessFullAdmin
      ? [{ id: 'data', label: 'پایگاه داده، بکاپ و بازیابی', icon: Database }]
      : []),
  ];

  const adminSectionCtx = {
    activeSection,
    adminCategories,
    adminInvoiceSearch,
    adminInvoiceStatus,
    aiProfileNotice,
    aiSystemStatus,
    aiTestResult,
    allShareLinks,
    audioFileInputRef,
    botTestResult,
    buildAiProfileDefaultLabel,
    canAccessFullAdmin,
    chequeReminderCheckMsg,
    clampTaxPercent,
    copiedLinkToken,
    currentUser,
    customers,
    fetchAiStatus,
    filteredAdminInvoices,
    filteredShareLinks,
    formData,
    handleAnalyzeSampleText,
    handleCheckChequeReminders,
    handleCheckProformaReminders,
    handleCheckWebhookInfo,
    handleCopyShareLinkRow,
    handleDeleteAiProfile,
    handleDeleteTelegramWebhook,
    handleDownloadTinyAsrModel,
    handleInputChange,
    handleRegisterTelegramWebhook,
    handleRemoveStoreLogo,
    handleSave,
    handleSaveCurrentAiProfile,
    handleSelectAiProfile,
    handleStoreLogoUpload,
    handleTestAiConnection,
    handleTestBotConnection,
    handleTestTelegramMessage,
    handleToggle,
    handleToggleMicRecording,
    handleToggleShareLinkRow,
    handleUploadTestAudio,
    hasUnsavedChanges,
    invoices,
    isAnalyzingVoice,
    isCheckingChequeReminders,
    isCheckingProformaReminders,
    isDownloadingTinyAsr,
    isLoadingAiStatus,
    isRecordingVoice,
    isSettingWebhook,
    isTestingAi,
    isTestingBot,
    isTestingMsg,
    lowStockProducts,
    maskAiApiKeyPreview,
    movements,
    msgTestResult,
    newAiProfileLabel,
    onNavigateToTab,
    overviewStats,
    products,
    proformaInvoices,
    proformaReminderCheckMsg,
    recordingSeconds,
    salesInvoices,
    setActiveSection,
    setAdminInvoiceSearch,
    setAdminInvoiceStatus,
    setAiTestResult,
    setBotTestResult,
    setEditingShareLinkInvoice,
    setFormData,
    setMsgTestResult,
    setNewAiProfileLabel,
    setShowAiApiKey,
    setShowBotToken,
    setTemplatesSubTab,
    setTestVoiceText,
    setWebhookUrlInput,
    setWeblinkFilter,
    setWeblinkSearch,
    settings,
    showAiApiKey,
    showBotToken,
    storagePercent,
    storageStats,
    storeLogoError,
    templatesSubTab,
    testVoiceText,
    tinyAsrDownloadResult,
    togglingLinkId,
    totalReceivables,
    totalRevenue,
    users,
    voiceAnalysisResult,
    webhookStatus,
    webhookUrlInput,
    weblinkFilter,
    weblinkSearch,
    weblinkStats,
  };

  return (
    <div className="space-y-6">
      {/* Top Banner Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-700 text-white flex items-center justify-center shadow-md shadow-emerald-700/20 shrink-0">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100">
                پنل مدیریت و پیکربندی اجزای سامانه
              </h2>
              <span
                id="admin-access-badge"
                className="w-[110px] h-[21px] inline-flex items-center justify-center text-center bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-xs font-bold rounded-full"
              >
                {canAccessFullAdmin ? 'دسترسی مدیر' : 'مدیریت کاربران'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {canAccessFullAdmin
                ? 'کنترل یکپارچه ماژول‌ها، فعال‌سازی ابزارها، قوانین صدور فاکتور و مدیریت پایگاه‌داده'
                : 'تعریف، ویرایش و مدیریت کاربران و سطوح دسترسی مجاز'}
            </p>
          </div>
        </div>

        {/* Action Save Button (only for full admin settings) */}
        {canAccessFullAdmin && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="admin-save-btn"
              onClick={() => handleSave()}
              className={`flex items-center justify-center gap-2 active:scale-95 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer w-full sm:w-auto ${
                hasUnsavedChanges
                  ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-300 ring-2 ring-amber-400/50'
                  : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-300'
              }`}
            >
              {saveSuccess ? (
                <>
                  <Check className="w-4 h-4 text-emerald-200" />
                  <span>تغییرات ذخیره شد</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>{hasUnsavedChanges ? 'ذخیره تغییرات جدید*' : 'ذخیره کلیه تنظیمات'}</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {importStatus && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs font-bold flex items-center gap-2 shadow-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{importStatus}</span>
        </div>
      )}

      {/* Main Grid: Sidebar Sections Navigation + Section Content View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Navigation Tabs (Sidebar on Desktop, Smooth Horizontal Scrollable Pills on Mobile) */}
        <div className="lg:col-span-3 space-y-2">
          {/* Mobile Section Counter */}
          <div className="flex lg:hidden items-center justify-between px-1 text-xs">
            <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>بخش‌های تنظیمات ({toPersianDigits(sections.length)} بخش)</span>
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              دسترسی سریع
            </span>
          </div>

          <div className="relative">
            {/* Non-scrollable Tabs List: Clean adaptive grid on mobile, vertical stack on desktop */}
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl p-2 border border-slate-200 dark:border-slate-700/80 shadow-xs grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1.5 w-full"
            >
              {sections.map((sec) => {
                const Icon = sec.icon;
                const isActive = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    id={`admin-nav-${sec.id}`}
                    onClick={() => setActiveSection(sec.id as any)}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer text-right w-full ${
                      isActive
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white bg-slate-50/70 dark:bg-slate-800/60 lg:bg-transparent border border-slate-100 dark:border-slate-800 lg:border-transparent'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                    <span className="truncate">{sec.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick System Health Box */}
          <div className="hidden lg:block bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-700/80 text-xs space-y-2.5 text-slate-600 dark:text-slate-300">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200">
              <span className="flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                وضعیت حافظه محلی
              </span>
              <span className="font-mono text-emerald-700 dark:text-emerald-300">{storageStats.sizeKB} KB</span>
            </div>
            <div className="w-full bg-slate-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
              <div className={`h-full rounded-full transition-all ${storageBarWidthClass}`}></div>
            </div>
            <p className="text-[10px] text-slate-400 leading-relaxed">
              حدود {toPersianDigits(storagePercent)}٪ از فضای ذخیره‌سازی سریع مرورگر استفاده شده است.
            </p>
            {canAccessFullAdmin && (
              <div className="pt-1 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleQuickOptimizeStorage}
                  disabled={isQuickOptimizingStorage}
                  className="inline-flex items-center gap-1.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <RefreshCw className={`w-3 h-3 ${isQuickOptimizingStorage ? 'animate-spin' : ''}`} />
                  <span>{isQuickOptimizingStorage ? 'در حال فشرده‌سازی...' : 'بهینه‌سازی فوری حافظه'}</span>
                </button>
                {quickOptimizeNote && (
                  <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400" dir="ltr">
                    {quickOptimizeNote}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Content Section Panel */}
        <div className="lg:col-span-9 space-y-6">
          {/* 1. OVERVIEW & COMPONENTS STATUS */}
          {renderAdminOverviewSection(adminSectionCtx)}

          {/* 1.5. INVOICES & ACCOUNTING CSV EXPORT (لیست فاکتورها و خروجی حسابداری) */}
          {renderAdminInvoicesArchiveSection(adminSectionCtx)}

          {/* ACTIVITY LOGS (لاگ فعالیت و رویدادها) */}
          {canAccessFullAdmin && activeSection === 'logs' && (
            <ActivityLogsViewer currentUser={currentUser ?? null} users={users} />
          )}

          {/* WAREHOUSE SETTINGS & DEFINITIONS SECTION (تنظیمات و تعریف انبارها) */}
          {canAccessFullAdmin && activeSection === 'warehouses' && (
            <WarehouseSettingsManager
              settings={formData}
              products={products}
              movements={movements}
              onSaveSettings={(newSettings) => {
                setFormData(newSettings);
                onSaveSettings(newSettings);
                setSaveSuccess(true);
                if (saveSuccessTimerRef.current) clearTimeout(saveSuccessTimerRef.current);
                saveSuccessTimerRef.current = setTimeout(() => setSaveSuccess(false), 2500);
              }}
              onNavigateToTab={onNavigateToTab}
            />
          )}

          {/* PRODUCT CATEGORIES MANAGEMENT SECTION (مدیریت پیشرفته و بهینه دسته‌بندی کالاها) */}
          {canAccessFullAdmin && activeSection === 'categories' && (
            <CategoryManagerModal
              categories={adminCategories}
              products={products}
              currency={formData.currency || 'تومان'}
              currentUser={currentUser}
              embedded={true}
              onReloadProducts={onReloadData}
              onNavigateToInventory={onNavigateToTab ? () => onNavigateToTab('inventory') : undefined}
            />
          )}

          {/* 2. MODULES CONTROL (کنترل ماژول‌های سیستم) */}
          {renderAdminModulesSection(adminSectionCtx)}

          {/* 3. INVOICE BUILDER RULES (قوانین و رفتار فاکتورساز) */}
          {renderAdminInvoiceSettingsSection(adminSectionCtx)}

          {/* 4. TEMPLATES & PRINT / PDF CUSTOMIZER (تنظیمات چاپ و خروجی PDF) */}
          {renderAdminTemplatesSection(adminSectionCtx)}

        {/* 5. STORE IDENTITY (مشخصات فروشگاه و برند) */}
          {renderAdminStoreSection(adminSectionCtx)}

          {/* TELEGRAM BOT SETTINGS (ارسال مستقیم فایل PDF به تلگرام) */}
          {renderAdminTelegramSection(adminSectionCtx)}

          {/* 5.1 AI & TELEGRAM VOICE INBOUND ASSISTANT (هوش مصنوعی و ویس تلگرام) */}
          {renderAdminAiVoiceSection(adminSectionCtx)}

          {/* 5.1. PUBLIC WEB INVOICE (نسخه تحت وب فاکتور برای مشتری) */}
          {renderAdminWeblinkSection(adminSectionCtx)}

          {/* 6. DATA CENTER & BACKUP (مرکز داده و پشتیبان‌گیری) */}
          {canAccessFullAdmin && activeSection === 'data' && (
            <BackupManager
              currentUser={currentUser}
              onDataRestored={onReloadData}
              onNavigateToInvoicesCsv={() => setActiveSection('invoices')}
            />
          )}

          {/* 6. USERS & ACCESS CONTROL (کاربران و سطوح دسترسی) */}
          {canManageUsers && activeSection === 'users' && currentUser && (
            <UsersManager
              users={users}
              currentUser={currentUser}
              onAddUser={onAddUser}
              onUpdateUser={onUpdateUser}
              onDeleteUser={onDeleteUser}
              onSwitchUser={onSwitchUser}
              onSendMessageToUser={onSendMessageToUser}
            />
          )}
        </div>
      </div>

      {/* Share Link Settings & QR Modal */}
      <InvoiceShareLinkModal
        isOpen={Boolean(editingShareLinkInvoice)}
        invoice={editingShareLinkInvoice}
        settings={formData}
        onClose={() => setEditingShareLinkInvoice(null)}
        onUpdateInvoice={(updated) => {
          setEditingShareLinkInvoice(updated);
          onReloadData();
        }}
      />

      {/* Sticky Floating Unsaved Settings Bar */}
      {canAccessFullAdmin && hasUnsavedChanges && (
        <div
          id="admin-unsaved-floating-bar"
          className="no-print fixed bottom-20 sm:bottom-5 left-4 right-4 sm:left-8 sm:right-auto sm:min-w-[430px] z-40 bg-slate-900 dark:bg-slate-800 text-white rounded-2xl px-4 py-3 shadow-2xl border border-amber-400/50 flex flex-wrap items-center justify-between gap-3 animate-in slide-in-from-bottom-3 duration-200"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-white">تغییرات ذخیره نشده دارید</div>
              <div className="text-[10px] text-slate-300 truncate">برای اعمال تغییرات در کل سیستم، دکمه ذخیره را بزنید.</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDiscardChanges}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>بازگردانی</span>
            </button>
            <button
              type="button"
              onClick={() => handleSave()}
              className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center gap-1.5 shadow-md shadow-emerald-950/30 transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>ذخیره تغییرات</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
