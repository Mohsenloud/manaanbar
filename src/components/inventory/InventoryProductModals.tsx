import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Product, ProductVariant, StockMovement, StoreSettings, AppUser, Invoice, ExitSlipData, InboundReceipt, InboundReceiptItem, InboundReceiptVerificationUpdates, PurchaseInvoice, DirectTransfer, Customer } from '../../types';
import { toPersianDigits, toEnglishDigits, getCurrentJalaliDate, getCurrentJalaliTime, formatPrice, formatNumber, formatThousands } from '../../utils/jalali';
import { StorageService, canUserViewBuyPrices, normalizeCategoryName, categoryKey } from '../../utils/storage';
import { isReadOnlyUser, isWarehouseUser, canUserOperateWarehouseVouchers } from '../../utils/permissions';
import { exportProductsToExcel, exportExitSlipsListToExcel } from '../../utils/excelHelper';
import { ExcelImportModal } from '../ExcelImportModal';
import { ExitSlipModal } from '../ExitSlipModal';
import { ExitSlipDeliveryModal, ExitSlipDeliverySavePayload } from '../ExitSlipDeliveryModal';
import { ExitSlipDetailsModal } from '../ExitSlipDetailsModal';
import { CustomerExportModal } from '../CustomerExportModal';
import { InboundReceiptsList } from '../InboundReceiptsList';
import { DirectTransfersList } from '../DirectTransfersList';
import { CategoryManagerModal } from '../CategoryManagerModal';
import { ProductDetailsModal } from '../ProductDetailsModal';
import { ProductModal } from '../ProductModal';
import { WarehouseStatsModal } from '../WarehouseStatsModal';
import { SmartPagination, paginateArray } from '../SmartPagination';
import { autoSendExitSlipReportToTelegram } from '../../utils/telegramService';
import { hasPhysicalGoods } from '../../utils/serviceHelper';
import { getExitSlipItemProgress } from '../../utils/exitSlipHelper';
import { confirmAction } from '../../utils/confirmDialog';
import { compareExitSlipItemsDesc, compareStockMovementsDesc } from '../../utils/voucherSort';
import { ErrorBoundary } from '../ErrorBoundary';
import { NumericInput } from '../NumericInput';
import { 
  Plus, 
  Search, 
  AlertTriangle, 
  ArrowDownRight, 
  ArrowUpLeft, 
  ArrowLeftRight,
  Edit3, 
  Trash2, 
  History, 
  PackageCheck, 
  Boxes,
  Filter,
  CheckCircle2,
  X,
  Printer,
  FileText,
  Clock,
  Truck,
  AlertCircle,
  Eye,
  Check,
  Layers,
  FileSpreadsheet,
  Download,
  Upload,
  Sparkles,
  SlidersHorizontal,
  Barcode,
  RefreshCw,
  Hash,
  FolderTree,
  Tag,
  BarChart3,
  ChevronDown
} from 'lucide-react';
import {
  generateNextProductCode,
  generateProductBarcode,
  generateVariantCode,
  generateVariantBarcode,
} from '../../utils/codeGenerator';

export function renderInventoryProductModals(ctx: any) {
  const {
    adjustNote,
    adjustQuantity,
    adjustType,
    adjustingProduct,
    canMutateInventory,
    categories,
    currentTargetStock,
    currentUser,
    diff,
    editingProduct,
    exactStockTarget,
    handleAddQuickVariant,
    handleRegenerateCode,
    handleRemoveVariant,
    handleSaveProductForm,
    handleSubmitStockAdjust,
    handleToggleHasVariants,
    handleUpdateVariantField,
    hasVars,
    isProductModalOpen,
    isVariantModalOpen,
    nextBarcode,
    nextCode,
    onDeleteProduct,
    productToDelete,
    products,
    selectedVariantId,
    setAdjustNote,
    setAdjustQuantity,
    setAdjustType,
    setAdjustingProduct,
    setEditingProduct,
    setExactStockTarget,
    setIsCategoryModalOpen,
    setIsProductModalOpen,
    setIsVariantModalOpen,
    setProductToDelete,
    setSelectedVariantId,
    settings,
    updated,
  } = ctx;

  return (
    <>
      {canMutateInventory && isProductModalOpen && editingProduct && (
        <ProductModal
          product={editingProduct}
          categories={categories}
          currency={settings.currency}
          isAdmin={canUserViewBuyPrices(currentUser)}
          onSave={handleSaveProductForm}
          onClose={() => setIsProductModalOpen(false)}
          onRegenerateCode={handleRegenerateCode}
          onOpenCategoryManager={() => setIsCategoryModalOpen(true)}
          onOpenVariantManager={() => setIsVariantModalOpen(true)}
          onUpdateProduct={(updated) => {
            // برای کالای جدید هنگام تغییر دسته‌بندی، کد کالا به صورت خودکار بر اساس کد دسته جدید بروزرسانی شود
            if (!updated.id && editingProduct && updated.category !== editingProduct.category) {
              const autoPrevCode = generateNextProductCode(products, editingProduct.category, categories);
              if (!updated.code || updated.code.trim() === autoPrevCode) {
                const nextCode = generateNextProductCode(products, updated.category, categories);
                const nextBarcode = generateProductBarcode(nextCode, products);
                setEditingProduct({ ...updated, code: nextCode, barcode: nextBarcode });
                return;
              }
            }
            setEditingProduct(updated);
          }}
          onToggleHasVariants={handleToggleHasVariants}
        />
      )}

      {/* SUB-MODAL: MANAGE PRODUCT VARIANTS (پنجره اختصاصی مدیریت تنوع‌های کالا) */}
      {canMutateInventory && isVariantModalOpen && editingProduct && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="shrink-0 bg-gradient-to-r from-purple-900 to-indigo-900 text-white px-4 sm:px-6 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-purple-800/80 text-purple-200 flex items-center justify-center shrink-0 border border-purple-700">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-sm">مدیریت تنوع کالا (رنگ، مدل، سایز)</h3>
                  <div className="text-[11px] text-purple-200 flex items-center gap-1">
                    <span>کالا:</span>
                    <span className="font-bold text-white">{editingProduct.name || 'بدون نام'}</span>
                    <span className="text-purple-300">({toPersianDigits((editingProduct.variants || []).length)} تنوع)</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsVariantModalOpen(false)}
                className="text-purple-300 hover:text-white p-1 rounded-lg hover:bg-purple-800/50 transition-colors cursor-pointer"
                title="بستن و بازگشت به فرم کالا"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Content (Scrollable) */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* Quick color additions */}
              <div className="bg-purple-50/70 dark:bg-purple-950/45 p-3 rounded-2xl border border-purple-100 dark:border-purple-900/50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-purple-900 dark:text-purple-200 font-bold flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                    <span>افزودن سریع رنگ‌های پرکاربرد:</span>
                  </span>
                  <span className="text-[10px] text-purple-700 dark:text-purple-300 font-medium">با یک کلیک اضافه کنید</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {['طوسی', 'قرمز', 'سبز', 'زرد', 'آبی', 'مشکی', 'سفید', 'نچرال'].map((color) => {
                    const exists = (editingProduct.variants || []).some((v: any) => v.name.trim() === color);
                    return (
                      <button
                        key={color}
                        type="button"
                        disabled={exists}
                        onClick={() => handleAddQuickVariant(color)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                          exists
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700/80 cursor-not-allowed'
                            : 'bg-white dark:bg-slate-900 text-purple-900 dark:text-purple-200 border border-purple-200 dark:border-purple-800/70 hover:bg-purple-100 dark:hover:bg-purple-900/60 hover:border-purple-300 dark:hover:border-purple-700 cursor-pointer shadow-2xs active:scale-95'
                        }`}
                      >
                        + {color}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Variant Form */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  id="custom-variant-name-input"
                  placeholder="نام تنوع دلخواه (مثلاً: مدل Pro، سایز XL، رنگ خاکی)..."
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const val = (e.target as HTMLInputElement).value.trim();
                      if (val) {
                        handleAddQuickVariant(val);
                        (e.target as HTMLInputElement).value = '';
                      }
                    }
                  }}
                  className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3.5 py-2 text-xs outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20"
                />
                <button
                  type="button"
                  onClick={() => {
                    const inp = document.getElementById('custom-variant-name-input') as HTMLInputElement;
                    if (inp && inp.value.trim()) {
                      handleAddQuickVariant(inp.value.trim());
                      inp.value = '';
                    }
                  }}
                  className="px-3.5 py-2 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer shadow-xs active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                  <span>افزودن</span>
                </button>
              </div>

              {/* Variants List: Desktop Table + Mobile Cards */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 px-1">
                  <span>لیست تنوع‌های تعریف شده ({toPersianDigits((editingProduct.variants || []).length)} قلم):</span>
                  <span className="text-[11px] text-purple-800 dark:text-purple-300 font-medium">
                    مجموع موجودی: <strong className="font-mono text-purple-950 dark:text-purple-200 font-bold">{toPersianDigits(editingProduct.stock)} {editingProduct.unit}</strong>
                  </span>
                </div>

                {(editingProduct.variants || []).length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 dark:bg-slate-800/70 border-2 border-dashed border-slate-200 dark:border-slate-700/80 rounded-2xl text-slate-400 text-xs">
                    هنوز تنوعی اضافه نشده است. از رنگ‌های سریع یا کادر بالا برای ایجاد تنوع استفاده کنید.
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="hidden sm:block bg-white dark:bg-slate-900 rounded-2xl border border-purple-200/90 overflow-hidden shadow-2xs">
                      <table className="w-full text-right text-xs">
                        <thead className="bg-purple-50 dark:bg-purple-950/50 text-purple-900 dark:text-purple-200 border-b border-purple-100 dark:border-purple-900/50 font-bold">
                          <tr>
                            <th className="p-3">نام تنوع / رنگ *</th>
                            <th className="p-3">کد تنوع (سیستم)</th>
                            <th className="p-3 text-center w-24">موجودی</th>
                            {(currentUser?.role === 'admin' || currentUser?.permissions?.canAccessAdmin) && <th className="p-3 text-center w-28">قیمت فروش عادی</th>}
                            {(currentUser?.role === 'admin' || currentUser?.permissions?.canAccessAdmin) && <th className="p-3 text-center w-28">قیمت همکار</th>}
                            <th className="p-3 text-center w-10">حذف</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-purple-50 dark:divide-purple-900/40">
                          {(editingProduct.variants || []).map((v: any) => (
                            <tr key={v.id} className="hover:bg-purple-50/30 dark:hover:bg-purple-950/30 transition-colors">
                              <td className="p-2">
                                <input
                                  type="text"
                                  required
                                  placeholder="مثلاً: طوسی"
                                  value={v.name}
                                  onChange={(e) => handleUpdateVariantField(v.id, 'name', e.target.value)}
                                  className="w-full bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2.5 py-1.5 text-xs outline-none focus:border-purple-500 font-bold text-slate-800 dark:text-slate-100"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  placeholder={`${editingProduct.code || '101'}-${v.name}`}
                                  value={v.code || ''}
                                  onChange={(e) => handleUpdateVariantField(v.id, 'code', e.target.value)}
                                  className="w-full bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2.5 py-1.5 text-xs font-mono outline-none focus:border-purple-500 text-left font-bold"
                                />
                              </td>
                              <td className="p-2">
                                <NumericInput
                                  min={0}
                                  value={v.stock}
                                  onChange={(num) => handleUpdateVariantField(v.id, 'stock', num)}
                                  textAlign="center"
                                  className="w-full bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2.5 py-1.5 text-xs text-center font-bold font-mono outline-none focus:border-purple-500"
                                />
                              </td>
                              {(currentUser?.role === 'admin' || currentUser?.permissions?.canAccessAdmin) && (
                                <td className="p-2">
                                  <NumericInput
                                    min={0}
                                    value={v.sellPrice || editingProduct.sellPrice || 0}
                                    onChange={(num) => handleUpdateVariantField(v.id, 'sellPrice', num)}
                                    textAlign="center"
                                    className="w-full bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2.5 py-1.5 text-xs text-center font-mono outline-none focus:border-purple-500"
                                  />
                                </td>
                              )}
                              {(currentUser?.role === 'admin' || currentUser?.permissions?.canAccessAdmin) && (
                                <td className="p-2">
                                  <NumericInput
                                    min={0}
                                    value={v.wholesalePrice || editingProduct.wholesalePrice || 0}
                                    onChange={(num) => handleUpdateVariantField(v.id, 'wholesalePrice', num)}
                                    textAlign="center"
                                    placeholder="نرخ همکار"
                                    className="w-full bg-indigo-50/40 dark:bg-indigo-950/30 focus:bg-white dark:focus:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 rounded-xl px-2.5 py-1.5 text-xs text-center font-mono text-indigo-700 dark:text-indigo-300 font-bold outline-none focus:border-indigo-500"
                                  />
                                </td>
                              )}
                              <td className="p-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveVariant(v.id)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                                  title="حذف تنوع"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Cards (no horizontal overflow) */}
                    <div className="sm:hidden space-y-2.5">
                      {(editingProduct.variants || []).map((v: any, idx: any) => (
                        <div key={v.id} className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-purple-200 dark:border-purple-800/70 shadow-2xs space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-purple-900 dark:text-purple-200">
                              تنوع {toPersianDigits(idx + 1)}:
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveVariant(v.id)}
                              className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 rounded-lg"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">نام تنوع / رنگ *</label>
                            <input
                              type="text"
                              value={v.name}
                              onChange={(e) => handleUpdateVariantField(v.id, 'name', e.target.value)}
                              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">موجودی ({editingProduct.unit})</label>
                              <NumericInput
                                min={0}
                                value={v.stock}
                                onChange={(num) => handleUpdateVariantField(v.id, 'stock', num)}
                                textAlign="center"
                                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-center"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">کد اختصاصی (سیستم)</label>
                              <input
                                type="text"
                                value={v.code || ''}
                                onChange={(e) => handleUpdateVariantField(v.id, 'code', e.target.value)}
                                className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2 py-1.5 text-xs font-mono text-left font-bold"
                              />
                            </div>
                          </div>
                          {(currentUser?.role === 'admin' || currentUser?.permissions?.canAccessAdmin) && (
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">قیمت فروش عادی ({settings.currency})</label>
                                <NumericInput
                                  min={0}
                                  value={v.sellPrice || editingProduct.sellPrice || 0}
                                  onChange={(num) => handleUpdateVariantField(v.id, 'sellPrice', num)}
                                  textAlign="center"
                                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-2.5 py-1.5 text-xs font-mono text-center"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-indigo-700 dark:text-indigo-300 mb-1">قیمت همکار ({settings.currency})</label>
                                <NumericInput
                                  min={0}
                                  value={v.wholesalePrice || editingProduct.wholesalePrice || 0}
                                  onChange={(num) => handleUpdateVariantField(v.id, 'wholesalePrice', num)}
                                  textAlign="center"
                                  className="w-full bg-indigo-50/40 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300 text-center"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="shrink-0 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700/80 px-4 sm:px-6 py-3 flex items-center justify-between">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <span>تعداد تنوع‌ها: </span>
                <strong className="text-purple-900 dark:text-purple-200 font-bold font-mono">{toPersianDigits((editingProduct.variants || []).length)}</strong>
              </div>
              <button
                type="button"
                onClick={() => setIsVariantModalOpen(false)}
                className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-purple-700 hover:bg-purple-800 rounded-xl shadow-xs cursor-pointer active:scale-95"
              >
                <Check className="w-4 h-4" />
                <span>تایید و بازگشت به فرم کالا</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: STOCK ADJUSTMENT / INTAKE */}
      {canMutateInventory && adjustingProduct && (() => {
        const hasVars = !!adjustingProduct.hasVariants && Array.isArray(adjustingProduct.variants) && adjustingProduct.variants.length > 0;
        const currentTargetStock = hasVars && selectedVariantId
          ? (adjustingProduct.variants?.find((v: any) => v.id === selectedVariantId)?.stock || 0)
          : (adjustingProduct.stock || 0);

        const projectedStock = adjustType === 'set_stock'
          ? Math.max(0, exactStockTarget)
          : adjustType === 'purchase'
          ? currentTargetStock + Math.max(0, adjustQuantity)
          : Math.max(0, currentTargetStock - Math.max(0, adjustQuantity));

        const diff = projectedStock - currentTargetStock;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
              <div className="bg-slate-900 dark:bg-slate-800 text-white px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {adjustType === 'purchase' && <ArrowDownRight className="w-5 h-5 text-emerald-400" />}
                  {adjustType === 'set_stock' && <Boxes className="w-5 h-5 text-blue-400" />}
                  {adjustType === 'adjustment' && <ArrowUpLeft className="w-5 h-5 text-rose-400" />}
                  <h3 className="font-bold text-sm">
                    {adjustType === 'purchase'
                      ? 'ورود کالا به انبار (افزایش موجودی)'
                      : adjustType === 'set_stock'
                      ? 'انبارگردانی (شمارش فیزیکی و ثبت موجودی)'
                      : 'خروج کالا از انبار (کاهش موجودی)'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setAdjustingProduct(null)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSubmitStockAdjust} className="p-5 space-y-4">
                {/* Product Summary Card */}
                <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 text-xs flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-800 dark:text-slate-100 text-sm">{adjustingProduct.name}</div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">کد: {toPersianDigits(adjustingProduct.code)}</div>
                  </div>
                  <div className="text-left">
                    <span className="text-[10px] text-slate-400 block">موجودی کل فعلی</span>
                    <strong className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {formatNumber(adjustingProduct.stock)} {adjustingProduct.unit}
                    </strong>
                  </div>
                </div>

                {/* Variant Selector (if applicable) */}
                {hasVars && (
                  <div>
                    <label className="block text-xs font-bold text-purple-900 dark:text-purple-200 mb-1.5 flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                      <span>انتخاب تنوع کالا جهت عملیات:</span>
                    </label>
                    <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto p-1">
                      {adjustingProduct.variants!.map((v: any) => {
                        const isSelected = selectedVariantId === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              setSelectedVariantId(v.id);
                              if (adjustType === 'set_stock') {
                                setExactStockTarget(Number(v.stock) || 0);
                              }
                            }}
                            className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-purple-50 dark:bg-purple-950/50 border-purple-500 text-purple-950 dark:text-purple-200 font-bold ring-2 ring-purple-500/20 shadow-xs'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="text-xs font-bold">{v.name}</div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                              موجودی: <strong className="font-mono text-purple-700 dark:text-purple-300">{formatNumber(v.stock)}</strong> {adjustingProduct.unit}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Operation Type Switcher */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">نوع عملیات انبار:</label>
                  <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustType('purchase');
                        setAdjustNote('ورود کالای جدید به انبار (خرید)');
                      }}
                      className={`py-2 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                        adjustType === 'purchase'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      + ورود کالا
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustType('set_stock');
                        setExactStockTarget(currentTargetStock);
                        setAdjustNote('ثبت موجودی واقعی در انبارگردانی');
                      }}
                      className={`py-2 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                        adjustType === 'set_stock'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      📋 انبارگردانی
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustType('adjustment');
                        setAdjustNote('کاهش و خروج از انبار');
                      }}
                      className={`py-2 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                        adjustType === 'adjustment'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      - خروج / کاهش
                    </button>
                  </div>
                </div>

                {/* Main Input Field */}
                {adjustType === 'set_stock' ? (
                  <div className="bg-blue-50/60 dark:bg-blue-950/40 p-3 rounded-xl border border-blue-200 dark:border-blue-800/70 space-y-1">
                    <label className="block text-xs font-bold text-blue-900 dark:text-blue-200 mb-1">
                      موجودی فیزیکی شمارش‌شده در انبار ({adjustingProduct.unit}) *
                    </label>
                    <NumericInput
                      min={0}
                      required
                      id="stock-adjust-exact-input"
                      value={exactStockTarget}
                      onChange={(num) => setExactStockTarget(num)}
                      textAlign="center"
                      className="w-full bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700/80 rounded-xl px-3 py-2 text-sm font-bold text-center font-mono outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    />
                    <p className="text-[10px] text-blue-600 dark:text-blue-400 text-center mt-1">
                      موجودی انبار مستقیماً روی این عدد تنظیم خواهد شد.
                    </p>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                      {adjustType === 'purchase' ? 'تعداد ورودی به انبار' : 'تعداد خروجی از انبار'} ({adjustingProduct.unit}) *
                    </label>
                    <NumericInput
                      min={1}
                      required
                      id="stock-adjust-quantity-input"
                      value={adjustQuantity}
                      onChange={(num) => setAdjustQuantity(num || 1)}
                      textAlign="center"
                      className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-sm font-bold text-center font-mono outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    />
                  </div>
                )}

                {/* Calculation Preview Box */}
                <div className="bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs">
                  <div className="text-center flex-1">
                    <span className="text-[10px] text-slate-400 block">موجودی فعلی</span>
                    <strong className="text-slate-700 dark:text-slate-200 font-bold font-mono">
                      {toPersianDigits(currentTargetStock)}
                    </strong>
                  </div>
                  <div className="text-slate-300 font-bold text-lg">➔</div>
                  <div className="text-center flex-1">
                    <span className="text-[10px] text-slate-400 block">موجودی جدید نهایی</span>
                    <strong className="text-slate-900 dark:text-slate-100 font-black font-mono text-sm">
                      {toPersianDigits(projectedStock)} {adjustingProduct.unit}
                    </strong>
                  </div>
                  <div className="text-center flex-1">
                    <span className="text-[10px] text-slate-400 block">میزان تغییر</span>
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold font-mono ${
                        diff > 0
                          ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                          : diff < 0
                          ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {diff > 0 ? `+${toPersianDigits(diff)}` : toPersianDigits(diff)}
                    </span>
                  </div>
                </div>

                {/* Note */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">علت و یادداشت تراکنش</label>
                  <input
                    type="text"
                    id="stock-adjust-note-input"
                    value={adjustNote}
                    onChange={(e) => setAdjustNote(e.target.value)}
                    placeholder="خرید از تامین‌کننده، ضایعات، مغایرت انبارگردانی و..."
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setAdjustingProduct(null)}
                    className="px-4 py-2 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    id="confirm-stock-adjust-btn"
                    className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 rounded-xl shadow-xs cursor-pointer active:scale-98 transition-all"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>ثبت تغییر در انبار</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Delete Product Confirmation Modal */}
      {canMutateInventory && productToDelete && (
        <div 
          id="delete-product-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700/80 text-right">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center mb-4 mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 text-center mb-2">
              حذف کالا از انبار
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 text-center mb-6 leading-relaxed">
              آیا از حذف کالای <span className="font-bold text-slate-800 dark:text-slate-100">«{productToDelete.name}»</span> (کد کالا: {productToDelete.code}) اطمینان دارید؟
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                id="cancel-delete-product-btn"
                onClick={() => setProductToDelete(null)}
                className="flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                id="confirm-delete-product-btn"
                onClick={() => {
                  onDeleteProduct(productToDelete.id);
                  setProductToDelete(null);
                }}
                className="flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 shadow-sm shadow-rose-200 dark:shadow-rose-950/50 transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>بله، حذف شود</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </>
  );
}
