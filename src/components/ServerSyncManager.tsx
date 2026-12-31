import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeftRight,
  Server,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Upload,
  Lock,
  Globe,
  Clock,
  GitMerge,
  ChevronDown,
  ChevronUp,
  Play,
  Save,
  Wifi,
  FileJson,
  Info,
  Check,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import {
  AutoSyncDirection,
  ConflictResolutionPolicy,
  ServerNodeRole,
  ServerSyncDiffReport,
  ServerSyncNodeConfig,
  SyncDiffItemPreview,
  SyncStrategy,
} from '../types';
import {
  applyApprovedServerSync,
  compareWithServerOrBackup,
  fetchServerSyncConfig,
  runAutoSyncNow,
  saveServerSyncConfig,
  testPeerServerConnection,
} from '../utils/serverSyncClient';
import { toPersianDigits } from '../utils/jalali';

interface ServerSyncManagerProps {
  onDataSynced?: () => void;
  onNotify?: (type: 'success' | 'error', text: string) => void;
}

const SYNC_MODULE_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'invoices', label: 'فاکتورها و پیش‌فاکتورها' },
  { key: 'products', label: 'کالاها، موجودی و دسته‌بندی‌ها' },
  { key: 'customers', label: 'مشتریان و تراکنش‌های مالی' },
  { key: 'purchaseInvoices', label: 'فاکتورهای خرید و رسیدهای ورود' },
  { key: 'movements', label: 'کاردکس، حواله‌های انتقال و ناوگان' },
  { key: 'users', label: 'کاربران و سطوح دسترسی' },
  { key: 'messages', label: 'پیام‌های داخلی کاربران' },
  { key: 'settings', label: 'تنظیمات عمومی فروشگاه و چاپ' },
];

const SETTING_LABELS_FA: Record<string, string> = {
  appName: 'نام سامانه',
  storeName: 'نام فروشگاه',
  tagline: 'شعار یا عنوان فرعی',
  sellerName: 'نام فروشنده',
  phone: 'تلفن ثابت',
  mobile: 'شماره همراه',
  address: 'نشانی فروشگاه',
  economicCode: 'کد اقتصادی',
  nationalCode: 'شناسه/کد ملی',
  registrationNumber: 'شماره ثبت',
  postalCode: 'کد پستی',
  invoiceFooterText: 'متن پاورقی فاکتور',
  currency: 'واحد پول',
  taxEnabled: 'فعال‌بودن مالیات',
  taxPercent: 'درصد مالیات',
  officialTaxPercent: 'درصد مالیات فاکتور رسمی',
  autoDeductStock: 'کسر خودکار موجودی',
  allowNegativeStock: 'مجوز موجودی منفی',
  defaultTemplate: 'قالب پیش‌فرض فاکتور',
  defaultExitSlipTemplate: 'قالب پیش‌فرض برگه خروج',
  warehouses: 'لیست انبارها',
  defaultWarehouseId: 'انبار پیش‌فرض',
  telegramBotEnabled: 'فعال‌بودن ربات تلگرام',
  telegramBotToken: 'توکن ربات تلگرام',
  telegramChatId: 'شناسه چت تلگرام',
  telegramSendMode: 'حالت ارسال تلگرام',
  telegramApiUrl: 'آدرس ریورس پروکسی تلگرام',
  telegramProxyUrl: 'پروکسی محلی تلگرام',
  aiProvider: 'سرویس‌دهنده هوش مصنوعی',
  aiTranscriptionEngine: 'موتور تبدیل گفتار به متن (STT)',
  aiTinyAsrLang: 'زبان مدل محلی TinyASR',
  aiModel: 'مدل هوش مصنوعی',
  aiApiKey: 'کلید هوش مصنوعی',
  aiBaseUrl: 'آدرس پایه هوش مصنوعی',
  webInvoiceEnabled: 'لینک نسخه وب فاکتور',
  webInvoiceCustomDomain: 'دامنه اختصاصی لینک وب',
};

export const ServerSyncManager: React.FC<ServerSyncManagerProps> = ({
  onDataSynced,
  onNotify,
}) => {
  const [loadingConfig, setLoadingConfig] = useState<boolean>(true);
  const [nodeConfig, setNodeConfig] = useState<ServerSyncNodeConfig | null>(null);
  const [localMeta, setLocalMeta] = useState<{
    label: string;
    revision: number;
    updatedAt: string;
    checksum: string;
    counts: Record<string, number>;
  } | null>(null);

  // Node Config Form State
  const [serverLabel, setServerLabel] = useState<string>('سرور فعلی');
  const [nodeRole, setNodeRole] = useState<ServerNodeRole>('standalone');
  const [peerUrl, setPeerUrl] = useState<string>('');
  const [syncSecretInput, setSyncSecretInput] = useState<string>('');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(false);
  const [autoSyncIntervalMinutes, setAutoSyncIntervalMinutes] = useState<number>(10);
  const [autoSyncDirection, setAutoSyncDirection] = useState<AutoSyncDirection>('pull_from_peer');

  const [savingConfig, setSavingConfig] = useState<boolean>(false);
  const [clearingPause, setClearingPause] = useState<boolean>(false);
  const [testingPeer, setTestingPeer] = useState<boolean>(false);
  const [runningAutoNow, setRunningAutoNow] = useState<boolean>(false);
  const [peerTestResult, setPeerTestResult] = useState<{
    success: boolean;
    message: string;
    latencyMs?: number;
    revision?: number;
    serverLabel?: string;
  } | null>(null);

  // Comparison & Merge State
  const [compareSource, setCompareSource] = useState<'peer' | 'file'>('peer');
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [uploadedFileContent, setUploadedFileContent] = useState<string>('');
  const [comparing, setComparing] = useState<boolean>(false);
  const [diffReport, setDiffReport] = useState<ServerSyncDiffReport | null>(null);

  // Approval & Conflict Resolution State
  const [strategy, setStrategy] = useState<SyncStrategy>('smart_merge');
  const [conflictPolicy, setConflictPolicy] = useState<ConflictResolutionPolicy>('newer_wins');
  const [respectTombstones, setRespectTombstones] = useState<boolean>(true);
  const [preserveNodeNetworkSettings, setPreserveNodeNetworkSettings] = useState<boolean>(true);
  const [pushMergedToPeer, setPushMergedToPeer] = useState<boolean>(false);
  const [selectedModules, setSelectedModules] = useState<string[]>(SYNC_MODULE_OPTIONS.map((m) => m.key));
  const [resolutionOverrides, setResolutionOverrides] = useState<Record<string, 'local' | 'remote'>>({});
  const [diffKindFilter, setDiffKindFilter] = useState<'all' | 'conflict' | 'only_local' | 'only_remote' | 'deletions'>('all');
  const [expandedCollection, setExpandedCollection] = useState<string | null>(null);
  const [applyingSync, setApplyingSync] = useState<boolean>(false);
  const [showApplyConfirm, setShowApplyConfirm] = useState<boolean>(false);
  const [showFailoverGuide, setShowFailoverGuide] = useState<boolean>(false);
  const [localBanner, setLocalBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const notify = (type: 'success' | 'error', text: string) => {
    setLocalBanner({ type, text });
    if (onNotify) onNotify(type, text);
  };

  const loadConfig = async () => {
    setLoadingConfig(true);
    try {
      const res = await fetchServerSyncConfig();
      if (res.success && res.config) {
        setNodeConfig(res.config);
        setServerLabel(res.config.serverLabel || 'سرور فعلی');
        setNodeRole(res.config.nodeRole || 'standalone');
        setPeerUrl(res.config.peerUrl || '');
        setAutoSyncEnabled(Boolean(res.config.autoSyncEnabled));
        setAutoSyncIntervalMinutes(res.config.autoSyncIntervalMinutes || 10);
        setAutoSyncDirection(res.config.autoSyncDirection || 'pull_from_peer');
      }
      if (res.localMeta) {
        setLocalMeta(res.localMeta);
      }
    } finally {
      setLoadingConfig(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const formatDateTimeFa = (iso?: string) => {
    if (!iso) return 'نامشخص';
    try {
      return new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  const handleSaveConfig = async () => {
    const trimmedSecret = syncSecretInput.trim();
    if (trimmedSecret && trimmedSecret.length < 8) {
      notify('error', 'کلید امنیتی مشترک دو سرور باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    setSavingConfig(true);
    try {
      const res = await saveServerSyncConfig({
        serverLabel: serverLabel.trim() || 'سرور فعلی',
        nodeRole,
        peerUrl: peerUrl.trim(),
        syncSecret: trimmedSecret || undefined,
        autoSyncEnabled,
        autoSyncIntervalMinutes,
        autoSyncDirection,
      });
      if (res.success && res.config) {
        setNodeConfig(res.config);
        setSyncSecretInput('');
        setPeerTestResult(null);
        if (!res.config.syncSecretConfigured) {
          notify('error', 'تنظیمات ذخیره شد، اما کلید امنیتی همگام‌سازی (حداقل ۸ کاراکتر) هنوز تنظیم نشده است.');
        } else {
          notify('success', res.message || 'تنظیمات همگام‌سازی ذخیره شد.');
        }
      } else {
        notify('error', res.message || 'خطا در ذخیره تنظیمات.');
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleClearSplitBrainPause = async () => {
    setClearingPause(true);
    try {
      const res = await saveServerSyncConfig({
        serverLabel: serverLabel.trim() || 'سرور فعلی',
        nodeRole,
        peerUrl: peerUrl.trim(),
        autoSyncEnabled,
        autoSyncIntervalMinutes,
        autoSyncDirection,
        clearSplitBrainPause: true,
      });
      if (res.success && res.config) {
        setNodeConfig(res.config);
        notify('success', res.message || 'توقف اضطراری برطرف شد و همگام‌سازی خودکار آماده ادامه است.');
      } else {
        notify('error', res.message || 'خطا در ازسرگیری همگام‌سازی.');
      }
    } finally {
      setClearingPause(false);
    }
  };

  const handleTestPeer = async () => {
    const trimmedSecret = syncSecretInput.trim();
    if (trimmedSecret && trimmedSecret.length < 8) {
      notify('error', 'کلید امنیتی مشترک دو سرور باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    if (!trimmedSecret && !nodeConfig?.syncSecretConfigured) {
      notify('error', 'لطفاً ابتدا کلید امنیتی مشترک (حداقل ۸ کاراکتر) را وارد و ذخیره کنید.');
      return;
    }
    setTestingPeer(true);
    setPeerTestResult(null);
    try {
      const res = await testPeerServerConnection({
        peerUrl: peerUrl.trim() || undefined,
        syncSecret: trimmedSecret || undefined,
      });
      setPeerTestResult({
        success: res.success,
        message: res.message || (res.success ? 'اتصال برقرار شد' : 'اتصال ناموفق بود'),
        latencyMs: res.latencyMs,
        revision: res.peer?.revision,
        serverLabel: res.peer?.serverLabel,
      });
      if (res.success) {
        notify('success', res.message || 'اتصال با سرور مقابل برقرار شد.');
      } else {
        notify('error', res.message || 'اتصال به سرور مقابل برقرار نشد.');
      }
    } finally {
      setTestingPeer(false);
    }
  };

  const handleRunAutoNow = async () => {
    setRunningAutoNow(true);
    try {
      const res = await runAutoSyncNow();
      if (res.config) setNodeConfig(res.config);
      if (res.success) {
        notify('success', res.message || 'همگام‌سازی فوری با موفقیت انجام شد.');
        await loadConfig();
        if (onDataSynced) onDataSynced();
      } else {
        notify('error', res.message || 'همگام‌سازی فوری انجام نشد.');
      }
    } finally {
      setRunningAutoNow(false);
    }
  };

  const handleFileUploadForCompare = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = String(ev.target?.result || '');
      setUploadedFileName(file.name);
      setUploadedFileContent(text);
      setDiffReport(null);
      setResolutionOverrides({});
    };
    reader.readAsText(file, 'UTF-8');
    e.target.value = '';
  };

  const handleRunCompare = async () => {
    if (compareSource === 'file' && !uploadedFileContent) {
      notify('error', 'لطفاً ابتدا فایل بکاپ JSON سرور دوم را انتخاب کنید.');
      return;
    }
    setComparing(true);
    setDiffReport(null);
    setResolutionOverrides({});
    setExpandedCollection(null);
    try {
      const res = await compareWithServerOrBackup({
        sourceType: compareSource,
        peerUrl: compareSource === 'peer' ? peerUrl.trim() || undefined : undefined,
        syncSecret: compareSource === 'peer' ? syncSecretInput.trim() || undefined : undefined,
        backupContent: compareSource === 'file' ? uploadedFileContent : undefined,
        fileLabel: compareSource === 'file' ? uploadedFileName : undefined,
      });
      if (res.success && res.report) {
        setDiffReport(res.report);
        const firstDiffCol =
          res.report.collections.find((c) => c.conflictCount > 0) ||
          res.report.collections.find((c) => c.onlyLocalCount > 0 || c.onlyRemoteCount > 0 || c.deletedInLocalCount > 0 || c.deletedInRemoteCount > 0);
        if (firstDiffCol) {
          setExpandedCollection(firstDiffCol.key);
        }
        notify(
          'success',
          res.report.totals.hasDifferences
            ? 'گزارش مقایسه آماده شد. تفاوت‌ها را بررسی کرده و پس از تایید اعمال کنید.'
            : 'دو سرور کاملاً یکسان و همگام هستند.'
        );
      } else {
        notify('error', res.message || 'خطا در مقایسه اطلاعات.');
      }
    } finally {
      setComparing(false);
    }
  };

  const handleApplyApprovedSync = async () => {
    if (!diffReport) return;
    if (selectedModules.length === 0) {
      notify('error', 'حداقل یک ماژول را برای همگام‌سازی انتخاب کنید.');
      return;
    }
    setApplyingSync(true);
    try {
      const res = await applyApprovedServerSync({
        sourceType: diffReport.sourceType,
        peerUrl: diffReport.sourceType === 'peer' ? peerUrl.trim() || undefined : undefined,
        syncSecret: diffReport.sourceType === 'peer' ? syncSecretInput.trim() || undefined : undefined,
        backupContent: diffReport.sourceType === 'file' ? uploadedFileContent : undefined,
        fileLabel: diffReport.sourceType === 'file' ? uploadedFileName : undefined,
        strategy,
        conflictPolicy,
        resolutionOverrides,
        modules: selectedModules,
        respectTombstones,
        preserveNodeNetworkSettings,
        pushMergedToPeer: diffReport.sourceType === 'peer' && pushMergedToPeer,
        expectedRemoteChecksum: diffReport.remoteMeta.checksum,
      });

      if (res.success) {
        setShowApplyConfirm(false);
        setDiffReport(null);
        setResolutionOverrides({});
        if (res.config) setNodeConfig(res.config);
        notify('success', res.message || 'همگام‌سازی با موفقیت اعمال شد.');
        await loadConfig();
        if (onDataSynced) onDataSynced();
      } else {
        notify('error', res.message || 'خطا در اعمال همگام‌سازی.');
      }
    } finally {
      setApplyingSync(false);
    }
  };

  const toggleModule = (key: string) => {
    setSelectedModules((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const setItemOverride = (collection: string, id: string, choice: 'local' | 'remote' | null) => {
    const k = `${collection}:${id}`;
    setResolutionOverrides((prev) => {
      if (choice === null) {
        const next = { ...prev };
        delete next[k];
        return next;
      }
      return { ...prev, [k]: choice };
    });
  };

  const applyBulkCollectionOverride = (colItems: SyncDiffItemPreview[], choice: 'local' | 'remote' | null) => {
    const conflictItems = colItems.filter((it) => it.kind === 'conflict');
    if (conflictItems.length === 0) return;
    setResolutionOverrides((prev) => {
      const next = { ...prev };
      for (const it of conflictItems) {
        const k = `${it.collection}:${it.id}`;
        if (choice === null) delete next[k];
        else next[k] = choice;
      }
      return next;
    });
  };

  const getEffectiveChoice = (item: SyncDiffItemPreview): { winner: 'local' | 'remote'; isManual: boolean } => {
    const manual = resolutionOverrides[`${item.collection}:${item.id}`];
    if (manual === 'local' || manual === 'remote') {
      return { winner: manual, isManual: true };
    }
    if (conflictPolicy === 'local_wins') return { winner: 'local', isManual: false };
    if (conflictPolicy === 'remote_wins') return { winner: 'remote', isManual: false };
    return { winner: item.recommendedWinner || 'local', isManual: false };
  };

  const manualOverrideCount = useMemo(() => Object.keys(resolutionOverrides).length, [resolutionOverrides]);

  const filteredCollections = useMemo(() => {
    if (!diffReport) return [];
    return diffReport.collections.filter((col) => {
      if (diffKindFilter === 'conflict') return col.conflictCount > 0;
      if (diffKindFilter === 'only_local') return col.onlyLocalCount > 0;
      if (diffKindFilter === 'only_remote') return col.onlyRemoteCount > 0;
      if (diffKindFilter === 'deletions') return col.deletedInLocalCount > 0 || col.deletedInRemoteCount > 0;
      return (
        col.conflictCount > 0 ||
        col.onlyLocalCount > 0 ||
        col.onlyRemoteCount > 0 ||
        col.deletedInLocalCount > 0 ||
        col.deletedInRemoteCount > 0
      );
    });
  }, [diffReport, diffKindFilter]);

  const filterPreviewItems = (items: SyncDiffItemPreview[]) => {
    return items.filter((item) => {
      if (diffKindFilter === 'conflict') return item.kind === 'conflict';
      if (diffKindFilter === 'only_local') return item.kind === 'only_local';
      if (diffKindFilter === 'only_remote') return item.kind === 'only_remote';
      if (diffKindFilter === 'deletions') {
        return item.kind === 'deleted_in_local' || item.kind === 'deleted_in_remote';
      }
      return true;
    });
  };

  if (loadingConfig) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-8 text-center">
        <RefreshCw className="w-6 h-6 animate-spin text-emerald-600 mx-auto mb-2" />
        <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
          در حال بارگذاری وضعیت همگام‌سازی سرور...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {localBanner && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs font-bold ${
            localBanner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {localBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{localBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setLocalBanner(null)}
            className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 cursor-pointer whitespace-nowrap"
          >
            بستن
          </button>
        </div>
      )}

      {/* Split-Brain Protection Warning Banner */}
      {nodeConfig?.splitBrainPaused && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-amber-900 dark:text-amber-100">
                همگام‌سازی خودکار جهت جلوگیری از حذف اطلاعات متوقف شده است
              </h4>
              <p className="text-[11px] text-amber-800 dark:text-amber-200 mt-1 leading-relaxed">
                {nodeConfig.lastSyncMessage ||
                  'روی این سرور تغییرات جدیدی ثبت شده که در سرور مقابل وجود ندارد. ابتدا مقایسه و ادغام را با تایید خودتان انجام دهید.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleClearSplitBrainPause}
              disabled={clearingPause}
              className="px-3 py-2 bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-slate-800 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${clearingPause ? 'animate-spin' : ''}`} />
              <span>ازسرگیری خودکار</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCompareSource('peer');
                handleRunCompare();
              }}
              disabled={comparing || !peerUrl}
              className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              <GitMerge className="w-4 h-4" />
              <span>بررسی تفاوت‌ها و ادغام</span>
            </button>
          </div>
        </div>
      )}

      {/* Section 1: Server Identity, Peer Connection & Standby Auto-Sync */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Connection & Role Card */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100">
                پیکربندی اتصال سرور مقابل (ایران / خارج)
              </h4>
            </div>
            {localMeta && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-bold tabular-nums">
                نسخه فعلی: {toPersianDigits(localMeta.revision)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                نام شناسایی این سرور
              </label>
              <input
                type="text"
                value={serverLabel}
                onChange={(e) => setServerLabel(e.target.value)}
                placeholder="مثلاً: سرور اصلی (خارج)"
                className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                نقش سرور در سناریوی پشتیبان
              </label>
              <select
                value={nodeRole}
                onChange={(e) => {
                  const next = e.target.value as ServerNodeRole;
                  setNodeRole(next);
                  if (next === 'primary') setAutoSyncDirection('push_to_peer');
                  if (next === 'standby') setAutoSyncDirection('pull_from_peer');
                }}
                className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
              >
                <option value="primary">سرور اصلی (مثلاً سرور خارج)</option>
                <option value="standby">سرور پشتیبان اضطراری (مثلاً سرور ایران)</option>
                <option value="standalone">مستقل / هم‌تراز</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              آدرس سرور مقابل (HTTPS / HTTP عمومی)
            </label>
            <div className="relative">
              <Globe className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                dir="ltr"
                value={peerUrl}
                onChange={(e) => setPeerUrl(e.target.value)}
                placeholder="https://ir.yourdomain.com"
                className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl pr-9 pl-3 py-2 text-xs text-left font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                کلید امنیتی مشترک دو سرور (SYNC_SECRET)
              </label>
              <span
                className={`text-[10px] font-bold ${
                  nodeConfig?.syncSecretConfigured
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {nodeConfig?.envSecretActive
                  ? 'اولویت با متغیر محیطی سرور (.env)'
                  : nodeConfig?.syncSecretConfigured
                    ? 'کلید ذخیره شده است (برای تغییر وارد کنید)'
                    : 'تنظیم نشده (حداقل ۸ کاراکتر)'}
              </span>
            </div>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                dir="ltr"
                value={syncSecretInput}
                onChange={(e) => setSyncSecretInput(e.target.value)}
                disabled={Boolean(nodeConfig?.envSecretActive)}
                placeholder={
                  nodeConfig?.envSecretActive
                    ? 'مقدار .env روی این سرور فعال است'
                    : nodeConfig?.syncSecretConfigured
                      ? '•••••••••••• (بدون تغییر)'
                      : 'یک رمز مشترک قوی (حداقل ۸ کاراکتر) وارد کنید'
                }
                className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl pr-9 pl-3 py-2 text-xs text-left font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 disabled:opacity-60"
              />
            </div>
            {nodeConfig?.envSecretTooShort && !nodeConfig?.envSecretActive && (
              <p className="mt-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-1.5">
                مقدار <code className="font-mono">SYNC_SECRET</code> در فایل <code className="font-mono">.env</code> این سرور کمتر از ۸ کاراکتر است و نادیده گرفته شد؛ یک کلید ۸+ کاراکتری اینجا وارد و ذخیره کنید یا فایل <code className="font-mono">.env</code> را اصلاح نمایید.
              </p>
            )}
            {nodeConfig?.storageWritable === false && (
              <p className="mt-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg px-2.5 py-1.5 leading-relaxed">
                هشدار مجوز دیسک: پوشه <code className="font-mono">./data</code> روی این سرور قابل نوشتن نیست و تنظیمات/کلید همگام‌سازی ذخیره نمی‌شود. در ترمینال سرور دستور <code className="font-mono" dir="ltr">chown -R 1000:1000 ./data</code> را اجرا کنید.
              </p>
            )}
          </div>

          {peerTestResult && (
            <div
              className={`p-2.5 rounded-xl text-[11px] font-bold border flex items-center justify-between gap-2 ${
                peerTestResult.success
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              <span>{peerTestResult.message}</span>
              {peerTestResult.revision !== undefined && (
                <span className="tabular-nums whitespace-nowrap">
                  نسخه مقابل: {toPersianDigits(peerTestResult.revision)}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleTestPeer}
              disabled={testingPeer || !peerUrl.trim()}
              className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {testingPeer ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-600" />
              ) : (
                <Wifi className="w-3.5 h-3.5" />
              )}
              <span>{testingPeer ? 'در حال بررسی...' : 'تست اتصال سرور مقابل'}</span>
            </button>

            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={savingConfig}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingConfig ? 'در حال ذخیره...' : 'ذخیره تنظیمات'}</span>
            </button>
          </div>
        </div>

        {/* Standby Auto-Sync & Failover Card */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-4 space-y-3.5 flex flex-col justify-between">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100">
                  همگام‌سازی خودکار سرور پشتیبان (Standby Failover)
                </h4>
              </div>
              <span
                className={`text-[11px] font-bold ${
                  nodeConfig?.splitBrainPaused
                    ? 'text-amber-600 dark:text-amber-400'
                    : autoSyncEnabled
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {nodeConfig?.splitBrainPaused
                  ? 'متوقف (نیازمند بررسی)'
                  : autoSyncEnabled
                    ? 'فعال'
                    : 'غیرفعال'}
              </span>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSyncEnabled}
                onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <div>
                <span className="text-xs font-black text-slate-900 dark:text-slate-100 block">
                  فعال‌سازی همگام‌سازی دوره‌ای خودکار در پس‌زمینه
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5 leading-relaxed">
                  فقط هنگام وجود تغییر واقعی بین دو سرور انتقال انجام می‌شود و تنظیمات پروکسی محلی هر سرور دست‌نخورده می‌ماند. اگر روی سرور پشتیبان داده جدید ثبت شود، انتقال خودکار با حفاظت سه‌طرفه متوقف می‌شود.
                </span>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  جهت همگام‌سازی خودکار
                </label>
                <select
                  value={autoSyncDirection}
                  onChange={(e) => setAutoSyncDirection(e.target.value as AutoSyncDirection)}
                  className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                >
                  <option value="pull_from_peer">دریافت از سرور اصلی (روی سرور ایران)</option>
                  <option value="push_to_peer">ارسال به سرور پشتیبان (روی سرور خارج)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  بازه زمانی همگام‌سازی
                </label>
                <select
                  value={autoSyncIntervalMinutes}
                  onChange={(e) => setAutoSyncIntervalMinutes(Number(e.target.value))}
                  className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 tabular-nums"
                >
                  <option value={5}>هر ۵ دقیقه</option>
                  <option value={10}>هر ۱۰ دقیقه</option>
                  <option value={15}>هر ۱۵ دقیقه</option>
                  <option value={30}>هر ۳۰ دقیقه</option>
                  <option value={60}>هر ۱ ساعت</option>
                </select>
              </div>
            </div>

            {nodeConfig?.lastSyncAt && (
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/70 text-[11px] space-y-1">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 font-bold">
                  <span>آخرین همگام‌سازی:</span>
                  <span className="tabular-nums">{formatDateTimeFa(nodeConfig.lastSyncAt)}</span>
                </div>
                {nodeConfig.lastSyncMessage && (
                  <p className="text-slate-500 dark:text-slate-400">{nodeConfig.lastSyncMessage}</p>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleRunAutoNow}
              disabled={runningAutoNow || !nodeConfig?.peerUrl}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {runningAutoNow ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{runningAutoNow ? 'در حال همگام‌سازی...' : 'اجرای فوری همگام‌سازی'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowFailoverGuide((v) => !v)}
              className="px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Info className="w-3.5 h-3.5" />
              <span>راهنمای سوئیچ اضطراری ایران / خارج</span>
              {showFailoverGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Failover Architecture Guide */}
      {showFailoverGuide && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-4 text-xs text-slate-700 dark:text-slate-300 space-y-2 leading-relaxed">
          <h5 className="font-black text-slate-900 dark:text-slate-100">
            نحوه استفاده از سرور ایران به‌عنوان پشتیبان در زمان قطعی سرور خارج:
          </h5>
          <p>
            ۱. برنامه را به‌صورت کامل همراه با PostgreSQL روی هر دو سرور نصب کنید و در <code className="font-mono">.env</code> هر دو سرور یک مقدار یکسان برای <code className="font-mono">SYNC_SECRET</code> بگذارید.
          </p>
          <p>
            ۲. در حالت عادی، سرور خارج با نقش «سرور اصلی» کار می‌کند و سرور ایران با نقش «سرور پشتیبان» هر ۵ یا ۱۰ دقیقه ابتدا با یک استعلام سبک وضعیت را بررسی کرده و در صورت تغییر، آخرین نسخه را دریافت می‌کند. تنظیمات پروکسی تلگرام/هوش مصنوعی سرور ایران محفوظ می‌مانند.
          </p>
          <p>
            ۳. در زمان قطعی سرور خارج، کاربران از طریق زیردامنه ایران (یا Health Check خودکار DNS در ابر آروان / کلودفلر) به سرور ایران متصل شده و به صدور فاکتور ادامه می‌دهند. پس از ثبت اولین تغییر روی سرور ایران، سامانه به‌طور هوشمند تغییر مستقل را تشخیص داده و همگام‌سازی خودکار را مکث می‌کند تا چیزی بازنویسی نشود.
          </p>
          <p>
            ۴. پس از برقراری مجدد ارتباط، از بخش «مقایسه و ادغام با تایید کاربر» در پایین همین صفحه، تفاوت‌های دو سرور را مشاهده کرده و فاکتورها و تغییرات هر دو سمت را بدون از دست رفتن اطلاعات ادغام نمایید.
          </p>
        </div>
      )}

      {/* Section 2: Interactive Comparison & Approval-Gated Merge */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ArrowLeftRight className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100">
                مقایسه دیتابیس دو سرور، بررسی تفاوت‌ها و همگام‌سازی با تایید کاربر
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                ابتدا تفاوت‌های این سرور و سرور دوم بدون هیچ تغییری نمایش داده می‌شوند؛ سپس فقط با تایید شما ادغام می‌شوند.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 self-start">
            <button
              type="button"
              onClick={() => {
                setCompareSource('peer');
                setDiffReport(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                compareSource === 'peer'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>مقایسه آنلاین با سرور مقابل</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCompareSource('file');
                setDiffReport(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                compareSource === 'file'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>مقایسه با فایل بکاپ JSON (آفلاین)</span>
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4">
          {compareSource === 'file' && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs">
                <span className="font-black text-slate-800 dark:text-slate-100 block">
                  {uploadedFileName
                    ? `فایل انتخاب‌شده: ${uploadedFileName}`
                    : 'فایل بکاپ کامل JSON دریافت‌شده از سرور دوم را انتخاب کنید'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  در زمان قطعی کامل شبکه، فایل JSON را از سرور دیگر دانلود و اینجا برای مقایسه بارگذاری کنید.
                </span>
              </div>
              <label className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 self-start sm:self-auto">
                <Upload className="w-3.5 h-3.5 text-emerald-600" />
                <span>انتخاب فایل JSON</span>
                <input type="file" accept=".json" onChange={handleFileUploadForCompare} className="hidden" />
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleRunCompare}
              disabled={
                comparing ||
                (compareSource === 'peer' && !peerUrl.trim()) ||
                (compareSource === 'file' && !uploadedFileContent)
              }
              className="px-4 py-2.5 bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${comparing ? 'animate-spin' : ''}`} />
              <span>{comparing ? 'در حال مقایسه دو دیتابیس...' : 'شروع مقایسه و بررسی تفاوت‌ها (فقط خواندنی)'}</span>
            </button>

            {diffReport && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 tabular-nums">
                <span>فقط در این سرور: {toPersianDigits(diffReport.totals.onlyLocal)}</span>
                <span aria-hidden="true">·</span>
                <span>فقط در سرور مقابل: {toPersianDigits(diffReport.totals.onlyRemote)}</span>
                <span aria-hidden="true">·</span>
                <span>تضاد (تغییر در هر دو): {toPersianDigits(diffReport.totals.conflicts)}</span>
                <span aria-hidden="true">·</span>
                <span>حذف‌شده: {toPersianDigits(diffReport.totals.deletions)}</span>
              </div>
            )}
          </div>

          {/* Diff Report Result */}
          {diffReport && (
            <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              {/* Side-by-Side Overview */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-black text-slate-900 dark:text-slate-100">
                    <span>این سرور: {diffReport.localMeta.label}</span>
                    <span className="tabular-nums">نسخه {toPersianDigits(diffReport.localMeta.revision)}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    آخرین تغییر: {formatDateTimeFa(diffReport.localMeta.updatedAt)}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-1 tabular-nums pt-1">
                    <span>فاکتورها: {toPersianDigits(diffReport.localMeta.counts.invoices || 0)}</span>
                    <span>کالاها: {toPersianDigits(diffReport.localMeta.counts.products || 0)}</span>
                    <span>مشتریان: {toPersianDigits(diffReport.localMeta.counts.customers || 0)}</span>
                    <span>تراکنش‌ها: {toPersianDigits(diffReport.localMeta.counts.customerTransactions || 0)}</span>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-black text-slate-900 dark:text-slate-100">
                    <span>سمت مقابل: {diffReport.remoteMeta.label}</span>
                    <span className="tabular-nums">نسخه {toPersianDigits(diffReport.remoteMeta.revision)}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    آخرین تغییر: {formatDateTimeFa(diffReport.remoteMeta.updatedAt)}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-1 tabular-nums pt-1">
                    <span>فاکتورها: {toPersianDigits(diffReport.remoteMeta.counts.invoices || 0)}</span>
                    <span>کالاها: {toPersianDigits(diffReport.remoteMeta.counts.products || 0)}</span>
                    <span>مشتریان: {toPersianDigits(diffReport.remoteMeta.counts.customers || 0)}</span>
                    <span>تراکنش‌ها: {toPersianDigits(diffReport.remoteMeta.counts.customerTransactions || 0)}</span>
                  </div>
                </div>
              </div>

              {!diffReport.totals.hasDifferences ? (
                <div className="p-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-center space-y-1">
                  <CheckCircle2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 mx-auto" />
                  <p className="text-xs font-black text-emerald-900 dark:text-emerald-100">
                    دیتابیس هر دو سرور کاملاً همگام است و هیچ تفاوت تجاری یافت نشد.
                  </p>
                  {diffReport.settingsSummary?.nodeLocalChangedKeys && diffReport.settingsSummary.nodeLocalChangedKeys.length > 0 && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                      فقط تنظیمات شبکه/پروکسی اختصاصی این سرور با سرور مقابل متفاوت است (عمدی و محفوظ).
                    </p>
                  )}
                </div>
              ) : (
                <>
                  {/* Filter Bar & Manual Override Reset */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto">
                      {(
                        [
                          { id: 'all', label: 'همه تفاوت‌ها' },
                          { id: 'conflict', label: `تضادها (${toPersianDigits(diffReport.totals.conflicts)})` },
                          { id: 'only_local', label: `فقط در این سرور (${toPersianDigits(diffReport.totals.onlyLocal)})` },
                          { id: 'only_remote', label: `فقط در سرور مقابل (${toPersianDigits(diffReport.totals.onlyRemote)})` },
                          { id: 'deletions', label: `حذفیات (${toPersianDigits(diffReport.totals.deletions)})` },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setDiffKindFilter(tab.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            diffKindFilter === tab.id
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {manualOverrideCount > 0 && strategy === 'smart_merge' && (
                      <button
                        type="button"
                        onClick={() => setResolutionOverrides({})}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>بازنشانی {toPersianDigits(manualOverrideCount)} انتخاب دستی</span>
                      </button>
                    )}
                  </div>

                  {/* Per-Collection Expandable Diff List */}
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
                    {filteredCollections.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                        موردی در این فیلتر یافت نشد.
                      </div>
                    ) : (
                      filteredCollections.map((col) => {
                        const isOpen = expandedCollection === col.key;
                        const visibleItems = filterPreviewItems(col.items);
                        return (
                          <div key={col.key} className="bg-white dark:bg-slate-900">
                            <button
                              type="button"
                              onClick={() => setExpandedCollection(isOpen ? null : col.key)}
                              className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer text-right"
                            >
                              <div className="flex items-center gap-2">
                                {isOpen ? (
                                  <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                                )}
                                <span className="text-xs font-black text-slate-900 dark:text-slate-100">
                                  {col.title}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold tabular-nums">
                                {col.conflictCount > 0 && (
                                  <span className="text-amber-700 dark:text-amber-400">
                                    تضاد: {toPersianDigits(col.conflictCount)}
                                  </span>
                                )}
                                {col.onlyLocalCount > 0 && (
                                  <span className="text-blue-700 dark:text-blue-400">
                                    جدید در این سرور: {toPersianDigits(col.onlyLocalCount)}
                                  </span>
                                )}
                                {col.onlyRemoteCount > 0 && (
                                  <span className="text-emerald-700 dark:text-emerald-400">
                                    جدید در سرور مقابل: {toPersianDigits(col.onlyRemoteCount)}
                                  </span>
                                )}
                                {(col.deletedInLocalCount > 0 || col.deletedInRemoteCount > 0) && (
                                  <span className="text-rose-700 dark:text-rose-400">
                                    حذف‌شده: {toPersianDigits(col.deletedInLocalCount + col.deletedInRemoteCount)}
                                  </span>
                                )}
                              </div>
                            </button>

                            {isOpen && visibleItems.length > 0 && (
                              <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 divide-y divide-slate-200/70 dark:divide-slate-800/70">
                                {col.conflictCount > 1 && strategy === 'smart_merge' && (
                                  <div className="px-4 py-2 bg-slate-100/80 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                    <span className="font-bold text-slate-600 dark:text-slate-300">
                                      انتخاب گروهی برای تضادهای این بخش:
                                    </span>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => applyBulkCollectionOverride(col.items, 'local')}
                                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-blue-500 font-bold text-blue-700 dark:text-blue-400 cursor-pointer whitespace-nowrap"
                                      >
                                        همه از این سرور
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => applyBulkCollectionOverride(col.items, 'remote')}
                                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer whitespace-nowrap"
                                      >
                                        همه از سرور مقابل
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => applyBulkCollectionOverride(col.items, null)}
                                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-slate-400 font-bold text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap"
                                      >
                                        طبق قانون پیش‌فرض
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {visibleItems.map((item) => {
                                  const overrideKey = `${item.collection}:${item.id}`;
                                  const effective = getEffectiveChoice(item);
                                  return (
                                    <div
                                      key={overrideKey}
                                      className="px-4 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs"
                                    >
                                      <div className="space-y-0.5 min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-black text-slate-900 dark:text-slate-100">
                                            {item.title}
                                          </span>
                                          {item.subtitle && (
                                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                              · {item.subtitle}
                                            </span>
                                          )}
                                          <span
                                            className={`text-[11px] font-bold ${
                                              item.kind === 'conflict'
                                                ? 'text-amber-700 dark:text-amber-400'
                                                : item.kind === 'only_local'
                                                  ? 'text-blue-700 dark:text-blue-400'
                                                  : item.kind === 'only_remote'
                                                    ? 'text-emerald-700 dark:text-emerald-400'
                                                    : 'text-rose-700 dark:text-rose-400'
                                            }`}
                                          >
                                            {item.kind === 'conflict'
                                              ? 'تغییر در هر دو سرور'
                                              : item.kind === 'only_local'
                                                ? 'فقط در این سرور'
                                                : item.kind === 'only_remote'
                                                  ? 'فقط در سرور مقابل'
                                                  : item.kind === 'deleted_in_remote'
                                                    ? 'حذف‌شده در سرور مقابل'
                                                    : 'حذف‌شده در این سرور'}
                                          </span>
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums pt-0.5">
                                          {item.localSummary && (
                                            <div>
                                              <span className="font-bold text-slate-700 dark:text-slate-200">این سرور: </span>
                                              <span>{item.localSummary}</span>
                                            </div>
                                          )}
                                          {item.remoteSummary && (
                                            <div>
                                              <span className="font-bold text-slate-700 dark:text-slate-200">سرور مقابل: </span>
                                              <span>{item.remoteSummary}</span>
                                            </div>
                                          )}
                                        </div>

                                        {item.changedFields && item.changedFields.length > 0 && (
                                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                            فیلدهای متفاوت: {item.changedFields.join('، ')}
                                          </div>
                                        )}
                                      </div>

                                      {item.kind === 'conflict' && strategy === 'smart_merge' && (
                                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => setItemOverride(item.collection, item.id, 'local')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                                              effective.winner === 'local'
                                                ? effective.isManual
                                                  ? 'bg-blue-600 text-white border-blue-600'
                                                  : 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 border-blue-400 dark:border-blue-600'
                                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                                            }`}
                                          >
                                            نسخه این سرور
                                            {item.recommendedWinner === 'local' ? ' (جدیدتر)' : ''}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setItemOverride(item.collection, item.id, 'remote')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                                              effective.winner === 'remote'
                                                ? effective.isManual
                                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                                  : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-400 dark:border-emerald-600'
                                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                                            }`}
                                          >
                                            نسخه سرور مقابل
                                            {item.recommendedWinner === 'remote' ? ' (جدیدتر)' : ''}
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}

                                {(col.truncatedCount || 0) > 0 && (
                                  <div className="px-4 py-2 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-100/60 dark:bg-slate-900/60">
                                    نمایش {toPersianDigits(visibleItems.length)} مورد اول — {toPersianDigits(col.truncatedCount || 0)} مورد دیگر نیز در زمان تایید به‌طور کامل همگام‌سازی می‌شوند.
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Settings & Categories summary if changed */}
                  {(diffReport.settingsChanged ||
                    diffReport.categoriesDiff.onlyLocal.length > 0 ||
                    diffReport.categoriesDiff.onlyRemote.length > 0 ||
                    (diffReport.settingsSummary?.nodeLocalChangedKeys?.length || 0) > 0) && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 text-[11px] text-slate-700 dark:text-slate-300 space-y-1.5">
                      {diffReport.categoriesDiff.onlyLocal.length > 0 && (
                        <div>
                          <span className="font-bold">دسته‌بندی‌های جدید این سرور: </span>
                          <span>{diffReport.categoriesDiff.onlyLocal.join('، ')}</span>
                        </div>
                      )}
                      {diffReport.categoriesDiff.onlyRemote.length > 0 && (
                        <div>
                          <span className="font-bold">دسته‌بندی‌های جدید سرور مقابل: </span>
                          <span>{diffReport.categoriesDiff.onlyRemote.join('، ')}</span>
                        </div>
                      )}
                      {diffReport.settingsChanged && diffReport.settingsSummary && (
                        <div>
                          <span className="font-bold">
                            تنظیمات عمومی فروشگاه/چاپ متفاوت ({toPersianDigits(diffReport.settingsSummary.changedKeys.length)} مورد):{' '}
                          </span>
                          <span className="text-slate-600 dark:text-slate-400">
                            {diffReport.settingsSummary.changedKeys
                              .map((k) => SETTING_LABELS_FA[k] || k)
                              .join('، ')}
                          </span>
                        </div>
                      )}
                      {diffReport.settingsSummary?.nodeLocalChangedKeys && diffReport.settingsSummary.nodeLocalChangedKeys.length > 0 && (
                        <div className="text-slate-500 dark:text-slate-400">
                          تنظیمات پروکسی/شبکه اختصاصی سرور ({diffReport.settingsSummary.nodeLocalChangedKeys.map((k) => SETTING_LABELS_FA[k] || k).join('، ')}) در صورت تیک‌خوردن گزینه حفاظت زیر، روی هر سرور مستقل باقی می‌ماند.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Merge Strategy & Module Selection */}
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-3.5">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          روش همگام‌سازی و ادغام
                        </label>
                        <select
                          value={strategy}
                          onChange={(e) => setStrategy(e.target.value as SyncStrategy)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                        >
                          <option value="smart_merge">
                            ادغام هوشمند دوطرفه (حفظ فاکتورها و رکوردهای جدید هر دو سرور — پیشنهادی)
                          </option>
                          <option value="mirror_remote">
                            جایگزینی کامل از سرور مقابل (تبدیل این سرور به آینه دقیق سرور مقابل)
                          </option>
                        </select>
                      </div>

                      {strategy === 'smart_merge' && (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                            قانون پیش‌فرض در زمان تضاد (برای مواردی که دستی انتخاب نشده)
                          </label>
                          <select
                            value={conflictPolicy}
                            onChange={(e) => setConflictPolicy(e.target.value as ConflictResolutionPolicy)}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                          >
                            <option value="newer_wins">نسخه جدیدتر مبنا باشد (بر اساس زمان آخرین ویرایش)</option>
                            <option value="local_wins">اولویت با نسخه این سرور</option>
                            <option value="remote_wins">اولویت با نسخه سرور مقابل</option>
                          </select>
                        </div>
                      )}
                    </div>

                    <div>
                      <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-2">
                        بخش‌های مشمول همگام‌سازی:
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        {SYNC_MODULE_OPTIONS.map((mod) => {
                          const checked = selectedModules.includes(mod.key);
                          return (
                            <label
                              key={mod.key}
                              className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-white dark:bg-slate-900 border-emerald-500 text-slate-900 dark:text-slate-100'
                                  : 'bg-slate-100/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleModule(mod.key)}
                                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                              />
                              <span className="truncate">{mod.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col gap-2.5 pt-1">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={respectTombstones}
                          onChange={(e) => setRespectTombstones(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <Trash2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>اعمال رکوردهای حذف‌شده (Tombstones) بین دو سرور</span>
                      </label>

                      <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={preserveNodeNetworkSettings}
                          onChange={(e) => setPreserveNodeNetworkSettings(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <ShieldCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>حفظ تنظیمات پروکسی تلگرام و هوش مصنوعی اختصاصی هر سرور (جلوگیری از بازنویسی تنظیمات فیلترشکن سرور ایران)</span>
                      </label>

                      {diffReport.sourceType === 'peer' && (
                        <label className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pushMergedToPeer}
                            onChange={(e) => setPushMergedToPeer(e.target.checked)}
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                          <span>ارسال نسخه ادغام‌شده نهایی به سرور مقابل (همگام‌سازی همزمان هر دو سرور)</span>
                        </label>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>قبل از اعمال تغییرات، بکاپ ایمنی خودکار روی سرور گرفته می‌شود.</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowApplyConfirm(true)}
                        disabled={applyingSync || selectedModules.length === 0}
                        className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-4 h-4" />
                        <span>تایید و اعمال همگام‌سازی</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Final Confirmation Modal */}
      {showApplyConfirm && diffReport && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
              <h4 className="text-sm font-black text-slate-900 dark:text-slate-100">
                تایید نهایی همگام‌سازی پایگاه‌داده
              </h4>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed tabular-nums">
              <p>
                عملیات{' '}
                <strong className="text-slate-900 dark:text-white">
                  {strategy === 'smart_merge' ? 'ادغام هوشمند دوطرفه' : 'جایگزینی کامل از سرور مقابل'}
                </strong>{' '}
                برای {toPersianDigits(selectedModules.length)} ماژول انتخاب‌شده اجرا خواهد شد.
              </p>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] space-y-1">
                <div>رکوردهای جدید سرور مقابل: {toPersianDigits(diffReport.totals.onlyRemote)} مورد</div>
                <div>رکوردهای جدید این سرور: {toPersianDigits(diffReport.totals.onlyLocal)} مورد</div>
                <div>
                  تضادها: {toPersianDigits(diffReport.totals.conflicts)} مورد
                  {manualOverrideCount > 0 ? ` (${toPersianDigits(manualOverrideCount)} انتخاب دستی)` : ''}
                </div>
                {preserveNodeNetworkSettings && (
                  <div className="text-blue-700 dark:text-blue-300">تنظیمات پروکسی اختصاصی سرور حفظ می‌شود.</div>
                )}
              </div>
              {pushMergedToPeer && diffReport.sourceType === 'peer' && (
                <p className="text-emerald-700 dark:text-emerald-300 font-bold">
                  نسخه نهایی ادغام‌شده بلافاصله به سرور مقابل ({diffReport.remoteMeta.label}) نیز ارسال و ثبت می‌شود.
                </p>
              )}
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                پیش از اعمال، یک بکاپ اضطراری کامل در آرشیو سرور ذخیره می‌شود.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowApplyConfirm(false)}
                disabled={applyingSync}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleApplyApprovedSync}
                disabled={applyingSync}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {applyingSync && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{applyingSync ? 'در حال اعمال...' : 'تایید و اجرا'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
