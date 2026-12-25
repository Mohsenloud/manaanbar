import React, { useState, useMemo, useEffect } from 'react';
import { Product, ProductVariant, Customer, Invoice, InvoiceItem, StoreSettings, PaymentMethod, PaymentStatus, DEFAULT_PRINT_LAYOUT, AppUser } from '../../types';
import { getCurrentJalaliDate, formatPrice, toPersianDigits, toEnglishDigits, formatNumber, formatThousands } from '../../utils/jalali';
import { confirmAction } from '../../utils/confirmDialog';
import { canUserViewBuyPrices } from '../../utils/storage';
import { isReadOnlyUser } from '../../utils/permissions';
import { isServiceItem } from '../../utils/serviceHelper';
import {
  getProductEffectiveStock,
  getAvailableStockForItem,
  getProductEffectiveBuyPrice,
} from '../../utils/productVariants';
import { NumericInput } from '../NumericInput';
import { 
  Plus, 
  Minus, 
  Trash2, 
  Search, 
  X, 
  Check, 
  ChevronLeft, 
  ChevronDown, 
  ChevronUp,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Package, 
  Boxes, 
  Shapes, 
  ScanLine, 
  Camera, 
  User, 
  Users,
  UserPlus, 
  Contact, 
  FileText, 
  SlidersHorizontal, 
  ArrowUpDown, 
  CheckCircle2, 
  AlertTriangle, 
  CreditCard, 
  Banknote, 
  Landmark, 
  Calendar, 
  Hash, 
  Sparkles, 
  Pencil, 
  Printer,
  Percent,
  Tag,
  Layers,
  GraduationCap,
  RotateCcw,
  ShoppingBag,
  ArrowRight,
  Eye,
  Info,
  RefreshCw,
  Building2,
  ExternalLink,
  Menu,
  UserCheck,
  Settings
} from 'lucide-react';
import { StorageService, ROLE_LABELS, normalizeCategoryName, categoryKey } from '../../utils/storage';
import { getCreatorFieldsFromUser, resolveInvoiceCreatorInfo } from '../../utils/invoiceCreator';
import { broadcastLivePreview } from '../../utils/livePreviewSync';
import { InvoiceDateModal } from '../InvoiceDateModal';
import {
  generateNextProductCode,
  generateProductBarcode,
  generateNextServiceCode,
  generateServiceBarcode,
  getCategoryCodeMap,
  getCategoryCode,
  normalizeCategoryCodeKey,
  recomputeProductCodesByCategory,
  normalizeDigitsToEnglish,
} from '../../utils/codeGenerator';


export function renderInvoiceBuilderCheckoutModals(ctx: any) {
  const {
    autoApplyOfficialTax,
    chequeDueDate,
    chequeName,
    chequeNumber,
    customerSearchQuery,
    dueDate,
    extraDiscount,
    finalTotal,
    handleAddServiceItem,
    handleCreateCustomer,
    handleFinalSubmit,
    handleFormatAllLinesWithBullet,
    handleNotesChange,
    handleNotesFocus,
    handleNotesKeyDown,
    handleSelectCustomer,
    handleSelectInvoiceType,
    handleToggleProforma,
    invoiceDate,
    invoiceNumber,
    invoiceType,
    isCheckoutModalOpen,
    isCustomerModalOpen,
    isNewCustomerFormOpen,
    isProforma,
    isServiceModalOpen,
    isSettingsModalOpen,
    items,
    key,
    newCustAddress,
    newCustName,
    newCustNationalId,
    newCustPhone,
    newCustType,
    notes,
    paidAmount,
    paymentMethod,
    paymentStatus,
    renderVatControlCard,
    safeTaxRate,
    selectedCustomerId,
    serviceDescription,
    serviceName,
    servicePrice,
    serviceQuantity,
    serviceUnit,
    setChequeDueDate,
    setChequeName,
    setChequeNumber,
    setCustomerSearchQuery,
    setDueDate,
    setExtraDiscount,
    setInvoiceDate,
    setInvoiceNumber,
    setIsCheckoutModalOpen,
    setIsCustomerModalOpen,
    setIsDateModalOpen,
    setIsNewCustomerFormOpen,
    setIsServiceModalOpen,
    setIsSettingsModalOpen,
    setNewCustAddress,
    setNewCustName,
    setNewCustNationalId,
    setNewCustPhone,
    setNewCustType,
    setPaidAmount,
    setPaymentMethod,
    setPaymentStatus,
    setServiceDescription,
    setServiceName,
    setServicePrice,
    setServiceQuantity,
    setServiceUnit,
    settings,
    sortedFilteredCustomers,
    subtotal,
    taxAmount,
    taxEnabled,
    taxRate,
    textarea,
    totalDiscount,
  } = ctx;

  return (
    <>
      {/* MODAL 2: SERVICE / CUSTOM ITEM (آیتم خدماتی بدون کالا) */}
      {isServiceModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-5 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-0.5 text-blue-600 dark:text-blue-400 font-black text-sm bg-blue-50 dark:bg-blue-950/50 p-2 rounded-xl border border-blue-200 dark:border-blue-800/70">
                  <span>▲</span>
                  <span>■</span>
                  <span>●</span>
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-base">افزودن آیتم خدماتی / بدون کالا</h3>
                  <span className="text-[11px] text-slate-400 font-medium">خدمات، حمل و نقل، یا اقلام سفارشی بدون کسر از موجودی</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsServiceModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  شرح خدمات یا نام آیتم:
                </label>
                <input
                  type="text"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder="مثلاً: هزینه حمل و ارسال، نصب و راه‌اندازی، بسته بندی..."
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    قیمت واحد ({settings.currency}):
                  </label>
                  <NumericInput
                    min={0}
                    value={servicePrice || ''}
                    onChange={(num) => setServicePrice(num)}
                    placeholder="مبلغ"
                    currency={settings.currency}
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 text-left"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    واحد:
                  </label>
                  <input
                    type="text"
                    value={serviceUnit}
                    onChange={(e) => setServiceUnit(e.target.value)}
                    placeholder="موردی، ساعت، سرویس..."
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  تعداد / مقدار:
                </label>
                <NumericInput
                  min={1}
                  value={serviceQuantity}
                  onChange={(num) => setServiceQuantity(num || 1)}
                  textAlign="center"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 text-center"
                />
              </div>

              {/* توضیحات اختصاصی خدمات (نمایش زیر ردیف در چاپ و PDF) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  توضیحات خدمات (جهت نمایش در چاپ و فایل PDF زیر ردیف):
                </label>
                <textarea
                  value={serviceDescription}
                  onChange={(e) => setServiceDescription(e.target.value)}
                  placeholder="مثلاً: شرایط ارائه خدمت، مدت زمان پشتیبانی یا گارانتی، جزئیات سفارش..."
                  rows={2}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-slate-900 resize-none"
                />
              </div>

              {/* کد اختصاصی خدمات تعیین‌شده توسط سیستم */}
              <div className="bg-blue-50/70 dark:bg-blue-950/45 border border-blue-200/80 dark:border-blue-800/70 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>شناسه و کد اختصاصی خدمات (سیستم خودکار):</span>
                  </span>
                  <span className="text-[10px] font-bold bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 px-2 py-0.5 rounded-full">
                    سیستم هوشمند
                  </span>
                </div>
                <div className="text-xs">
                  <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-blue-100 dark:border-blue-900/50 flex items-center justify-between">
                    <span className="text-xs text-slate-500 dark:text-slate-400">کد خدمات:</span>
                    <span className="font-mono font-bold text-blue-950 dark:text-blue-200 text-sm">{toPersianDigits(generateNextServiceCode(items))}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <button
                type="button"
                onClick={handleAddServiceItem}
                className="flex-1 bg-[#1877f2] hover:bg-blue-600 text-white font-extrabold text-xs py-2.5 rounded-xl transition-colors shadow-xs"
              >
                افزودن به فاکتور
              </button>
              <button
                type="button"
                onClick={() => setIsServiceModalOpen(false)}
                className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition-colors"
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: CUSTOMER SELECTOR (انتخاب مشتری) */}
      {isCustomerModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md lg:max-w-xl p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center">
                  <Contact className="w-5 h-5 stroke-[2]" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-base">انتخاب طرف حساب / خریدار</h3>
                  <span className="text-[11px] text-slate-400 font-medium">مشتری مورد نظر را انتخاب یا جدید تعریف کنید</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCustomerModalOpen(false);
                  setIsNewCustomerFormOpen(false);
                }}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isNewCustomerFormOpen ? (
              <>
                {/* Search Customer Input */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                  <input
                    type="text"
                    value={customerSearchQuery}
                    onChange={(e) => setCustomerSearchQuery(e.target.value)}
                    placeholder="جستجوی نام یا شماره تماس مشتری..."
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-9 pl-3 py-2 text-xs sm:text-sm font-medium focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    autoFocus
                  />
                </div>

                {/* Option: Walk-in (متفرقه) */}
                <div
                  onClick={() => handleSelectCustomer(null)}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                    !selectedCustomerId
                      ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/35'
                      : 'border-slate-200 dark:border-slate-700/80 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center font-bold text-xs">
                      م
                    </div>
                    <div>
                      <span className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm block">
                        مشتری متفرقه / گذری
                      </span>
                      <span className="text-[11px] text-slate-400">فروش بدون نیاز به ثبت حساب مشتری</span>
                    </div>
                  </div>
                  {!selectedCustomerId && <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                </div>

                {/* Customer List (Sorted Alphabetically in Persian) */}
                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {sortedFilteredCustomers.map((cust: any) => {
                      const isSelected = selectedCustomerId === cust.id;
                      return (
                        <div
                          key={cust.id}
                          onClick={() => handleSelectCustomer(cust)}
                          className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                            isSelected
                              ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/35'
                              : 'border-slate-200 dark:border-slate-700/80 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 flex items-center justify-center font-bold text-xs">
                              {cust.name.slice(0, 1)}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                                  {cust.name}
                                </span>
                                {cust.customerType === 'colleague' && (
                                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 text-[10px] font-bold">
                                    همکار / عمده
                                  </span>
                                )}
                              </div>
                              {cust.phone && (
                                <span className="text-[11px] text-slate-400" dir="ltr">
                                  {cust.phone}
                                </span>
                              )}
                            </div>
                          </div>
                          {isSelected && <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                        </div>
                      );
                    })}
                </div>

                {/* Bottom: Add New Customer Button */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsNewCustomerFormOpen(true)}
                    className="w-full bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-extrabold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 shadow-xs"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>تعریف و ثبت مشتری جدید</span>
                  </button>
                </div>
              </>
            ) : (
              /* New Customer Form */
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    نام و نام خانوادگی خریدار: *
                  </label>
                  <input
                    type="text"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    placeholder="مثلاً: علی رضایی"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    نوع مشتری و سطح قیمت‌گذاری پیش‌فرض:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNewCustType('regular')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        newCustType === 'regular'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-black'
                          : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      مشتری عادی (نرخ پایه)
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewCustType('colleague')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        newCustType === 'colleague'
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 text-indigo-900 dark:text-indigo-200 font-black'
                          : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      همکار / عمده (نرخ همکار)
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    شماره تماس / موبایل:
                  </label>
                  <input
                    type="tel"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none text-left"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    آدرس خریدار:
                  </label>
                  <input
                    type="text"
                    value={newCustAddress}
                    onChange={(e) => setNewCustAddress(e.target.value)}
                    placeholder="نشانی کامل جهت درج در پیش‌فاکتور یا فاکتور..."
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    کد ملی / شناسه ملی:
                  </label>
                  <input
                    type="text"
                    value={newCustNationalId}
                    onChange={(e) => setNewCustNationalId(e.target.value)}
                    placeholder="۱۰ رقمی"
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:outline-none text-left"
                  />
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCreateCustomer}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs py-2.5 rounded-xl transition-colors shadow-xs"
                  >
                    ذخیره و انتخاب مشتری
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsNewCustomerFormOpen(false)}
                    className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition-colors"
                  >
                    بازگشت
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 5: SETTINGS & DETAILS (تنظیمات فاکتور و سربرگ) */}
      {isSettingsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-5 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center">
                  <GraduationCap className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-base">مشخصات سند و نوع فاکتور</h3>
                  <span className="text-[11px] text-slate-400 font-medium">شماره فاکتور، تاریخ، قالب و پیش‌فاکتور</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Proforma Switcher */}
              {settings.enableProforma !== false && (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 block">حالت پیش‌فاکتور</span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">عدم کسر از موجودی انبار تا تایید مشتری</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleProforma(!isProforma)}
                    className={`px-3 py-1.5 rounded-xl font-extrabold text-xs transition-colors ${
                      isProforma
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300'
                    }`}
                  >
                    {isProforma ? 'فعال (پیش‌فاکتور)' : 'فاکتور قطعی فروش'}
                  </button>
                </div>
              )}

              {/* Number and Date */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    شماره فاکتور:
                  </label>
                  <input
                    type="text"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 text-center focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                      تاریخ صدور:
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsDateModalOpen(true)}
                      className="text-[10px] text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Calendar className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      <span>تقویم شمسی</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={invoiceDate}
                      onChange={(e) => setInvoiceDate(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 text-center focus:ring-2 focus:ring-emerald-500 focus:outline-none font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setIsDateModalOpen(true)}
                      className="h-9 px-2.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl flex items-center justify-center cursor-pointer transition-colors shrink-0"
                      title="انتخاب از تقویم"
                    >
                      <Calendar className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Template Choice */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  قالب چاپ فاکتور:
                </label>
                {(() => {
                  const templateOptions: Array<{ id: 'standard' | 'official' | 'simple' | 'thermal'; label: string; enabled: boolean }> = [
                    { id: 'standard', label: 'استاندارد', enabled: settings.enableStandardTemplate !== false },
                    { id: 'official', label: 'رسمی دارایی', enabled: settings.enableOfficialTemplate !== false },
                    { id: 'simple', label: 'ساده و خوانا', enabled: settings.enableSimpleTemplate !== false },
                    { id: 'thermal', label: 'حرارتی فیش', enabled: settings.enableThermalTemplate !== false },
                  ];
                  const visibleTemplates = templateOptions.filter((t) => t.enabled || invoiceType === t.id);
                  const listToShow = visibleTemplates.length > 0 ? visibleTemplates : templateOptions;
                  return (
                    <div className={`grid gap-2 ${listToShow.length >= 4 ? 'grid-cols-2 sm:grid-cols-4' : listToShow.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                      {listToShow.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleSelectInvoiceType(tpl.id)}
                          className={`py-2 px-1 text-center rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                            invoiceType === tpl.id
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  );
                })()}

                {invoiceType === 'official' && (
                  <div className={`mt-2 p-2.5 border rounded-xl text-xs flex items-center justify-between gap-2 ${
                    autoApplyOfficialTax && taxEnabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-950 dark:text-emerald-200'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200'
                  }`}>
                    <div className="flex items-center gap-1.5 font-bold">
                      <CheckCircle2 className={`w-4 h-4 shrink-0 ${autoApplyOfficialTax && taxEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
                      <span>
                        {autoApplyOfficialTax && taxEnabled
                          ? 'قالب رسمی: مالیات بر ارزش افزوده به صورت خودکار به فاکتور افزوده شد.'
                          : !autoApplyOfficialTax
                          ? 'قالب رسمی انتخاب شده (افزودن خودکار مالیات در تنظیمات غیرفعال است).'
                          : 'قالب رسمی فعال است (مالیات به صورت دستی خاموش شده است).'}
                      </span>
                    </div>
                    <span className={`text-[11px] font-black px-2 py-0.5 rounded-md shrink-0 ${
                      taxEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}>
                      {taxEnabled ? `${toPersianDigits(safeTaxRate)}٪` : '۰٪'}
                    </span>
                  </div>
                )}
              </div>

              {/* Tax Toggle */}
              {renderVatControlCard(false)}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="w-full bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-extrabold text-xs py-2.5 rounded-xl transition-colors"
              >
                تایید و بستن
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: CHECKOUT / SETTLEMENT & PRINT (تسویه و ثبت نهایی) */}
      {isCheckoutModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-lg lg:max-w-2xl p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <FileText className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-base">تسویه حساب و ثبت فاکتور</h3>
                  <span className="text-[11px] text-slate-400 font-medium">روش تسویه و ثبت نهایی سند</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCheckoutModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Financial Summary Card */}
            <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-3.5 border border-slate-200 dark:border-slate-700/80 space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                <span>جمع اقلام ({toPersianDigits(items.length)} قلم):</span>
                <span className="font-bold">{formatPrice(subtotal)}</span>
              </div>

              {totalDiscount > 0 && (
                <div className="flex items-center justify-between text-rose-600 dark:text-rose-400 font-bold">
                  <span>تخفیف کل:</span>
                  <span>- {formatPrice(totalDiscount)}</span>
                </div>
              )}

              {taxEnabled && (
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>مالیات بر ارزش افزوده ({toPersianDigits(taxRate)}٪):</span>
                  <span className="font-bold">+ {formatPrice(taxAmount)}</span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-sm font-black text-slate-900 dark:text-slate-100">
                <span>مبلغ قابل پرداخت نهایی:</span>
                <span className="text-emerald-700 dark:text-emerald-300 text-base">{formatPrice(finalTotal)}</span>
              </div>
            </div>

            {/* Extra Discount Input */}
            {settings.enableInvoiceDiscount !== false && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  تخفیف کلی مازاد روی فاکتور:
                </label>
                <NumericInput
                  min={0}
                  value={extraDiscount || ''}
                  onChange={(num) => setExtraDiscount(num)}
                  placeholder="مبلغ تخفیف مازاد"
                  currency={settings.currency}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 text-left focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
            )}

            {/* VAT / Official Invoice Control */}
            {renderVatControlCard(false)}

            {/* Payment Method Selector */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
                روش پرداخت / تسویه:
              </label>
              <div id="checkout-payment-methods-grid" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {settings.enableCashPayment !== false && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cash')}
                    className={`group p-3 rounded-2xl border text-right transition-all flex items-center justify-between gap-3 cursor-pointer select-none active:scale-[0.99] ${
                      paymentMethod === 'cash'
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          paymentMethod === 'cash'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-slate-200'
                        }`}
                      >
                        <Banknote className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">پرداخت نقدی</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">دریافت وجه نقد فوری</span>
                      </div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        paymentMethod === 'cash'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70'
                      }`}
                    >
                      {paymentMethod === 'cash' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                )}

                {settings.enablePosPayment !== false && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('pos')}
                    className={`group p-3 rounded-2xl border text-right transition-all flex items-center justify-between gap-3 cursor-pointer select-none active:scale-[0.99] ${
                      paymentMethod === 'pos'
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          paymentMethod === 'pos'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-slate-200'
                        }`}
                      >
                        <CreditCard className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">کارتخوان (POS)</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">پایانه فروشگاهی</span>
                      </div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        paymentMethod === 'pos'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70'
                      }`}
                    >
                      {paymentMethod === 'pos' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                )}

                {settings.enableChequePayment !== false && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cheque')}
                    className={`group p-3 rounded-2xl border text-right transition-all flex items-center justify-between gap-3 cursor-pointer select-none active:scale-[0.99] ${
                      paymentMethod === 'cheque'
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          paymentMethod === 'cheque'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-slate-200'
                        }`}
                      >
                        <Landmark className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">چک صیادی</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">ثبت مشخصات و سررسید</span>
                      </div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        paymentMethod === 'cheque'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70'
                      }`}
                    >
                      {paymentMethod === 'cheque' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                )}

                {settings.enableTransferPayment !== false && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('transfer')}
                    className={`group p-3 rounded-2xl border text-right transition-all flex items-center justify-between gap-3 cursor-pointer select-none active:scale-[0.99] ${
                      paymentMethod === 'transfer'
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          paymentMethod === 'transfer'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-slate-200'
                        }`}
                      >
                        <ArrowUpDown className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">کارت به کارت / حواله</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">انتقال وجه و شماره پیگیری</span>
                      </div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        paymentMethod === 'transfer'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70'
                      }`}
                    >
                      {paymentMethod === 'transfer' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                )}

                {settings.enableCreditPayment !== false && (
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('credit');
                      if (paymentStatus === 'paid') {
                        setPaymentStatus('unpaid');
                        setPaidAmount(0);
                      }
                    }}
                    className={`group p-3 rounded-2xl border text-right transition-all flex items-center justify-between gap-3 cursor-pointer select-none active:scale-[0.99] ${
                      paymentMethod === 'credit'
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 text-blue-950 dark:text-blue-200 shadow-xs ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          paymentMethod === 'credit'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-slate-200'
                        }`}
                      >
                        <Calendar className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">حساب دفتری / نسیه</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">ثبت در حساب مشتری و تسویه آتی</span>
                      </div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        paymentMethod === 'credit'
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70'
                      }`}
                    >
                      {paymentMethod === 'credit' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                )}
              </div>
            </div>

            {/* Payment Status (Paid / Unpaid / Partial) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                وضعیت پرداخت:
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentStatus('paid');
                    setPaidAmount(finalTotal);
                    if (paymentMethod === 'credit') {
                      setPaymentMethod('cash');
                    }
                  }}
                  className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors ${
                    paymentStatus === 'paid'
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  تسویه کامل
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPaymentStatus('partial');
                    if (paidAmount <= 0 || paidAmount >= finalTotal) {
                      setPaidAmount(Math.round(finalTotal / 2));
                    }
                    if (paymentMethod === 'credit') {
                      setPaymentMethod('cash');
                    }
                  }}
                  className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors ${
                    paymentStatus === 'partial'
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  بیعانه / بخشی
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPaymentStatus('unpaid');
                    setPaidAmount(0);
                    setPaymentMethod('credit');
                  }}
                  className={`py-2 text-center rounded-xl text-xs font-bold border transition-colors ${
                    paymentStatus === 'unpaid'
                      ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300'
                      : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  نسیه / مانده حساب
                </button>
              </div>
            </div>

            {/* If Partial: Paid Amount input */}
            {paymentStatus === 'partial' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  مبلغ پرداخت شده نقدی / علی‌الحساب:
                </label>
                <NumericInput
                  min={0}
                  value={paidAmount || ''}
                  onChange={(num) => setPaidAmount(num)}
                  placeholder="مبلغ پرداختی"
                  currency={settings.currency}
                  showWords={true}
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 text-left focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
            )}

            {/* Invoice Due Date (if enableDueDate !== false) */}
            {settings.enableDueDate !== false && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  تاریخ سررسید تسویه فاکتور (اختیاری):
                </label>
                <input
                  type="text"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  placeholder="مثلاً ۱۴۰۵/۰۹/۳۰"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 text-center focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
            )}

            {/* If Cheque: Cheque Details */}
            {paymentMethod === 'cheque' && (
              <div className="p-3 bg-amber-50/70 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 rounded-2xl space-y-2">
                <span className="text-xs font-extrabold text-amber-900 dark:text-amber-200 block">مشخصات چک صیادی:</span>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={chequeNumber}
                    onChange={(e) => setChequeNumber(e.target.value)}
                    placeholder="شماره صیادی ۱۶ رقمی"
                    className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={chequeDueDate}
                    onChange={(e) => setChequeDueDate(e.target.value)}
                    placeholder="تاریخ سررسید (۱۴۰۳/۰۵/۰۱)"
                    className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 text-center"
                  />
                </div>
                <input
                  type="text"
                  value={chequeName}
                  onChange={(e) => setChequeName(e.target.value)}
                  placeholder="نام صاحب حساب / بانک صادرکننده"
                  className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                />
              </div>
            )}

            {/* Notes */}
            {settings.enableInvoiceNotes !== false && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    توضیحات و یادداشت فاکتور:
                  </label>
                  <button
                    type="button"
                    onClick={handleFormatAllLinesWithBullet}
                    className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200 font-bold flex items-center gap-1 cursor-pointer hover:underline"
                    title="افزودن بولت (•) به تمام خطوط توضیحات"
                  >
                    <span>• بولت‌گذاری خطوط</span>
                  </button>
                </div>
                <textarea
                  value={notes}
                  onChange={handleNotesChange}
                  onKeyDown={handleNotesKeyDown}
                  onFocus={handleNotesFocus}
                  rows={3}
                  placeholder="• هر توضیح را بنویسید؛ با زدن Enter در آغاز هر خط بولت (•) قرار داده می‌شود..."
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-none leading-relaxed"
                />
                <p className="mt-1 text-[10px] text-slate-400">
                  💡 با فشردن کلید Enter، به طور خودکار در اول هر خط یک بولت (•) گذاشته می‌شود.
                </p>
              </div>
            )}

            {/* Actions: Save & Print vs Save */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                id="btn-save-and-print"
                onClick={() => handleFinalSubmit(true)}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm py-3 rounded-2xl transition-all shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>ثبت و چاپ فوری فاکتور</span>
              </button>

              <button
                type="button"
                id="btn-save-final"
                onClick={() => handleFinalSubmit(false)}
                className="flex-1 bg-[#1877f2] hover:bg-blue-600 text-white font-extrabold text-xs sm:text-sm py-3 rounded-2xl transition-all shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>ثبت نهایی فاکتور</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </>
  );
}
