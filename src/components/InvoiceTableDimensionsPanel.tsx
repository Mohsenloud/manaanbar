import React, { useState } from 'react';
import {
  SlidersHorizontal,
  X,
  RotateCcw,
  Save,
  Check,
  MoveVertical,
  Columns,
  Type,
  Palette,
  Sparkles,
  Plus,
  Minus,
} from 'lucide-react';
import { PrintLayoutSettings, OPTIMAL_PRINT_LAYOUT } from '../types';
import { toPersianDigits } from '../utils/jalali';

interface InvoiceTableDimensionsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  layout: PrintLayoutSettings;
  onChangeLayout: (newLayout: PrintLayoutSettings) => void;
  onSaveAsDefault: () => void;
  onResetToDefault: () => void;
  pageSize?: 'a4' | 'a5';
  orientation?: 'portrait' | 'landscape';
  template?: 'standard' | 'simple' | 'official' | 'thermal';
}

export const InvoiceTableDimensionsPanel: React.FC<InvoiceTableDimensionsPanelProps> = ({
  isOpen,
  onClose,
  layout,
  onChangeLayout,
  onSaveAsDefault,
  onResetToDefault,
  pageSize = 'a4',
  orientation = 'portrait',
  template = 'standard',
}) => {
  const [activeTab, setActiveTab] = useState<'height' | 'fontSize' | 'width' | 'color'>('height');
  const [saveSuccess, setSaveSuccess] = useState(false);

  if (!isOpen) return null;

  const handleUpdate = (updates: Partial<PrintLayoutSettings>) => {
    onChangeLayout({
      ...layout,
      ...updates,
    });
  };

  const handleSave = () => {
    onSaveAsDefault();
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2500);
  };

  // Row height & spacing presets
  const applyHeightPreset = (preset: 'ultra-compact' | 'compact' | 'standard' | 'relaxed' | 'spacious') => {
    if (preset === 'ultra-compact') {
      handleUpdate({
        tableRowMinHeight: 22,
        tableRowPaddingY: 1,
        tableCellPaddingX: 5,
        compactMode: true,
      });
    } else if (preset === 'compact') {
      handleUpdate({
        tableRowMinHeight: 28,
        tableRowPaddingY: 3,
        tableCellPaddingX: 6,
        compactMode: false,
      });
    } else if (preset === 'standard') {
      handleUpdate({
        tableRowMinHeight: 36,
        tableRowPaddingY: 6,
        tableCellPaddingX: 8,
        compactMode: false,
      });
    } else if (preset === 'relaxed') {
      handleUpdate({
        tableRowMinHeight: 48,
        tableRowPaddingY: 11,
        tableCellPaddingX: 10,
        compactMode: false,
      });
    } else if (preset === 'spacious') {
      handleUpdate({
        tableRowMinHeight: 60,
        tableRowPaddingY: 16,
        tableCellPaddingX: 12,
        compactMode: false,
      });
    }
  };

  // Font size presets
  const applyFontPreset = (preset: 'small' | 'standard' | 'large' | 'xlarge') => {
    if (preset === 'small') {
      handleUpdate({
        tableBodySize: 9,
        tableHeaderSize: 9,
        baseFontSize: 10,
        totalsSize: 11,
        headerMetaSize: 9,
        headerTitleSize: 15,
        notesFontSize: 8,
      });
    } else if (preset === 'standard') {
      handleUpdate({
        tableBodySize: 11,
        tableHeaderSize: 11,
        baseFontSize: 12,
        totalsSize: 13,
        headerMetaSize: 11,
        headerTitleSize: 18,
        notesFontSize: 10,
      });
    } else if (preset === 'large') {
      handleUpdate({
        tableBodySize: 13,
        tableHeaderSize: 13,
        baseFontSize: 14,
        totalsSize: 15,
        headerMetaSize: 12,
        headerTitleSize: 20,
        notesFontSize: 11,
      });
    } else if (preset === 'xlarge') {
      handleUpdate({
        tableBodySize: 15,
        tableHeaderSize: 15,
        baseFontSize: 16,
        totalsSize: 17,
        headerMetaSize: 13,
        headerTitleSize: 22,
        notesFontSize: 12,
      });
    }
  };

  const scaleAllFonts = (delta: number) => {
    handleUpdate({
      tableBodySize: Math.min(18, Math.max(8, (layout.tableBodySize || 11) + delta)),
      tableHeaderSize: Math.min(18, Math.max(8, (layout.tableHeaderSize || 11) + delta)),
      baseFontSize: Math.min(18, Math.max(8, (layout.baseFontSize || 12) + delta)),
      totalsSize: Math.min(22, Math.max(9, (layout.totalsSize || 13) + delta)),
      headerMetaSize: Math.min(16, Math.max(8, (layout.headerMetaSize || 11) + delta)),
      headerTitleSize: Math.min(28, Math.max(11, (layout.headerTitleSize || 18) + delta)),
      notesFontSize: Math.min(15, Math.max(7, (layout.notesFontSize || 10) + delta)),
    });
  };

  // Color theme presets
  const applyColorPreset = (preset: 'white' | 'slate' | 'mint' | 'blue' | 'amber' | 'dark-header') => {
    const zebraWhite = '#ffffff';
    if (preset === 'white') {
      handleUpdate({
        pageBgColor: '#ffffff',
        tableHeaderBg: '#ffffff',
        tableHeaderTextColor: '#0f172a',
        tableBodyBg: '#ffffff',
        tableZebraBg: zebraWhite,
        tableZebraStriping: false,
        tableBorderColor: '#cbd5e1',
        themeColor: '#0f172a',
      });
    } else if (preset === 'slate') {
      handleUpdate({
        pageBgColor: '#ffffff',
        tableHeaderBg: '#f1f5f9',
        tableHeaderTextColor: '#0f172a',
        tableBodyBg: '#ffffff',
        tableZebraBg: zebraWhite,
        tableZebraStriping: false,
        tableBorderColor: '#cbd5e1',
        themeColor: '#0f172a',
      });
    } else if (preset === 'mint') {
      handleUpdate({
        pageBgColor: '#ffffff',
        tableHeaderBg: '#dcfce7',
        tableHeaderTextColor: '#064e3b',
        tableBodyBg: '#ffffff',
        tableZebraBg: zebraWhite,
        tableZebraStriping: false,
        tableBorderColor: '#86efac',
        themeColor: '#059669',
      });
    } else if (preset === 'blue') {
      handleUpdate({
        pageBgColor: '#ffffff',
        tableHeaderBg: '#dbeafe',
        tableHeaderTextColor: '#1e3a8a',
        tableBodyBg: '#ffffff',
        tableZebraBg: zebraWhite,
        tableZebraStriping: false,
        tableBorderColor: '#93c5fd',
        themeColor: '#1d4ed8',
      });
    } else if (preset === 'amber') {
      handleUpdate({
        pageBgColor: '#ffffff',
        tableHeaderBg: '#fef3c7',
        tableHeaderTextColor: '#78350f',
        tableBodyBg: '#ffffff',
        tableZebraBg: zebraWhite,
        tableZebraStriping: false,
        tableBorderColor: '#fde047',
        themeColor: '#b45309',
      });
    } else if (preset === 'dark-header') {
      handleUpdate({
        pageBgColor: '#ffffff',
        tableHeaderBg: '#1e293b',
        tableHeaderTextColor: '#ffffff',
        tableBodyBg: '#ffffff',
        tableZebraBg: zebraWhite,
        tableZebraStriping: false,
        tableBorderColor: '#475569',
        themeColor: '#0f172a',
      });
    }
  };

  const applyOptimalColumnWidths = () => {
    handleUpdate({
      colWidthIndex: OPTIMAL_PRINT_LAYOUT.colWidthIndex,
      colWidthCode: OPTIMAL_PRINT_LAYOUT.colWidthCode,
      colWidthQty: OPTIMAL_PRINT_LAYOUT.colWidthQty,
      colWidthUnit: OPTIMAL_PRINT_LAYOUT.colWidthUnit,
      colWidthPrice: OPTIMAL_PRINT_LAYOUT.colWidthPrice,
      colWidthDiscount: OPTIMAL_PRINT_LAYOUT.colWidthDiscount,
      colWidthTotal: OPTIMAL_PRINT_LAYOUT.colWidthTotal,
    });
  };

  const currentMinHeight = layout.tableRowMinHeight || 34;
  const currentPaddingY = layout.tableRowPaddingY ?? 6;
  const currentPaddingX = layout.tableCellPaddingX ?? 8;
  const currentSigHeight = layout.signatureBoxHeight ?? 55;
  const currentTableBodySize = layout.tableBodySize || 11;

  return (
    <div
      className="no-print bg-slate-900 border-b border-slate-700/90 text-white shadow-xl animate-in slide-in-from-top-2 duration-150 relative z-30"
      dir="rtl"
    >
      <div className="max-w-5xl mx-auto px-3 sm:px-5 py-2.5 space-y-2.5">
        {/* Compact Sticky Top Bar: Title + Tabs + Save / Reset / Close */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5 flex-wrap">
                <span>تنظیمات ابعاد، فونت و رنگ</span>
                <span className="text-[10px] text-emerald-300 bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-500/30 font-medium">
                  {pageSize.toUpperCase()} {orientation === 'portrait' ? 'عمودی' : 'افقی'}
                </span>
              </h4>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleSave}
              className={`flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer ${
                saveSuccess
                  ? 'bg-emerald-600 border-emerald-400 text-white'
                  : 'bg-emerald-600/25 border-emerald-500/40 text-emerald-300 hover:bg-emerald-600 hover:text-white'
              }`}
              title="ذخیره این تنظیمات به عنوان پیش‌فرض برای تمام فاکتورها"
            >
              {saveSuccess ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saveSuccess ? 'ذخیره شد' : 'ذخیره پیش‌فرض'}</span>
            </button>

            <button
              type="button"
              onClick={onResetToDefault}
              className="flex items-center gap-1 text-[11px] text-slate-300 hover:text-white px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer border border-slate-700"
              title="بازنشانی تنظیمات به حالت استاندارد"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">بازنشانی</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              title="بستن پنل تنظیمات"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('height')}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all cursor-pointer text-[11px] sm:text-xs font-bold ${
              activeTab === 'height'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <MoveVertical className="w-3.5 h-3.5 shrink-0" />
            <span>ابعاد و فاصله‌ها</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('fontSize')}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all cursor-pointer text-[11px] sm:text-xs font-bold ${
              activeTab === 'fontSize'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Type className="w-3.5 h-3.5 shrink-0" />
            <span>فونت و خوانایی</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('width')}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all cursor-pointer text-[11px] sm:text-xs font-bold ${
              activeTab === 'width'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Columns className="w-3.5 h-3.5 shrink-0" />
            <span>ستون‌ها و عرض</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('color')}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all cursor-pointer text-[11px] sm:text-xs font-bold ${
              activeTab === 'color'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Palette className="w-3.5 h-3.5 shrink-0" />
            <span>رنگ و کادر جدول</span>
          </button>
        </div>

        {/* Scrollable Compact Controls Area (keeps live invoice preview visible below!) */}
        <div className="max-h-[36vh] sm:max-h-[40vh] overflow-y-auto pl-1 space-y-3">
          {/* ========================================================= */}
          {/* TAB 1: ROW HEIGHT, PADDING & BLOCK SPACING                */}
          {/* ========================================================= */}
          {activeTab === 'height' && (
            <div className="space-y-3">
              {/* Quick Height Presets + Section/Visibility Toggles */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-slate-400 font-bold">چگالی ردیف‌ها:</span>
                  {[
                    { id: 'ultra-compact', label: 'فوق‌فشرده (۲۲px)', h: 22 },
                    { id: 'compact', label: 'فشرده (۲۸px)', h: 28 },
                    { id: 'standard', label: 'استاندارد (۳۶px)', h: 36 },
                    { id: 'relaxed', label: 'جادار (۴۸px)', h: 48 },
                    { id: 'spacious', label: 'خیلی باز (۶۰px)', h: 60 },
                  ].map((p) => {
                    const isActive = currentMinHeight === p.h;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyHeightPreset(p.id as any)}
                        className={`px-2 py-1 text-[11px] rounded-lg border font-bold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                {/* Quick Structural Toggles */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleUpdate({ compactMode: !layout.compactMode })}
                    className={`px-2 py-1 text-[11px] rounded-lg border font-bold cursor-pointer transition-colors ${
                      layout.compactMode
                        ? 'bg-amber-600/30 text-amber-300 border-amber-500/60'
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    حالت فشرده: {layout.compactMode ? 'فعال' : 'خاموش'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdate({ showSignaturesBlock: layout.showSignaturesBlock === false })}
                    className={`px-2 py-1 text-[11px] rounded-lg border font-bold cursor-pointer transition-colors ${
                      layout.showSignaturesBlock !== false
                        ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/50'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    کادر امضا: {layout.showSignaturesBlock !== false ? 'نمایش' : 'مخفی'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdate({ showTermsBlock: layout.showTermsBlock === false })}
                    className={`px-2 py-1 text-[11px] rounded-lg border font-bold cursor-pointer transition-colors ${
                      layout.showTermsBlock !== false
                        ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/50'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    شروط پایین: {layout.showTermsBlock !== false ? 'نمایش' : 'مخفی'}
                  </button>
                </div>
              </div>

              {/* Controls Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 bg-slate-950/70 p-3 rounded-xl border border-slate-800">
                {/* 1. Row Min Height */}
                <div className="space-y-1.5 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-slate-200">ارتفاع ردیف‌ها:</span>
                    <span className="font-mono font-bold text-emerald-400">{toPersianDigits(currentMinHeight)} px</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const nextH = Math.max(18, currentMinHeight - 2);
                        const nextPy = Math.max(0, Math.min(22, Math.round((nextH - 18) * 0.35)));
                        handleUpdate({ tableRowMinHeight: nextH, tableRowPaddingY: nextPy });
                      }}
                      className="w-6 h-6 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-bold cursor-pointer shrink-0"
                    >
                      -
                    </button>
                    <input
                      type="range"
                      min={18}
                      max={85}
                      step={1}
                      value={currentMinHeight}
                      onChange={(e) => {
                        const nextH = Number(e.target.value);
                        const nextPy = Math.max(0, Math.min(22, Math.round((nextH - 18) * 0.35)));
                        handleUpdate({ tableRowMinHeight: nextH, tableRowPaddingY: nextPy });
                      }}
                      className="flex-1 accent-emerald-500 cursor-pointer h-1.5 bg-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const nextH = Math.min(85, currentMinHeight + 2);
                        const nextPy = Math.max(0, Math.min(22, Math.round((nextH - 18) * 0.35)));
                        handleUpdate({ tableRowMinHeight: nextH, tableRowPaddingY: nextPy });
                      }}
                      className="w-6 h-6 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-bold cursor-pointer shrink-0"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* 2. Vertical Padding */}
                <div className="space-y-1.5 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-slate-200">فاصله عمودی سلول:</span>
                    <span className="font-mono font-bold text-emerald-400">{toPersianDigits(currentPaddingY)} px</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleUpdate({ tableRowPaddingY: Math.max(0, currentPaddingY - 1) })}
                      className="w-6 h-6 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-bold cursor-pointer shrink-0"
                    >
                      -
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={26}
                      step={1}
                      value={currentPaddingY}
                      onChange={(e) => handleUpdate({ tableRowPaddingY: Number(e.target.value) })}
                      className="flex-1 accent-emerald-500 cursor-pointer h-1.5 bg-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => handleUpdate({ tableRowPaddingY: Math.min(26, currentPaddingY + 1) })}
                      className="w-6 h-6 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-bold cursor-pointer shrink-0"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* 3. Horizontal Padding */}
                <div className="space-y-1.5 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-slate-200">فاصله افقی سلول:</span>
                    <span className="font-mono font-bold text-emerald-400">{toPersianDigits(currentPaddingX)} px</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleUpdate({ tableCellPaddingX: Math.max(1, currentPaddingX - 1) })}
                      className="w-6 h-6 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-bold cursor-pointer shrink-0"
                    >
                      -
                    </button>
                    <input
                      type="range"
                      min={1}
                      max={24}
                      step={1}
                      value={currentPaddingX}
                      onChange={(e) => handleUpdate({ tableCellPaddingX: Number(e.target.value) })}
                      className="flex-1 accent-emerald-500 cursor-pointer h-1.5 bg-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => handleUpdate({ tableCellPaddingX: Math.min(24, currentPaddingX + 1) })}
                      className="w-6 h-6 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-bold cursor-pointer shrink-0"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* 4. Signature Box Height */}
                <div className="space-y-1.5 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-slate-200">ارتفاع کادر امضا:</span>
                    <span className="font-mono font-bold text-emerald-400">{toPersianDigits(currentSigHeight)} px</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleUpdate({ signatureBoxHeight: Math.max(30, currentSigHeight - 5) })}
                      className="w-6 h-6 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-bold cursor-pointer shrink-0"
                    >
                      -
                    </button>
                    <input
                      type="range"
                      min={30}
                      max={120}
                      step={5}
                      value={currentSigHeight}
                      onChange={(e) => handleUpdate({ signatureBoxHeight: Number(e.target.value) })}
                      className="flex-1 accent-emerald-500 cursor-pointer h-1.5 bg-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => handleUpdate({ signatureBoxHeight: Math.min(120, currentSigHeight + 5) })}
                      className="w-6 h-6 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-bold cursor-pointer shrink-0"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB 2: FONT SIZE & TYPOGRAPHY CONTROLS                    */}
          {/* ========================================================= */}
          {activeTab === 'fontSize' && (
            <div className="space-y-3">
              {/* Quick Font Presets & Global +/- Stepper */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-slate-400 font-bold">اندازه قلم پیشنهادی:</span>
                  {[
                    { id: 'small', label: 'ریز (۹px)', size: 9 },
                    { id: 'standard', label: 'استاندارد (۱۱px)', size: 11 },
                    { id: 'large', label: 'درشت (۱۳px)', size: 13 },
                    { id: 'xlarge', label: 'خیلی درشت (۱۵px)', size: 15 },
                  ].map((fp) => {
                    const isActive = currentTableBodySize === fp.size;
                    return (
                      <button
                        key={fp.id}
                        type="button"
                        onClick={() => applyFontPreset(fp.id as any)}
                        className={`px-2.5 py-1 text-[11px] rounded-lg border font-bold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                        }`}
                      >
                        {fp.label}
                      </button>
                    );
                  })}
                </div>

                {/* Synchronized Global Scale Buttons */}
                <div className="flex items-center gap-1 bg-slate-950 px-2 py-1 rounded-lg border border-slate-800">
                  <span className="text-[10px] text-slate-400 font-bold ml-1">کل فونت‌ها:</span>
                  <button
                    type="button"
                    onClick={() => scaleAllFonts(-1)}
                    className="flex items-center gap-0.5 px-2 py-0.5 bg-slate-800 hover:bg-slate-700 rounded text-[11px] font-bold text-slate-200 cursor-pointer"
                    title="کوچک‌تر کردن هماهنگ تمام فونت‌های فاکتور"
                  >
                    <Minus className="w-3 h-3" />
                    <span>ریزتر</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => scaleAllFonts(1)}
                    className="flex items-center gap-0.5 px-2 py-0.5 bg-slate-800 hover:bg-slate-700 rounded text-[11px] font-bold text-emerald-300 cursor-pointer"
                    title="بزرگ‌تر کردن هماهنگ تمام فونت‌های فاکتور"
                  >
                    <Plus className="w-3 h-3" />
                    <span>درشت‌تر</span>
                  </button>
                </div>
              </div>

              {/* Font Sliders Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 bg-slate-950/70 p-3 rounded-xl border border-slate-800">
                {[
                  { key: 'tableBodySize' as const, label: 'متن اقلام جدول', val: layout.tableBodySize || 11, min: 8, max: 18 },
                  { key: 'tableHeaderSize' as const, label: 'سرستون جدول', val: layout.tableHeaderSize || 11, min: 8, max: 18 },
                  { key: 'baseFontSize' as const, label: 'فونت کلی فاکتور', val: layout.baseFontSize || 12, min: 8, max: 18 },
                  { key: 'headerTitleSize' as const, label: 'نام فروشگاه و عنوان', val: layout.headerTitleSize || 18, min: 11, max: 28 },
                  { key: 'headerMetaSize' as const, label: 'مشخصات خریدار و تاریخ', val: layout.headerMetaSize || 11, min: 8, max: 16 },
                  { key: 'totalsSize' as const, label: 'مبالغ جمع و مانده', val: layout.totalsSize || 13, min: 9, max: 22 },
                  { key: 'notesFontSize' as const, label: 'توضیحات و پاورقی', val: layout.notesFontSize || 10, min: 7, max: 15 },
                ].map((item) => (
                  <div key={item.key} className="space-y-1.5 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-slate-200">{item.label}:</span>
                      <span className="font-mono font-bold text-emerald-400">{toPersianDigits(item.val)} px</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleUpdate({ [item.key]: Math.max(item.min, item.val - 1) })}
                        className="w-6 h-6 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-bold cursor-pointer shrink-0"
                      >
                        -
                      </button>
                      <input
                        type="range"
                        min={item.min}
                        max={item.max}
                        step={1}
                        value={item.val}
                        onChange={(e) => handleUpdate({ [item.key]: Number(e.target.value) })}
                        className="flex-1 accent-emerald-500 cursor-pointer h-1.5 bg-slate-700 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdate({ [item.key]: Math.min(item.max, item.val + 1) })}
                        className="w-6 h-6 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-bold cursor-pointer shrink-0"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB 3: COLUMN WIDTHS & VISIBILITY CONTROLS                */}
          {/* ========================================================= */}
          {activeTab === 'width' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/70 p-2.5 rounded-xl border border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleUpdate({ showItemDiscountCol: layout.showItemDiscountCol === false })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                      layout.showItemDiscountCol !== false
                        ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/60 hover:bg-emerald-600/30'
                        : 'bg-rose-950/50 text-rose-300 border-rose-700/60 hover:bg-rose-900/50'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${layout.showItemDiscountCol !== false ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                    <span>{layout.showItemDiscountCol !== false ? 'ستون تخفیف: نمایش' : 'ستون تخفیف: حذف‌شده'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdate({ showItemCodeCol: layout.showItemCodeCol === false })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                      layout.showItemCodeCol !== false
                        ? 'bg-slate-800 text-slate-200 border-slate-600 hover:bg-slate-700'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${layout.showItemCodeCol !== false ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                    <span>{layout.showItemCodeCol !== false ? 'کد کالا: نمایش' : 'کد کالا: حذف'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdate({ showItemUnitCol: layout.showItemUnitCol === false })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                      layout.showItemUnitCol !== false
                        ? 'bg-slate-800 text-slate-200 border-slate-600 hover:bg-slate-700'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${layout.showItemUnitCol !== false ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                    <span>{layout.showItemUnitCol !== false ? 'واحد: نمایش' : 'واحد: حذف'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdate({ showStoreLogo: layout.showStoreLogo === false })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                      layout.showStoreLogo !== false
                        ? 'bg-slate-800 text-slate-200 border-slate-600 hover:bg-slate-700'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${layout.showStoreLogo !== false ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                    <span>{layout.showStoreLogo !== false ? 'لوگو: نمایش' : 'لوگو: حذف'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={applyOptimalColumnWidths}
                  className="text-[11px] font-bold text-emerald-300 bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-500/40 px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                  title="تنظیم خودکار عرض ستون‌ها بر اساس تناسب استاندارد فاکتور"
                >
                  <Sparkles className="w-3 h-3 text-emerald-400" />
                  <span>تناسب خودکار ستون‌ها</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {[
                  { key: 'colWidthIndex' as const, label: 'ستون ردیف', val: layout.colWidthIndex, min: 25, max: 70, step: 2, disabled: false },
                  { key: 'colWidthCode' as const, label: 'ستون کد کالا', val: layout.colWidthCode, min: 40, max: 140, step: 5, disabled: layout.showItemCodeCol === false },
                  { key: 'colWidthQty' as const, label: 'ستون تعداد', val: layout.colWidthQty, min: 35, max: 120, step: 5, disabled: false },
                  { key: 'colWidthUnit' as const, label: 'ستون واحد', val: layout.colWidthUnit, min: 35, max: 100, step: 5, disabled: layout.showItemUnitCol === false },
                  { key: 'colWidthPrice' as const, label: 'قیمت واحد', val: layout.colWidthPrice, min: 60, max: 200, step: 5, disabled: false },
                  { key: 'colWidthDiscount' as const, label: 'ستون تخفیف', val: layout.colWidthDiscount, min: 40, max: 150, step: 5, disabled: layout.showItemDiscountCol === false },
                  { key: 'colWidthTotal' as const, label: 'مبلغ کل سطر', val: layout.colWidthTotal, min: 90, max: 260, step: 5, disabled: false },
                ].map((col) => (
                  <div
                    key={col.key}
                    className={`space-y-1.5 bg-slate-950/70 p-2.5 rounded-lg border ${
                      col.disabled ? 'border-slate-800/60 opacity-50' : 'border-slate-800'
                    }`}
                  >
                    <div className="flex justify-between items-center text-xs gap-1">
                      <span className="font-bold text-slate-200">{col.label}:</span>
                      <span className="font-mono font-bold text-emerald-400">{toPersianDigits(col.val)} px</span>
                    </div>
                    <input
                      type="range"
                      min={col.min}
                      max={col.max}
                      step={col.step}
                      disabled={col.disabled}
                      value={col.val}
                      onChange={(e) => handleUpdate({ [col.key]: Number(e.target.value) })}
                      className="w-full accent-emerald-500 cursor-pointer h-1.5 bg-slate-700 rounded-lg disabled:cursor-not-allowed"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB 4: BACKGROUND, THEME & BORDER CONTROLS                */}
          {/* ========================================================= */}
          {activeTab === 'color' && (
            <div className="space-y-3">
              {/* Quick Color Presets & Border Styles */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-slate-400 font-bold">پالت رنگی:</span>
                  {[
                    { id: 'white', label: 'سفید رسمی', dot: 'bg-white' },
                    { id: 'slate', label: 'کلاسیک طوسی', dot: 'bg-slate-300' },
                    { id: 'mint', label: 'سبز ملایم', dot: 'bg-emerald-300' },
                    { id: 'blue', label: 'آبی شرکتی', dot: 'bg-blue-300' },
                    { id: 'amber', label: 'کرم طلایی', dot: 'bg-amber-300' },
                    { id: 'dark-header', label: 'سرستون تیره', dot: 'bg-slate-800' },
                  ].map((cp) => (
                    <button
                      key={cp.id}
                      type="button"
                      onClick={() => applyColorPreset(cp.id as any)}
                      className="flex items-center gap-1.5 px-2 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-slate-200 transition-colors cursor-pointer font-bold"
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${cp.dot} border border-slate-400 shrink-0`} />
                      <span>{cp.label}</span>
                    </button>
                  ))}
                </div>

                {/* Border Style & Width */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { id: 'bordered', label: 'کادر کامل' },
                    { id: 'modern', label: 'خط افقی' },
                    { id: 'minimal', label: 'مینیمال' },
                  ].map((bs) => (
                    <button
                      key={bs.id}
                      type="button"
                      onClick={() => handleUpdate({ tableBorderStyle: bs.id as any })}
                      className={`px-2 py-1 text-[11px] rounded-lg border font-bold cursor-pointer transition-colors ${
                        (layout.tableBorderStyle || 'bordered') === bs.id
                          ? 'bg-emerald-600 text-white border-emerald-500'
                          : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      {bs.label}
                    </button>
                  ))}
                  <div className="flex items-center bg-slate-950 rounded-lg border border-slate-800 p-0.5">
                    {[0.5, 1, 1.5, 2].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => handleUpdate({ tableBorderWidth: w })}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                          (layout.tableBorderWidth ?? 1) === w
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {toPersianDigits(w)}px
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Colors Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 bg-slate-950/70 p-3 rounded-xl border border-slate-800">
                {[
                  {
                    key: 'tableHeaderBg' as const,
                    label: 'پس‌زمینه سرستون جدول',
                    val: layout.tableHeaderBg || '#f1f5f9',
                    swatches: ['#ffffff', '#f1f5f9', '#e2e8f0', '#dcfce7', '#dbeafe', '#fef3c7', '#1e293b'],
                  },
                  {
                    key: 'tableHeaderTextColor' as const,
                    label: 'رنگ متن سرستون‌ها',
                    val: layout.tableHeaderTextColor || '#0f172a',
                    swatches: ['#0f172a', '#ffffff', '#064e3b', '#1e3a8a', '#78350f', '#475569'],
                  },
                  {
                    key: 'tableBodyBg' as const,
                    label: 'پس‌زمینه ردیف‌های جدول',
                    val: layout.tableBodyBg || '#ffffff',
                    swatches: ['#ffffff', '#f8fafc', '#f1f5f9', '#fefce8', '#f0fdf4', '#eff6ff'],
                  },
                  {
                    key: 'pageBgColor' as const,
                    label: 'پس‌زمینه کل برگه',
                    val: layout.pageBgColor || '#ffffff',
                    swatches: ['#ffffff', '#fafaf9', '#f8fafc', '#f1f5f9', '#fefce8'],
                  },
                  {
                    key: 'tableBorderColor' as const,
                    label: 'رنگ خطوط و کادر جدول',
                    val: layout.tableBorderColor || '#cbd5e1',
                    swatches: ['#cbd5e1', '#94a3b8', '#64748b', '#000000', '#93c5fd', '#86efac'],
                  },
                  {
                    key: 'themeColor' as const,
                    label: 'رنگ خطوط سربرگ و تیتر',
                    val: layout.themeColor || '#0f172a',
                    swatches: ['#0f172a', '#059669', '#1d4ed8', '#7c3aed', '#b45309', '#000000'],
                  },
                ].map((cItem) => (
                  <div key={cItem.key} className="space-y-1.5 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-slate-200">{cItem.label}:</span>
                      <span className="font-mono text-[10px] text-slate-400">{cItem.val}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={cItem.val}
                        onChange={(e) => handleUpdate({ [cItem.key]: e.target.value })}
                        className="w-8 h-7 bg-slate-800 border border-slate-700 rounded cursor-pointer p-0.5 shrink-0"
                      />
                      <div className="flex items-center gap-1 flex-wrap">
                        {cItem.swatches.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => handleUpdate({ [cItem.key]: c })}
                            className="w-4 h-4 rounded border border-slate-600 cursor-pointer hover:scale-110 transition-transform"
                            style={{ backgroundColor: c }}
                            title={c}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
