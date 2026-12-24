import React, { useState, useEffect, useRef, useMemo } from 'react';
import { StoreSettings, SavedAiProfile, Product, Customer, Invoice, StockMovement, AppUser, PdfQualityPreset, DEFAULT_PRINT_LAYOUT } from '../types';
import { StorageService } from '../utils/storage';
import { apiFetch } from '../utils/authClient';
import { confirmAction } from '../utils/confirmDialog';
import { formatPrice, toPersianDigits, toEnglishDigits } from '../utils/jalali';
import { exportInvoicesToCsv } from '../utils/csvExport';
import { PDF_QUALITY_PRESETS } from '../utils/pdfPresets';
import { hasPhysicalGoods } from '../utils/serviceHelper';
import { UsersManager } from './UsersManager';
import { ActivityLogsViewer } from './ActivityLogsViewer';
import { BackupManager } from './BackupManager';
import { WarehouseSettingsManager } from './WarehouseSettingsManager';
import { CategoryManagerModal } from './CategoryManagerModal';
import { PrintLayoutCustomizer } from './PrintLayoutCustomizer';
import { InvoiceShareLinkModal } from './InvoiceShareLinkModal';
import { ThemeToggle } from './ThemeToggle';
import {
  testTelegramBotConnection,
  testTelegramMessage,
  testAiConnection,
  getAiVoiceStatus,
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


  const storageStats = StorageService.getStorageStats();
  const storageSizeKBNum = parseFloat(storageStats.sizeKB) || 0;
  const storagePercent = Math.min(100, Math.max(4, Math.round((storageSizeKBNum / 5120) * 100)));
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
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        setFormData((prev) => ({
          ...prev,
          logo: dataUrl,
          printLayout: prev.printLayout
            ? { ...prev.printLayout, customLogoUrl: dataUrl }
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
          </div>
        </div>

        {/* Content Section Panel */}
        <div className="lg:col-span-9 space-y-6">
          {/* 1. OVERVIEW & COMPONENTS STATUS */}
          {canAccessFullAdmin && activeSection === 'overview' && (() => {
            const isInventoryOn = formData.enableInventory !== false;
            const isCustomersOn = formData.enableCustomers !== false;
            const isPurchasesOn = formData.enablePurchases !== false;
            const isPaymentsOn = formData.enablePayments !== false;
            const isReportsOn = formData.enableReports !== false;
            const isProformaOn = formData.enableProforma !== false;
            const isDirectTransfersOn = formData.enableDirectTransfers !== false;
            const isWebInvoiceOn = formData.webInvoiceEnabled !== false;
            const isUserMessagingOn = formData.enableUserMessaging !== false;

            const systemModulesSummary = [
              { id: 'inventory', label: 'انبارداری و کاردکس', enabled: isInventoryOn },
              { id: 'purchases', label: 'فاکتور خرید و تامین', enabled: isPurchasesOn },
              { id: 'customers', label: 'دفتر مشتریان', enabled: isCustomersOn },
              { id: 'payments', label: 'دریافت و پرداخت‌ها', enabled: isPaymentsOn },
              { id: 'reports', label: 'گزارش‌های مالی', enabled: isReportsOn },
              { id: 'proforma', label: 'پیش‌فاکتور', enabled: isProformaOn },
              { id: 'transfers', label: 'حواله امانی و تعمیرات', enabled: isDirectTransfersOn },
              { id: 'weblink', label: 'نسخه آنلاین مشتری', enabled: isWebInvoiceOn },
              { id: 'messages', label: 'پیام‌رسان داخلی کاربران', enabled: isUserMessagingOn },
            ];
            const activeModulesCount = systemModulesSummary.filter((m) => m.enabled).length;

            const activePaymentMethodsCount = [
              formData.enableCashPayment !== false,
              formData.enablePosPayment !== false,
              formData.enableChequePayment !== false,
              formData.enableTransferPayment !== false,
              formData.enableCreditPayment !== false,
            ].filter(Boolean).length;

            const warehousesCount = Array.isArray(formData.warehouses) ? formData.warehouses.length : 0;
            const defaultWarehouse = (formData.warehouses || []).find((w) => w.id === formData.defaultWarehouseId) || (formData.warehouses || [])[0];
            const activeShareLinksCount = allShareLinks.filter((l) => l.enabled && !l.isExpired && !l.isLimitReached).length;
            const totalPendingVouchers = overviewStats.pendingInboundCount + overviewStats.pendingExitSlipCount;

            const isOfficialStoreReady = Boolean(
              (formData.sellerName || formData.storeName)?.trim() &&
              formData.economicCode?.trim() &&
              (formData.registrationNumber || formData.nationalCode)?.trim() &&
              formData.address?.trim()
            );

            const officialTaxDisplay = Number(formData.officialTaxPercent ?? formData.taxPercent ?? 10);
            const defaultTemplateLabel =
              formData.defaultTemplate === 'official'
                ? 'رسمی دارایی'
                : formData.defaultTemplate === 'simple'
                ? 'ساده و خوانا'
                : formData.defaultTemplate === 'thermal'
                ? 'فیش حرارتی'
                : 'استاندارد A4/A5';

            const roleLabel =
              currentUser?.roleTitle ||
              (currentUser?.role === 'admin'
                ? 'مدیر کل سیستم'
                : currentUser?.role === 'supervisor'
                ? 'سرپرست فروش'
                : currentUser?.role === 'cashier'
                ? 'صندوق‌دار'
                : currentUser?.role === 'warehouse'
                ? 'انباردار'
                : currentUser?.role === 'accountant'
                ? 'حسابدار'
                : 'کاربر سیستم');

            const hasAlerts =
              lowStockProducts.length > 0 ||
              totalPendingVouchers > 0 ||
              (formData.enableOfficialTemplate !== false && !isOfficialStoreReady) ||
              hasUnsavedChanges;

            return (
              <div className="space-y-5">
                {/* Actionable Operational Alerts Strip (only shown when real actions are needed) */}
                {hasAlerts && (
                  <div className="bg-amber-50/80 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        موارد نیازمند توجه و بررسی
                      </span>
                      {hasUnsavedChanges && (
                        <button
                          type="button"
                          onClick={() => handleSave()}
                          className="text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white px-3 py-1 rounded-lg cursor-pointer transition-colors"
                        >
                          ذخیره تغییرات تنظیمات
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {lowStockProducts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => (isInventoryOn ? onNavigateToTab('inventory') : setActiveSection('modules'))}
                          className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70 px-3 py-1.5 rounded-xl font-bold cursor-pointer transition-colors"
                        >
                          <Boxes className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>{toPersianDigits(lowStockProducts.length)} کالا در آستانه کمبود موجودی</span>
                          <span>←</span>
                        </button>
                      )}
                      {totalPendingVouchers > 0 && (
                        <button
                          type="button"
                          onClick={() => (isInventoryOn ? onNavigateToTab('inventory') : setActiveSection('warehouses'))}
                          className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70 px-3 py-1.5 rounded-xl font-bold cursor-pointer transition-colors"
                        >
                          <Warehouse className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>
                            {overviewStats.pendingExitSlipCount > 0 ? `${toPersianDigits(overviewStats.pendingExitSlipCount)} حواله خروج` : ''}
                            {overviewStats.pendingExitSlipCount > 0 && overviewStats.pendingInboundCount > 0 ? ' و ' : ''}
                            {overviewStats.pendingInboundCount > 0 ? `${toPersianDigits(overviewStats.pendingInboundCount)} حواله ورود` : ''}{' '}
                            تاییدنشده
                          </span>
                          <span>←</span>
                        </button>
                      )}
                      {formData.enableOfficialTemplate !== false && !isOfficialStoreReady && (
                        <button
                          type="button"
                          onClick={() => setActiveSection('store')}
                          className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70 px-3 py-1.5 rounded-xl font-bold cursor-pointer transition-colors"
                        >
                          <Building2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>مشخصات رسمی فروشنده (کد اقتصادی/نشانی) ناقص است</span>
                          <span>←</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Component Health Cards (Balanced 3-column grid on desktop) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {/* 1. Sales & Invoices Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-xl">
                          <ReceiptText className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">فروش و صدور فاکتور</span>
                          <span className="text-[10px] text-slate-400">
                            {isProformaOn ? `${toPersianDigits(proformaInvoices.length)} پیش‌فاکتور ثبت‌شده` : 'پیش‌فاکتور غیرفعال'}
                          </span>
                        </div>
                      </div>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs" title="فعال"></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100">
                        {toPersianDigits(salesInvoices.length)} فاکتور قطعی
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>فروش کل: <strong className="text-emerald-700 dark:text-emerald-300">{formatPrice(totalRevenue, formData.currency)}</strong></span>
                        {totalReceivables > 0 && (
                          <span className="text-amber-700 dark:text-amber-300">• مانده مطالبات: {formatPrice(totalReceivables, formData.currency)}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => onNavigateToTab('invoices')}
                        className="text-emerald-700 dark:text-emerald-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>لیست فاکتورها</span>
                        <span>←</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveSection('invoices')}
                        className="text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition-colors"
                        title="لیست فاکتورها و خروجی CSV حسابداری"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>خروجی CSV</span>
                      </button>
                    </div>
                  </div>

                  {/* 2. Inventory & Warehouses Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 rounded-xl">
                          <Boxes className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">انبارداری و کالاها</span>
                          <span className="text-[10px] text-slate-400">
                            {toPersianDigits(warehousesCount)} انبار تعریف‌شده • {toPersianDigits(movements.length)} گردش
                          </span>
                        </div>
                      </div>
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${isInventoryOn ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                        title={isInventoryOn ? 'فعال' : 'غیرفعال'}
                      ></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100">
                        {toPersianDigits(products.length)} قلم کالا
                      </div>
                      <div className={`text-[11px] font-medium mt-1 ${lowStockProducts.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-300'}`}>
                        {lowStockProducts.length > 0
                          ? `${toPersianDigits(lowStockProducts.length)} کالا نیازمند سفارش مجدد`
                          : 'موجودی کالاها متعادل است'}
                        {totalPendingVouchers > 0 && (
                          <span className="text-slate-500 dark:text-slate-400"> • {toPersianDigits(totalPendingVouchers)} حواله در انتظار</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs">
                      {isInventoryOn ? (
                        <button
                          type="button"
                          onClick={() => onNavigateToTab('inventory')}
                          className="text-blue-700 dark:text-blue-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>مدیریت انبار</span>
                          <span>←</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveSection('modules')}
                          className="text-slate-600 dark:text-slate-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>فعال‌سازی ماژول</span>
                          <span>←</span>
                        </button>
                      )}
                      <button
                        type="button"
                        id="admin-overview-warehouses-btn"
                        onClick={() => setActiveSection('warehouses')}
                        className="text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition-colors"
                        title="تنظیمات و تعریف انبارها"
                      >
                        <Warehouse className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        <span>انبارها</span>
                      </button>
                    </div>
                  </div>

                  {/* 3. Customers & Customer Portal Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 rounded-xl">
                          <Users className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">مشتریان و لینک آنلاین</span>
                          <span className="text-[10px] text-slate-400">
                            {isWebInvoiceOn
                              ? `${toPersianDigits(activeShareLinksCount)} لینک فعال مشتری`
                              : 'نسخه آنلاین غیرفعال'}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${isCustomersOn ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                        title={isCustomersOn ? 'فعال' : 'غیرفعال'}
                      ></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100">
                        {toPersianDigits(customers.length)} مخاطب
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        {isPurchasesOn
                          ? `${toPersianDigits(overviewStats.purchaseCount)} فاکتور خرید ثبت‌شده`
                          : 'دفتر حساب و سوابق مشتریان'}
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs">
                      {isCustomersOn ? (
                        <button
                          type="button"
                          onClick={() => onNavigateToTab('customers')}
                          className="text-purple-700 dark:text-purple-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>مدیریت مشتریان</span>
                          <span>←</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveSection('modules')}
                          className="text-slate-600 dark:text-slate-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>فعال‌سازی ماژول</span>
                          <span>←</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveSection('weblink')}
                        className="text-purple-800 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Globe className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                        <span>لینک‌ها</span>
                      </button>
                    </div>
                  </div>

                  {/* 4. Users & Access Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl">
                          <UserCheck className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">کاربران و دسترسی‌ها</span>
                          <span className="text-[10px] text-slate-400">نقش جاری: {roleLabel}</span>
                        </div>
                      </div>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs" title="فعال"></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100">
                        {toPersianDigits(overviewStats.activeUsersCount)} از {toPersianDigits(users.length)} کاربر فعال
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                        کاربر جاری: {currentUser?.fullName || 'مدیر'}
                      </div>
                    </div>
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5">
                      <button
                        type="button"
                        id="admin-overview-users-btn"
                        onClick={() => setActiveSection('users')}
                        className="text-xs text-indigo-700 dark:text-indigo-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>تعریف و مدیریت کاربران</span>
                        <span>←</span>
                      </button>
                    </div>
                  </div>

                  {/* 5. Activity Logs Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl">
                          <History className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">لاگ فعالیت سیستم</span>
                          <span className="text-[10px] text-slate-400">ردگیری اقدامات کاربران</span>
                        </div>
                      </div>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs" title="ثبت خودکار فعال"></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100 tabular-nums">
                        {toPersianDigits(overviewStats.activityLogsCount)} رویداد
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate" title={overviewStats.latestLog?.actionTitle || ''}>
                        {overviewStats.latestLog
                          ? `آخرین: ${overviewStats.latestLog.actionTitle}`
                          : 'هنوز رویدادی ثبت نشده است'}
                      </div>
                    </div>
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5">
                      <button
                        type="button"
                        id="admin-overview-logs-btn"
                        onClick={() => setActiveSection('logs')}
                        className="text-xs text-indigo-700 dark:text-indigo-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>مشاهده جدول فیلترپذیر رویدادها</span>
                        <span>←</span>
                      </button>
                    </div>
                  </div>

                  {/* 6. Backup & Data Health Component */}
                  <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-teal-50 dark:bg-teal-950/50 text-teal-600 dark:text-teal-400 rounded-xl">
                          <Database className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">داده، بکاپ و حافظه</span>
                          <span className="text-[10px] text-slate-400">
                            {toPersianDigits(adminCategories.length)} دسته‌بندی کالا
                          </span>
                        </div>
                      </div>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs" title="پایدار"></span>
                    </div>
                    <div>
                      <div className="text-xl font-black text-slate-900 dark:text-slate-100 font-mono" dir="ltr">
                        {storageStats.sizeKB} KB
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        حافظه محلی ({toPersianDigits(storagePercent)}٪ ظرفیت سریع)
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setActiveSection('data')}
                        className="text-teal-700 dark:text-teal-300 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>بکاپ و بازیابی</span>
                        <span>←</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveSection('categories')}
                        className="text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-2.5 py-1 rounded-lg font-bold cursor-pointer transition-colors"
                      >
                        دسته‌بندی‌ها
                      </button>
                    </div>
                  </div>
                </div>

                {/* System Modules Strip + Clickable Component Configuration Summary */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-5">
                  {/* Modules Live Bar */}
                  <div className="space-y-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h3 className="font-black text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2">
                        <SlidersHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ماژول‌های فعال سامانه ({toPersianDigits(activeModulesCount)} از ۸ ماژول)
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveSection('modules')}
                        className="text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 hover:underline cursor-pointer"
                      >
                        تنظیم ماژول‌ها ←
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {systemModulesSummary.map((mod) => (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => setActiveSection('modules')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                            mod.enabled
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                              : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${mod.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`} />
                          <span>{mod.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Operational Rules & Integrations Status */}
                  <div className="space-y-3">
                    <h4 className="font-black text-xs text-slate-600 dark:text-slate-300">خلاصه وضعیت قوانین، چاپ و ارتباطات (کلیک برای ویرایش)</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => setActiveSection('invoice')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">کسر خودکار موجودی از انبار:</span>
                        <span className={`font-bold px-2 py-0.5 rounded-md ${formData.autoDeductStock !== false ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300' : 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300'}`}>
                          {formData.autoDeductStock !== false ? 'فعال' : 'غیرفعال'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('invoice')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">فروش با موجودی منفی:</span>
                        <span className={`font-bold px-2 py-0.5 rounded-md ${formData.allowNegativeStock ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'}`}>
                          {formData.allowNegativeStock ? 'مجاز' : 'مسدود (کنترل موجودی)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('invoice')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">مالیات ارزش افزوده فاکتور رسمی:</span>
                        <span className="font-bold px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300">
                          {toPersianDigits(officialTaxDisplay)}٪ {formData.autoApplyOfficialTax !== false ? '(اعمال خودکار)' : '(دستی)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('invoice')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">مالیات عمومی فاکتورهای عادی:</span>
                        <span className={`font-bold px-2 py-0.5 rounded-md ${formData.taxEnabled ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'}`}>
                          {formData.taxEnabled ? `${toPersianDigits(formData.taxPercent)}٪ فعال` : 'غیرفعال'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('templates')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">قالب چاپ و روش‌های تسویه:</span>
                        <span className="font-bold text-slate-800 dark:text-slate-100 bg-slate-200/80 dark:bg-slate-700/80 px-2 py-0.5 rounded-md">
                          {defaultTemplateLabel} • {toPersianDigits(activePaymentMethodsCount)} روش فعال
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('warehouses')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">انبار پیش‌فرض حواله خروج:</span>
                        <span className="font-bold text-slate-800 dark:text-slate-100 bg-slate-200/80 dark:bg-slate-700/80 px-2 py-0.5 rounded-md truncate max-w-[180px]">
                          {defaultWarehouse?.name || formData.originWarehouseName || 'تعریف‌نشده'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('store')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">واحد پولی و مشخصات رسمی:</span>
                        <span className={`font-bold px-2 py-0.5 rounded-md ${isOfficialStoreReady ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'}`}>
                          {formData.currency} • {isOfficialStoreReady ? 'آماده فاکتور رسمی' : 'ناقص'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveSection('telegram')}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800/70 transition-colors cursor-pointer text-right"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">ربات تلگرام و هوش مصنوعی:</span>
                        <span className={`font-bold px-2 py-0.5 rounded-md ${formData.telegramBotEnabled ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'}`}>
                          {formData.telegramBotEnabled ? 'متصل و فعال' : 'غیرفعال'}
                          {formData.aiVoiceInboundEnabled ? ' • ویس AI فعال' : ''}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 1.5. INVOICES & ACCOUNTING CSV EXPORT (لیست فاکتورها و خروجی حسابداری) */}
          {canAccessFullAdmin && activeSection === 'invoices' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    لیست فاکتورها و خروجی نرم‌افزارهای حسابداری (CSV)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    مشاهده، فیلترگذاری و صدور خروجی جامع با انکودینگ استاندارد UTF-8 BOM جهت ورود به سیستم‌های مالی (هلو، سپیدار، راه‌کاران، پارسیان و اکسل)
                  </p>
                </div>

                <button
                  type="button"
                  id="admin-export-filtered-csv-btn"
                  onClick={() => {
                    const filterLabel =
                      adminInvoiceStatus === 'all'
                        ? 'همه'
                        : adminInvoiceStatus === 'paid'
                        ? 'تسویه_شده'
                        : adminInvoiceStatus === 'partial'
                        ? 'اقساطی'
                        : 'نسیه';
                    exportInvoicesToCsv(
                      filteredAdminInvoices,
                      formData,
                      `خروجی_حسابداری_فاکتورها_${filterLabel}_${filteredAdminInvoices.length}_فقره`
                    );
                  }}
                  disabled={filteredAdminInvoices.length === 0}
                  className="flex items-center justify-center gap-2 bg-emerald-700 hover:bg-emerald-800 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer shrink-0"
                  title="دانلود فایل CSV سازگار با نرم‌افزارهای حسابداری و اکسل"
                >
                  <Download className="w-4 h-4" />
                  <span>دانلود خروجی CSV ({toPersianDigits(filteredAdminInvoices.length)} فاکتور فیلترشده)</span>
                </button>
              </div>

              {/* KPI Summary for filtered invoices */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">فاکتورهای فیلترشده</span>
                  <span className="text-base font-black text-slate-900 dark:text-slate-100 mt-0.5 block">
                    {toPersianDigits(filteredAdminInvoices.length)} فاکتور
                  </span>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">مجموع مبلغ کل فاکتورها</span>
                  <span className="text-base font-black text-slate-900 dark:text-slate-100 mt-0.5 block">
                    {formatPrice(filteredAdminInvoices.reduce((s, i) => s + i.finalTotal, 0), formData.currency)}
                  </span>
                </div>
                <div className="bg-emerald-50/60 dark:bg-emerald-950/40 p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70">
                  <span className="text-[11px] text-emerald-800 dark:text-emerald-300 block">مجموع دریافتی وصول شده</span>
                  <span className="text-base font-black text-emerald-700 dark:text-emerald-300 mt-0.5 block">
                    {formatPrice(
                      filteredAdminInvoices.reduce((s, i) => {
                        if (i.paymentStatus === 'paid') return s + i.finalTotal;
                        if (i.paymentStatus === 'partial') return s + (i.paidAmount || 0);
                        return s;
                      }, 0),
                      formData.currency
                    )}
                  </span>
                </div>
                <div className="bg-amber-50/60 dark:bg-amber-950/40 p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/70">
                  <span className="text-[11px] text-amber-800 dark:text-amber-300 block">مانده مطالبات و نسیه</span>
                  <span className="text-base font-black text-amber-700 dark:text-amber-300 mt-0.5 block">
                    {formatPrice(
                      Math.max(
                        0,
                        filteredAdminInvoices.reduce((s, i) => s + i.finalTotal, 0) -
                          filteredAdminInvoices.reduce((s, i) => {
                            if (i.paymentStatus === 'paid') return s + i.finalTotal;
                            if (i.paymentStatus === 'partial') return s + (i.paidAmount || 0);
                            return s;
                          }, 0)
                      ),
                      formData.currency
                    )}
                  </span>
                </div>
              </div>

              {/* Filter bar */}
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between p-3.5 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200/90 dark:border-slate-700/80">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    id="admin-invoice-search-input"
                    placeholder="جستجو بر اساس شماره فاکتور، نام خریدار یا تلفن..."
                    value={adminInvoiceSearch}
                    onChange={(e) => setAdminInvoiceSearch(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-9 pl-4 py-2 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                  />
                </div>

                <div className="flex bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-1 text-xs self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setAdminInvoiceStatus('all')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      adminInvoiceStatus === 'all'
                        ? 'bg-slate-900 dark:bg-slate-800 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    همه ({toPersianDigits(invoices.length)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminInvoiceStatus('paid')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      adminInvoiceStatus === 'paid'
                        ? 'bg-emerald-600 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    تسویه شده
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminInvoiceStatus('partial')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      adminInvoiceStatus === 'partial'
                        ? 'bg-amber-600 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    اقساطی / بیعانه
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminInvoiceStatus('unpaid')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      adminInvoiceStatus === 'unpaid'
                        ? 'bg-rose-600 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    نسیه
                  </button>
                </div>
              </div>

              {/* Table of Invoices */}
              <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 font-bold border-b border-slate-200 dark:border-slate-700/80">
                    <tr>
                      <th className="p-3 w-12 text-center">#</th>
                      <th className="p-3">شماره فاکتور</th>
                      <th className="p-3">تاریخ و ساعت</th>
                      <th className="p-3">خریدار / مشتری</th>
                      <th className="p-3">تعداد اقلام</th>
                      <th className="p-3">مبلغ کل</th>
                      <th className="p-3">وضعیت تسویه</th>
                      <th className="p-3">روش پرداخت</th>
                      <th className="p-3 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredAdminInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-8 text-center text-slate-400">
                          هیچ فاکتوری با معیارهای جستجو یافت نشد.
                        </td>
                      </tr>
                    ) : (
                      filteredAdminInvoices.map((inv, idx) => (
                        <tr
                          key={inv.id}
                          className={`${
                            idx % 2 === 1 ? 'bg-slate-50/85 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'
                          } hover:bg-slate-100/80 dark:hover:bg-slate-800 transition-colors`}
                        >
                          <td className="p-3 text-center text-slate-400 font-mono">{toPersianDigits(idx + 1)}</td>
                          <td className="p-3 font-mono font-bold text-slate-900 dark:text-slate-100">#{toPersianDigits(inv.invoiceNumber)}</td>
                          <td className="p-3 text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                            {inv.date}
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-slate-800 dark:text-slate-100">{inv.customerName || 'مشتری گذری'}</div>
                            {inv.customerPhone && <div className="text-[10px] text-slate-400 font-mono">{inv.customerPhone}</div>}
                          </td>
                          <td className="p-3 text-slate-600 dark:text-slate-300">{toPersianDigits(inv.items?.length || 0)} قلم</td>
                          <td className="p-3 font-black text-slate-900 dark:text-slate-100">{formatPrice(inv.finalTotal, formData.currency)}</td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                inv.paymentStatus === 'paid'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                  : inv.paymentStatus === 'partial'
                                  ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                  : 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300'
                              }`}
                            >
                              {inv.paymentStatus === 'paid'
                                ? 'تسویه کامل'
                                : inv.paymentStatus === 'partial'
                                ? 'اقساط / بیعانه'
                                : 'نسیه'}
                            </span>
                          </td>
                          <td className="p-3 text-slate-500 dark:text-slate-400 text-[11px]">
                            {inv.paymentMethod === 'pos'
                              ? 'کارتخوان'
                              : inv.paymentMethod === 'cash'
                              ? 'نقدی'
                              : inv.paymentMethod === 'transfer'
                              ? 'واریز/شبا'
                              : inv.paymentMethod === 'cheque'
                              ? 'چک'
                              : inv.paymentMethod === 'credit'
                              ? 'نسیه'
                              : 'سایر'}
                          </td>
                          <td className="p-3 text-center">
                            <button
                              type="button"
                              onClick={() => onNavigateToTab('invoices')}
                              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded-lg transition-colors cursor-pointer"
                              title="مشاهده فاکتور در صفحه فاکتورها"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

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
          {canAccessFullAdmin && activeSection === 'modules' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <SlidersHorizontal className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      کنترل ماژول‌های سیستم و بخش‌های سامانه
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      بخش‌های غیرضروری را خاموش کنید تا منوی کناری و فرم‌ها خلوت‌تر شوند. تغییرات بلافاصله در پیش‌نمایش سایدبار نمایش داده می‌شوند.
                    </p>
                  </div>
                  <button
                    type="button"
                    id="modules-enable-all-btn"
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        enableInventory: true,
                        enablePurchases: true,
                        enableCustomers: true,
                        enablePayments: true,
                        enableReports: true,
                        enableProforma: true,
                        enableDirectTransfers: true,
                        enableUserMessaging: true,
                        allowAllUsersToSendMessages: true,
                        webInvoiceEnabled: true,
                      }))
                    }
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>فعال‌سازی همه ماژول‌ها</span>
                  </button>
                </div>

                {/* Theme Appearance Selector */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 block">
                      تم ظاهری نرم‌افزار (حالت روز / شب)
                    </span>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      ظاهر کلی پنل به صورت آنی تغییر می‌کند و نسخه‌های چاپی فاکتور همواره سفید و خوانا باقی می‌مانند.
                    </p>
                  </div>
                  <ThemeToggle variant="segmented" />
                </div>

                {/* Branding & App Title Configuration */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-4">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                      نام و عنوان اصلی نرم‌افزار در سربرگ و سایدبار
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1 text-xs">
                        نام برنامه (عنوان بالای صفحه)
                      </label>
                      <input
                        type="text"
                        name="appName"
                        id="admin-app-name-input"
                        value={formData.appName || ''}
                        onChange={handleInputChange}
                        placeholder="مافی"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 font-semibold focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                      />
                      <p className="text-[10px] text-slate-400 mt-1">
                        عنوان دلخواه برای نرم‌افزار که در بالای سربرگ و سایدبار نمایش داده می‌شود.
                      </p>
                    </div>

                    <div className="flex flex-col justify-between">
                      <div>
                        <span className="block text-slate-700 dark:text-slate-200 font-bold mb-1 text-xs">
                          نشان «نسخه فروشگاهی» در بالای صفحه
                        </span>
                        <p className="text-[10px] text-slate-400">
                          فعال یا غیرفعال کردن برچسب سبز رنگ «نسخه فروشگاهی» کنار نام برنامه.
                        </p>
                      </div>

                      <div className="pt-2 flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          {formData.showStoreEditionBadge !== false ? 'فعال (نمایش در سربرگ)' : 'غیرفعال (مخفی)'}
                        </span>
                        <button
                          type="button"
                          id="toggle-store-edition-badge-btn"
                          onClick={() => handleToggle('showStoreEditionBadge')}
                          className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                            formData.showStoreEditionBadge !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <div
                            className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                              formData.showStoreEditionBadge !== false ? '-translate-x-5.5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Split Grid: Module Toggles + Live Sidebar Preview */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* Left/Main Column: Module Switches */}
                  <div className="xl:col-span-7 divide-y divide-slate-100 dark:divide-slate-800 space-y-4">
                    {/* Module 1: Inventory */}
                    <div className="pt-2 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Boxes className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول انبارداری و کاردکس کالا
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          نمایش تب انبار در منوی اصلی، تعریف کالا، مدیریت موجودی، حواله ورود و خروج و گردش کالا.
                        </p>
                        <div className="pt-1">
                          <button
                            type="button"
                            id="modules-goto-warehouses-btn"
                            onClick={() => setActiveSection('warehouses')}
                            className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 font-bold px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-800/70 transition-colors cursor-pointer"
                          >
                            <Warehouse className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                            <span>پیکربندی انبارها و انبار مبدأ حواله خروج</span>
                            <span>←</span>
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-inventory-btn"
                        onClick={() => handleToggle('enableInventory')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enableInventory !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableInventory !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 2: Purchases */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <ShoppingCart className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول فاکتورهای خرید کالا
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          ثبت فاکتور خرید از تأمین‌کنندگان، محاسبه بهای تمام‌شده و صدور خودکار حواله ورود به انبار.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-purchases-btn"
                        onClick={() => handleToggle('enablePurchases')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enablePurchases !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enablePurchases !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 3: Customers */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Users className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول مدیریت مشتریان و خریداران
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          نمایش تب مشتریان در منو، ثبت مشخصات، شماره تماس، کد اقتصادی و سوابق خریدهای هر مشتری.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-customers-btn"
                        onClick={() => handleToggle('enableCustomers')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enableCustomers !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableCustomers !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 4: Payments */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Wallet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول دریافت و پرداخت‌ها
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          ثبت مستقل دریافت‌های نقدی، کارتخوان، چک و حواله، مدیریت سررسید چک‌ها و تسویه حساب مشتریان.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-payments-btn"
                        onClick={() => handleToggle('enablePayments')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enablePayments !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enablePayments !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 5: Reports */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <BarChart3 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول گزارشات تحلیلی و سود و زیان
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          محاسبه خودکار سود ناخالص، درآمد کل، پرفروش‌ترین کالاها و نمودار ماهانه فروش.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-reports-btn"
                        onClick={() => handleToggle('enableReports')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enableReports !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableReports !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 6: Proforma */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <FileCheck className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول صدور پیش‌فاکتورها
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          امکان ثبت پیش‌فاکتور بدون کسر موجودی انبار و تبدیل یک‌کلیکی به فاکتور رسمی فروش.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-proforma-btn"
                        onClick={() => handleToggle('enableProforma')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enableProforma !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableProforma !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 7: Direct Transfers (امانی و تعمیرات) */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <ArrowRightLeft className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول حواله‌های امانی و تعمیرات
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          ثبت ورود و خروج کالای امانی یا تعمیراتی بدون نیاز به صدور فاکتور فروش (زیرمجموعه انبار).
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-transfers-btn"
                        onClick={() => handleToggle('enableDirectTransfers')}
                        disabled={formData.enableInventory === false}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors shrink-0 ${
                          formData.enableInventory === false
                            ? 'bg-slate-200 dark:bg-slate-700 opacity-60 cursor-not-allowed'
                            : formData.enableDirectTransfers !== false
                            ? 'bg-emerald-600 cursor-pointer'
                            : 'bg-slate-300 dark:bg-slate-700 cursor-pointer'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableInventory !== false && formData.enableDirectTransfers !== false
                              ? '-translate-x-5.5'
                              : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 8: Public Web Invoice / Online Customer Version */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول نسخه آنلاین و لینک مشتری
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          تولید لینک اختصاصی و امن برای مشاهده آنلاین فاکتور و دانلود PDF توسط مشتری.
                        </p>
                        <div className="pt-1">
                          <button
                            type="button"
                            id="modules-goto-weblink-btn"
                            onClick={() => setActiveSection('weblink')}
                            className="inline-flex items-center gap-1.5 text-[11px] text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 font-bold px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800/70 transition-colors cursor-pointer"
                          >
                            <Globe className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                            <span>مدیریت لینک‌های آنلاین و تنظیمات پورتال</span>
                            <span>←</span>
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-weblink-btn"
                        onClick={() => handleToggle('webInvoiceEnabled')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.webInvoiceEnabled !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.webInvoiceEnabled !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 9: Internal User Messaging & Login Notices */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            ماژول پیام‌رسان داخلی و اعلانات ورود کاربران
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          ارسال پیام متنی به کاربران دیگر با نمایش خودکار پنجره پیغام در زمان ورود هر کاربر.
                        </p>
                        {formData.enableUserMessaging !== false && (
                          <div className="pt-1">
                            <button
                              type="button"
                              id="modules-goto-messages-btn"
                              onClick={() => onNavigateToTab('messages')}
                              className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 font-bold px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 transition-colors cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>ورود به صندوق پیام‌ها و ارسال اعلان</span>
                              <span>←</span>
                            </button>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        id="toggle-module-messaging-btn"
                        onClick={() => handleToggle('enableUserMessaging')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.enableUserMessaging !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableUserMessaging !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Module 9b: Allow All Users to Send Messages */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            اجازه ارسال پیام متنی توسط همه کاربران
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          در صورت غیرفعال کردن، فقط مدیران و سرپرستان امکان ارسال پیام دارند و سایر کاربران فقط دریافت‌کننده هستند.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-all-users-send-btn"
                        onClick={() => handleToggle('allowAllUsersToSendMessages')}
                        disabled={formData.enableUserMessaging === false}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors shrink-0 ${
                          formData.enableUserMessaging === false
                            ? 'bg-slate-200 dark:bg-slate-700 opacity-60 cursor-not-allowed'
                            : formData.allowAllUsersToSendMessages !== false
                            ? 'bg-emerald-600 cursor-pointer'
                            : 'bg-slate-300 dark:bg-slate-700 cursor-pointer'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.enableUserMessaging !== false && formData.allowAllUsersToSendMessages !== false
                              ? '-translate-x-5.5'
                              : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Indicator 1: Low Stock Alert in Header */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-500" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            نمایش نشانگر هشدار کمبود موجودی در بالای صفحه
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          اگر کالایی به حداقل موجودی برسد، دکمه هشدار در نوار بالای صفحه و موبایل ظاهر می‌شود.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-lowstock-btn"
                        onClick={() => handleToggle('showLowStockAlerts')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.showLowStockAlerts !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.showLowStockAlerts !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Indicator 2: Header Clock */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                          <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                            نمایش ساعت و تاریخ زنده در سربرگ
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          نمایش تاریخ روز شمسی و ساعت جاری در نوار بالایی صفحه.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="toggle-module-clock-btn"
                        onClick={() => handleToggle('showHeaderClock')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          formData.showHeaderClock !== false ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            formData.showHeaderClock !== false ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Right Column: Live Sidebar Preview */}
                  <div className="xl:col-span-5 xl:sticky xl:top-6">
                    <div
                      id="admin-live-sidebar-preview"
                      className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-900 text-slate-100 p-4 shadow-md space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
                            <LayoutDashboard className="w-4 h-4 text-emerald-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-black text-xs text-white truncate">
                                {formData.appName?.trim() || 'مافی'}
                              </span>
                              {formData.showStoreEditionBadge !== false && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                  نسخه فروشگاهی
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-400">پیش‌نمایش زنده سایدبار سیستم</p>
                          </div>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-emerald-300 border border-slate-700 shrink-0">
                          زنده
                        </span>
                      </div>

                      {/* Primary Action Preview */}
                      <div className="rounded-xl bg-emerald-600/90 px-3 py-2 flex items-center justify-between text-xs font-bold text-white shadow-xs">
                        <span className="flex items-center gap-2">
                          <ReceiptText className="w-4 h-4" />
                          <span>ثبت فاکتور جدید</span>
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-md font-bold ${
                            formData.enableProforma !== false
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-900/40 text-slate-200 line-through'
                          }`}
                        >
                          {formData.enableProforma !== false ? '+ پیش‌فاکتور فعال' : 'پیش‌فاکتور مخفی'}
                        </span>
                      </div>

                      {/* Sidebar Menu Items Live Preview */}
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-bold text-slate-400 px-1">بخش‌ها و دسترسی‌های منوی کناری</p>
                        {[
                          {
                            id: 'dashboard',
                            label: 'پیشخوان و داشبورد',
                            icon: LayoutDashboard,
                            active: true,
                            note: 'همیشه فعال',
                          },
                          {
                            id: 'invoices',
                            label: 'لیست و مدیریت فاکتورها',
                            icon: ReceiptText,
                            active: true,
                            note: formData.webInvoiceEnabled !== false ? 'لینک آنلاین فعال' : 'بدون لینک آنلاین',
                          },
                          {
                            id: 'purchases',
                            label: 'فاکتورهای خرید کالا',
                            icon: ShoppingCart,
                            active: formData.enablePurchases !== false,
                          },
                          {
                            id: 'inventory',
                            label: 'مدیریت انبار و کالا',
                            icon: Boxes,
                            active: formData.enableInventory !== false,
                            subTag:
                              formData.enableInventory !== false
                                ? formData.enableDirectTransfers !== false
                                  ? 'شامل امانی و تعمیرات'
                                  : 'بدون امانی/تعمیرات'
                                : undefined,
                          },
                          {
                            id: 'customers',
                            label: 'مشتریان و صورتحساب',
                            icon: Users,
                            active: formData.enableCustomers !== false,
                          },
                          {
                            id: 'payments',
                            label: 'دریافت و پرداخت‌ها',
                            icon: Wallet,
                            active: formData.enablePayments !== false,
                          },
                          {
                            id: 'reports',
                            label: 'گزارشات و نمودارها',
                            icon: BarChart3,
                            active: formData.enableReports !== false,
                          },
                          {
                            id: 'messages',
                            label: 'پیام‌ها و اعلانات',
                            icon: MessageSquare,
                            active: formData.enableUserMessaging !== false,
                            subTag:
                              formData.enableUserMessaging !== false
                                ? formData.allowAllUsersToSendMessages !== false
                                  ? 'همه کاربران'
                                  : 'فقط مدیران'
                                : undefined,
                          },
                        ].map((item) => {
                          const Icon = item.icon;
                          return (
                            <div
                              key={item.id}
                              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs transition-all ${
                                item.active
                                  ? 'bg-slate-800/80 border-slate-700/80 text-white'
                                  : 'bg-slate-900/60 border-slate-800/60 text-slate-500 dark:text-slate-400 opacity-60'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Icon className={`w-3.5 h-3.5 shrink-0 ${item.active ? 'text-emerald-400' : 'text-slate-600 dark:text-slate-300'}`} />
                                <span className={`font-bold truncate ${!item.active ? 'line-through' : ''}`}>
                                  {item.label}
                                </span>
                                {item.subTag && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-700/80 text-slate-300 shrink-0">
                                    {item.subTag}
                                  </span>
                                )}
                              </div>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                                  item.active
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {item.active ? item.note || 'نمایش' : 'مخفی'}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Additional Active Capabilities Summary */}
                      <div className="pt-2 border-t border-slate-800 grid grid-cols-2 gap-2 text-[10px]">
                        <div
                          className={`rounded-xl px-2.5 py-2 border flex items-center justify-between ${
                            formData.enableDirectTransfers !== false && formData.enableInventory !== false
                              ? 'bg-slate-800/70 border-slate-700 text-slate-200'
                              : 'bg-slate-900 border-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span className="font-bold">امانی و تعمیرات</span>
                          <span className={formData.enableDirectTransfers !== false && formData.enableInventory !== false ? 'text-emerald-400 font-bold' : 'text-slate-500 dark:text-slate-400'}>
                            {formData.enableDirectTransfers !== false && formData.enableInventory !== false ? 'فعال' : 'خاموش'}
                          </span>
                        </div>
                        <div
                          className={`rounded-xl px-2.5 py-2 border flex items-center justify-between ${
                            formData.webInvoiceEnabled !== false
                              ? 'bg-slate-800/70 border-slate-700 text-slate-200'
                              : 'bg-slate-900 border-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span className="font-bold">نسخه آنلاین مشتری</span>
                          <span className={formData.webInvoiceEnabled !== false ? 'text-sky-400 font-bold' : 'text-slate-500 dark:text-slate-400'}>
                            {formData.webInvoiceEnabled !== false ? 'فعال' : 'خاموش'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 3. INVOICE BUILDER RULES (قوانین و رفتار فاکتورساز) */}
          {canAccessFullAdmin && activeSection === 'invoice' && (() => {
            const isAutoDeductOn = formData.autoDeductStock !== false;
            const isAllowNegativeOn = Boolean(formData.allowNegativeStock);
            const isItemDiscountOn = formData.enableItemDiscount !== false;
            const isInvoiceDiscountOn = formData.enableInvoiceDiscount !== false;
            const isDueDateOn = formData.enableDueDate !== false;
            const isNotesOn = formData.enableInvoiceNotes !== false;
            const isAutoPrintOn = Boolean(formData.autoPrintAfterSave);
            const isAutoApplyOfficialTaxOn = formData.autoApplyOfficialTax !== false;
            const effectiveOfficialTax = clampTaxPercent(Number(formData.officialTaxPercent ?? formData.taxPercent ?? 10));
            const effectiveRegularTax = clampTaxPercent(Number(formData.taxPercent ?? 10));
            const activeFieldCount = [isItemDiscountOn, isInvoiceDiscountOn, isDueDateOn, isNotesOn].filter(Boolean).length;

            return (
              <div className="space-y-5">
                {/* Summary Header & Readiness Strip */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <ReceiptText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                        کنترل قوانین و رفتار فاکتورساز
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        تنظیم رفتار انبارداری، فیلدهای فرم صدور فاکتور، چاپ خودکار و نرخ مالیات عادی و رسمی.
                      </p>
                    </div>
                    {hasUnsavedChanges && (
                      <button
                        type="button"
                        onClick={() => handleSave()}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer shrink-0 transition-colors"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>ذخیره قوانین جدید</span>
                      </button>
                    )}
                  </div>

                  {/* Live Status Pills */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    <div className={`p-3 rounded-xl border text-xs ${isAutoDeductOn ? 'bg-emerald-50/70 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200' : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'}`}>
                      <span className="text-[10px] opacity-75 block">رفتار انبار در فروش</span>
                      <span className="font-black">
                        {!isAutoDeductOn
                          ? 'کسر خودکار خاموش'
                          : isAllowNegativeOn
                          ? 'کسر خودکار (با مجوز منفی)'
                          : 'کسر خودکار (کنترل موجودی)'}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl border bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 text-xs">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">فیلدهای فعال فرم</span>
                      <span className="font-black">{toPersianDigits(activeFieldCount)} از ۴ بخش فعال</span>
                    </div>

                    <div className={`p-3 rounded-xl border text-xs ${formData.taxEnabled || isAutoApplyOfficialTaxOn ? 'bg-emerald-50/70 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200' : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'}`}>
                      <span className="text-[10px] opacity-75 block">مالیات بر ارزش افزوده</span>
                      <span className="font-black">
                        {formData.taxEnabled
                          ? `عادی ${toPersianDigits(effectiveRegularTax)}٪`
                          : 'عادی غیرفعال'}{' '}
                        • رسمی {toPersianDigits(effectiveOfficialTax)}٪
                      </span>
                    </div>

                    <div className={`p-3 rounded-xl border text-xs ${isAutoPrintOn ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/70 text-blue-900 dark:text-blue-200' : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'}`}>
                      <span className="text-[10px] opacity-75 block">چاپ پس از ثبت</span>
                      <span className="font-black">{isAutoPrintOn ? 'چاپ فوری خودکار' : 'انتخاب دستی کاربر'}</span>
                    </div>
                  </div>
                </div>

                {/* Card 1: Inventory Control in Invoice Builder */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <Warehouse className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ۱. کنترل موجودی انبار هنگام صدور فاکتور
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        تعیین نحوه کسر موجودی کالا و واکنش سیستم در زمان کمبود موجودی (پیش‌فاکتورها شامل کسر انبار نمی‌شوند).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection('warehouses')}
                      className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 px-3 py-1.5 rounded-xl cursor-pointer transition-colors shrink-0"
                    >
                      تنظیمات انبارها
                    </button>
                  </div>

                  {/* Rule: Auto Deduct Stock */}
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                        کسر خودکار موجودی کالا از انبار با صدور فاکتور
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        به محض ثبت فاکتور قطعی (یا تبدیل پیش‌فاکتور)، تعداد اقلام از موجودی کالا کسر و در کاردکس انبار ثبت می‌شود.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggle('autoDeductStock')}
                      className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                        isAutoDeductOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <div
                        className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                          isAutoDeductOn ? '-translate-x-5.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Rule: Allow Negative Stock (dependent on autoDeductStock) */}
                  <div className={`pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 transition-opacity ${!isAutoDeductOn ? 'opacity-55' : ''}`}>
                    <div className="space-y-1">
                      <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2">
                        مجوز فروش کالا در صورت عدم موجودی کافی (موجودی منفی)
                        {!isAutoDeductOn && (
                          <span className="text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700/80">
                            وابسته به کسر خودکار
                          </span>
                        )}
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isAutoDeductOn
                          ? 'در صورت فعال بودن، با هشدار کسری موجودی اجازه ثبت داده شده و موجودی می‌تواند منفی شود. در صورت خاموش بودن، ثبت فاکتور با موجودی ناکافی مسدود می‌شود.'
                          : 'چون کسر خودکار موجودی خاموش است، بررسی موجودی انبار هنگام صدور فاکتور اعمال نمی‌گردد.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!isAutoDeductOn}
                      onClick={() => isAutoDeductOn && handleToggle('allowNegativeStock')}
                      className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors shrink-0 ${
                        !isAutoDeductOn
                          ? 'bg-slate-200 dark:bg-slate-700 cursor-not-allowed'
                          : isAllowNegativeOn
                          ? 'bg-amber-500 cursor-pointer'
                          : 'bg-slate-300 dark:bg-slate-700 cursor-pointer'
                      }`}
                    >
                      <div
                        className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                          isAllowNegativeOn ? '-translate-x-5.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Card 2: Form Fields & Post-Save Behavior */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
                  <div className="pb-2 border-b border-slate-100 dark:border-slate-800">
                    <h4 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ۲. فیلدهای فرم، تخفیف‌ها و چاپ خودکار
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      کنترل نمایش فیلدهای تخفیف، سررسید، یادداشت‌ها و باز شدن خودکار پنجره چاپ پس از ثبت سند.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 space-y-4">
                    {/* Rule: Item Discount Field */}
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                          تخفیف اختصاصی روی هر ردیف کالا
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          امکان وارد کردن مبلغ تخفیف مجزا در پنجره ویرایش هر قلم کالا در فاکتور.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle('enableItemDiscount')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isItemDiscountOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            isItemDiscountOn ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Rule: Total Invoice Discount */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                          فیلد تخفیف کلی انتهای فاکتور
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          نمایش کادر تخفیف کلی مازاد روی جمع کل اقلام در بخش تسویه فاکتور.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle('enableInvoiceDiscount')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isInvoiceDiscountOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            isInvoiceDiscountOn ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Rule: Due Date Field */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                          فیلد تاریخ سررسید و مهلت تسویه فاکتور
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          نمایش کادر تاریخ سررسید برای فروش‌های نسیه، اقساطی یا تعیین مهلت پرداخت مشتری.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle('enableDueDate')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isDueDateOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            isDueDateOn ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Rule: Invoice Notes Field */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                          کادر یادداشت‌ها و شروط اختصاصی فاکتور
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          امکان درج توضیحات، شماره ارسال یا شروط گارانتی اختصاصی برای هر فاکتور در زمان صدور.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle('enableInvoiceNotes')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isNotesOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            isNotesOn ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Rule: Auto Print After Save */}
                    <div className="pt-4 flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                          باز شدن خودکار پیش‌نمایش و چاپ پس از ثبت (Auto-Print)
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          بلافاصله پس از ثبت نهایی فاکتور یا پیش‌فاکتور، پنجره چاپ و خروجی PDF به صورت خودکار باز می‌شود.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle('autoPrintAfterSave')}
                        className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isAutoPrintOn ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                            isAutoPrintOn ? '-translate-x-5.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Card 3: VAT & Official Invoice Tax Rules */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <Percent className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ۳. تنظیمات مالیات بر ارزش افزوده و فاکتورهای رسمی
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        مرجع واحد تعیین نرخ درصد مالیات قانونی برای فاکتورهای عادی و فاکتور رسمی دارایی (بازه مجاز ۰ تا ۱۰۰٪).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('templates');
                        setTemplatesSubTab('templates');
                      }}
                      className="text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:text-emerald-800 dark:hover:text-emerald-200 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-200 dark:border-slate-700/80 px-3 py-1.5 rounded-xl cursor-pointer transition-colors shrink-0 self-start sm:self-auto"
                    >
                      قالب‌ها و روش‌های پرداخت
                    </button>
                  </div>

                  {formData.enableOfficialTemplate === false && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span>قالب «فاکتور رسمی مالیاتی دارایی» هم‌اکنون در بخش تنظیمات چاپ غیرفعال است.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSection('templates');
                          setTemplatesSubTab('templates');
                        }}
                        className="text-[11px] font-black text-amber-950 dark:text-amber-200 underline cursor-pointer shrink-0"
                      >
                        فعال‌سازی در بخش قالب‌ها
                      </button>
                    </div>
                  )}

                  {/* تنظیم اختصاصی فاکتور رسمی */}
                  <div className="bg-emerald-50/70 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800/70 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="font-extrabold text-xs sm:text-sm text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                          درصد مالیات بر ارزش افزوده در فاکتورهای رسمی:
                        </span>
                        <p className="text-[11px] text-emerald-800/80 mt-0.5">
                          نرخ قانونی که برای فاکتورهای قالب رسمی دارایی در نظر گرفته می‌شود.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700/80 rounded-xl px-2.5 py-1.5 shadow-xs">
                          <input
                            type="number"
                            id="admin-official-tax-percent"
                            name="officialTaxPercent"
                            min="0"
                            max="100"
                            step="0.5"
                            value={effectiveOfficialTax}
                            onChange={(e) => {
                              const parsed = parseFloat(e.target.value);
                              const val = clampTaxPercent(Number.isNaN(parsed) ? 0 : parsed);
                              setFormData((prev) => ({ ...prev, officialTaxPercent: val }));
                            }}
                            className="w-16 bg-transparent text-center font-black text-sm text-emerald-950 dark:text-emerald-200 outline-none"
                          />
                          <span className="text-xs font-black text-emerald-700 dark:text-emerald-300">٪</span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <span className="font-bold text-xs text-emerald-950 dark:text-emerald-200">
                          افزودن خودکار درصد ارزش افزوده به محض انتخاب تم فاکتور رسمی
                        </span>
                        <p className="text-[10.5px] text-emerald-800/70">
                          با فعال بودن این گزینه، با انتخاب قالب «رسمی دارایی» درصد مالیات رسمی فوراً اعمال و در پیش‌نمایش چاپ لحاظ می‌شود.
                        </p>
                      </div>
                      <button
                        type="button"
                        id="btn-toggle-auto-apply-official-tax"
                        onClick={() => handleToggle('autoApplyOfficialTax')}
                        className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                          isAutoApplyOfficialTaxOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`bg-white dark:bg-slate-900 w-4 h-4 rounded-full shadow-md transform transition-transform ${
                            isAutoApplyOfficialTaxOn ? '-translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* تنظیم عمومی مالیات برای سایر فاکتورها */}
                  <div className="flex items-center justify-between gap-4 pt-1">
                    <div className="space-y-1">
                      <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                        محاسبه پیش‌فرض ارزش افزوده در سایر فاکتورها (عادی، ساده، حرارتی)
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        در صورت فعال بودن، هنگام شروع فاکتور جدید غیررسمی تیک مالیات به صورت پیش‌فرض روشن است.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggle('taxEnabled')}
                      className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                        formData.taxEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <div
                        className={`bg-white dark:bg-slate-900 w-4.5 h-4.5 rounded-full shadow-md transform transition-transform ${
                          formData.taxEnabled ? '-translate-x-5.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {formData.taxEnabled && (
                    <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-4 max-w-md">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        درصد پیش‌فرض مالیات فاکتورهای عادی:
                      </label>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          name="taxPercent"
                          min="0"
                          max="100"
                          step="0.5"
                          value={effectiveRegularTax}
                          onChange={(e) => {
                            const parsed = parseFloat(e.target.value);
                            const val = clampTaxPercent(Number.isNaN(parsed) ? 0 : parsed);
                            setFormData((prev) => ({ ...prev, taxPercent: val }));
                          }}
                          className="w-20 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 py-1.5 text-xs text-center font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                        />
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-bold">٪</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* 4. TEMPLATES & PRINT / PDF CUSTOMIZER (تنظیمات چاپ و خروجی PDF) */}
          {canAccessFullAdmin && activeSection === 'templates' && (
            <div className="space-y-6">
              {/* Navigation Sub-Tabs */}
              <div className="bg-white dark:bg-slate-900 p-2 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setTemplatesSubTab('dimensions')}
                  className={`flex-1 min-w-[210px] py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    templatesSubTab === 'dimensions'
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-200 dark:shadow-emerald-950/50'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Sliders className="w-4 h-4" />
                  <span>ابعاد، فونت‌ها و جدول چاپ (سایز ردیف، ستون و قلم)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTemplatesSubTab('templates')}
                  className={`flex-1 min-w-[190px] py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    templatesSubTab === 'templates'
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-200 dark:shadow-emerald-950/50'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Printer className="w-4 h-4" />
                  <span>قالب‌های مجاز چاپ و روش‌های تسویه</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTemplatesSubTab('quality')}
                  className={`flex-1 min-w-[190px] py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    templatesSubTab === 'quality'
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-200 dark:shadow-emerald-950/50'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <FileDown className="w-4 h-4" />
                  <span>کیفیت و وضوح فایل خروجی PDF</span>
                </button>

                {/* Standalone Window Button */}
                <a
                  href={typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}?live-preview=1` : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-black flex items-center justify-center gap-1.5 transition-all shadow-xs border border-slate-700 shrink-0"
                  title="باز کردن پیش‌نمایش زنده در پنجره مستقل / مانیتور دوم با همگام‌سازی بلادرنگ"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                  <span>پنجره مستقل پیش‌نمایش</span>
                </a>
              </div>

              {/* Sub-Tab 1: Dimensions, Fonts, Row & Column sizes (PrintLayoutCustomizer) */}
              {templatesSubTab === 'dimensions' && (
                <PrintLayoutCustomizer
                  value={formData.printLayout}
                  onChange={(newLayout) => {
                    setFormData((prev) => ({
                      ...prev,
                      printLayout: newLayout,
                      logo: newLayout.customLogoUrl !== undefined ? newLayout.customLogoUrl : prev.logo,
                      invoiceFooterText: newLayout.customFooterNotes !== undefined ? newLayout.customFooterNotes : prev.invoiceFooterText,
                    }));
                  }}
                  settings={formData}
                  onSave={() => handleSave()}
                />
              )}

              {/* Sub-Tab 2: Templates & Payment Methods */}
              {templatesSubTab === 'templates' && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-8 animate-in fade-in">
                  {/* Part A: Templates */}
                  <div className="space-y-4">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Printer className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    قالب‌های مجاز چاپ و صدور فاکتور
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    تعیین کنید کدام قالب‌های فاکتور برای پرسنل در دسترس باشند.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {/* Template 1: Standard */}
                  <div className={`p-4 rounded-xl border-2 transition-all flex flex-col justify-between ${
                    formData.enableStandardTemplate ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-700/80 opacity-60'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <FileText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                        <button
                          type="button"
                          onClick={() => handleToggle('enableStandardTemplate')}
                          className={`text-xs font-bold px-2 py-0.5 rounded cursor-pointer ${
                            formData.enableStandardTemplate ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {formData.enableStandardTemplate ? 'فعال' : 'غیرفعال'}
                        </button>
                      </div>
                      <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100">فاکتور استاندارد A4/A5</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        قالب عمومی با طراحی شیک برای شرکت‌ها، عمده‌فروشی و خرده‌فروشی.
                      </p>
                    </div>
                  </div>

                  {/* Template 2: Simple & Clean */}
                  <div className={`p-4 rounded-xl border-2 transition-all flex flex-col justify-between ${
                    formData.enableSimpleTemplate !== false ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-700/80 opacity-60'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <FileSpreadsheet className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                        <button
                          type="button"
                          onClick={() => handleToggle('enableSimpleTemplate')}
                          className={`text-xs font-bold px-2 py-0.5 rounded cursor-pointer ${
                            formData.enableSimpleTemplate !== false ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {formData.enableSimpleTemplate !== false ? 'فعال' : 'غیرفعال'}
                        </button>
                      </div>
                      <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100">قالب ساده و خوانا (جدول منظم)</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        چیدمان منظم با جدول ساده و وضوح و خوانایی بسیار بالا برای PDF و پرینت.
                      </p>
                    </div>
                  </div>

                  {/* Template 3: Official */}
                  <div className={`p-4 rounded-xl border-2 transition-all flex flex-col justify-between ${
                    formData.enableOfficialTemplate ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-700/80 opacity-60'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <Building2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                        <button
                          type="button"
                          onClick={() => handleToggle('enableOfficialTemplate')}
                          className={`text-xs font-bold px-2 py-0.5 rounded cursor-pointer ${
                            formData.enableOfficialTemplate ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {formData.enableOfficialTemplate ? 'فعال' : 'غیرفعال'}
                        </button>
                      </div>
                      <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100">فاکتور رسمی مالیاتی دارایی</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        مطابق ساختار مصوب سازمان امور مالیاتی کشور با کد اقتصادی و شناسه ملی.
                      </p>
                    </div>
                    {formData.enableOfficialTemplate && (
                      <div className="mt-3 pt-2.5 border-t border-emerald-200/60 bg-emerald-50/50 dark:bg-emerald-950/35 rounded-lg p-2 text-[11px] space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-emerald-900 dark:text-emerald-200">نرخ ارزش افزوده رسمی:</span>
                          <span className="font-black text-xs text-emerald-950 dark:text-emerald-200 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 px-2 py-0.5 rounded">
                            {toPersianDigits(clampTaxPercent(Number(formData.officialTaxPercent ?? formData.taxPercent ?? 10)))}٪
                          </span>
                        </div>
                        <div className="text-[10px] text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
                          <span>
                            {formData.autoApplyOfficialTax !== false
                              ? 'اعمال خودکار هنگام انتخاب قالب رسمی فعال است.'
                              : 'افزودن خودکار غیرفعال (انتخاب دستی).'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveSection('invoice')}
                            className="font-black text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 underline cursor-pointer shrink-0"
                          >
                            ویرایش
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Template 4: Thermal */}
                  <div className={`p-4 rounded-xl border-2 transition-all flex flex-col justify-between ${
                    formData.enableThermalTemplate ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-700/80 opacity-60'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <Receipt className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                        <button
                          type="button"
                          onClick={() => handleToggle('enableThermalTemplate')}
                          className={`text-xs font-bold px-2 py-0.5 rounded cursor-pointer ${
                            formData.enableThermalTemplate ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {formData.enableThermalTemplate ? 'فعال' : 'غیرفعال'}
                        </button>
                      </div>
                      <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100">رسید فیش پرینتر حرارتی (POS)</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        چاپ سریع برای رول حرارتی ۸ سانتی مناسب فروشگاه‌ها و فست‌فود.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Default Template Choice */}
                <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">قالب پیش‌فرض در پیش‌نمایش چاپ:</span>
                  <select
                    name="defaultTemplate"
                    value={formData.defaultTemplate}
                    onChange={handleInputChange}
                    className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                  >
                    <option value="standard">فاکتور استاندارد (A4 / A5)</option>
                    <option value="simple">فاکتور ساده و خوانا (جدول منظم و مقادیر شفاف)</option>
                    <option value="official">فاکتور رسمی دارایی</option>
                    <option value="thermal">رسید حرارتی ۸۰ میلی‌متری</option>
                  </select>
                </div>

                {/* Exit Slip Template Choice */}
                <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">قالب پیش‌فرض حواله خروج کالا از انبار:</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">طرح‌بندی پیش‌فرض هنگام مشاهده، چاپ و صدور PDF حواله خروج</span>
                  </div>
                  <select
                    name="defaultExitSlipTemplate"
                    value={formData.defaultExitSlipTemplate || 'standard'}
                    onChange={handleInputChange}
                    className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                  >
                    <option value="standard">حواله استاندارد انبارداری</option>
                    <option value="simple">حواله ساده و خوانا (جدول منظم و خوانایی بالا)</option>
                  </select>
                </div>
              </div>

              {/* Part B: Payment Methods */}
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <CreditCard className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    روش‌های مجاز دریافت وجه در فاکتور
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    فعال یا غیرفعال کردن گزینه‌های پرداخت در فرم تسویه فاکتور.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  {/* Method: Cash */}
                  <div
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        enableCashPayment: prev.enableCashPayment === false,
                      }))
                    }
                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      formData.enableCashPayment !== false
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 opacity-60'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 block">پرداخت نقدی</span>
                      <span className="text-[10px] text-slate-400">اسکناس و پول نقد</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.enableCashPayment !== false}
                      readOnly
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                  </div>

                  {/* Method: POS */}
                  <div
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        enablePosPayment: prev.enablePosPayment === false,
                      }))
                    }
                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      formData.enablePosPayment !== false
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 opacity-60'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 block">دستگاه کارتخوان (POS)</span>
                      <span className="text-[10px] text-slate-400">کارت بانکی</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.enablePosPayment !== false}
                      readOnly
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                  </div>

                  {/* Method: Cheque */}
                  <div
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        enableChequePayment: prev.enableChequePayment === false,
                      }))
                    }
                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      formData.enableChequePayment !== false
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 opacity-60'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 block">چک بانکی / صیادی</span>
                      <span className="text-[10px] text-slate-400">ثبت شماره چک و سررسید</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.enableChequePayment !== false}
                      readOnly
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                  </div>

                  {/* Method: Transfer */}
                  <div
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        enableTransferPayment: prev.enableTransferPayment === false,
                      }))
                    }
                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      formData.enableTransferPayment !== false
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 opacity-60'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 block">کارت به کارت / پایا</span>
                      <span className="text-[10px] text-slate-400">انتقال آنلاین بانکی</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.enableTransferPayment !== false}
                      readOnly
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                  </div>

                  {/* Method: Credit */}
                  <div
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        enableCreditPayment: prev.enableCreditPayment === false,
                      }))
                    }
                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      formData.enableCreditPayment !== false
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 opacity-60'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 block">حساب دفتری / نسیه</span>
                      <span className="text-[10px] text-slate-400">ثبت در حساب مشتری</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.enableCreditPayment !== false}
                      readOnly
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

              {/* Sub-Tab 3: PDF Quality Settings */}
              {templatesSubTab === 'quality' && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6 animate-in fade-in">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <FileDown className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                        تنظیمات کیفیت فایل خروجی PDF (فاکتورها و حواله خروج انبار)
                      </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      میزان کیفیت تصویر، وضوح چاپ متون و حجم نهایی فایل‌های PDF را با توجه به سرعت اینترنت و نوع استفاده خود تنظیم نمایید.
                    </p>
                  </div>

                  {/* Sync Toggle */}
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 cursor-pointer select-none transition-colors shrink-0">
                    <input
                      type="checkbox"
                      checked={!!formData.pdfSyncQuality}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setFormData((prev) => ({
                          ...prev,
                          pdfSyncQuality: checked,
                          ...(checked && prev.pdfInvoiceQuality
                            ? { pdfExitSlipQuality: prev.pdfInvoiceQuality }
                            : {}),
                        }));
                      }}
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded"
                    />
                    <span>اعمال کیفیت یکسان برای هر دو بخش</span>
                  </label>
                </div>

                {/* Sub-section 1: Invoice PDF Quality */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                        کیفیت خروجی PDF فاکتورهای فروش و پیش‌فاکتور
                      </span>
                    </div>
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                      کیفیت فعلی: {PDF_QUALITY_PRESETS[formData.pdfInvoiceQuality || 'standard']?.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {(Object.keys(PDF_QUALITY_PRESETS) as PdfQualityPreset[]).map((key) => {
                      const preset = PDF_QUALITY_PRESETS[key];
                      const isSelected = (formData.pdfInvoiceQuality || 'standard') === key;
                      return (
                        <div
                          key={key}
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              pdfInvoiceQuality: key,
                              ...(prev.pdfSyncQuality ? { pdfExitSlipQuality: key } : {}),
                            }));
                          }}
                          className={`p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between relative select-none active:scale-[0.99] ${
                            isSelected
                              ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20 shadow-xs'
                              : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-slate-300 hover:bg-slate-50/60 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span
                                className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                  key === 'economy'
                                    ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                    : key === 'standard'
                                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                    : key === 'high'
                                    ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                                    : 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300'
                                }`}
                              >
                                {preset.badge}
                              </span>
                              <div
                                className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                  isSelected
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-300 dark:border-slate-600'
                                }`}
                              >
                                {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              </div>
                            </div>
                            <h4 className="font-bold text-xs text-slate-900 dark:text-slate-100 leading-snug">
                              {preset.label}
                            </h4>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                              {preset.description}
                            </p>
                          </div>

                          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                            <span className="text-slate-400">حجم تقریبی:</span>
                            <span className="font-bold font-mono text-slate-700 dark:text-slate-200 dir-ltr">
                              {preset.approxSize}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Sub-section 2: Exit Slip PDF Quality */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Warehouse className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                        کیفیت خروجی PDF حواله خروج انبار و بارگیری
                      </span>
                    </div>
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                      کیفیت فعلی: {PDF_QUALITY_PRESETS[formData.pdfExitSlipQuality || 'high']?.label}
                    </span>
                  </div>

                  {formData.pdfSyncQuality ? (
                    <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/90 dark:border-slate-700/80 rounded-2xl p-3.5 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>
                          کیفیت حواله خروج انبار بر اساس گزینه «اعمال کیفیت یکسان»، با فاکتور فروش هماهنگ است ({PDF_QUALITY_PRESETS[formData.pdfInvoiceQuality || 'standard']?.label}).
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, pdfSyncQuality: false }))}
                        className="text-[11px] text-indigo-600 dark:text-indigo-400 font-bold hover:underline cursor-pointer"
                      >
                        تنظیم مستقل
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {(Object.keys(PDF_QUALITY_PRESETS) as PdfQualityPreset[]).map((key) => {
                        const preset = PDF_QUALITY_PRESETS[key];
                        const isSelected = (formData.pdfExitSlipQuality || 'high') === key;
                        return (
                          <div
                            key={key}
                            onClick={() => {
                              setFormData((prev) => ({
                                ...prev,
                                pdfExitSlipQuality: key,
                              }));
                            }}
                            className={`p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between relative select-none active:scale-[0.99] ${
                              isSelected
                                ? 'border-amber-600 bg-amber-50/40 dark:bg-amber-950/30 ring-2 ring-amber-500/20 shadow-xs'
                                : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-slate-300 hover:bg-slate-50/60 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span
                                  className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                    key === 'economy'
                                      ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                      : key === 'standard'
                                      ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                      : key === 'high'
                                      ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                                      : 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300'
                                  }`}
                                >
                                  {preset.badge}
                                </span>
                                <div
                                  className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                    isSelected
                                      ? 'border-amber-600 bg-amber-600 text-white'
                                      : 'border-slate-300 dark:border-slate-600'
                                  }`}
                                >
                                  {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                </div>
                              </div>
                              <h4 className="font-bold text-xs text-slate-900 dark:text-slate-100 leading-snug">
                                {preset.label}
                              </h4>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                {preset.description}
                              </p>
                            </div>

                            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">حجم تقریبی:</span>
                              <span className="font-bold font-mono text-slate-700 dark:text-slate-200 dir-ltr">
                                {preset.approxSize}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Sub-section 3: Default Paper, Orientation & Multi-page PDF Rules */}
                <div className="pt-4 border-t border-slate-200 dark:border-slate-700/80 space-y-3">
                  <div className="flex items-center gap-2">
                    <Printer className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                      تنظیمات پیش‌فرض کاغذ و صفحه‌بندی خروجی چاپ و PDF
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    {/* Default Paper Size */}
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2">
                      <span className="font-bold text-slate-700 dark:text-slate-200 block">ابعاد پیش‌فرض کاغذ</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['a4', 'a5'] as const).map((size) => {
                          const active = (formData.printLayout?.defaultPageSize || 'a4') === size;
                          return (
                            <button
                              key={size}
                              type="button"
                              onClick={() =>
                                setFormData((prev) => ({
                                  ...prev,
                                  printLayout: {
                                    ...DEFAULT_PRINT_LAYOUT,
                                    ...(prev.printLayout || {}),
                                    defaultPageSize: size,
                                  },
                                }))
                              }
                              className={`py-1.5 rounded-lg font-bold text-xs border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {size.toUpperCase()}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Default Orientation */}
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2">
                      <span className="font-bold text-slate-700 dark:text-slate-200 block">جهت پیش‌فرض صفحه</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {([
                          { key: 'portrait', label: 'عمودی' },
                          { key: 'landscape', label: 'افقی' },
                        ] as const).map((item) => {
                          const active = (formData.printLayout?.defaultOrientation || 'portrait') === item.key;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() =>
                                setFormData((prev) => ({
                                  ...prev,
                                  printLayout: {
                                    ...DEFAULT_PRINT_LAYOUT,
                                    ...(prev.printLayout || {}),
                                    defaultOrientation: item.key,
                                  },
                                }))
                              }
                              className={`py-1.5 rounded-lg font-bold text-xs border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Repeat Header on Multi-Page PDF */}
                    <label className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-100/70 transition-colors">
                      <div>
                        <span className="font-bold text-slate-800 dark:text-slate-100 block">تکرار سربرگ در صفحات بعدی</span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                          برای فاکتورهای چندصفحه‌ای
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={formData.printLayout?.pdfRepeatHeaderOnMultipage !== false}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            printLayout: {
                              ...DEFAULT_PRINT_LAYOUT,
                              ...(prev.printLayout || {}),
                              pdfRepeatHeaderOnMultipage: e.target.checked,
                            },
                          }))
                        }
                        className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded shrink-0"
                      />
                    </label>

                    {/* Show Page Numbers */}
                    <label className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-100/70 transition-colors">
                      <div>
                        <span className="font-bold text-slate-800 dark:text-slate-100 block">درج شماره صفحه در PDF</span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                          نمایش صفحه ۱ از N در پایین سند
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={formData.printLayout?.pdfShowPageNumbers !== false}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            printLayout: {
                              ...DEFAULT_PRINT_LAYOUT,
                              ...(prev.printLayout || {}),
                              pdfShowPageNumbers: e.target.checked,
                            },
                          }))
                        }
                        className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded shrink-0"
                      />
                    </label>
                  </div>
                </div>

                {/* Practical Advice Banner */}
                <div className="bg-indigo-50/50 dark:bg-indigo-950/35 border border-indigo-100 dark:border-indigo-900/50 rounded-2xl p-4 flex items-start gap-3 text-xs text-indigo-950 dark:text-indigo-200">
                  <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span className="font-bold block">راهنمای بهینه‌سازی حجم و کیفیت:</span>
                    <p className="text-[11px] text-indigo-800/90 leading-relaxed">
                      • اگر فاکتورها را به مشتریان از طریق پیام‌رسان‌ها مانند ایتا، بله یا واتساپ ارسال می‌کنید، گزینه <strong>«اقتصادی»</strong> یا <strong>«استاندارد»</strong> بیشترین سرعت دانلود و کمترین مصرف اینترنت را فراهم می‌کند.
                      <br />
                      • اگر فاکتورها یا حواله‌های خروج انبار را مستقیماً برای بایگانی سازمانی و پرینت با چاپگرهای لیزری نیاز دارید، گزینه <strong>«کیفیت بالا»</strong> یا <strong>«Ultra HD»</strong> شفاف‌ترین خطوط و بارکدها را ایجاد می‌کند.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. STORE IDENTITY (مشخصات فروشگاه و برند) */}
          {canAccessFullAdmin && activeSection === 'store' && (() => {
            const effectiveLogo = formData.printLayout?.customLogoUrl || formData.logo || '';
            const economicDigits = toEnglishDigits(formData.economicCode || '').replace(/\D/g, '');
            const nationalDigits = toEnglishDigits(formData.nationalCode || '').replace(/\D/g, '');
            const postalDigits = toEnglishDigits(formData.postalCode || '').replace(/\D/g, '');
            const mobileDigits = toEnglishDigits(formData.mobile || '').replace(/\D/g, '');

            const officialReadinessChecks = [
              {
                label: 'نام فروشنده/فروشگاه',
                ok: Boolean((formData.sellerName || formData.storeName || '').trim()),
              },
              {
                label: 'شماره اقتصادی',
                ok: Boolean(economicDigits.length >= 10),
              },
              {
                label: 'شماره ثبت یا شناسه ملی',
                ok: Boolean((formData.registrationNumber || '').trim() || nationalDigits.length >= 10),
              },
              {
                label: 'شماره تماس',
                ok: Boolean((formData.phone || formData.mobile || '').trim()),
              },
              {
                label: 'نشانی قانونی',
                ok: Boolean((formData.address || '').trim()),
              },
            ];
            const completedOfficialCount = officialReadinessChecks.filter((c) => c.ok).length;
            const allOfficialReady = completedOfficialCount === officialReadinessChecks.length;

            return (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
                {/* Header & Readiness Indicator */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Building2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      مشخصات فروشگاه، هویت برند و اطلاعات فروشنده رسمی
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      تنظیم یکپارچه لوگو، نام تجاری، اطلاعات تماس و پرونده مالیاتی فروشنده برای سربرگ برنامه و تمام فاکتورها.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      id="store-official-readiness-badge"
                      className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-xl border ${
                        allOfficialReady
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                          : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                      }`}
                    >
                      {allOfficialReady ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      )}
                      <span>
                        پرونده فاکتور رسمی: {toPersianDigits(completedOfficialCount)} از {toPersianDigits(officialReadinessChecks.length)} تکمیل
                      </span>
                    </span>
                    <button
                      type="button"
                      id="store-save-shortcut-btn"
                      onClick={() => handleSave()}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>ذخیره مشخصات</span>
                    </button>
                  </div>
                </div>

                {/* Section 1: Brand Identity & Logo */}
                <div className="p-4 sm:p-5 bg-slate-50/80 dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-black text-xs sm:text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>۱. هویت بصری، برند و عنوان برنامه</span>
                    </h4>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveSection('templates')}
                        className="text-[11px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800/70 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        تنظیم سایز لوگو در چاپ ←
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveSection('modules')}
                        className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        تنظیم نشان سربرگ ←
                      </button>
                    </div>
                  </div>

                  {/* Logo Upload & Preview Row */}
                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      {effectiveLogo ? (
                        <img
                          src={effectiveLogo}
                          alt={formData.storeName || 'لوگوی فروشگاه'}
                          className="w-14 h-14 rounded-xl object-contain bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 p-1 shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center font-black text-lg shrink-0">
                          {(formData.storeName || formData.appName || 'م').trim().charAt(0)}
                        </div>
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-black text-slate-800 dark:text-slate-100">لوگوی رسمی فروشگاه و سربرگ فاکتور</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {effectiveLogo
                            ? 'لوگو فعال است و در سربرگ فاکتورهای چاپی، PDF و نسخه آنلاین مشتری نمایش داده می‌شود.'
                            : 'در صورت عدم بارگذاری، نشان حرف اول نام فروشگاه نمایش داده می‌شود (حداکثر ۲ مگابایت).'}
                        </p>
                        {storeLogoError && (
                          <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 pt-0.5">{storeLogoError}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer shadow-2xs">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{effectiveLogo ? 'تغییر لوگو' : 'بارگذاری لوگو'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          id="store-logo-file-input"
                          onChange={handleStoreLogoUpload}
                          className="hidden"
                        />
                      </label>
                      {effectiveLogo && (
                        <button
                          type="button"
                          id="store-logo-remove-btn"
                          onClick={handleRemoveStoreLogo}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs font-bold transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Core Brand Fields */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
                        نام فروشگاه یا واحد تجاری <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="storeName"
                        id="store-name-input"
                        value={formData.storeName || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: فروشگاه مافی"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-bold outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
                        نام نرم‌افزار در سربرگ و سایدبار
                      </label>
                      <input
                        type="text"
                        name="appName"
                        id="store-app-name-input"
                        value={formData.appName || ''}
                        onChange={handleInputChange}
                        placeholder="مافی"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-semibold outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
                        شعار تبلیغاتی یا زمینه فعالیت (زیرعنوان فاکتور)
                      </label>
                      <input
                        type="text"
                        name="tagline"
                        id="store-tagline-input"
                        value={formData.tagline || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: توزیع‌کننده مستقیم کالا و تجهیزات"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
                        واحد پولی پیش‌فرض سیستم
                      </label>
                      <select
                        name="currency"
                        id="store-currency-select"
                        value={formData.currency || 'تومان'}
                        onChange={handleInputChange}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-bold outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      >
                        <option value="تومان">تومان (پیشنهادی)</option>
                        <option value="ریال">ریال</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Section 2: Contact & Address (Single Unified Place — Zero Duplicate Fields) */}
                <div className="p-4 sm:p-5 bg-slate-50/80 dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-4">
                  <h4 className="font-black text-xs sm:text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Phone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>۲. اطلاعات تماس و نشانی قانونی فروشگاه</span>
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div>
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5">
                        شماره تلفن ثابت فروشگاه <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="phone"
                        id="store-phone-input"
                        value={formData.phone || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۰۲۱-۸۸۲۲۳۳۴۴"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-700 dark:text-slate-200 font-bold">
                          شماره همراه / واتساپ
                        </label>
                        {mobileDigits.length > 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              /^09\d{9}$/.test(mobileDigits)
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {/^09\d{9}$/.test(mobileDigits) ? 'معتبر' : `${toPersianDigits(mobileDigits.length)} رقم`}
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="mobile"
                        id="store-mobile-input"
                        value={formData.mobile || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۰۹۱۲۳۴۵۶۷۸۹"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-700 dark:text-slate-200 font-bold">
                          کد پستی ۱۰ رقمی اقامتگاه
                        </label>
                        {postalDigits.length > 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              postalDigits.length === 10
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {toPersianDigits(postalDigits.length)}/۱۰ رقم
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="postalCode"
                        id="store-postal-code-input"
                        value={formData.postalCode || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۱۴۱۵۸۳۳۶۵۴"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>

                    <div className="md:col-span-3">
                      <label className="block text-slate-700 dark:text-slate-200 font-bold mb-1.5 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        <span>نشانی دقیق فروشگاه / اقامتگاه قانونی (جهت درج در فاکتور)</span>
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="address"
                        id="store-address-input"
                        value={formData.address || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: تهران، میدان ونک، خیابان ملاصدرا، پلاک ۱۲، واحد ۴"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-medium outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 3: Official Seller Tax & Legal Details */}
                <div className="p-4 sm:p-5 bg-gradient-to-r from-emerald-50/90 dark:from-emerald-950/50 to-teal-50/70 dark:to-teal-950/40 rounded-2xl border-2 border-emerald-300/80 dark:border-emerald-800/70 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-200 dark:border-emerald-800/70 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0">
                        <Building2 className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="font-black text-slate-900 dark:text-slate-100 text-sm">
                          ۳. پرونده فروشنده رسمی (ویژه فاکتور رسمی دارایی و سامانه مودیان)
                        </h4>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 font-medium mt-0.5">
                          در فاکتورهای رسمی، این مشخصات به همراه تلفن و آدرس بخش بالا در کادر «مشخصات فروشنده» درج می‌شود.
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] bg-emerald-600 text-white font-extrabold px-2.5 py-1 rounded-lg self-start sm:self-auto shadow-2xs shrink-0">
                      مختص فاکتور رسمی
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                    <div>
                      <label className="block text-slate-800 dark:text-slate-100 font-bold mb-1.5">
                        نام فروشنده رسمی / شرکت <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="sellerName"
                        id="store-seller-name-input"
                        value={formData.sellerName || ''}
                        onChange={handleInputChange}
                        placeholder={formData.storeName || 'مثال: شرکت تجارت گستر'}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-bold outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-800 dark:text-slate-100 font-bold">
                          شماره اقتصادی <span className="text-rose-500">*</span>
                        </label>
                        {economicDigits.length > 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              economicDigits.length === 12 || economicDigits.length === 14
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {toPersianDigits(economicDigits.length)} رقم
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="economicCode"
                        id="store-economic-code-input"
                        value={formData.economicCode || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۴۱۱۴۸۷۹۵۴۳۲۱"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-800 dark:text-slate-100 font-bold mb-1.5">
                        شماره ثبت / پروانه کسب <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="registrationNumber"
                        id="store-registration-input"
                        value={formData.registrationNumber || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۵۴۳۲۱۰"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-800 dark:text-slate-100 font-bold">
                          شناسه ملی / کد ملی <span className="text-rose-500">*</span>
                        </label>
                        {nationalDigits.length > 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              nationalDigits.length === 10 || nationalDigits.length === 11
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {toPersianDigits(nationalDigits.length)} رقم
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        name="nationalCode"
                        id="store-national-code-input"
                        value={formData.nationalCode || ''}
                        onChange={handleInputChange}
                        placeholder="مثال: ۱۰۱۰۹۸۷۶۵۴۳"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 font-mono outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left font-bold"
                        dir="ltr"
                      />
                    </div>
                  </div>

                  {/* Missing fields hint when incomplete */}
                  {!allOfficialReady && (
                    <div className="bg-amber-50/90 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 rounded-xl px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex flex-wrap items-center gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span className="font-bold">موارد ناقص برای فاکتور رسمی:</span>
                      <span>
                        {officialReadinessChecks
                          .filter((c) => !c.ok)
                          .map((c) => c.label)
                          .join('، ')}
                      </span>
                    </div>
                  )}

                  {/* Live Official Invoice Seller Header Preview */}
                  <div className="bg-white/90 dark:bg-slate-900/90 rounded-xl border border-emerald-200 dark:border-emerald-800/70 p-3.5 text-[11px] space-y-2">
                    <div className="flex items-center justify-between text-emerald-900 dark:text-emerald-200 font-bold border-b border-emerald-100 dark:border-emerald-900/50 pb-2">
                      <div className="flex items-center gap-2">
                        {effectiveLogo && (
                          <img
                            src={effectiveLogo}
                            alt="لوگو"
                            className="w-6 h-6 rounded object-contain border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900"
                          />
                        )}
                        <span className="font-black text-slate-900 dark:text-slate-100">
                          {formData.storeName || 'فروشگاه شما'}
                        </span>
                        {formData.tagline && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-normal hidden sm:inline">
                            — {formData.tagline}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 rounded font-bold shrink-0">
                        پیش‌نمایش سربرگ فروشنده
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-slate-700 dark:text-slate-200">
                      <div>
                        <span className="text-slate-400 block text-[10px]">نام فروشنده:</span>
                        <strong className="text-slate-900 dark:text-slate-100 font-black truncate block">
                          {formData.sellerName || formData.storeName || '---'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">شماره اقتصادی:</span>
                        <strong className="font-mono text-slate-900 dark:text-slate-100 font-bold block" dir="ltr">
                          {formData.economicCode ? toPersianDigits(formData.economicCode) : '---'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">شماره ثبت / شناسه:</span>
                        <strong className="font-mono text-slate-900 dark:text-slate-100 font-bold block" dir="ltr">
                          {formData.registrationNumber
                            ? toPersianDigits(formData.registrationNumber)
                            : formData.nationalCode
                            ? toPersianDigits(formData.nationalCode)
                            : '---'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">تلفن تماس:</span>
                        <strong className="font-mono text-slate-900 dark:text-slate-100 font-bold block" dir="ltr">
                          {formData.phone || formData.mobile
                            ? toPersianDigits(formData.phone || formData.mobile)
                            : '---'}
                        </strong>
                      </div>
                      <div className="col-span-2 sm:col-span-4 text-[10px] text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-1.5 flex flex-wrap justify-between gap-2">
                        <span>
                          <strong className="text-slate-500 dark:text-slate-400">آدرس: </strong>
                          {formData.address || 'نشانی ثبت نشده'}
                        </span>
                        {formData.postalCode && (
                          <span>
                            <strong className="text-slate-500 dark:text-slate-400">کد پستی: </strong>
                            <span className="font-mono">{toPersianDigits(formData.postalCode)}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 4: Default Invoice Footer Text */}
                <div className="p-4 sm:p-5 bg-slate-50/80 dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-slate-900 dark:text-slate-100 font-black">
                      ۴. متن پانویس پیش‌فرض فاکتورها (شرایط گارانتی، شماره کارت یا پیام تشکر)
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        {
                          label: 'پیام تشکر',
                          text: 'از خرید و حسن اعتماد شما صمیمانه سپاسگزاریم.',
                        },
                        {
                          label: 'مهلت تست ۲۴ ساعته',
                          text: 'کالاهای دارای گارانتی تا ۲۴ ساعت پس از تحویل دارای مهلت تست سلامت می‌باشند.',
                        },
                        {
                          label: 'شرط مرجوعی با فاکتور',
                          text: 'ارائه اصل فاکتور هنگام مراجعه برای خدمات پس از فروش یا مرجوعی الزامی است.',
                        },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              invoiceFooterText: preset.text,
                              printLayout: prev.printLayout
                                ? { ...prev.printLayout, customFooterNotes: preset.text }
                                : prev.printLayout,
                            }))
                          }
                          className="text-[10px] font-bold px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-700 dark:text-slate-200 hover:text-emerald-800 dark:hover:text-emerald-200 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer"
                        >
                          + {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <textarea
                    name="invoiceFooterText"
                    id="store-footer-textarea"
                    rows={2}
                    value={formData.invoiceFooterText || ''}
                    onChange={handleInputChange}
                    placeholder="از خرید و اعتماد شما سپاسگزاریم..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl p-3 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 leading-relaxed"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    این متن به‌صورت خودکار با تنظیمات پاورقی بخش «تنظیمات چاپ و خروجی PDF» همگام می‌شود.
                  </p>
                </div>
              </div>
            );
          })()}

          {/* TELEGRAM BOT SETTINGS (ارسال مستقیم فایل PDF به تلگرام) */}
          {canAccessFullAdmin && activeSection === 'telegram' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#229ED9] text-white flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
                    <Send className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <span>تنظیمات ربات تلگرام و ارسال مستقیم فایل PDF</span>
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                        formData.telegramBotEnabled
                          ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80'
                      }`}>
                        {formData.telegramBotEnabled ? 'سرویس فعال است' : 'سرویس غیرفعال'}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      ارسال بی‌واسطه و بدون فیلتر فایل‌های PDF فاکتورهای فروش و حواله‌های خروج انبار به چت، کانال یا گروه تلگرام
                    </p>
                  </div>
                </div>

                {/* Save button shortcut */}
                <button
                  type="button"
                  onClick={() => handleSave()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer self-start sm:self-auto"
                >
                  <Save className="w-4 h-4" />
                  <span>ذخیره تنظیمات</span>
                </button>
              </div>

              {/* 1. Main Enable/Disable Toggle Card */}
              <div className={`p-4 rounded-xl border transition-all ${
                formData.telegramBotEnabled
                  ? 'bg-blue-50/60 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/70'
                  : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80'
              }`}>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                      formData.telegramBotEnabled ? 'bg-[#229ED9] text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                    }`}>
                      <Bot className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs sm:text-sm block">
                        فعال‌سازی سرویس ارسال مستقیم به تلگرام
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        با فعال‌بودن این گزینه، دکمه «ارسال مستقیم PDF به تلگرام» در پنجره‌های فاکتور و حواله خروج فعال می‌شود.
                      </span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    name="telegramBotEnabled"
                    checked={!!formData.telegramBotEnabled}
                    onChange={(e) => setFormData(prev => ({ ...prev, telegramBotEnabled: e.target.checked }))}
                    className="w-5 h-5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer"
                  />
                </label>
              </div>

              {/* 2. Bot Token Card */}
              <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/40 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-100 mb-1">
                    توکن اختصاصی ربات تلگرام (Bot Token) <span className="text-rose-500">*</span>
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 leading-relaxed">
                    توکن محرمانه‌ای که پس از ساخت ربات از BotFather تلگرام دریافت کرده‌اید.
                  </p>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showBotToken ? 'text' : 'password'}
                        name="telegramBotToken"
                        dir="ltr"
                        placeholder="123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ"
                        value={formData.telegramBotToken || ''}
                        onChange={(e) => {
                          setFormData(prev => ({ ...prev, telegramBotToken: e.target.value }));
                          if (botTestResult) setBotTestResult(null);
                        }}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBotToken(!showBotToken)}
                        className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        title={showBotToken ? 'مخفی کردن توکن' : 'نمایش توکن'}
                      >
                        {showBotToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleTestBotConnection}
                      disabled={isTestingBot || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs transition-all shadow-xs cursor-pointer shrink-0"
                    >
                      {isTestingBot ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>در حال بررسی...</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-4 h-4 text-amber-300" />
                          <span>تست اتصال به ربات</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Bot Test Feedback Banner */}
                {botTestResult && (
                  <div className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 animate-fadeIn ${
                    botTestResult.success
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                  }`}>
                    <div className="flex items-center gap-2">
                      {botTestResult.success ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <span>{botTestResult.message}</span>
                    </div>
                    {botTestResult.botInfo && (
                      <span className="font-mono text-[11px] bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 px-2 py-0.5 rounded font-bold shrink-0">
                        @{botTestResult.botInfo.username}
                      </span>
                    )}
                  </div>
                )}

                {/* BotFather Guide Accordion */}
                <div className="p-3 bg-blue-50/70 dark:bg-blue-950/45 border border-blue-200 dark:border-blue-800/70 rounded-xl text-xs space-y-1.5 text-blue-900 dark:text-blue-200">
                  <div className="font-bold flex items-center gap-1.5 text-blue-950 dark:text-blue-200">
                    <HelpCircle className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>راهنمای ۱ دقیقه‌ای دریافت توکن از تلگرام:</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-blue-800 dark:text-blue-300 pr-1 leading-relaxed">
                    <li>در تلگرام وارد ربات رسمی <strong>@BotFather</strong> شوید.</li>
                    <li>دستور <code>/newbot</code> را ارسال کرده و نام و سپس نام کاربری (که به bot ختم شود) تعیین نمایید.</li>
                    <li>کد توکنی که BotFather به شما می‌دهد (شبیه <code>123456789:ABCdef...</code>) را کپی کرده و در کادر بالا وارد کنید.</li>
                  </ol>
                </div>
              </div>

              {/* 3. Default Chat / Channel / Group ID Card */}
              <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/40 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-100 mb-1">
                    شناسه پیش‌فرض چت، کانال یا گروه مقصد (Chat ID) <span className="text-rose-500">*</span>
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 leading-relaxed">
                    فایل‌های PDF ارسالی به صورت پیش‌فرض به این چت یا کانال فرستاده خواهند شد.
                  </p>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      name="telegramChatId"
                      dir="ltr"
                      placeholder="مثال: 123456789 یا @MyStoreChannel یا -1001234567890"
                      value={formData.telegramChatId || ''}
                      onChange={(e) => {
                        setFormData(prev => ({ ...prev, telegramChatId: e.target.value }));
                        if (msgTestResult) setMsgTestResult(null);
                      }}
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2.5 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500"
                    />

                    <button
                      type="button"
                      onClick={handleTestTelegramMessage}
                      disabled={isTestingMsg || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured) || !formData.telegramChatId?.trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white font-bold text-xs transition-all shadow-xs cursor-pointer shrink-0"
                    >
                      {isTestingMsg ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>در حال ارسال پیام...</span>
                        </>
                      ) : (
                        <>
                          <MessageSquare className="w-4 h-4 text-emerald-400" />
                          <span>ارسال پیام آزمایشی</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Message Test Feedback Banner */}
                {msgTestResult && (
                  <div className={`p-3 rounded-xl border text-xs flex items-center gap-2 animate-fadeIn ${
                    msgTestResult.success
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                  }`}>
                    {msgTestResult.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    )}
                    <span>{msgTestResult.message}</span>
                  </div>
                )}

                {/* Chat ID Guide Box */}
                <div className="p-3 bg-amber-50/70 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 rounded-xl text-xs space-y-1.5 text-amber-900 dark:text-amber-200">
                  <div className="font-bold flex items-center gap-1.5 text-amber-950 dark:text-amber-200">
                    <HelpCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>نحوه پیدا کردن Chat ID یا اتصال به کانال/گروه:</span>
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-[11px] text-amber-800 dark:text-amber-300 pr-1 leading-relaxed">
                    <li>
                      <strong>ارسال به پی‌وی تلگرام خودتان:</strong> در تلگرام وارد ربات <code>@userinfobot</code> شوید تا عدد Chat ID شما را نمایش دهد. همچنین حتماً قبل از اولین ارسال، یکبار به ربات ساخته‌شده خودتان پیام <code>/start</code> بفرستید.
                    </li>
                    <li>
                      <strong>ارسال به کانال یا گروه:</strong> ربات خود را به کانال یا گروه فروشگاه اضافه کرده و آن را <strong>ادمین (مدیر) با دسترسی ارسال پیام</strong> قرار دهید؛ سپس آیدی عمومی کانال (مانند <code>@MyStoreChannel</code>) یا آیدی عددی گروه را اینجا وارد کنید.
                    </li>
                  </ul>
                </div>
              </div>

              {/* 3.1 Network & Anti-Filter Settings (Reverse Proxy & Local Proxy for Iran) */}
              <div className="p-4 sm:p-5 rounded-2xl border border-amber-200/90 bg-amber-50/80 dark:bg-amber-950/50 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                    <span className="text-xs sm:text-sm font-black text-amber-950 dark:text-amber-200">تنظیمات شبکه و ضد فیلتر تلگرام (ویژه کاربران ایران)</span>
                  </div>
                  <span className="text-[10px] font-bold bg-amber-200 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 px-2.5 py-0.5 rounded-md">
                    رفع خطای fetch failed
                  </span>
                </div>

                <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                  در صورتی که در هنگام ثبت توکن یا تست اتصال با خطای <code>fetch failed</code> مواجه می‌شوید، ارتباط سرور به دلیل فیلترینگ تلگرام در ایران مسدود است. با یکی از روش‌های زیر اتصال بدون مشکل برقرار می‌شود:
                </p>

                {/* Local Proxy Port */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between flex-wrap gap-1">
                    <label className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                      پروکسی محلی سیستم (Local HTTP / SOCKS5 Proxy):
                    </label>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">در صورت روشن بودن فیلترشکن روی ویندوز / سرور</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="مثال: http://127.0.0.1:7890"
                      value={formData.telegramProxyUrl || ''}
                      onChange={(e) => setFormData(prev => ({ ...prev, telegramProxyUrl: e.target.value }))}
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-amber-500"
                    />
                    {formData.telegramProxyUrl && (
                      <button
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, telegramProxyUrl: '' }))}
                        className="px-2.5 py-2 text-xs text-slate-500 dark:text-slate-400 hover:text-rose-600 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl font-bold cursor-pointer"
                      >
                        پاک کردن
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold">پورت‌های متداول VPN:</span>
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, telegramProxyUrl: 'http://127.0.0.1:7890' }))}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                        formData.telegramProxyUrl === 'http://127.0.0.1:7890'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                      }`}
                    >
                      کلاش (Clash: 7890)
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, telegramProxyUrl: 'http://127.0.0.1:10809' }))}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                        formData.telegramProxyUrl === 'http://127.0.0.1:10809'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                      }`}
                    >
                      وی‌توری (v2ray: 10809)
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, telegramProxyUrl: 'http://127.0.0.1:2081' }))}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                        formData.telegramProxyUrl === 'http://127.0.0.1:2081'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                      }`}
                    >
                      نکورِی (Nekoray: 2081)
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, telegramProxyUrl: '' }))}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                        !formData.telegramProxyUrl
                          ? 'bg-slate-700 text-white border-slate-700'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
                      }`}
                    >
                      بدون پروکسی (مستقیم)
                    </button>
                  </div>
                </div>

                {/* Custom Reverse Proxy / Base URL */}
                <div className="space-y-1.5 pt-2 border-t border-amber-200/60">
                  <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-100">
                    آدرس سرور تلگرام یا ریورس پروکسی (Telegram API Base URL):
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="https://api.telegram.org یا ورکر کلودفلر https://xxx.workers.dev"
                      value={formData.telegramApiUrl || 'https://api.telegram.org'}
                      onChange={(e) => setFormData(prev => ({ ...prev, telegramApiUrl: e.target.value }))}
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, telegramApiUrl: 'https://api.telegram.org' }))}
                      className="px-2.5 py-2 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl font-bold cursor-pointer shrink-0"
                      title="بازگردانی به آدرس رسمی تلگرام"
                    >
                      پیش‌فرض رسمی
                    </button>
                  </div>
                </div>
              </div>

              {/* 3.5 Telegram Send Mode Selector (فقط متنی، PDF، هر دو) */}
              <div className="p-4 sm:p-5 rounded-2xl border border-sky-200/90 bg-sky-50/70 dark:bg-sky-950/45 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="font-bold text-slate-800 dark:text-slate-100 text-xs sm:text-sm flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[#229ED9]" />
                    <span>نحوه و فرمت ارسال گزارش‌ها به تلگرام (ارسال بی‌واسطه و بدون فیلتر)</span>
                  </h4>
                  <span className="text-[11px] bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 font-bold px-2.5 py-0.5 rounded-full">
                    {formData.telegramSendMode === 'text_only'
                      ? '⚡ حالت فقط متنی (فوق‌سریع و بدون فیلتر)'
                      : formData.telegramSendMode === 'both'
                        ? '📑 ارسال فایل PDF + متن مجزا'
                        : '📄 ارسال فایل PDF همراه با کپشن'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Option 1: Text Only (Recommended) */}
                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, telegramSendMode: 'text_only' }))}
                    className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer flex flex-col justify-between gap-2.5 relative ${
                      (formData.telegramSendMode || 'text_only') === 'text_only'
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/50 border-emerald-500 ring-2 ring-emerald-500/20 text-emerald-950 dark:text-emerald-200 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-xs font-bold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                        <Zap className="w-4 h-4" />
                        <span>فقط گزارش متنی</span>
                      </span>
                      <span className="text-[10px] bg-emerald-600 text-white font-bold px-2 py-0.5 rounded">
                        پیشنهادی
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      ارسال آنی خلاصه سند در چند خط متنی مرتب، خوانا و بدون فیلتر به تلگرام؛ بدون نیاز به ساخت فایل PDF و بسیار سبک.
                    </p>
                  </button>

                  {/* Option 2: PDF with caption */}
                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, telegramSendMode: 'pdf_with_caption' }))}
                    className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                      formData.telegramSendMode === 'pdf_with_caption'
                        ? 'bg-blue-50/90 dark:bg-blue-950/50 border-blue-500 ring-2 ring-blue-500/20 text-blue-950 dark:text-blue-200 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-xs font-bold flex items-center gap-1.5 text-[#006699] dark:text-sky-300">
                        <FileText className="w-4 h-4" />
                        <span>فایل PDF + کپشن</span>
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      تولید اتوماتیک فایل رسمی PDF با فرمت انتخابی و ارسال به عنوان فایل ضمیمه به همراه متن توضیحات.
                    </p>
                  </button>

                  {/* Option 3: Both (PDF + separate Text) */}
                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, telegramSendMode: 'both' }))}
                    className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                      formData.telegramSendMode === 'both'
                        ? 'bg-purple-50/90 dark:bg-purple-950/50 border-purple-500 ring-2 ring-purple-500/20 text-purple-950 dark:text-purple-200 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-xs font-bold flex items-center gap-1.5 text-purple-700 dark:text-purple-300">
                        <Sparkles className="w-4 h-4" />
                        <span>ارسال هر دو مورد</span>
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      ارسال همزمان فایل PDF رسمی و یک پیام متنی تفکیک‌شده و کامل برای بررسی سریع روی گوشی یا دسکتاپ.
                    </p>
                  </button>
                </div>
              </div>

              {/* 4. Automated Dispatch Settings (تنظیمات ارسال خودکار و اتوماسیون) */}
              <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/40 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="font-bold text-slate-800 dark:text-slate-100 text-xs sm:text-sm flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-[#229ED9]" />
                    <span>رویدادهای ارسال خودکار گزارش به تلگرام</span>
                  </h4>
                  <span className="text-[11px] bg-blue-100/70 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 font-bold px-2.5 py-0.5 rounded-full">
                    ارسال آنی پس از ثبت یا تأیید
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  با فعال‌سازی هریک از رویدادهای زیر، سیستم به محض ثبت یا تایید سند، خلاصه گزارش متنی یا فایل رسمی را به صورت خودکار به تلگرام ارسال می‌نماید:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {/* 1. Auto-send Confirmed Invoices */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        🧾 ارسال خودکار فاکتور فروش
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        بلافاصله پس از ثبت نهایی فاکتور فروش در سیستم
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendInvoice"
                      checked={!!formData.telegramAutoSendInvoice}
                      onChange={(e) => setFormData(prev => ({ ...prev, telegramAutoSendInvoice: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 2. Auto-send Proforma */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        📑 ارسال خودکار صدور پیش‌فاکتور
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض صدور پیش‌فاکتور جدید برای مشتری
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendProforma"
                      checked={!!formData.telegramAutoSendProforma}
                      onChange={(e) => setFormData(prev => ({ ...prev, telegramAutoSendProforma: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 3. Auto-send On Proforma Conversion (بعد از تایید) */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-indigo-950 dark:text-indigo-200 text-xs block">
                        🔄 ارسال خودکار بعد از تایید پیش‌فاکتور
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض تایید مشتری و تبدیل پیش‌فاکتور به فاکتور رسمی
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendOnProformaConvert"
                      checked={formData.telegramAutoSendOnProformaConvert !== false}
                      onChange={(e) => setFormData(prev => ({ ...prev, telegramAutoSendOnProformaConvert: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-indigo-600 dark:text-indigo-400 focus:ring-indigo-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 3.1 Proforma 7-day Followup Reminder & Instant Check Button */}
                  <div className="p-4 rounded-2xl border-2 border-amber-300 dark:border-amber-700/80 bg-amber-50/90 dark:bg-amber-950/50 shadow-xs space-y-3 sm:col-span-2">
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex items-start gap-2.5 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          name="telegramAutoSendProformaReminder"
                          checked={formData.telegramAutoSendProformaReminder !== false}
                          onChange={(e) => setFormData(prev => ({ ...prev, telegramAutoSendProformaReminder: e.target.checked }))}
                          className="w-4 h-4 mt-0.5 rounded text-amber-600 dark:text-amber-400 focus:ring-amber-500 cursor-pointer shrink-0"
                        />
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-amber-950 dark:text-amber-200 text-xs sm:text-sm">⚠️ هشدار خودکار پیگیری پیش‌فاکتور (گذشت ۷ روز)</span>
                            <span className="text-[10px] bg-amber-200 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 px-2 py-0.5 rounded-md font-black">اتوماسیون دوره‌ای</span>
                          </div>
                          <span className="text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed block mt-1">
                            پس از گذشت ۷ روز از ثبت پیش‌فاکتور، پیام هشدار خودکار در تلگرام ارسال می‌شود تا وضعیت سفارش با مشتری پیگیری شده و به فاکتور فروش تبدیل گردد.
                          </span>
                        </div>
                      </label>
                    </div>

                    {/* دکمه تست دستی و ارسال هشدار */}
                    <div className="pt-2.5 border-t border-amber-200/80 dark:border-amber-800/70 flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-950 dark:text-amber-200">
                        <span>🔔 دکمه تست دستی و ارسال هشدار:</span>
                        <span className="text-[10px] text-amber-800 dark:text-amber-300 font-normal">بررسی آنی و ارسال پیام‌های پیگیری پیش‌فاکتورهای بیش از ۷ روز</span>
                      </div>

                      <button
                        type="button"
                        onClick={handleCheckProformaReminders}
                        disabled={isCheckingProformaReminders || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured) || !formData.telegramChatId?.trim()}
                        className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-black text-xs flex items-center gap-1.5 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                        title="بررسی فوری و ارسال هشدارهای ۷ روزه به تلگرام"
                      >
                        {isCheckingProformaReminders ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>در حال بررسی و ارسال هشدار...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>بررسی فوری و ارسال هشدارهای ۷ روزه پیش‌فاکتور</span>
                          </>
                        )}
                      </button>
                    </div>

                    {proformaReminderCheckMsg && (
                      <div className={`text-xs font-bold p-2.5 rounded-xl ${proformaReminderCheckMsg.success ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700/80' : 'bg-rose-100 dark:bg-rose-950/70 text-rose-950 dark:text-rose-200 border border-rose-300 dark:border-rose-700/80'}`}>
                        {proformaReminderCheckMsg.text}
                      </div>
                    )}
                  </div>

                  {/* 3.2 Cheque 7-day Advance Reminder (Receivable & Payable) */}
                  <div className="p-4 rounded-2xl border-2 border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/45 shadow-xs space-y-3 sm:col-span-2">
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex items-start gap-2.5 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          name="telegramAutoSendChequeReminder"
                          checked={formData.telegramAutoSendChequeReminder !== false}
                          onChange={(e) => setFormData(prev => ({ ...prev, telegramAutoSendChequeReminder: e.target.checked }))}
                          className="w-4 h-4 mt-0.5 rounded text-indigo-600 dark:text-indigo-400 focus:ring-indigo-500 cursor-pointer shrink-0"
                        />
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-indigo-950 dark:text-indigo-200 text-xs sm:text-sm">
                              🧾 یادآوری خودکار سررسید چک‌ها (یک هفته قبل)
                            </span>
                            <span className="text-[10px] bg-indigo-200 dark:bg-indigo-950/70 text-indigo-900 dark:text-indigo-200 px-2 py-0.5 rounded-md font-black">
                              دریافتی و پرداختی
                            </span>
                          </div>
                          <span className="text-[11px] text-indigo-900/90 dark:text-indigo-200/90 leading-relaxed block mt-1">
                            یک هفته (۷ روز) پیش از سررسید تمام چک‌های دریافتی (فروش و واریز مشتریان) و چک‌های پرداختی (خرید و پرداخت به تامین‌کنندگان)، پیام یادآوری خودکار با جزئیات مبلغ، شماره چک و طرف‌حساب به تلگرام ارسال می‌شود.
                          </span>
                        </div>
                      </label>
                    </div>

                    <div className="pt-2.5 border-t border-indigo-200/80 dark:border-indigo-800/70 flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-950 dark:text-indigo-200">
                        <span>🔔 بررسی دستی سررسید چک‌ها:</span>
                        <span className="text-[10px] text-indigo-800 dark:text-indigo-300 font-normal">
                          بررسی چک‌های دریافتی و پرداختی در ۷ روز آینده
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={handleCheckChequeReminders}
                        disabled={isCheckingChequeReminders || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured) || !formData.telegramChatId?.trim()}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-black text-xs flex items-center gap-1.5 transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                        title="بررسی فوری سررسید چک‌های ۷ روز آینده و ارسال یادآوری به تلگرام"
                      >
                        {isCheckingChequeReminders ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>در حال بررسی چک‌ها...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>بررسی فوری و ارسال یادآوری چک‌ها</span>
                          </>
                        )}
                      </button>
                    </div>

                    {chequeReminderCheckMsg && (
                      <div
                        className={`text-xs font-bold p-2.5 rounded-xl ${
                          chequeReminderCheckMsg.success
                            ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700/80'
                            : 'bg-rose-100 dark:bg-rose-950/70 text-rose-950 dark:text-rose-200 border border-rose-300 dark:border-rose-700/80'
                        }`}
                      >
                        {chequeReminderCheckMsg.text}
                      </div>
                    )}
                  </div>

                  {/* 4. Purchase Invoice */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block text-emerald-950">
                        🛒 ارسال خودکار فاکتور خرید کالا
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض ثبت فاکتور خرید تامین‌کننده در سیستم
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendPurchaseInvoice"
                      checked={!!formData.telegramAutoSendPurchaseInvoice}
                      onChange={(e) => setFormData(prev => ({ ...prev, telegramAutoSendPurchaseInvoice: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 4.1 Auto-send Customer Payment */}
                  <label className="p-3.5 rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/30 hover:bg-emerald-50/80 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-emerald-950 dark:text-emerald-200 text-xs block">
                        💵 ارسال خودکار دریافت مبلغ از مشتری
                      </span>
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed block">
                        به محض ثبت واریزی، فیش، چک یا تسویه حساب خریدار
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendCustomerPayment"
                      checked={formData.telegramAutoSendCustomerPayment !== false}
                      onChange={(e) => setFormData(prev => ({ ...prev, telegramAutoSendCustomerPayment: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 4.2 Auto-send Supplier Payment */}
                  <label className="p-3.5 rounded-xl border border-blue-200/80 dark:border-blue-800/70 bg-blue-50/40 dark:bg-blue-950/30 hover:bg-blue-50/80 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-blue-950 dark:text-blue-200 text-xs block">
                        💳 ارسال خودکار پرداخت وجه به تامین‌کننده
                      </span>
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed block">
                        به محض پرداخت وجه، چک یا تسویه بدهی به فروشنده کالا
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendSupplierPayment"
                      checked={formData.telegramAutoSendSupplierPayment !== false}
                      onChange={(e) => setFormData(prev => ({ ...prev, telegramAutoSendSupplierPayment: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-blue-600 dark:text-blue-400 focus:ring-blue-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 5. Auto-send Inbound Receipt Issue */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        📥 ارسال خودکار صدور حواله ورود
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض ثبت فاکتور خرید یا صدور حواله ورود انبار
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendInboundReceiptIssue"
                      checked={formData.telegramAutoSendInboundReceiptIssue ?? !!formData.telegramAutoSendInboundReceipt}
                      onChange={(e) => setFormData(prev => {
                        const checked = e.target.checked;
                        const currentConfirm = prev.telegramAutoSendInboundReceiptConfirm ?? !!prev.telegramAutoSendInboundReceipt;
                        return {
                          ...prev,
                          telegramAutoSendInboundReceiptIssue: checked,
                          telegramAutoSendInboundReceipt: checked || currentConfirm,
                        };
                      })}
                      className="w-4 h-4 mt-0.5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 6. Auto-send Inbound Receipt Confirm after warehouse keeper verification */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        ✅ ارسال خودکار تایید حواله ورود
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض تایید ورود اقلام و کنترل فیزیکی کالاها توسط انباردار
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendInboundReceiptConfirm"
                      checked={formData.telegramAutoSendInboundReceiptConfirm ?? !!formData.telegramAutoSendInboundReceipt}
                      onChange={(e) => setFormData(prev => {
                        const checked = e.target.checked;
                        const currentIssue = prev.telegramAutoSendInboundReceiptIssue ?? !!prev.telegramAutoSendInboundReceipt;
                        return {
                          ...prev,
                          telegramAutoSendInboundReceiptConfirm: checked,
                          telegramAutoSendInboundReceipt: checked || currentIssue,
                        };
                      })}
                      className="w-4 h-4 mt-0.5 rounded text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 7. Auto-send Exit Slip Issue */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        📤 ارسال خودکار صدور حواله خروج
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        به محض ثبت فاکتور و صدور برگه حواله خروج کالا
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendExitSlipIssue"
                      checked={formData.telegramAutoSendExitSlipIssue ?? (!!formData.telegramAutoSendExitSlip && !formData.telegramAutoSendOnlyConfirmed)}
                      onChange={(e) => setFormData(prev => {
                        const checked = e.target.checked;
                        const currentConfirm = prev.telegramAutoSendExitSlipConfirm ?? !!prev.telegramAutoSendExitSlip;
                        return {
                          ...prev,
                          telegramAutoSendExitSlipIssue: checked,
                          telegramAutoSendExitSlip: checked || currentConfirm,
                        };
                      })}
                      className="w-4 h-4 mt-0.5 rounded text-amber-600 dark:text-amber-400 focus:ring-amber-500 border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 8. Auto-send Exit Slip after delivery confirmation */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        🚚 ارسال خودکار تایید تحویل حواله خروج
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        بلافاصله پس از تایید تحویل بار و ثبت مشخصات راننده
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendExitSlipConfirm"
                      checked={formData.telegramAutoSendExitSlipConfirm ?? !!formData.telegramAutoSendExitSlip}
                      onChange={(e) => setFormData(prev => {
                        const checked = e.target.checked;
                        const currentIssue = prev.telegramAutoSendExitSlipIssue ?? (!!prev.telegramAutoSendExitSlip && !prev.telegramAutoSendOnlyConfirmed);
                        return {
                          ...prev,
                          telegramAutoSendExitSlipConfirm: checked,
                          telegramAutoSendExitSlip: checked || currentIssue,
                        };
                      })}
                      className="w-4 h-4 mt-0.5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>

                  {/* 9. Prioritize Customer Direct Chat */}
                  <label className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/70 flex items-start justify-between gap-3 cursor-pointer transition-all shadow-xs sm:col-span-2">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-800 dark:text-slate-100 text-xs block">
                        📱 ارسال مستقیم به تلگرام اختصاصی مشتری
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed block">
                        در صورت ثبت Chat ID برای مشتری، فاکتور مستقیماً به تلگرام او فرستاده شود
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      name="telegramAutoSendCustomerDirect"
                      checked={formData.telegramAutoSendCustomerDirect !== false}
                      onChange={(e) => setFormData(prev => ({ ...prev, telegramAutoSendCustomerDirect: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-[#229ED9] focus:ring-[#229ED9] border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    />
                  </label>
                </div>

                {/* 4.1 Telegram PDF Paper Size & Orientation Controls */}
                <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/80 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h5 className="font-bold text-slate-800 dark:text-slate-100 text-xs flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span>تنظیمات سایز و حالت کاغذ (افقی / عمودی) برای ارسال خودکار به تلگرام</span>
                    </h5>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      انتخاب قطع کاغذ و جهت صفحه خروجی PDF ارسالی به ربات
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {/* Invoice Paper Config */}
                    <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                          <Receipt className="w-3.5 h-3.5 text-[#229ED9]" />
                          <span>فاکتور فروش ارسالی به تلگرام</span>
                        </span>
                        <span className="text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded">
                          {(formData.telegramInvoicePageSize || 'a4').toUpperCase()} - {formData.telegramInvoiceOrientation === 'landscape' ? 'افقی' : 'عمودی'} - {(formData.telegramInvoiceTemplate || 'standard') === 'simple' ? 'قالب ساده' : 'قالب استاندارد'}
                        </span>
                      </div>

                      {/* Size Selector */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block">
                          قطع و سایز کاغذ:
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramInvoicePageSize: 'a4' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              (formData.telegramInvoicePageSize || 'a4') === 'a4'
                                ? 'border-[#229ED9] bg-[#229ED9]/10 text-[#006699] ring-1 ring-[#229ED9]/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>A4 (قطع استاندارد)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramInvoicePageSize: 'a5' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              formData.telegramInvoicePageSize === 'a5'
                                ? 'border-[#229ED9] bg-[#229ED9]/10 text-[#006699] ring-1 ring-[#229ED9]/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>A5 (قطع نیم‌برگ)</span>
                          </button>
                        </div>
                      </div>

                      {/* Orientation Selector */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block">
                          جهت قرارگیری صفحه (عمودی / افقی):
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramInvoiceOrientation: 'portrait' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              (formData.telegramInvoiceOrientation || 'portrait') === 'portrait'
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="w-2.5 h-3.5 border-2 border-current rounded-2xs shrink-0" />
                            <span>عمودی (Portrait)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramInvoiceOrientation: 'landscape' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              formData.telegramInvoiceOrientation === 'landscape'
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="w-3.5 h-2.5 border-2 border-current rounded-2xs shrink-0" />
                            <span>افقی (Landscape)</span>
                          </button>
                        </div>
                      </div>

                      {/* Theme / Style Selector (ساده یا استاندارد) */}
                      <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center justify-between">
                          <span>تم و استایل قالب فاکتور:</span>
                          <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">
                            {(formData.telegramInvoiceTemplate || 'standard') === 'simple' ? 'استایل ساده و مینیمال' : 'استایل رسمی و استاندارد'}
                          </span>
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramInvoiceTemplate: 'standard' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                              (formData.telegramInvoiceTemplate || 'standard') === 'standard'
                                ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/45 text-indigo-900 dark:text-indigo-200 ring-1 ring-indigo-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                              <span>استایل استاندارد</span>
                            </div>
                            <span className="text-[9.5px] font-normal text-slate-500 dark:text-slate-400 text-center">
                              سربرگ کادربندی رسمی، اطلاعات کامل
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramInvoiceTemplate: 'simple' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                              formData.telegramInvoiceTemplate === 'simple'
                                ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/45 text-indigo-900 dark:text-indigo-200 ring-1 ring-indigo-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                              <span>استایل ساده</span>
                            </div>
                            <span className="text-[9.5px] font-normal text-slate-500 dark:text-slate-400 text-center">
                              جدول فلت مقادیر، تمیز و خوانا
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Exit Slip Paper Config */}
                    <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                          <Warehouse className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>حواله خروج انبار در تلگرام</span>
                        </span>
                        <span className="text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded">
                          {(formData.telegramExitSlipPageSize || 'a4').toUpperCase()} - {formData.telegramExitSlipOrientation === 'landscape' ? 'افقی' : 'عمودی'} - {(formData.telegramExitSlipTemplate || 'standard') === 'simple' ? 'قالب ساده' : 'قالب استاندارد'}
                        </span>
                      </div>

                      {/* Size Selector */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block">
                          قطع و سایز کاغذ:
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramExitSlipPageSize: 'a4' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              (formData.telegramExitSlipPageSize || 'a4') === 'a4'
                                ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>A4 (قطع استاندارد)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramExitSlipPageSize: 'a5' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              formData.telegramExitSlipPageSize === 'a5'
                                ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>A5 (قطع نیم‌برگ)</span>
                          </button>
                        </div>
                      </div>

                      {/* Orientation Selector */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block">
                          جهت قرارگیری صفحه (عمودی / افقی):
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramExitSlipOrientation: 'portrait' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              (formData.telegramExitSlipOrientation || 'portrait') === 'portrait'
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="w-2.5 h-3.5 border-2 border-current rounded-2xs shrink-0" />
                            <span>عمودی (Portrait)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramExitSlipOrientation: 'landscape' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              formData.telegramExitSlipOrientation === 'landscape'
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="w-3.5 h-2.5 border-2 border-current rounded-2xs shrink-0" />
                            <span>افقی (Landscape)</span>
                          </button>
                        </div>
                      </div>

                      {/* Theme / Style Selector (ساده یا استاندارد) */}
                      <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center justify-between">
                          <span>تم و استایل حواله خروج:</span>
                          <span className="text-[10px] text-amber-700 dark:text-amber-300 font-bold">
                            {(formData.telegramExitSlipTemplate || 'standard') === 'simple' ? 'استایل ساده و بهینه' : 'استایل رسمی و استاندارد'}
                          </span>
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramExitSlipTemplate: 'standard' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                              (formData.telegramExitSlipTemplate || 'standard') === 'standard'
                                ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/45 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                              <span>استایل استاندارد</span>
                            </div>
                            <span className="text-[9.5px] font-normal text-slate-500 dark:text-slate-400 text-center">
                              کادربندی بارگیری، پلاک و امضا
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, telegramExitSlipTemplate: 'simple' }))}
                            className={`p-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                              formData.telegramExitSlipTemplate === 'simple'
                                ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/45 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/30'
                                : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                              <span>استایل ساده</span>
                            </div>
                            <span className="text-[9.5px] font-normal text-slate-500 dark:text-slate-400 text-center">
                              اقلام و مقادیر متمرکز، خوانا و سریع
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Helpful Note */}
                <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 text-[11px] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    <strong>سیستم هوشمند اتوماسیون:</strong> اسناد بلافاصله پس از تایید رسمی کارشناس یا انباردار تولید شده و به همراه کپشن اطلاعات مالی و مشخصات سند به ربات تلگرام تحویل داده می‌شوند.
                  </span>
                </div>
              </div>

              {/* Bottom Action Footer */}
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  برای اعمال و فعال‌شدن تغییرات در تمامی بخش‌ها، کلید ذخیره را بفشارید.
                </span>
                <button
                  type="button"
                  onClick={() => handleSave()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-600/20 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>ذخیره نهایی تنظیمات ربات تلگرام</span>
                </button>
              </div>
            </div>
          )}

          {/* 5.1 AI & TELEGRAM VOICE INBOUND ASSISTANT (هوش مصنوعی و ویس تلگرام) */}
          {canAccessFullAdmin && activeSection === 'ai-voice' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-5">
              {/* Header */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 flex-wrap gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0">
                    <Mic className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                      هوش مصنوعی و دستیار صوتی ورود کالا از تلگرام
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      رونویسی دو‌مرحله‌ای فارسی، تطبیق هوشمند با کل کاتالوگ انبار و ثبت امن حواله ورود
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={fetchAiStatus}
                    disabled={isLoadingAiStatus}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium cursor-pointer"
                    title="بروزرسانی وضعیت موتور هوش مصنوعی"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAiStatus ? 'animate-spin' : ''}`} />
                    <span>بروزرسانی</span>
                  </button>
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 cursor-pointer">
                    <input
                      type="checkbox"
                      name="aiVoiceInboundEnabled"
                      checked={formData.aiVoiceInboundEnabled !== false}
                      onChange={(e) => setFormData(prev => ({ ...prev, aiVoiceInboundEnabled: e.target.checked }))}
                      className="w-4 h-4 rounded text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      {formData.aiVoiceInboundEnabled !== false ? 'دستیار فعال' : 'غیرفعال'}
                    </span>
                  </label>
                </div>
              </div>

              {/* Compact Live Readiness Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">وضعیت اتصال موتور</div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <span className={`w-2 h-2 rounded-full ${aiSystemStatus?.isAiReady ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                    <span>
                      {aiSystemStatus?.hasServerGeminiKey && (formData.aiProvider || 'gemini') === 'gemini'
                        ? 'کلید سرور آماده'
                        : aiSystemStatus?.isAiReady
                        ? 'آماده به کار'
                        : 'نیاز به تنظیم کلید'}
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">موتور رونویسی + استخراج</div>
                  <div className="mt-1 text-xs font-mono font-bold text-slate-900 dark:text-slate-100 truncate" dir="ltr">
                    {(formData.aiProvider || 'gemini') === 'gemini'
                      ? `${aiSystemStatus?.effectiveModel || formData.aiModel || 'gemini-4-hydrogen'}`
                      : (formData.aiModel || 'gpt-4o-mini')}
                  </div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">کاتالوگ قابل تطبیق</div>
                  <div className="mt-1 text-xs font-bold text-slate-900 dark:text-slate-100">
                    {toPersianDigits(products.length)} کالای فعال (رتبه‌بندی هوشمند)
                  </div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">امنیت وبهوک تلگرام</div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <ShieldCheck className={`w-3.5 h-3.5 ${aiSystemStatus?.webhookSecretActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
                    <span>{aiSystemStatus?.webhookSecretActive ? 'محافظت Secret Token' : 'ثبت نشده'}</span>
                  </div>
                </div>
              </div>

              {/* Section 1: Saved AI Profiles + Engine Configuration */}
              <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-slate-700 dark:text-slate-200" />
                    <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                      پیکربندی موتور هوش مصنوعی و واژگان کارگاه
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    در Gemini به‌صورت خودکار از <code className="font-mono text-slate-700 dark:text-slate-200">gemini-3.5-transcribe</code> برای صوت استفاده می‌شود
                  </span>
                </div>

                {/* Saved AI Profiles Quick Switcher */}
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                        پروفایل‌های ذخیره‌شده هوش مصنوعی (کلید + آدرس سرور + مدل)
                      </span>
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        ({toPersianDigits((formData.aiProfiles || []).length)} مورد)
                      </span>
                    </div>
                  </div>

                  {/* Save Current Credentials Bar */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={newAiProfileLabel}
                      onChange={(e) => setNewAiProfileLabel(e.target.value)}
                      placeholder={`عنوان دلخواه برای ترکیب فعلی (پیش‌فرض: ${buildAiProfileDefaultLabel((formData.aiProvider || 'gemini') as any, formData.aiModel || '', formData.aiBaseUrl)})`}
                      className="flex-1 bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleSaveCurrentAiProfile}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>ذخیره در لیست انتخاب سریع</span>
                    </button>
                  </div>

                  {aiProfileNotice && (
                    <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{aiProfileNotice}</span>
                    </div>
                  )}

                  {Array.isArray(formData.aiProfiles) && formData.aiProfiles.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {formData.aiProfiles.map((prof) => {
                        const isActiveProfile =
                          (formData.aiProvider || 'gemini') === prof.provider &&
                          String(formData.aiModel || '').trim() === String(prof.model || '').trim() &&
                          String(formData.aiBaseUrl || '').trim().replace(/\/+$/, '') === String(prof.baseUrl || '').trim().replace(/\/+$/, '') &&
                          String(formData.aiApiKey || '').trim() === String(prof.apiKey || '').trim();

                        return (
                          <div
                            key={prof.id}
                            onClick={() => handleSelectAiProfile(prof)}
                            className={`p-3 rounded-xl border transition-all cursor-pointer flex items-start justify-between gap-2 ${
                              isActiveProfile
                                ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-500'
                                : 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600'
                            }`}
                          >
                            <div className="min-w-0 space-y-1 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">
                                  {prof.label}
                                </span>
                                {isActiveProfile && (
                                  <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/60 px-1.5 py-0.5 rounded">
                                    فعال
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate" dir="ltr">
                                {prof.provider} • {prof.model || '-'}
                              </div>
                              {prof.baseUrl && (
                                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                                  {prof.baseUrl}
                                </div>
                              )}
                              <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500" dir="ltr">
                                Key: {maskAiApiKeyPreview(prof.apiKey)}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {!isActiveProfile && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSelectAiProfile(prof);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-[11px] font-bold transition-colors cursor-pointer"
                                >
                                  انتخاب
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteAiProfile(prof.id);
                                }}
                                title="حذف پروفایل"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      هنوز پروفایلی ذخیره نشده است. کلید، مدل و آدرس سرور دلخواه را وارد کرده و روی «ذخیره در لیست انتخاب سریع» کلیک کنید تا در دفعات بعد با یک کلیک بین آن‌ها جابه‌جا شوید.
                    </div>
                  )}
                </div>

                {/* Provider Selection Tabs */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, aiProvider: 'gemini', aiModel: 'gemini-4-hydrogen' }))}
                    className={`p-3 rounded-xl border text-right transition-all cursor-pointer flex flex-col gap-1 ${
                      (formData.aiProvider || 'gemini') === 'gemini'
                        ? 'bg-emerald-50/80 dark:bg-emerald-950/50 border-emerald-500 text-emerald-950 dark:text-emerald-200'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs">گوگل جمینای (Gemini)</span>
                      <span className="text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 px-1.5 py-0.5 rounded">پیشنهادی</span>
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      رونویسی دقیق فارسی با Transcribe 3.5 + استخراج ساختاریافته با Gemini 4 Hydrogen
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, aiProvider: 'openai', aiModel: 'gpt-4o-mini' }))}
                    className={`p-3 rounded-xl border text-right transition-all cursor-pointer flex flex-col gap-1 ${
                      formData.aiProvider === 'openai'
                        ? 'bg-emerald-50/80 dark:bg-emerald-950/50 border-emerald-500 text-emerald-950 dark:text-emerald-200'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs">اوپن‌ای‌آی (Whisper + GPT)</span>
                      <span className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded">OpenAI</span>
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      رونویسی با Whisper-1 همراه با استخراج JSON توسط gpt-4o-mini
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, aiProvider: 'custom', aiModel: 'custom-model' }))}
                    className={`p-3 rounded-xl border text-right transition-all cursor-pointer flex flex-col gap-1 ${
                      formData.aiProvider === 'custom'
                        ? 'bg-emerald-50/80 dark:bg-emerald-950/50 border-emerald-500 text-emerald-950 dark:text-emerald-200'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs">سرور اختصاصی / داکر</span>
                      <span className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded">VPS</span>
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      سازگار با سرورهای محلی Ollama / vLLM یا ارائه‌دهنده‌های OpenAI-Compatible
                    </span>
                  </button>
                </div>

                {/* API Key & Test Connection */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      کلید API هوش مصنوعی
                      {(formData.aiProvider || 'gemini') === 'gemini' && aiSystemStatus?.hasServerGeminiKey && (
                        <span className="mr-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          (کلید سرور GEMINI_API_KEY فعال است؛ این کادر اختیاری است)
                        </span>
                      )}
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showAiApiKey ? 'text' : 'password'}
                        name="aiApiKey"
                        dir="ltr"
                        placeholder={
                          (formData.aiProvider || 'gemini') === 'gemini'
                            ? aiSystemStatus?.hasServerGeminiKey
                              ? 'خالی بگذارید تا از کلید امن سرور استفاده شود'
                              : 'AIzaSy...'
                            : 'sk-proj-...'
                        }
                        value={formData.aiApiKey || ''}
                        onChange={(e) => {
                          setFormData(prev => ({ ...prev, aiApiKey: e.target.value }));
                          if (aiTestResult) setAiTestResult(null);
                        }}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500 pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAiApiKey(!showAiApiKey)}
                        className="absolute right-3 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        title={showAiApiKey ? 'مخفی کردن کلید' : 'نمایش کلید'}
                      >
                        {showAiApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleTestAiConnection}
                      disabled={isTestingAi}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs transition-colors cursor-pointer shrink-0"
                    >
                      {isTestingAi ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>در حال تست...</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-3.5 h-3.5 text-amber-400" />
                          <span>تست سلامت API</span>
                        </>
                      )}
                    </button>
                  </div>

                  {aiTestResult && (
                    <div className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                      aiTestResult.success
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                    }`}>
                      {aiTestResult.success ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <span>{aiTestResult.message}</span>
                    </div>
                  )}
                </div>

                {/* Model & Base URL */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-100 mb-1">
                      مدل استخراج اقلام (AI Model)
                    </label>
                    <input
                      type="text"
                      name="aiModel"
                      dir="ltr"
                      placeholder={(formData.aiProvider || 'gemini') === 'gemini' ? 'gemini-4-hydrogen' : 'gpt-4o-mini'}
                      value={formData.aiModel || ''}
                      onChange={(e) => setFormData(prev => ({ ...prev, aiModel: e.target.value }))}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                    />
                    {(formData.aiProvider || 'gemini') === 'gemini' && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview'].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, aiModel: preset }))}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors ${
                              (formData.aiModel || 'gemini-4-hydrogen') === preset
                                ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-100 mb-1">
                      آدرس سرور سفارشی / Base URL (ویژه سرور شخصی)
                    </label>
                    <input
                      type="text"
                      name="aiBaseUrl"
                      dir="ltr"
                      placeholder="https://openrouter.ai/api/v1 یا http://127.0.0.1:11434/v1"
                      value={formData.aiBaseUrl || ''}
                      onChange={(e) => setFormData(prev => ({ ...prev, aiBaseUrl: e.target.value }))}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                    />
                    <span className="text-[10px] text-slate-400 mt-1 block">
                      برای Gemini خالی بگذارید. ویژه OpenAI پروکسی یا سرور محلی.
                    </span>
                  </div>
                </div>

                {/* Workshop Vocabulary / Custom Prompt */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-100 mb-1">
                    واژگان و اصطلاحات اختصاصی کارگاه / انبار (Custom Prompt Hints)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="مثال: منظور از «پاکت» کیسه ۵۰ کیلویی است. «میلگرد ذوب» یعنی میلگرد آجدار ذوب‌آهن اصفهان. نام راننده‌ها را به عنوان تامین‌کننده ثبت نکن."
                    value={formData.aiCustomPrompt || ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, aiCustomPrompt: e.target.value }))}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500 resize-y"
                  />
                </div>

                {/* Behavior Toggles */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 cursor-pointer text-xs text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={formData.aiVoiceAutoMatchProducts !== false}
                      onChange={(e) => setFormData(prev => ({ ...prev, aiVoiceAutoMatchProducts: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 border-slate-300 dark:border-slate-600"
                    />
                    <div>
                      <span className="font-bold text-slate-900 dark:text-slate-100 block">تطبیق هوشمند با کالاهای انبار</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">جستجوی فازی فارسی در تمام کالاها و اتصال خودکار به کد کالا</span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 cursor-pointer text-xs text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={formData.aiVoiceRequireAdminApproval !== false}
                      onChange={(e) => setFormData(prev => ({ ...prev, aiVoiceRequireAdminApproval: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 border-slate-300 dark:border-slate-600"
                    />
                    <div>
                      <span className="font-bold text-slate-900 dark:text-slate-100 block">الزام تایید مدیر قبل از افزایش موجودی</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">در صورت غیرفعال کردن، اقلام تطبیق‌یافته بلافاصله موجودی را افزایش می‌دهند</span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 cursor-pointer text-xs text-slate-700 dark:text-slate-200 md:col-span-2">
                    <input
                      type="checkbox"
                      id="ai-plate-ocr-enabled-checkbox"
                      checked={formData.aiPlateOcrEnabled !== false}
                      onChange={(e) => setFormData(prev => ({ ...prev, aiPlateOcrEnabled: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 border-slate-300 dark:border-slate-600"
                    />
                    <div>
                      <span className="font-bold text-slate-900 dark:text-slate-100 block">خواندن خودکار پلاک با عکس در پنجره تحویل بار</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">از همین تنظیمات هوش مصنوعی برای تشخیص شماره پلاک، نوع و رنگ خودرو استفاده می‌شود (تصویر پلاک در حواله ذخیره نمی‌شود)</span>
                    </div>
                  </label>
                </div>
              </div>

              {/* Section 2: Telegram Webhook & Access Control */}
              <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Radio className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                      وبهوک تلگرام و کنترل دسترسی فرستندگان
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCheckWebhookInfo}
                      disabled={isSettingWebhook || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured)}
                      className="text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      استعلام وضعیت
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteTelegramWebhook}
                      disabled={isSettingWebhook || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-300 hover:text-rose-900 dark:hover:text-rose-200 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 hover:bg-rose-100 dark:hover:bg-rose-900/60 px-3 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف وبهوک</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    placeholder={`${window.location.origin}/api/telegram/webhook`}
                    value={webhookUrlInput || `${window.location.origin}/api/telegram/webhook`}
                    onChange={(e) => setWebhookUrlInput(e.target.value)}
                    className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    onClick={handleRegisterTelegramWebhook}
                    disabled={isSettingWebhook || (!formData.telegramBotToken?.trim() && !formData.telegramBotTokenConfigured)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-bold text-xs transition-colors cursor-pointer shrink-0"
                  >
                    {isSettingWebhook ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>در حال ثبت...</span>
                      </>
                    ) : (
                      <>
                        <Radio className="w-3.5 h-3.5" />
                        <span>ثبت امن Webhook</span>
                      </>
                    )}
                  </button>
                </div>

                {webhookStatus && (
                  <div className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    webhookStatus.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                  }`}>
                    {webhookStatus.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <span className="whitespace-pre-line">{webhookStatus.message}</span>
                  </div>
                )}

                {/* Allowed Chat IDs */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-100">
                      محدودسازی چت‌های مجاز برای ارسال ویس / پیام ورود (Chat ID Allowlist)
                    </label>
                    <span className={`text-[11px] font-bold ${
                      !(formData.aiVoiceAllowedChatIds || '').trim()
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}>
                      {!(formData.aiVoiceAllowedChatIds || '').trim()
                        ? 'وضعیت: آزاد برای همه چت‌ها و کاربران'
                        : 'وضعیت: محدود به شناسه‌های ثبت‌شده'}
                    </span>
                  </div>
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="خالی = همه چت‌ها و کاربران مجاز هستند | مثال: 123456789, -100192837465"
                    value={formData.aiVoiceAllowedChatIds || ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, aiVoiceAllowedChatIds: e.target.value }))}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-sky-500"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    اگر این کادر را <strong>خالی</strong> بگذارید، همه کاربران ربات می‌توانند ویس، عکس فاکتور یا پیام متنی با کلمه <code className="font-mono bg-slate-200/70 dark:bg-slate-700/70 px-1 rounded">ورود</code> (یا <code className="font-mono bg-slate-200/70 dark:bg-slate-700/70 px-1 rounded">/in ...</code>) را ارسال کنند. در صورت وارد کردن شناسه چت (از دستور <code className="font-mono bg-slate-200/70 dark:bg-slate-700/70 px-1 rounded">/myid</code>)، دسترسی فقط به همان چت‌ها محدود می‌شود.
                  </p>
                </div>
              </div>

              {/* Section 3: Live Voice & Text Test Studio */}
              <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                      آزمایشگاه زنده تست ویس و استخراج اقلام
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      ref={audioFileInputRef}
                      type="file"
                      accept="audio/*,.ogg,.mp3,.wav,.m4a,.webm"
                      onChange={handleUploadTestAudio}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={handleToggleMicRecording}
                      disabled={isAnalyzingVoice}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                        isRecordingVoice
                          ? 'bg-rose-600 hover:bg-rose-700 text-white'
                          : 'bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white'
                      }`}
                    >
                      {isRecordingVoice ? (
                        <>
                          <Square className="w-3.5 h-3.5 fill-current" />
                          <span>توقف ضبط ({toPersianDigits(recordingSeconds)} ثانیه)</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5" />
                          <span>ضبط ویس تست</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => audioFileInputRef.current?.click()}
                      disabled={isAnalyzingVoice || isRecordingVoice}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <FileAudio className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      <span>آپلود فایل صوتی</span>
                    </button>
                  </div>
                </div>

                {/* Quick Text Simulation */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={testVoiceText}
                    onChange={(e) => setTestVoiceText(e.target.value)}
                    placeholder="متن نمونه ویس انباردار را برای تست استخراج و تطبیق با انبار بنویسید..."
                    className="flex-1 bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2 text-xs text-slate-800 dark:text-slate-100 outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleAnalyzeSampleText}
                    disabled={isAnalyzingVoice || isRecordingVoice || !testVoiceText.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
                  >
                    {isAnalyzingVoice ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>در حال تحلیل...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>تست استخراج متن</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Test Analysis Result */}
                {voiceAnalysisResult && (
                  <div className={`rounded-xl border p-3.5 space-y-3 text-xs ${
                    voiceAnalysisResult.success
                      ? 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80'
                      : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                  }`}>
                    {!voiceAnalysisResult.success ? (
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span>{voiceAnalysisResult.error || 'خطا در تحلیل هوش مصنوعی'}</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700/80">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span className="font-bold text-slate-900 dark:text-slate-100">نتیجه تحلیل هوش مصنوعی</span>
                            {voiceAnalysisResult.supplierName && (
                              <span className="text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 px-2 py-0.5 rounded text-slate-700 dark:text-slate-200">
                                تامین‌کننده: <strong>{voiceAnalysisResult.supplierName}</strong>
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {voiceAnalysisResult.engineUsed && <span>{voiceAnalysisResult.engineUsed}</span>}
                            {voiceAnalysisResult.durationMs && (
                              <span>• {toPersianDigits((voiceAnalysisResult.durationMs / 1000).toFixed(1))}s</span>
                            )}
                          </div>
                        </div>

                        <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 leading-relaxed">
                          <span className="font-bold text-slate-900 dark:text-slate-100 ml-1">متن پیاده‌سازی‌شده:</span>
                          «{voiceAnalysisResult.transcript}»
                        </div>

                        {voiceAnalysisResult.items && voiceAnalysisResult.items.length > 0 ? (
                          <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-900">
                            <table className="w-full text-right text-xs">
                              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                <tr>
                                  <th className="py-2 px-3 font-bold">نام کالا</th>
                                  <th className="py-2 px-3 font-bold text-center">مقدار</th>
                                  <th className="py-2 px-3 font-bold text-center">وضعیت تطبیق با انبار</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {voiceAnalysisResult.items.map((item, idx) => (
                                  <tr key={idx}>
                                    <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100">
                                      {item.productName}
                                      {item.matchedProductCode && (
                                        <span className="mr-1.5 text-[10px] font-mono font-normal text-slate-400">
                                          ({item.matchedProductCode})
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 text-center font-mono font-bold text-slate-800 dark:text-slate-100">
                                      {toPersianDigits(item.quantity)} {item.unit || 'عدد'}
                                    </td>
                                    <td className="py-2 px-3 text-center">
                                      {item.matchConfidence === 'exact' ? (
                                        <span className="inline-block px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 text-[11px] font-bold">
                                          تطبیق دقیق
                                        </span>
                                      ) : item.matchConfidence === 'fuzzy' ? (
                                        <span className="inline-block px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70 text-[11px] font-bold">
                                          تطبیق مشابه
                                        </span>
                                      ) : (
                                        <span className="inline-block px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 text-[11px] font-bold">
                                          کالای جدید (تطبیق‌نیافته)
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className="text-amber-700 dark:text-amber-300 text-xs">هیچ قلم کالایی استخراج نشد.</div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Section 4: Recent AI Voice Processing Logs */}
              {aiSystemStatus?.recentLogs && aiSystemStatus.recentLogs.length > 0 && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    <span>آخرین پردازش‌های هوش مصنوعی و ویس تلگرام</span>
                  </div>
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-700/70 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
                    {aiSystemStatus.recentLogs.slice(0, 6).map((log) => (
                      <div key={log.id} className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                        <div className="min-w-0 flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${log.status === 'success' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                          <span className="font-bold text-slate-800 dark:text-slate-100 shrink-0">{log.sender || 'سیستم'}</span>
                          <span className="text-slate-500 dark:text-slate-400 truncate">
                            {log.status === 'success'
                              ? `«${log.transcriptPreview || '-'}» (${toPersianDigits(log.itemCount)} قلم، ${toPersianDigits(log.matchedCount)} تطبیق)`
                              : log.error}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          {toPersianDigits((log.durationMs / 1000).toFixed(1))}s
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Bottom Action Footer */}
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  تنظیمات هوش مصنوعی و محدودیت‌های دسترسی بلافاصله پس از ذخیره اعمال می‌شوند.
                </span>
                <button
                  type="button"
                  onClick={() => handleSave()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>ذخیره تنظیمات هوش مصنوعی و ویس</span>
                </button>
              </div>
            </div>
          )}

          {/* 5.1. PUBLIC WEB INVOICE (نسخه تحت وب فاکتور برای مشتری) */}
          {canAccessFullAdmin && activeSection === 'weblink' && (
            <div className="space-y-5">
              {/* Settings Card */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 flex-wrap gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                      <Globe className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100">
                        تنظیمات نسخه آنلاین و پیوند تحت وب مشتریان
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        کنترل دسترسی سراسری، تنظیمات پیش‌فرض لینک‌های جدید و مدیریت متمرکز تمام لینک‌های صادرشده
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">فعال بودن سیستم نسخه آنلاین</span>
                    <input
                      type="checkbox"
                      name="webInvoiceEnabled"
                      checked={formData.webInvoiceEnabled !== false}
                      onChange={(e) => setFormData(prev => ({ ...prev, webInvoiceEnabled: e.target.checked }))}
                      className="w-4 h-4 rounded text-sky-600 dark:text-sky-400 focus:ring-sky-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                    />
                  </label>
                </div>

                {formData.webInvoiceEnabled !== false ? (
                  <div className="space-y-5">
                    {/* Config Form Fields */}
                    <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-4">
                      <h4 className="font-bold text-slate-800 dark:text-slate-100 text-xs">
                        تنظیمات پیش‌فرض هنگام صدور لینک‌های جدید:
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* Default Expiry */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                            مدت زمان پیش‌فرض اعتبار پیوندها:
                          </label>
                          <select
                            value={formData.webInvoiceDefaultExpiryHours ?? 0}
                            onChange={(e) => setFormData(prev => ({ ...prev, webInvoiceDefaultExpiryHours: Number(e.target.value) }))}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500/20 cursor-pointer"
                          >
                            <option value={0}>همیشه معتبر (بدون انقضای خودکار)</option>
                            <option value={24}>۲۴ ساعت (۱ روز)</option>
                            <option value={72}>۳ روز (۷۲ ساعت)</option>
                            <option value={168}>۷ روز (۱ هفته)</option>
                            <option value={720}>۳۰ روز (۱ ماه)</option>
                          </select>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                            پس از اتمام این زمان، لینک منقضی شده و دسترسی مشتری به صورت خودکار بسته می‌شود.
                          </span>
                        </div>

                        {/* Custom Domain with Live Preview */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                            دامنه یا آدرس اینترنتی سفارشی (اختیاری):
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            placeholder="https://factor.mycompany.ir"
                            value={formData.webInvoiceCustomDomain || ''}
                            onChange={(e) => setFormData(prev => ({ ...prev, webInvoiceCustomDomain: e.target.value }))}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500/20"
                          />
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                            <span>پیش‌نمایش لینک خروجی:</span>
                            <code dir="ltr" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 px-1.5 py-0.5 rounded font-mono text-slate-700 dark:text-slate-200 truncate max-w-full">
                              {StorageService.buildInvoicePublicUrl('inv_sample', formData.webInvoiceCustomDomain)}
                            </code>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                        <label className="flex items-center justify-between p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                          <div>
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">مجاز بودن دانلود PDF و چاپ توسط مشتری</span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">نمایش دکمه‌های دانلود PDF و چاپ در صفحه آنلاین مشتری</span>
                          </div>
                          <input
                            type="checkbox"
                            checked={formData.webInvoiceAllowPdfDownload !== false}
                            onChange={(e) => setFormData(prev => ({ ...prev, webInvoiceAllowPdfDownload: e.target.checked }))}
                            className="w-4 h-4 text-sky-600 dark:text-sky-400 rounded cursor-pointer shrink-0 mr-2"
                          />
                        </label>

                        <label className="flex items-center justify-between p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                          <div>
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">الزام پیش‌فرض رمز عبور (پین‌کد)</span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">تنظیم خودکار ۴ رقم آخر شماره موبایل مشتری روی لینک‌های جدید</span>
                          </div>
                          <input
                            type="checkbox"
                            checked={!!formData.webInvoiceRequirePinDefault}
                            onChange={(e) => setFormData(prev => ({ ...prev, webInvoiceRequirePinDefault: e.target.checked }))}
                            className="w-4 h-4 text-indigo-600 dark:text-indigo-400 rounded cursor-pointer shrink-0 mr-2"
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-center bg-rose-50/70 dark:bg-rose-950/45 rounded-2xl border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300 text-xs space-y-1">
                    <p className="font-bold">دسترسی سراسری به تمام لینک‌های آنلاین مشتریان متوقف شده است</p>
                    <p className="text-rose-700 dark:text-rose-300">با ذخیره این وضعیت، هیچ مشتری نمی‌تواند لینک‌های فاکتور یا پورتال آنلاین خود را باز کند.</p>
                  </div>
                )}

                {/* Bottom Save Footer */}
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    پس از تغییر تنظیمات سراسری یا دامنه سفارشی، دکمه ذخیره را بزنید.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSave()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>ذخیره تنظیمات نسخه آنلاین</span>
                  </button>
                </div>
              </div>

              {/* Centralized Active Share Links Manager */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <span>مدیریت متمرکز لینک‌های صادر شده ({toPersianDigits(weblinkStats.total)})</span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      مشاهده آمار بازدید، کپی سریع، مسدودسازی آنی و تنظیم QR یا رمز عبور برای تمامی لینک‌های فاکتور و پورتال مشتری
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onNavigateToTab('invoices')}
                      className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      لیست فاکتورها
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateToTab('customers')}
                      className="px-3.5 py-2 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      لیست مشتریان
                    </button>
                  </div>
                </div>

                {/* 4-Metric KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
                  <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70">
                    <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 block">لینک‌های فعال</span>
                    <span className="text-xl font-black font-mono text-emerald-900 dark:text-emerald-200 mt-1 block">
                      {toPersianDigits(weblinkStats.active)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-sky-50/60 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70">
                    <span className="text-[11px] font-bold text-sky-800 dark:text-sky-300 block">مجموع بازدید مشتریان</span>
                    <span className="text-xl font-black font-mono text-sky-900 dark:text-sky-200 mt-1 block">
                      {toPersianDigits(weblinkStats.totalViews)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70">
                    <span className="text-[11px] font-bold text-indigo-800 dark:text-indigo-300 block">محافظت‌شده با رمز</span>
                    <span className="text-xl font-black font-mono text-indigo-900 dark:text-indigo-200 mt-1 block">
                      {toPersianDigits(weblinkStats.pinProtected)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70">
                    <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 block">مسدود یا منقضی</span>
                    <span className="text-xl font-black font-mono text-amber-900 dark:text-amber-200 mt-1 block">
                      {toPersianDigits(weblinkStats.blockedOrExpired)}
                    </span>
                  </div>
                </div>

                {/* Search & Filter Toolbar */}
                <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={weblinkSearch}
                      onChange={(e) => setWeblinkSearch(e.target.value)}
                      placeholder="جستجو بر اساس نام مشتری، شماره فاکتور یا شماره تماس..."
                      className="w-full pr-9 pl-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs outline-none focus:border-sky-500 focus:bg-white dark:focus:bg-slate-900 transition-colors"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {([
                      { id: 'all', label: 'همه' },
                      { id: 'active', label: 'فعال' },
                      { id: 'pin', label: 'رمزدار' },
                      { id: 'disabled', label: 'مسدود' },
                      { id: 'expired', label: 'منقضی / تکمیل' },
                    ] as const).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setWeblinkFilter(tab.id)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer border ${
                          weblinkFilter === tab.id
                            ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900'
                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Links Table */}
                {allShareLinks.length === 0 ? (
                  <div className="p-10 text-center bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-2">
                    <Globe className="w-10 h-10 text-slate-300 mx-auto" />
                    <h4 className="text-sm font-bold text-slate-700 dark:text-slate-200">هنوز هیچ لینک آنلاینی صادر نشده است</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                      از بخش «لیست فاکتورها» یا «مشتریان» روی دکمه پیوند آنلاین کلیک کنید تا لینک اختصاصی، QR کد و رمز عبور ایجاد شود.
                    </p>
                  </div>
                ) : filteredShareLinks.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-2">
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300">هیچ لینکی مطابق با فیلتر یا جستجوی فعلی یافت نشد.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setWeblinkSearch('');
                        setWeblinkFilter('all');
                      }}
                      className="px-3 py-1.5 bg-slate-900 dark:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer"
                    >
                      نمایش همه لینک‌ها
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-2xl">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80">
                        <tr>
                          <th className="py-2.5 px-3 font-bold">مشتری / سند</th>
                          <th className="py-2.5 px-3 font-bold">وضعیت و امنیت</th>
                          <th className="py-2.5 px-3 font-bold text-center">بازدید</th>
                          <th className="py-2.5 px-3 font-bold">آخرین فعالیت / انقضا</th>
                          <th className="py-2.5 px-3 font-bold text-left">عملیات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredShareLinks.map((item) => {
                          const publicUrl = StorageService.buildInvoicePublicUrl(item.token, formData.webInvoiceCustomDomain);
                          const statusBadge = !item.enabled
                            ? { text: 'مسدود', cls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70' }
                            : item.isExpired
                            ? { text: 'منقضی', cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70' }
                            : item.isLimitReached
                            ? { text: 'تکمیل سقف', cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70' }
                            : { text: 'فعال', cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70' };

                          return (
                            <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/60 transition-colors">
                              <td className="py-3 px-3">
                                <div className="font-bold text-slate-900 dark:text-slate-100">{item.customerName}</div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                                  <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                                    item.kind === 'customer'
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70'
                                      : 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70'
                                  }`}>
                                    {item.title}
                                  </span>
                                  {item.customerPhone && (
                                    <span className="font-mono tabular-nums">{toPersianDigits(item.customerPhone)}</span>
                                  )}
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${statusBadge.cls}`}>
                                    {statusBadge.text}
                                  </span>
                                  {item.pinRequired && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70">
                                      <Lock className="w-2.5 h-2.5" />
                                      <span>پین</span>
                                    </span>
                                  )}
                                  {item.isOneTime && (
                                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80">
                                      یکبارمصرف
                                    </span>
                                  )}
                                  {!item.allowPdfDownload && (
                                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80">
                                      بدون PDF
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="py-3 px-3 text-center font-mono font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                                {toPersianDigits(item.viewCount)}
                                {item.isOneTime ? ' / ۱' : item.maxViews ? ` / ${toPersianDigits(item.maxViews)}` : ''}
                              </td>

                              <td className="py-3 px-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums space-y-0.5">
                                {item.lastViewedAt ? (
                                  <div>
                                    بازدید: {toPersianDigits(new Date(item.lastViewedAt).toLocaleDateString('fa-IR'))}
                                  </div>
                                ) : (
                                  <div className="text-slate-400">هنوز مشاهده نشده</div>
                                )}
                                {item.expiresAt && (
                                  <div className={item.isExpired ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-500 dark:text-slate-400'}>
                                    انقضا: {toPersianDigits(new Date(item.expiresAt).toLocaleDateString('fa-IR'))}
                                  </div>
                                )}
                              </td>

                              <td className="py-3 px-3">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleCopyShareLinkRow(item.token)}
                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                                    title="کپی پیوند"
                                  >
                                    {copiedLinkToken === item.token ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>

                                  <a
                                    href={publicUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                                    title="پیش‌نمایش صفحه مشتری"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>

                                  <button
                                    type="button"
                                    onClick={() => handleToggleShareLinkRow(item)}
                                    disabled={togglingLinkId === item.id}
                                    className={`p-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                                      item.enabled
                                        ? 'bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                                        : 'bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                                    }`}
                                    title={item.enabled ? 'مسدودسازی فوری' : 'فعال‌سازی مجدد'}
                                  >
                                    <Power className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setEditingShareLinkInvoice(item.invoiceObject)}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                    title="تنظیمات، رمز عبور و QR کد"
                                  >
                                    <QrCode className="w-3.5 h-3.5 text-sky-400" />
                                    <span className="hidden sm:inline">تنظیمات</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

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
