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

export function renderInventoryAuxiliaryModals(ctx: any) {
  const {
    canMutateInventory,
    canOperateVouchers,
    categories,
    currentUser,
    customerExportSelected,
    customersList,
    deliveryModalInvoice,
    detailProduct,
    detailSlipInvoice,
    directTransfers,
    getResolvedSlipLog,
    handleAddCategory,
    handleDeleteCategory,
    handleDeleteDeliveryBatch,
    handleOpenAdjustStock,
    handleOpenEditProduct,
    handleOpenExitSlip,
    handleQuickToggleDelivery,
    handleRecordExitSlipPrint,
    handleRenameCategory,
    handleSaveExitSlipDelivery,
    handleSelectSubTab,
    historyModalInvoice,
    inboundReceipts,
    invoices,
    isCategoryModalOpen,
    isCustomerExportModalOpen,
    isImportModalOpen,
    isStatsModalOpen,
    isWarehouse,
    onImportProducts,
    onRefreshProducts,
    onUpdateSettings,
    products,
    selectedExitSlipBatchId,
    selectedExitSlipInvoice,
    setCategoriesList,
    setCustomerExportSelected,
    setDeliveryModalInvoice,
    setDetailProduct,
    setDetailSlipInvoice,
    setHistoryModalInvoice,
    setIsCategoryModalOpen,
    setIsCustomerExportModalOpen,
    setIsImportModalOpen,
    setIsStatsModalOpen,
    setProductToDelete,
    setSelectedCategory,
    setSelectedExitSlipBatchId,
    setSelectedExitSlipInvoice,
    setStockStatusFilter,
    settings,
    targetInv,
    updated,
  } = ctx;

  return (
    <>
      {detailSlipInvoice && (
        <ErrorBoundary fallbackTitle="خطا در نمایش جزئیات حواله خروج" onReset={() => setDetailSlipInvoice(null)}>
          <ExitSlipDetailsModal
            isOpen={Boolean(detailSlipInvoice)}
            invoice={detailSlipInvoice}
            slipLog={getResolvedSlipLog(detailSlipInvoice)}
            settings={settings}
            currentUser={currentUser}
            onClose={() => setDetailSlipInvoice(null)}
            onPrint={(inv, batchId) => {
              setDetailSlipInvoice(null);
              handleOpenExitSlip(inv, batchId);
            }}
            onOpenDeliveryModal={(inv) => {
              setDetailSlipInvoice(null);
              setDeliveryModalInvoice(inv);
            }}
            onOpenHistoryModal={(inv) => {
              setDetailSlipInvoice(null);
              setHistoryModalInvoice(inv);
            }}
            onExportCustomer={
              isWarehouse
                ? undefined
                : (inv) => {
                    setDetailSlipInvoice(null);
                    const found = customersList.find((c: any) => c.id === inv.customerId || c.name.trim().toLowerCase() === inv.customerName.trim().toLowerCase());
                    setCustomerExportSelected(found || {
                      id: inv.customerId || `cust-${inv.customerName}`,
                      name: inv.customerName,
                      phone: inv.customerPhone || '',
                      createdAt: inv.date,
                    });
                    setIsCustomerExportModalOpen(true);
                  }
            }
            onToggleDelivery={canOperateVouchers ? (invId) => {
              handleQuickToggleDelivery(invId);
            } : undefined}
            onDeleteDeliveryBatch={canOperateVouchers ? handleDeleteDeliveryBatch : undefined}
          />
        </ErrorBoundary>
      )}

      {/* EXIT SLIP PRINT MODAL */}
      {selectedExitSlipInvoice && (
        <ErrorBoundary fallbackTitle="خطا در نمایش برگه چاپ حواله خروج" onReset={() => setSelectedExitSlipInvoice(null)}>
          <ExitSlipModal
            invoice={selectedExitSlipInvoice}
            settings={settings}
            currentUser={currentUser}
            slipLog={getResolvedSlipLog(selectedExitSlipInvoice)}
            initialBatchId={selectedExitSlipBatchId}
            onRecordPrint={(currentSlip) => handleRecordExitSlipPrint(selectedExitSlipInvoice.id, currentSlip)}
            onUpdateDelivery={canOperateVouchers ? (deliveryData) => handleSaveExitSlipDelivery(selectedExitSlipInvoice.id, deliveryData) : undefined}
            onUpdateSettings={canMutateInventory ? onUpdateSettings : undefined}
            onClose={() => {
              setSelectedExitSlipInvoice(null);
              setSelectedExitSlipBatchId(null);
            }}
          />
        </ErrorBoundary>
      )}

      {/* EXIT SLIP DELIVERY & VEHICLE MODAL */}
      {canOperateVouchers && deliveryModalInvoice && (
        <ErrorBoundary fallbackTitle="خطا در باز کردن پنجره ثبت راننده و خودرو" onReset={() => setDeliveryModalInvoice(null)}>
          <ExitSlipDeliveryModal
            isOpen={Boolean(deliveryModalInvoice)}
            invoice={deliveryModalInvoice}
            slipLog={getResolvedSlipLog(deliveryModalInvoice)}
            settings={settings}
            currentUser={currentUser}
            onClose={() => setDeliveryModalInvoice(null)}
            onSave={(deliveryData) => handleSaveExitSlipDelivery(deliveryModalInvoice.id, deliveryData)}
            onSaveAndPrint={(deliveryData) => {
              const savedSlip = handleSaveExitSlipDelivery(deliveryModalInvoice.id, deliveryData);
              const latestBatchId =
                savedSlip?.deliveryBatches && savedSlip.deliveryBatches.length > 0 && deliveryData.deliveryMode === 'partial'
                  ? savedSlip.deliveryBatches[savedSlip.deliveryBatches.length - 1].id
                  : null;
              const targetInv = deliveryModalInvoice;
              setDeliveryModalInvoice(null);
              handleOpenExitSlip(targetInv, latestBatchId);
            }}
          />
        </ErrorBoundary>
      )}

      {/* EXIT SLIP DETAILED PRINT HISTORY MODAL */}
      {historyModalInvoice && (() => {
        const slipLog = getResolvedSlipLog(historyModalInvoice);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-md overflow-hidden">
              <div className="bg-slate-900 dark:bg-slate-800 text-white px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-blue-400" />
                  <h3 className="font-bold text-sm">
                    سوابق چاپ حواله خروج فاکتور {toPersianDigits(historyModalInvoice.invoiceNumber)}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryModalInvoice(null)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">خریدار:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100">{historyModalInvoice.customerName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">تعداد کل دفعات چاپ شده:</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 text-sm">
                      {toPersianDigits(slipLog.printCount)} بار
                    </span>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">لیست جزئیات زمان و تاریخ هر نوبت چاپ:</h4>
                  {(!slipLog.history || slipLog.history.length === 0) ? (
                    <div className="text-center py-6 text-slate-400 text-xs bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-100 dark:border-slate-800">
                      هنوز هیچ پرینتی برای این برگه خروج ثبت نشده است.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {slipLog.history.map((record: any, idx: any) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80"
                        >
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 text-[11px] font-bold flex items-center justify-center font-mono">
                              {toPersianDigits(slipLog.history.length - idx)}
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              نوبت چاپ {toPersianDigits(slipLog.history.length - idx)}
                            </span>
                          </div>
                          <div className="text-left font-mono text-slate-600 dark:text-slate-300 text-[11px]">
                            <div>{toPersianDigits(record.printedAt)}</div>
                            <div className="text-[10px] text-slate-400 font-sans">
                              کاربر: {record.printedBy || 'انباردار'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      const targetInv = historyModalInvoice;
                      setHistoryModalInvoice(null);
                      handleOpenExitSlip(targetInv);
                    }}
                    className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>باز کردن و چاپ حواله</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryModalInvoice(null)}
                    className="px-3.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                  >
                    بستن
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* EXCEL IMPORT MODAL */}
      {canMutateInventory && isImportModalOpen && (
        <ExcelImportModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          mode="products"
          currency={settings.currency}
          canViewBuyPrices={canUserViewBuyPrices(currentUser)}
          existingProducts={products}
          onImportProducts={(imported, importMode) => {
            if (!canMutateInventory) return;
            const actorCanViewBuy = !currentUser || canUserViewBuyPrices(currentUser);
            if (!actorCanViewBuy && importMode === 'replace') return;
            if (onImportProducts) {
              onImportProducts(imported, importMode);
            } else {
              let updated: Product[];
              if (importMode === 'replace') {
                updated = imported;
              } else {
                const map = new Map<string, Product>(products.map((p: any) => [p.code, p]));
                imported.forEach((p) => {
                  const existing = map.get(p.code);
                  if (existing && !actorCanViewBuy) {
                    const existingVariants = existing.variants || [];
                    map.set(p.code, {
                      ...p,
                      id: existing.id,
                      buyPrice: existing.buyPrice,
                      variants: p.variants?.map((nv) => {
                        const prevVar = existingVariants.find(
                          (ov) => (nv.code && ov.code === nv.code) || ov.name.trim() === nv.name.trim()
                        );
                        return prevVar
                          ? { ...nv, id: prevVar.id, buyPrice: prevVar.buyPrice }
                          : { ...nv, buyPrice: 0 };
                      }),
                    });
                  } else if (!actorCanViewBuy) {
                    map.set(p.code, {
                      ...p,
                      buyPrice: 0,
                      variants: p.variants?.map((nv) => ({ ...nv, buyPrice: 0 })),
                    });
                  } else {
                    map.set(p.code, existing ? { ...p, id: existing.id } : p);
                  }
                });
                updated = Array.from(map.values()) as Product[];
              }
              StorageService.saveProducts(updated);
            }
            setIsImportModalOpen(false);
          }}
        />
      )}

      {/* CUSTOMER INVOICES & EXIT SLIPS EXCEL EXPORT MODAL */}
      {isCustomerExportModalOpen && (
        <CustomerExportModal
          isOpen={isCustomerExportModalOpen}
          onClose={() => {
            setIsCustomerExportModalOpen(false);
            setCustomerExportSelected(null);
          }}
          initialCustomerId={customerExportSelected?.id}
          initialReportType="exit_slips"
          customers={customersList}
          invoices={invoices || []}
          products={products}
          settings={settings}
        />
      )}

      {/* CATEGORY MANAGER MODAL */}
      {isCategoryModalOpen && (
        <CategoryManagerModal
          categories={categories}
          products={products}
          currency={settings.currency}
          currentUser={currentUser}
          onAddCategory={handleAddCategory}
          onRenameCategory={handleRenameCategory}
          onDeleteCategory={handleDeleteCategory}
          onReorderCategories={(newOrder) => {
            if (!canMutateInventory) return;
            StorageService.reorderCategories(newOrder);
            setCategoriesList(newOrder);
          }}
          onReloadProducts={() => {
            setCategoriesList(StorageService.getCategories());
            onRefreshProducts?.();
          }}
          onSelectCategory={(cat) => setSelectedCategory(cat)}
          onClose={() => setIsCategoryModalOpen(false)}
        />
      )}

      {/* PRODUCT DETAILS MODAL (صفحه جداگانه / مودال مشخصات کامل کالا) */}
      {detailProduct && (
        <ProductDetailsModal
          isOpen={Boolean(detailProduct)}
          product={detailProduct}
          settings={settings}
          currentUser={currentUser}
          onClose={() => setDetailProduct(null)}
          onOpenEdit={(prod) => {
            setDetailProduct(null);
            handleOpenEditProduct(prod);
          }}
          onOpenStockIn={(prod) => {
            setDetailProduct(null);
            handleOpenAdjustStock(prod, 'purchase');
          }}
          onOpenInventoryCount={(prod) => {
            setDetailProduct(null);
            handleOpenAdjustStock(prod, 'set_stock');
          }}
          onDelete={(prod) => {
            setDetailProduct(null);
            setProductToDelete(prod);
          }}
        />
      )}

      {/* WAREHOUSE STATS & KPI MODAL (پنجره مستقل خلاصه آمار انبار) */}
      <WarehouseStatsModal
        isOpen={isStatsModalOpen}
        onClose={() => setIsStatsModalOpen(false)}
        products={products}
        invoices={invoices}
        inboundReceipts={inboundReceipts}
        directTransfers={directTransfers}
        currency={settings.currency}
        canViewBuyPrices={canUserViewBuyPrices(currentUser)}
        onNavigateSubTab={(subTab) => handleSelectSubTab(subTab)}
        onFilterLowStock={() => {
          handleSelectSubTab('items');
          setStockStatusFilter('low_stock');
        }}
      />

    </>
  );
}
