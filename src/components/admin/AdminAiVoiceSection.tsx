import React, { useState, useEffect, useRef, useMemo } from 'react';
import { StoreSettings, SavedAiProfile, Product, Customer, Invoice, StockMovement, AppUser, PdfQualityPreset, DEFAULT_PRINT_LAYOUT } from '../../types';
import { StorageService } from '../../utils/storage';
import { apiFetch } from '../../utils/authClient';
import { confirmAction } from '../../utils/confirmDialog';
import { formatPrice, toPersianDigits, toEnglishDigits } from '../../utils/jalali';
import { exportInvoicesToCsv } from '../../utils/csvExport';
import { PDF_QUALITY_PRESETS } from '../../utils/pdfPresets';
import { hasPhysicalGoods } from '../../utils/serviceHelper';
import { optimizeLogoDataUrl } from '../../utils/imageOptimize';
import { UsersManager } from '../UsersManager';
import { ActivityLogsViewer } from '../ActivityLogsViewer';
import { BackupManager } from '../BackupManager';
import { WarehouseSettingsManager } from '../WarehouseSettingsManager';
import { CategoryManagerModal } from '../CategoryManagerModal';
import { PrintLayoutCustomizer } from '../PrintLayoutCustomizer';
import { InvoiceShareLinkModal } from '../InvoiceShareLinkModal';
import { ThemeToggle } from '../ThemeToggle';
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
} from '../../utils/telegramService';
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

export function renderAdminAiVoiceSection(ctx: any) {
  const {
    activeSection,
    aiProfileNotice,
    aiSystemStatus,
    aiTestResult,
    audioFileInputRef,
    buildAiProfileDefaultLabel,
    canAccessFullAdmin,
    fetchAiStatus,
    handleDownloadTinyAsrModels,
    isDownloadingTinyAsr,
    tinyAsrNotice,
    file,
    formData,
    handleAnalyzeSampleText,
    handleCheckWebhookInfo,
    handleDeleteAiProfile,
    handleDeleteTelegramWebhook,
    handleRegisterTelegramWebhook,
    handleSave,
    handleSaveCurrentAiProfile,
    handleSelectAiProfile,
    handleTestAiConnection,
    handleToggleMicRecording,
    handleUploadTestAudio,
    isAnalyzingVoice,
    isLoadingAiStatus,
    isRecordingVoice,
    isSettingWebhook,
    isTestingAi,
    maskAiApiKeyPreview,
    model,
    newAiProfileLabel,
    products,
    recordingSeconds,
    setAiTestResult,
    setFormData,
    setNewAiProfileLabel,
    setShowAiApiKey,
    setTestVoiceText,
    setWebhookUrlInput,
    showAiApiKey,
    success,
    testVoiceText,
    voiceAnalysisResult,
    webhookStatus,
    webhookUrlInput,
  } = ctx;

  return (
    canAccessFullAdmin && activeSection === 'ai-voice' && (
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
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, aiVoiceInboundEnabled: e.target.checked }))}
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
                    {aiSystemStatus?.transcriptionModel
                      ? aiSystemStatus.transcriptionModel
                      : (formData.aiProvider || 'gemini') === 'gemini'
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
                      {formData.aiProfiles.map((prof: any) => {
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
                    onClick={() => setFormData((prev: any) => ({ ...prev, aiProvider: 'gemini', aiModel: 'gemini-4-hydrogen' }))}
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
                    onClick={() => setFormData((prev: any) => ({ ...prev, aiProvider: 'openai', aiModel: 'gpt-4o-mini' }))}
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
                    onClick={() => setFormData((prev: any) => ({ ...prev, aiProvider: 'custom', aiModel: 'custom-model' }))}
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
                          setFormData((prev: any) => ({ ...prev, aiApiKey: e.target.value }));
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
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, aiModel: e.target.value }))}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                    />
                    {(formData.aiProvider || 'gemini') === 'gemini' && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview'].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setFormData((prev: any) => ({ ...prev, aiModel: preset }))}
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
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, aiBaseUrl: e.target.value }))}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-left text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                    />
                    <span className="text-[10px] text-slate-400 mt-1 block">
                      برای Gemini خالی بگذارید. ویژه OpenAI پروکسی یا سرور محلی.
                    </span>
                  </div>
                </div>

                {/* Stage-1 Speech-to-Text Engine: Telegram TinyASR (en-fa.tzf) on VPS / Docker */}
                <div className="p-3.5 sm:p-4 rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-white dark:bg-slate-900 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <Mic className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <div>
                        <span className="font-bold text-xs text-slate-900 dark:text-slate-100 block">
                          موتور تبدیل گفتار به متن (مرحله اول — STT)
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          امکان استفاده از مدل محلی تلگرام (<code className="font-mono">en-fa.tzf</code>) روی سرور VPS / داکر بدون مصرف سهمیه API
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleDownloadTinyAsrModels}
                      disabled={isDownloadingTinyAsr}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition-colors shrink-0"
                    >
                      {isDownloadingTinyAsr ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>در حال دانلود مدل‌ها...</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" />
                          <span>دانلود مدل‌های TinyASR</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Engine Mode Buttons */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      {
                        id: 'gemini',
                        title: 'پیش‌فرض سرویس (Gemini / Whisper)',
                        desc: 'استفاده مستقیم از API انتخاب‌شده بالا',
                      },
                      {
                        id: 'tinyasr',
                        title: 'TinyASR تلگرام (en-fa محلی)',
                        desc: 'تبدیل ویس روی CPU سرور (همراه فالبک)',
                      },
                      {
                        id: 'auto',
                        title: 'خودکار (اولویت با TinyASR)',
                        desc: 'در صورت آماده بودن محلی، بدون هزینه',
                      },
                    ].map((opt) => {
                      const active = (formData.aiTranscriptionEngine || 'gemini') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setFormData((prev: any) => ({ ...prev, aiTranscriptionEngine: opt.id }))
                          }
                          className={`p-2.5 rounded-xl border text-right transition-colors cursor-pointer ${
                            active
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                              : 'border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="text-xs font-bold">{opt.title}</div>
                          <div className="text-[10px] opacity-80 mt-0.5">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Live TinyASR Readiness Row */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                    <div className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-1.5">
                      <span className="text-slate-500 dark:text-slate-400">باینری tinyasr</span>
                      <span className={`font-bold ${aiSystemStatus?.tinyAsr?.binaryFound ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {aiSystemStatus?.tinyAsr?.binaryFound ? 'نصب است' : 'ناموجود'}
                      </span>
                    </div>
                    <div className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-1.5">
                      <span className="text-slate-500 dark:text-slate-400">ابزار ffmpeg</span>
                      <span className={`font-bold ${aiSystemStatus?.tinyAsr?.ffmpegFound ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {aiSystemStatus?.tinyAsr?.ffmpegFound ? 'نصب است' : 'ناموجود'}
                      </span>
                    </div>
                    <div className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-1.5">
                      <span className="text-slate-500 dark:text-slate-400 font-mono">en-fa.tzf</span>
                      <span className={`font-bold ${aiSystemStatus?.tinyAsr?.modelExists ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {aiSystemStatus?.tinyAsr?.modelExists
                          ? `${((aiSystemStatus.tinyAsr.modelSizeBytes || 0) / (1024 * 1024)).toFixed(1)} MB`
                          : 'دانلود نشده'}
                      </span>
                    </div>
                    <div className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-1.5">
                      <span className="text-slate-500 dark:text-slate-400 font-mono">silero_vad</span>
                      <span className={`font-bold ${aiSystemStatus?.tinyAsr?.vadExists ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {aiSystemStatus?.tinyAsr?.vadExists
                          ? `${((aiSystemStatus.tinyAsr.vadSizeBytes || 0) / (1024 * 1024)).toFixed(1)} MB`
                          : 'دانلود نشده'}
                      </span>
                    </div>
                  </div>

                  {/* Language & Beam controls when TinyASR mode is active */}
                  {(formData.aiTranscriptionEngine === 'tinyasr' || formData.aiTranscriptionEngine === 'auto') && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                          زبان پیش‌فرض رونویسی TinyASR
                        </label>
                        <select
                          value={formData.aiTinyAsrLang || 'fa'}
                          onChange={(e) => setFormData((prev: any) => ({ ...prev, aiTinyAsrLang: e.target.value }))}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                        >
                          <option value="fa">فارسی (fa)</option>
                          <option value="en">انگلیسی (en)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                          دقت پردازش (Beam Width)
                        </label>
                        <select
                          value={Number(formData.aiTinyAsrBeam || 4)}
                          onChange={(e) => setFormData((prev: any) => ({ ...prev, aiTinyAsrBeam: Number(e.target.value) }))}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                        >
                          <option value={1}>۱ — سریع‌ترین (Greedy)</option>
                          <option value={2}>۲ — متعادل</option>
                          <option value={4}>۴ — دقیق (پیشنهادی)</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {tinyAsrNotice && (
                    <div
                      className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                        tinyAsrNotice.type === 'success'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                          : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                      }`}
                    >
                      {tinyAsrNotice.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <span>{tinyAsrNotice.message}</span>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    در حالت TinyASR، فقط مرحله <b>تبدیل ویس به متن</b> به‌صورت محلی روی VPS انجام می‌شود و استخراج کالا/تعداد/تطبیق با انبار توسط مدل متنی انتخاب‌شده در بالا انجام می‌گیرد. در صورت آماده نبودن سرور، به‌صورت خودکار به موتور جایگزین بازگشت داده می‌شود.
                  </p>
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
                    onChange={(e) => setFormData((prev: any) => ({ ...prev, aiCustomPrompt: e.target.value }))}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500 resize-y"
                  />
                </div>

                {/* Behavior Toggles */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 cursor-pointer text-xs text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={formData.aiVoiceAutoMatchProducts !== false}
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, aiVoiceAutoMatchProducts: e.target.checked }))}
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
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, aiVoiceRequireAdminApproval: e.target.checked }))}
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
                      onChange={(e) => setFormData((prev: any) => ({ ...prev, aiPlateOcrEnabled: e.target.checked }))}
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
                    onChange={(e) => setFormData((prev: any) => ({ ...prev, aiVoiceAllowedChatIds: e.target.value }))}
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
                                {voiceAnalysisResult.items.map((item: any, idx: any) => (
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
                    {aiSystemStatus.recentLogs.slice(0, 6).map((log: any) => (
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
          )
  );
}
