import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Invoice, StoreSettings, AppUser, Product, Customer, CustomerTransaction, PurchaseInvoice, PaymentMethod } from '../types';
import { formatPrice, toPersianDigits, formatNumber, getInvoiceDaysAge } from '../utils/jalali';
import { exportInvoicesToCsv } from '../utils/csvExport';
import { exportInvoicesListToExcel } from '../utils/excelHelper';
import { StorageService } from '../utils/storage';
import { computeSalesInvoicesDebtMap, SalesInvoiceDebtSummary } from '../utils/salesDebtHelper';
import { canUserSettleInvoice, isReadOnlyUser } from '../utils/permissions';
import { sendProformaFollowUpReminder } from '../utils/telegramService';
import { isServiceItem } from '../utils/serviceHelper';
import { getAvailableStockForItem } from '../utils/productVariants';
import { CustomerExportModal } from './CustomerExportModal';
import { InvoiceQuickDetailsModal } from './InvoiceQuickDetailsModal';
import { CustomerBulkPaymentModal } from './CustomerBulkPaymentModal';
import { InvoiceShareLinkModal } from './InvoiceShareLinkModal';
import { NumericInput } from './NumericInput';
import { JalaliDatePicker } from './JalaliDatePicker';
import { SmartPagination, paginateArray } from './SmartPagination';
import { 
  Search, 
  Printer, 
  Trash2, 
  RotateCcw, 
  ReceiptText, 
  FileText,
  CheckCircle, 
  Clock, 
  AlertCircle, 
  Plus, 
  FileSpreadsheet, 
  ArrowRightLeft, 
  FileClock, 
  CheckCircle2, 
  X, 
  PackageCheck, 
  Pencil, 
  Calendar, 
  User, 
  Phone, 
  ArrowUpDown, 
  CreditCard, 
  Banknote, 
  Coins, 
  ChevronDown, 
  ChevronUp,
  BarChart3,
  SlidersHorizontal,
  MoreVertical,
  Download,
  Filter, 
  Check,
  Eye,
  Globe,
  UserCheck,
  Send,
  RefreshCw
} from 'lucide-react';

interface InvoicesListProps {
  invoices: Invoice[];
  products?: Product[];
  customers?: Customer[];
  customerTransactions?: CustomerTransaction[];
  purchaseInvoices?: PurchaseInvoice[];
  settings: StoreSettings;
  currentUser?: AppUser;
  onViewInvoice: (invoice: Invoice) => void;
  onEditInvoice?: (invoice: Invoice) => void;
  onDeleteInvoice: (invoiceId: string) => void;
  onReturnInvoiceToStock: (invoice: Invoice) => void;
  onUpdatePaymentStatus: (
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
    }
  ) => void;
  onNewInvoice: () => void;
  onNewProforma?: () => void;
  onConvertProforma?: (invoice: Invoice, newInvoiceNumber?: string) => boolean | void;
  onOpenShareLinkModal?: (invoice: Invoice) => void;
  onBatchUpdatePaymentStatus?: (
    updates: { invoiceId: string; status: 'paid' | 'unpaid' | 'partial'; paidAmount: number }[],
    details?: string
  ) => void;
}

type SortOption = 'date-desc' | 'date-asc' | 'total-desc' | 'total-asc' | 'debt-desc' | 'customer-asc';

export const InvoicesList: React.FC<InvoicesListProps> = ({
  invoices,
  products = [],
  customers: customersProp,
  customerTransactions: customerTransactionsProp,
  purchaseInvoices: purchaseInvoicesProp,
  settings,
  currentUser,
  onViewInvoice,
  onEditInvoice,
  onDeleteInvoice,
  onReturnInvoiceToStock,
  onUpdatePaymentStatus,
  onNewInvoice,
  onNewProforma,
  onConvertProforma,
  onOpenShareLinkModal,
  onBatchUpdatePaymentStatus,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'partial' | 'unpaid'>(() => {
    try {
      return (localStorage.getItem('sepehr_invoices_status_filter') as any) || 'all';
    } catch {
      return 'all';
    }
  });
  const [docTypeFilter, setDocTypeFilter] = useState<'all' | 'regular' | 'proforma'>(() => {
    try {
      return (localStorage.getItem('sepehr_invoices_doctype_filter') as any) || 'all';
    } catch {
      return 'all';
    }
  });
  const [creatorFilter, setCreatorFilter] = useState<string>(() => {
    try {
      return localStorage.getItem('sepehr_invoices_creator_filter') || 'all';
    } catch {
      return 'all';
    }
  });
  const [sortBy, setSortBy] = useState<SortOption>(() => {
    try {
      return (localStorage.getItem('sepehr_invoices_sort_by') as any) || 'date-desc';
    } catch {
      return 'date-desc';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('sepehr_invoices_status_filter', statusFilter);
    } catch {}
  }, [statusFilter]);

  useEffect(() => {
    try {
      localStorage.setItem('sepehr_invoices_doctype_filter', docTypeFilter);
    } catch {}
  }, [docTypeFilter]);

  useEffect(() => {
    try {
      localStorage.setItem('sepehr_invoices_creator_filter', creatorFilter);
    } catch {}
  }, [creatorFilter]);

  useEffect(() => {
    try {
      localStorage.setItem('sepehr_invoices_sort_by', sortBy);
    } catch {}
  }, [sortBy]);

  // Smart Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, docTypeFilter, creatorFilter, sortBy]);
  
  // Modals state
  const [quickDetailsInvoice, setQuickDetailsInvoice] = useState<Invoice | null>(null);
  const [selectedShareLinkInvoice, setSelectedShareLinkInvoice] = useState<Invoice | null>(null);
  const [invoiceToDelete, setInvoiceToDelete] = useState<Invoice | null>(null);
  const [invoiceToReturn, setInvoiceToReturn] = useState<Invoice | null>(null);
  const [proformaToConvert, setProformaToConvert] = useState<Invoice | null>(null);
  const [conversionNewNumber, setConversionNewNumber] = useState<string>('');

  const isReadOnly = isReadOnlyUser(currentUser);
  const isWarehouse = currentUser?.role === 'warehouse';
  const canManageShareLinks =
    !isReadOnly &&
    Boolean(
      !currentUser ||
        currentUser.role === 'admin' ||
        currentUser.permissions?.canAccessAdmin ||
        currentUser.permissions?.canCreateInvoice ||
        currentUser.permissions?.canManageCustomers
    );

  const handleOpenShareModal = (inv: Invoice) => {
    if (!canManageShareLinks) return;
    if (onOpenShareLinkModal) {
      onOpenShareLinkModal(inv);
    } else {
      setSelectedShareLinkInvoice(inv);
    }
  };

  // Telegram 7-day Proforma Reminder states
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);
  const [reminderToast, setReminderToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleSendTelegramReminder = async (e: React.MouseEvent, inv: Invoice) => {
    e.stopPropagation();
    if (isReadOnly) return;
    if (sendingReminderId) return;
    setSendingReminderId(inv.id);
    setReminderToast(null);
    try {
      const res = await sendProformaFollowUpReminder(inv, undefined, settings);
      if (res.success) {
        setReminderToast({
          type: 'success',
          message: `پیام هشدار پیگیری پیش‌فاکتور #${toPersianDigits(inv.invoiceNumber)} با موفقیت به تلگرام ارسال شد.`,
        });
        const nowIso = new Date().toISOString();
        const updated = invoices.map((item) =>
          item.id === inv.id ? { ...item, proformaReminderSentAt: nowIso } : item
        );
        StorageService.saveInvoices(updated);
      } else {
        setReminderToast({
          type: 'error',
          message: res.error || 'خطا در ارسال پیام هشدار به تلگرام',
        });
      }
    } catch (err: any) {
      setReminderToast({
        type: 'error',
        message: err?.message || 'خطا در ارتباط با سرور',
      });
    } finally {
      setSendingReminderId(null);
    }
  };
  
  // Quick payment update modal state
  const [paymentModalInvoice, setPaymentModalInvoice] = useState<Invoice | null>(null);
  const [paymentNewStatus, setPaymentNewStatus] = useState<'paid' | 'unpaid' | 'partial'>('paid');
  const [paymentReceiveMode, setPaymentReceiveMode] = useState<'paid' | 'partial' | 'cheque' | 'unpaid'>('paid');
  const [paymentNewAmount, setPaymentNewAmount] = useState<number>(0);
  const [paymentChequeNumber, setPaymentChequeNumber] = useState<string>('');
  const [paymentChequeDueDate, setPaymentChequeDueDate] = useState<string>('');
  const [paymentChequeName, setPaymentChequeName] = useState<string>('');
  const [paymentEntryMethod, setPaymentEntryMethod] = useState<PaymentMethod>('transfer');
  const [paymentNote, setPaymentNote] = useState<string>('');
  const [paymentModalError, setPaymentModalError] = useState<string>('');

  // Bulk Payment state
  const [bulkPaymentCustomer, setBulkPaymentCustomer] = useState<Customer | null>(null);
  const [isBulkPickerOpen, setIsBulkPickerOpen] = useState(false);
  const [bulkPickerSearch, setBulkPickerSearch] = useState('');

  // Customer Excel Export Modal
  const [isCustomerExportModalOpen, setIsCustomerExportModalOpen] = useState(false);
  const [customerExportSelected, setCustomerExportSelected] = useState<Customer | null>(null);
  const [customersList, setCustomersList] = useState<Customer[]>(() =>
    customersProp ?? StorageService.getCustomers()
  );
  const [transactionsList, setTransactionsList] = useState<CustomerTransaction[]>(() =>
    customerTransactionsProp ?? StorageService.getCustomerTransactions()
  );
  const [purchaseInvoicesList, setPurchaseInvoicesList] = useState<PurchaseInvoice[]>(() =>
    purchaseInvoicesProp ?? StorageService.getPurchaseInvoices()
  );

  // UI declutter states
  const [showStats, setShowStats] = useState(false);
  const [isActionsDropdownOpen, setIsActionsDropdownOpen] = useState(false);
  const actionsDropdownRef = useRef<HTMLDivElement>(null);
  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false);
  const statusDropdownRef = useRef<HTMLDivElement>(null);
  const [isDocTypeDropdownOpen, setIsDocTypeDropdownOpen] = useState(false);
  const docTypeDropdownRef = useRef<HTMLDivElement>(null);
  const [isCreatorDropdownOpen, setIsCreatorDropdownOpen] = useState(false);
  const creatorDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (actionsDropdownRef.current && !actionsDropdownRef.current.contains(target)) {
        setIsActionsDropdownOpen(false);
      }
      if (statusDropdownRef.current && !statusDropdownRef.current.contains(target)) {
        setIsStatusDropdownOpen(false);
      }
      if (docTypeDropdownRef.current && !docTypeDropdownRef.current.contains(target)) {
        setIsDocTypeDropdownOpen(false);
      }
      if (creatorDropdownRef.current && !creatorDropdownRef.current.contains(target)) {
        setIsCreatorDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    const unsub = StorageService.subscribe(() => {
      if (!customersProp) setCustomersList(StorageService.getCustomers());
      if (!customerTransactionsProp) setTransactionsList(StorageService.getCustomerTransactions());
      if (!purchaseInvoicesProp) setPurchaseInvoicesList(StorageService.getPurchaseInvoices());
    });
    return () => unsub();
  }, [customersProp, customerTransactionsProp, purchaseInvoicesProp]);

  const effectiveCustomers = customersProp ?? customersList;
  const effectiveTransactions = customerTransactionsProp ?? transactionsList;
  const effectivePurchaseInvoices = purchaseInvoicesProp ?? purchaseInvoicesList;

  // Reconcile every invoice's remaining debt & effective status against the customer statement
  const salesDebtMap = useMemo(
    () =>
      computeSalesInvoicesDebtMap(
        invoices,
        effectiveCustomers,
        effectiveTransactions,
        effectivePurchaseInvoices
      ),
    [invoices, effectiveCustomers, effectiveTransactions, effectivePurchaseInvoices]
  );

  const getInvoiceDebtInfo = (inv: Invoice): SalesInvoiceDebtSummary => {
    const found = salesDebtMap.get(inv.id);
    if (found) return found;
    const finalTotal = Math.max(0, Number(inv.finalTotal) || 0);
    const rawPaid = Math.max(0, Number(inv.paidAmount) || 0);
    const historySum = Array.isArray(inv.paymentHistory)
      ? inv.paymentHistory.reduce((sum, p) => sum + Math.max(0, Number(p?.amount) || 0), 0)
      : 0;
    const paidBasis = Math.max(rawPaid, historySum);
    const directPaid =
      inv.paymentStatus === 'paid'
        ? Math.max(finalTotal, paidBasis)
        : Math.min(finalTotal, paidBasis);
    const remainingDebt =
      inv.paymentStatus === 'paid' ? 0 : Math.max(0, finalTotal - directPaid);
    return {
      invoiceId: inv.id,
      finalTotal,
      directPaid,
      ledgerAllocated: 0,
      effectivePaid: Math.min(finalTotal, directPaid),
      remainingDebt,
      effectivePaymentStatus:
        remainingDebt <= 0 ? 'paid' : directPaid > 0 ? 'partial' : 'unpaid',
      customerNetBalance: remainingDebt,
      settledViaLedger: false,
      isProforma: Boolean(inv.isProforma),
    };
  };

  // Counts for document types
  const regularInvoicesCount = useMemo(() => invoices.filter((i) => !i.isProforma).length, [invoices]);
  const proformaInvoicesCount = useMemo(() => invoices.filter((i) => i.isProforma).length, [invoices]);
  const overdueProformasCount = useMemo(() => {
    return invoices.filter((i) => i.isProforma && !i.convertedAt && getInvoiceDaysAge(i.date, i.createdAt) >= 7).length;
  }, [invoices]);

  // Counts for payment statuses (reconciled with customer statement)
  const statusCounts = useMemo(() => {
    let paid = 0;
    let partial = 0;
    let unpaid = 0;
    invoices.forEach((inv) => {
      const effStatus = getInvoiceDebtInfo(inv).effectivePaymentStatus;
      if (effStatus === 'paid') paid++;
      else if (effStatus === 'partial') partial++;
      else unpaid++;
    });
    return { all: invoices.length, paid, partial, unpaid };
  }, [invoices, salesDebtMap]);

  // Unique creators list for filtering
  const availableCreators = useMemo(() => {
    const creatorsSet = new Set<string>();
    invoices.forEach((inv) => {
      const name = inv.createdByName || 'مدیر سیستم';
      if (name) creatorsSet.add(name);
    });
    return Array.from(creatorsSet).sort((a, b) => a.localeCompare(b, 'fa'));
  }, [invoices]);

  // Filtered and Sorted invoices
  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = invoices.filter((inv) => {
      const matchesSearch =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        (inv.customerPhone && inv.customerPhone.includes(q)) ||
        (inv.customerNationalId && inv.customerNationalId.includes(q)) ||
        (inv.chequeNumber && inv.chequeNumber.includes(q)) ||
        (inv.createdByName && inv.createdByName.toLowerCase().includes(q)) ||
        (inv.createdByRole && inv.createdByRole.toLowerCase().includes(q)) ||
        (inv.notes && inv.notes.toLowerCase().includes(q));

      const matchesDocType =
        docTypeFilter === 'all'
          ? true
          : docTypeFilter === 'proforma'
          ? !!inv.isProforma
          : !inv.isProforma;

      const matchesStatus =
        statusFilter === 'all' ||
        getInvoiceDebtInfo(inv).effectivePaymentStatus === statusFilter;

      const matchesCreator =
        creatorFilter === 'all' ||
        (inv.createdByName || 'مدیر سیستم') === creatorFilter;

      return matchesSearch && matchesDocType && matchesStatus && matchesCreator;
    });

    // Sorting
    return filtered.sort((a, b) => {
      switch (sortBy) {
        case 'date-desc':
          return (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '');
        case 'date-asc':
          return (a.date || '').localeCompare(b.date || '') || (a.createdAt || '').localeCompare(b.createdAt || '');
        case 'total-desc':
          return b.finalTotal - a.finalTotal;
        case 'total-asc':
          return a.finalTotal - b.finalTotal;
        case 'debt-desc': {
          const debtA = getInvoiceDebtInfo(a).remainingDebt;
          const debtB = getInvoiceDebtInfo(b).remainingDebt;
          return debtB - debtA;
        }
        case 'customer-asc':
          return a.customerName.localeCompare(b.customerName, 'fa');
        default:
          return 0;
      }
    });
  }, [invoices, salesDebtMap, searchQuery, docTypeFilter, statusFilter, creatorFilter, sortBy]);

  // Filtered totals (reconciled with customer statement)
  const filteredSummary = useMemo(() => {
    const totalAmount = filteredInvoices.reduce((sum, inv) => sum + inv.finalTotal, 0);
    const totalCollected = filteredInvoices.reduce((sum, inv) => {
      return sum + getInvoiceDebtInfo(inv).effectivePaid;
    }, 0);
    const totalDebt = filteredInvoices.reduce((sum, inv) => {
      return sum + getInvoiceDebtInfo(inv).remainingDebt;
    }, 0);
    return { totalAmount, totalCollected, totalDebt };
  }, [filteredInvoices, salesDebtMap]);

  // Overall KPI calculations (excluding proformas, reconciled with customer statement)
  const regularInvoices = useMemo(() => invoices.filter((inv) => !inv.isProforma), [invoices]);
  const regularStatusCounts = useMemo(() => {
    let paid = 0;
    let partial = 0;
    let unpaid = 0;
    regularInvoices.forEach((inv) => {
      const effStatus = getInvoiceDebtInfo(inv).effectivePaymentStatus;
      if (effStatus === 'paid') paid++;
      else if (effStatus === 'partial') partial++;
      else unpaid++;
    });
    return { paid, partial, unpaid };
  }, [regularInvoices, salesDebtMap]);
  const totalSalesVolume = useMemo(
    () => regularInvoices.reduce((sum, inv) => sum + inv.finalTotal, 0),
    [regularInvoices]
  );
  const totalReceivedCash = useMemo(() => {
    return regularInvoices.reduce((sum, inv) => {
      return sum + getInvoiceDebtInfo(inv).effectivePaid;
    }, 0);
  }, [regularInvoices, salesDebtMap]);
  const totalPendingDebt = useMemo(() => {
    return regularInvoices.reduce((sum, inv) => {
      return sum + getInvoiceDebtInfo(inv).remainingDebt;
    }, 0);
  }, [regularInvoices, salesDebtMap]);

  // Debtor customers for bulk payment settlement (based on customer statement balance)
  const debtorCustomers = useMemo(() => {
    const debtMap = new Map<string, { customer: Customer; debt: number; count: number }>();
    invoices.forEach((inv) => {
      if (inv.isProforma) return;
      const debtInfo = getInvoiceDebtInfo(inv);
      const remaining = debtInfo.remainingDebt;
      if (remaining <= 0) return;
      const key = inv.customerId || inv.customerName.trim().toLowerCase();
      if (!debtMap.has(key)) {
        let matchedCust = effectiveCustomers.find(
          (c) => c.id === inv.customerId || c.name.trim().toLowerCase() === inv.customerName.trim().toLowerCase()
        );
        if (!matchedCust) {
          matchedCust = {
            id: inv.customerId || `cust-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            name: inv.customerName,
            phone: inv.customerPhone || '',
            createdAt: inv.date,
          };
        }
        debtMap.set(key, { customer: matchedCust, debt: remaining, count: 1 });
      } else {
        const entry = debtMap.get(key)!;
        entry.debt += remaining;
        entry.count += 1;
      }
    });
    return Array.from(debtMap.values()).sort((a, b) => b.debt - a.debt);
  }, [invoices, effectiveCustomers, salesDebtMap]);

  // Permission checks
  const canCreate = !isReadOnly && (!currentUser || currentUser.role === 'admin' || Boolean(currentUser.permissions.canCreateInvoice));
  const canDelete = !isReadOnly && (!currentUser || currentUser.role === 'admin' || Boolean(currentUser.permissions.canDeleteInvoice));
  const canSettle = !isReadOnly && (!currentUser || canUserSettleInvoice(currentUser));
  const canAccessAdmin = !isReadOnly && (!currentUser || currentUser.role === 'admin' || Boolean(currentUser.permissions.canAccessAdmin));

  // Conversion Handlers
  const handleOpenConvertModal = (inv: Invoice) => {
    if (isReadOnly || !canCreate) return;
    setProformaToConvert(inv);
    const existingInvoices = StorageService.getInvoices();
    let defaultNum = StorageService.getNextInvoiceNumber(false);
    
    // اگر شماره معادل INV بر اساس دنباله خالی و معتبر بود، پیشنهاد داده شود
    if (inv.invoiceNumber.startsWith('PF-')) {
      const candidateSameSeq = inv.invoiceNumber.replace('PF-', 'INV-');
      if (!existingInvoices.some((i) => i.invoiceNumber === candidateSameSeq)) {
        defaultNum = candidateSameSeq;
      }
    }
    setConversionNewNumber(defaultNum);
  };

  const handleConfirmConvert = () => {
    if (isReadOnly || !canCreate) return;
    if (!proformaToConvert || !onConvertProforma) return;
    const success = onConvertProforma(proformaToConvert, conversionNewNumber.trim());
    if (success !== false) {
      setProformaToConvert(null);
    }
  };

  // Payment Status Modal Handlers
  const handleOpenPaymentModal = (inv: Invoice) => {
    if (isReadOnly || !canSettle) return;
    const prevPaid = Math.max(0, Number(inv.paidAmount) || 0);
    const remainingDebt = Math.max(0, inv.finalTotal - prevPaid);
    setPaymentModalInvoice(inv);
    setPaymentModalError('');
    setPaymentChequeNumber('');
    setPaymentChequeDueDate('');
    setPaymentChequeName(inv.customerName || '');
    setPaymentNote('');
    setPaymentEntryMethod(
      inv.paymentMethod && inv.paymentMethod !== 'credit' && inv.paymentMethod !== 'cheque'
        ? inv.paymentMethod
        : 'transfer'
    );

    if (remainingDebt <= 0) {
      setPaymentReceiveMode('paid');
      setPaymentNewStatus('paid');
      setPaymentNewAmount(0);
    } else if (inv.paymentStatus === 'partial') {
      setPaymentReceiveMode('partial');
      setPaymentNewStatus('partial');
      setPaymentNewAmount(0);
    } else {
      setPaymentReceiveMode('paid');
      setPaymentNewStatus('paid');
      setPaymentNewAmount(remainingDebt);
    }
  };

  const handleSavePaymentStatus = () => {
    if (isReadOnly || !canSettle) return;
    if (!paymentModalInvoice) return;

    const prevPaid = Math.max(0, Number(paymentModalInvoice.paidAmount) || 0);
    const remainingDebt = Math.max(0, paymentModalInvoice.finalTotal - prevPaid);
    const trimmedNote = paymentNote.trim() || undefined;

    if (paymentReceiveMode === 'unpaid') {
      onUpdatePaymentStatus(paymentModalInvoice.id, 'unpaid', 0, {
        clearHistory: true,
      });
      setPaymentModalInvoice(null);
      return;
    }

    if (remainingDebt <= 0) {
      setPaymentModalInvoice(null);
      return;
    }

    if (paymentReceiveMode === 'cheque') {
      const clampedEntry = Math.min(Math.max(0, paymentNewAmount), remainingDebt);
      if (clampedEntry <= 0) {
        setPaymentModalError('لطفاً مبلغ چک دریافتی جدید را بیشتر از صفر وارد کنید.');
        return;
      }
      if (!paymentChequeNumber.trim() && !paymentChequeDueDate.trim()) {
        setPaymentModalError('لطفاً حداقل شماره چک (صیادی) یا تاریخ سررسید چک را وارد کنید.');
        return;
      }
      const nextPaidTotal = Math.min(paymentModalInvoice.finalTotal, prevPaid + clampedEntry);
      const resolvedStatus: 'paid' | 'partial' =
        nextPaidTotal >= paymentModalInvoice.finalTotal ? 'paid' : 'partial';

      onUpdatePaymentStatus(paymentModalInvoice.id, resolvedStatus, nextPaidTotal, {
        paymentMethod: 'cheque',
        chequeNumber: paymentChequeNumber.trim(),
        chequeDueDate: paymentChequeDueDate.trim(),
        chequeName: paymentChequeName.trim(),
        entryAmount: clampedEntry,
        isNewInstallment: true,
        trackingNumber: paymentChequeNumber.trim() || undefined,
        notes: trimmedNote,
      });
      setPaymentModalInvoice(null);
      return;
    }

    if (paymentReceiveMode === 'paid') {
      onUpdatePaymentStatus(
        paymentModalInvoice.id,
        'paid',
        paymentModalInvoice.finalTotal,
        {
          paymentMethod: paymentEntryMethod,
          entryAmount: remainingDebt,
          isNewInstallment: true,
          notes: trimmedNote,
        }
      );
      setPaymentModalInvoice(null);
      return;
    }

    // partial (new installment receipt)
    const clampedEntry = Math.min(Math.max(0, paymentNewAmount), remainingDebt);
    if (clampedEntry <= 0) {
      setPaymentModalError('لطفاً مبلغ دریافتی جدید را بیشتر از صفر وارد کنید.');
      return;
    }
    const nextPaidTotal = Math.min(paymentModalInvoice.finalTotal, prevPaid + clampedEntry);
    const resolvedStatus: 'paid' | 'partial' =
      nextPaidTotal >= paymentModalInvoice.finalTotal ? 'paid' : 'partial';

    onUpdatePaymentStatus(
      paymentModalInvoice.id,
      resolvedStatus,
      nextPaidTotal,
      {
        paymentMethod: paymentEntryMethod,
        entryAmount: clampedEntry,
        isNewInstallment: true,
        notes: trimmedNote,
      }
    );
    setPaymentModalInvoice(null);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6 pb-16 px-2 sm:px-4">
      {/* 1. Header Card (Decluttered & Streamlined) */}
      <div className="bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs">
        <div className="flex items-center justify-between gap-3">
          {/* Title */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <span className="p-1.5 sm:p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 shrink-0">
              <ReceiptText className="w-4 h-4 sm:w-5 sm:h-5" />
            </span>
            <div className="flex items-center gap-2 min-w-0 truncate">
              <h2 className="text-sm sm:text-lg font-bold text-slate-800 dark:text-slate-100 truncate">
                لیست و مدیریت فاکتورها
              </h2>
              <span className="text-[11px] sm:text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-2 py-0.5 rounded-full font-bold shrink-0">
                {toPersianDigits(invoices.length)} سند
              </span>
              {isReadOnly && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/70 text-[10px] sm:text-[11px] font-bold shrink-0">
                  <Eye className="w-3 h-3" />
                  <span>فقط مشاهده</span>
                </span>
              )}
            </div>
          </div>

          {/* Single Compact Actions Dropdown Beside / In Front of Title */}
          <div className="relative shrink-0" ref={actionsDropdownRef}>
            <button
              type="button"
              id="invoices-actions-dropdown-btn"
              data-testid="invoices-tools-menu-btn"
              onClick={() => setIsActionsDropdownOpen((prev) => !prev)}
              className="flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 active:scale-95 text-emerald-900 dark:text-emerald-200 border border-emerald-200/90 px-3 py-2 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
              title="عملیات و امکانات فاکتورها"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />
              <span>عملیات</span>
              {debtorCustomers.length > 0 && (
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
              )}
              <ChevronDown className={`w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 transition-transform duration-200 ${isActionsDropdownOpen ? 'rotate-180' : ''}`} />
            </button>

            {/* Dropdown Menu */}
            {isActionsDropdownOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-60 sm:w-64 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 shadow-xl z-50 p-1.5 space-y-1 animate-in fade-in zoom-in-95 duration-100">
                {/* 1. فاکتور جدید */}
                {canCreate && (
                  <button
                    type="button"
                    id="invoices-list-new-btn"
                    onClick={() => {
                      setIsActionsDropdownOpen(false);
                      onNewInvoice();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold rounded-xl text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer text-right"
                  >
                    <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>فاکتور جدید</span>
                  </button>
                )}

                {/* 2. پیش‌فاکتور جدید */}
                {canCreate && onNewProforma && settings.enableProforma !== false && (
                  <button
                    type="button"
                    id="invoices-list-new-proforma-btn"
                    onClick={() => {
                      setIsActionsDropdownOpen(false);
                      onNewProforma();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold rounded-xl text-indigo-800 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer text-right"
                  >
                    <FileClock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>پیش‌فاکتور جدید</span>
                  </button>
                )}

                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                {/* 3. خلاصه آمار */}
                <button
                  type="button"
                  id="invoices-toggle-stats-btn"
                  onClick={() => {
                    setIsActionsDropdownOpen(false);
                    setShowStats((prev) => !prev);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer text-right ${
                    showStats ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                    <span>
                      {isWarehouse
                        ? showStats ? 'پنهان‌سازی خلاصه تعداد' : 'نمایش خلاصه تعداد اسناد'
                        : showStats ? 'پنهان‌سازی آمار مالی' : 'نمایش خلاصه آمار مالی'}
                    </span>
                  </div>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${showStats ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                    {showStats ? 'روشن' : 'خاموش'}
                  </span>
                </button>

                {/* 4. تسویه تجمیعی مشتری */}
                {canSettle && (
                  <button
                    type="button"
                    id="invoices-bulk-payment-btn"
                    onClick={() => {
                      setIsActionsDropdownOpen(false);
                      setIsBulkPickerOpen(true);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold rounded-xl text-slate-700 dark:text-slate-200 hover:text-amber-900 dark:hover:text-amber-200 hover:bg-amber-50/70 transition-colors cursor-pointer text-right"
                  >
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>تسویه تجمیعی مشتری</span>
                    </div>
                    {debtorCustomers.length > 0 && (
                      <span className="bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 rounded-full text-[10px] font-bold">
                        {toPersianDigits(debtorCustomers.length)} بدهکار
                      </span>
                    )}
                  </button>
                )}

                {canAccessAdmin && (
                  <>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                    {/* 5. اکسپورت اکسل و PDF */}
                    <button
                      type="button"
                      id="invoices-export-modal-btn"
                      onClick={() => {
                        setIsActionsDropdownOpen(false);
                        setCustomerExportSelected(null);
                        setIsCustomerExportModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold rounded-xl text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 transition-colors cursor-pointer text-right"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>اکسپورت اکسل و PDF فاکتورها</span>
                    </button>

                    {/* 6. دانلود مستقیم اکسل */}
                    <button
                      type="button"
                      id="invoices-export-excel-direct-btn"
                      onClick={() => {
                        setIsActionsDropdownOpen(false);
                        const filterLabel = statusFilter === 'all' ? 'همه' : statusFilter === 'paid' ? 'تسویه_شده' : statusFilter === 'partial' ? 'اقساطی' : 'نسیه';
                        exportInvoicesListToExcel(filteredInvoices, settings, undefined, `فاکتورها_و_حواله_ها_${filterLabel}_${filteredInvoices.length}_سند`);
                      }}
                      disabled={filteredInvoices.length === 0}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-right disabled:opacity-50"
                    >
                      <Download className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      <span>دانلود اکسل لیست جاری ({toPersianDigits(filteredInvoices.length)})</span>
                    </button>

                    {/* 7. خروجی متنی CSV */}
                    <button
                      type="button"
                      id="invoices-export-csv-btn"
                      onClick={() => {
                        setIsActionsDropdownOpen(false);
                        const filterLabel = statusFilter === 'all' ? 'همه' : statusFilter === 'paid' ? 'تسویه_شده' : statusFilter === 'partial' ? 'اقساطی' : 'نسیه';
                        exportInvoicesToCsv(filteredInvoices, settings, `گزارش_فاکتورها_${filterLabel}_${filteredInvoices.length}_فقره`);
                      }}
                      disabled={filteredInvoices.length === 0}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-right disabled:opacity-50"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>خروجی فرمت متنی CSV</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Telegram Reminder Toast Notification */}
      {reminderToast && (
        <div className={`p-3 rounded-2xl flex items-center justify-between text-xs font-bold shadow-md animate-in fade-in slide-in-from-top-2 duration-200 ${
          reminderToast.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
        }`}>
          <div className="flex items-center gap-2">
            {reminderToast.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-white shrink-0" /> : <AlertCircle className="w-4 h-4 text-white shrink-0" />}
            <span>{reminderToast.message}</span>
          </div>
          <button type="button" onClick={() => setReminderToast(null)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Proforma Overdue 7-day Compact Alert Strip */}
      {overdueProformasCount > 0 && (
        <div className="bg-amber-50/90 dark:bg-amber-950/50 border border-amber-200/90 rounded-xl px-3.5 py-2.5 flex items-center justify-between flex-wrap gap-2 shadow-2xs">
          <div className="flex items-center gap-2 text-xs">
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="font-black text-amber-950 dark:text-amber-200">
              {toPersianDigits(overdueProformasCount)} پیش‌فاکتور بیش از ۷ روز در انتظار پیگیری و تبدیل به فاکتور
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDocTypeFilter('proforma')}
            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/80 font-bold text-[11px] transition-all cursor-pointer shadow-3xs"
          >
            فیلتر پیش‌فاکتورها ({toPersianDigits(overdueProformasCount)})
          </button>
        </div>
      )}

      {/* 2. Collapsible Slim Stats Strip */}
      {showStats && (
        isWarehouse ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 animate-in fade-in duration-150">
            <div
              onClick={() => {
                setStatusFilter('all');
                setDocTypeFilter('all');
              }}
              className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xs hover:border-slate-300 transition-all cursor-pointer flex items-center justify-between"
            >
              <div>
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">تعداد کل اسناد</div>
                <div className="text-base font-black text-slate-900 dark:text-slate-100 mt-0.5 font-mono">
                  {toPersianDigits(invoices.length)} سند
                </div>
              </div>
            </div>
            <div
              onClick={() => setDocTypeFilter('regular')}
              className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xs hover:border-emerald-300 dark:hover:border-emerald-700 transition-all cursor-pointer flex items-center justify-between"
            >
              <div>
                <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">فاکتورهای تایید شده</div>
                <div className="text-base font-black text-emerald-700 dark:text-emerald-300 mt-0.5 font-mono">
                  {toPersianDigits(regularInvoicesCount)} فاکتور
                </div>
              </div>
            </div>
            <div
              onClick={() => setDocTypeFilter('proforma')}
              className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xs hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer flex items-center justify-between"
            >
              <div>
                <div className="text-[11px] font-bold text-indigo-800 dark:text-indigo-300">پیش‌فاکتورها</div>
                <div className="text-base font-black text-indigo-700 dark:text-indigo-300 mt-0.5 font-mono">
                  {toPersianDigits(proformaInvoicesCount)} پیش‌فاکتور
                </div>
              </div>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 animate-in fade-in duration-150">
          <div 
            onClick={() => {
              setStatusFilter('all');
              setDocTypeFilter('all');
            }}
            className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xs hover:border-slate-300 transition-all cursor-pointer flex items-center justify-between"
          >
            <div>
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">مجموع فروش فاکتورها</div>
              <div className="text-base font-black text-slate-900 dark:text-slate-100 mt-0.5 font-mono">
                {formatPrice(totalSalesVolume, settings.currency)}
              </div>
            </div>
            <span className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-lg font-bold">
              {toPersianDigits(regularInvoicesCount)} فاکتور
            </span>
          </div>

          <div 
            onClick={() => setStatusFilter('paid')}
            className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xs hover:border-emerald-300 dark:hover:border-emerald-700 transition-all cursor-pointer flex items-center justify-between"
          >
            <div>
              <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">مبلغ وصول شده (نقد / پوز)</div>
              <div className="text-base font-black text-emerald-700 dark:text-emerald-300 mt-0.5 font-mono">
                {formatPrice(totalReceivedCash, settings.currency)}
              </div>
            </div>
            <span className="text-[10px] bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 px-2 py-0.5 rounded-lg font-bold">
              {toPersianDigits(regularStatusCounts.paid)} تسویه
            </span>
          </div>

          <div 
            onClick={() => setStatusFilter(statusFilter === 'unpaid' ? 'partial' : 'unpaid')}
            className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xs hover:border-amber-300 dark:hover:border-amber-700 transition-all cursor-pointer flex items-center justify-between"
          >
            <div>
              <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">مانده طلب و نسیه</div>
              <div className="text-base font-black text-amber-700 dark:text-amber-300 mt-0.5 font-mono">
                {formatPrice(totalPendingDebt, settings.currency)}
              </div>
            </div>
            <span className="text-[10px] bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 px-2 py-0.5 rounded-lg font-bold">
              {toPersianDigits(regularStatusCounts.unpaid + regularStatusCounts.partial)} باز
            </span>
          </div>
        </div>
        )
      )}

      {/* 3. Main Data Container */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 shadow-xs">
        {/* Unified Clean Filter & Search Toolbar */}
        <div className="p-3 sm:p-4 rounded-t-2xl border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col lg:flex-row lg:flex-wrap items-stretch lg:items-center gap-2.5 sm:gap-3 justify-between">
          {/* Search Input */}
          <div className="relative w-full lg:flex-1 lg:min-w-[240px] group">
            <Search className="w-4 h-4 text-slate-400 group-focus-within:text-emerald-600 absolute right-3 top-1/2 -translate-y-1/2 transition-colors pointer-events-none" />
            <input
              type="text"
              id="invoices-search-input"
              placeholder="جستجوی فاکتور، خریدار، تلفن، چک..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-9 pl-8 py-1.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="پاک کردن"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filter Dropdowns & Controls */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
            {/* 1. Document Type Dropdown */}
            <div className="relative min-w-0 sm:shrink-0" ref={docTypeDropdownRef}>
              <button
                type="button"
                onClick={() => {
                  setIsDocTypeDropdownOpen((prev) => !prev);
                  setIsStatusDropdownOpen(false);
                  setIsCreatorDropdownOpen(false);
                }}
                className={`w-full sm:w-auto flex items-center justify-between gap-1.5 h-10 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-bold transition-all shadow-2xs cursor-pointer ${
                  docTypeFilter === 'all'
                    ? 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    : docTypeFilter === 'regular'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80'
                    : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700/80'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <FileText className={`w-3.5 h-3.5 shrink-0 ${
                    docTypeFilter === 'regular' ? 'text-emerald-600 dark:text-emerald-400' : docTypeFilter === 'proforma' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'
                  }`} />
                  <span className="truncate">
                    {docTypeFilter === 'all' && 'همه اسناد'}
                    {docTypeFilter === 'regular' && 'فقط فاکتورها'}
                    {docTypeFilter === 'proforma' && 'فقط پیش‌فاکتور'}
                  </span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-mono ${
                    docTypeFilter === 'all' ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300' : 'bg-white/80 dark:bg-slate-900/80 font-bold'
                  }`}>
                    {docTypeFilter === 'all' && toPersianDigits(invoices.length)}
                    {docTypeFilter === 'regular' && toPersianDigits(regularInvoicesCount)}
                    {docTypeFilter === 'proforma' && toPersianDigits(proformaInvoicesCount)}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${isDocTypeDropdownOpen ? 'rotate-180' : ''}`} />
                </span>
              </button>

              {isDocTypeDropdownOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-52 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-700/80 shadow-xl z-40 p-1 space-y-0.5 animate-in fade-in duration-100">
                  <button
                    type="button"
                    id="doc-filter-all"
                    onClick={() => {
                      setDocTypeFilter('all');
                      setIsDocTypeDropdownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                      docTypeFilter === 'all' ? 'bg-slate-900 dark:bg-slate-800 text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5" />
                      <span>همه اسناد</span>
                    </div>
                    <span className="text-[10px] opacity-80 font-mono">({toPersianDigits(invoices.length)})</span>
                  </button>

                  <button
                    type="button"
                    id="doc-filter-regular"
                    onClick={() => {
                      setDocTypeFilter('regular');
                      setIsDocTypeDropdownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                      docTypeFilter === 'regular' ? 'bg-emerald-600 text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-900 dark:hover:text-emerald-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-emerald-500" />
                      <span>فاکتورهای فروش</span>
                    </div>
                    <span className="text-[10px] opacity-80 font-mono">({toPersianDigits(regularInvoicesCount)})</span>
                  </button>

                  <button
                    type="button"
                    id="doc-filter-proforma"
                    onClick={() => {
                      setDocTypeFilter('proforma');
                      setIsDocTypeDropdownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                      docTypeFilter === 'proforma' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-900 dark:hover:text-indigo-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <FileClock className="w-3.5 h-3.5 text-indigo-500" />
                      <span>پیش‌فاکتورها</span>
                    </div>
                    <span className="text-[10px] opacity-80 font-mono">({toPersianDigits(proformaInvoicesCount)})</span>
                  </button>
                </div>
              )}
            </div>

            {/* 2. Status Dropdown (Hidden for non-financial warehouse role) */}
            {!isWarehouse && (
            <div className="relative min-w-0 sm:shrink-0" ref={statusDropdownRef}>
              <button
                type="button"
                onClick={() => {
                  setIsStatusDropdownOpen((prev) => !prev);
                  setIsDocTypeDropdownOpen(false);
                  setIsCreatorDropdownOpen(false);
                }}
                className={`w-full sm:w-auto flex items-center justify-between gap-1.5 h-10 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-bold transition-all shadow-2xs cursor-pointer ${
                  statusFilter === 'all'
                    ? 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    : statusFilter === 'paid'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80'
                    : statusFilter === 'partial'
                    ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/80'
                    : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700/80'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {statusFilter === 'all' && <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                  {statusFilter === 'paid' && <CheckCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                  {statusFilter === 'partial' && <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />}
                  {statusFilter === 'unpaid' && <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />}
                  <span className="truncate">
                    {statusFilter === 'all' && 'وضعیت: همه'}
                    {statusFilter === 'paid' && 'تسویه شده'}
                    {statusFilter === 'partial' && 'بیعانه'}
                    {statusFilter === 'unpaid' && 'نسیه'}
                  </span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-mono ${
                    statusFilter === 'all' ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300' : 'bg-white/80 dark:bg-slate-900/80 font-bold'
                  }`}>
                    {statusFilter === 'all' && toPersianDigits(statusCounts.all)}
                    {statusFilter === 'paid' && toPersianDigits(statusCounts.paid)}
                    {statusFilter === 'partial' && toPersianDigits(statusCounts.partial)}
                    {statusFilter === 'unpaid' && toPersianDigits(statusCounts.unpaid)}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${isStatusDropdownOpen ? 'rotate-180' : ''}`} />
                </span>
              </button>

              {isStatusDropdownOpen && (
                <div className="absolute left-0 sm:right-0 sm:left-auto top-full mt-1.5 w-52 sm:w-56 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-700/80 shadow-xl z-40 p-1 space-y-0.5 animate-in fade-in duration-100">
                  <button
                    type="button"
                    id="filter-inv-all"
                    onClick={() => {
                      setStatusFilter('all');
                      setIsStatusDropdownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                      statusFilter === 'all' ? 'bg-slate-900 dark:bg-slate-800 text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Filter className="w-3.5 h-3.5" />
                      <span>همه وضعیت‌ها</span>
                    </div>
                    <span className="text-[10px] opacity-80 font-mono">({toPersianDigits(statusCounts.all)})</span>
                  </button>

                  <button
                    type="button"
                    id="filter-inv-paid"
                    onClick={() => {
                      setStatusFilter('paid');
                      setIsStatusDropdownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                      statusFilter === 'paid' ? 'bg-emerald-600 text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-900 dark:hover:text-emerald-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />
                      <span>تسویه شده</span>
                    </div>
                    <span className="text-[10px] opacity-80 font-mono">({toPersianDigits(statusCounts.paid)})</span>
                  </button>

                  <button
                    type="button"
                    id="filter-inv-partial"
                    onClick={() => {
                      setStatusFilter('partial');
                      setIsStatusDropdownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                      statusFilter === 'partial' ? 'bg-amber-600 text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/60 hover:text-amber-900 dark:hover:text-amber-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-amber-500" />
                      <span>بیعانه / ناقص</span>
                    </div>
                    <span className="text-[10px] opacity-80 font-mono">({toPersianDigits(statusCounts.partial)})</span>
                  </button>

                  <button
                    type="button"
                    id="filter-inv-unpaid"
                    onClick={() => {
                      setStatusFilter('unpaid');
                      setIsStatusDropdownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                      statusFilter === 'unpaid' ? 'bg-rose-600 text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-rose-50 dark:hover:bg-rose-950/60 hover:text-rose-900 dark:hover:text-rose-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                      <span>نسیه / باز</span>
                    </div>
                    <span className="text-[10px] opacity-80 font-mono">({toPersianDigits(statusCounts.unpaid)})</span>
                  </button>
                </div>
              )}
            </div>
            )}

            {/* 3. Creator Filter Dropdown */}
            {availableCreators.length > 0 && (
              <div className="relative min-w-0 sm:shrink-0" ref={creatorDropdownRef}>
                <button
                  type="button"
                  id="invoices-creator-filter-btn"
                  onClick={() => {
                    setIsCreatorDropdownOpen((prev) => !prev);
                    setIsDocTypeDropdownOpen(false);
                    setIsStatusDropdownOpen(false);
                  }}
                  className={`w-full sm:w-auto flex items-center justify-between gap-1.5 h-10 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-bold transition-all shadow-2xs cursor-pointer ${
                    creatorFilter === 'all'
                      ? 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                      : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-200 border-indigo-300 dark:border-indigo-700/80'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <UserCheck className={`w-3.5 h-3.5 shrink-0 ${creatorFilter === 'all' ? 'text-slate-400' : 'text-indigo-600 dark:text-indigo-400'}`} />
                    <span className="truncate sm:max-w-[110px]">
                      {creatorFilter === 'all' ? 'کاربر: همه' : creatorFilter}
                    </span>
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${isCreatorDropdownOpen ? 'rotate-180' : ''}`} />
                </button>

                {isCreatorDropdownOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-56 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-700/80 shadow-xl z-40 p-1 space-y-0.5 animate-in fade-in duration-100 max-h-60 overflow-y-auto">
                    <button
                      type="button"
                      id="creator-filter-all"
                      onClick={() => {
                        setCreatorFilter('all');
                        setIsCreatorDropdownOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                        creatorFilter === 'all' ? 'bg-slate-900 dark:bg-slate-800 text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>همه کاربران ثبت‌کننده</span>
                      </div>
                      <span className="text-[10px] opacity-80 font-mono">({toPersianDigits(invoices.length)})</span>
                    </button>

                    {availableCreators.map((creator) => {
                      const count = invoices.filter((inv) => (inv.createdByName || 'مدیر سیستم') === creator).length;
                      const isSelected = creatorFilter === creator;
                      return (
                        <button
                          key={creator}
                          type="button"
                          onClick={() => {
                            setCreatorFilter(creator);
                            setIsCreatorDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-2.5 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                            isSelected ? 'bg-indigo-600 text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-900 dark:hover:text-indigo-200'
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate min-w-0">
                            <UserCheck className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-white' : 'text-indigo-500'}`} />
                            <span className="truncate">{creator}</span>
                          </div>
                          <span className="text-[10px] opacity-80 font-mono shrink-0 ml-1">({toPersianDigits(count)})</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 4. Sorting Dropdown */}
            <div className={`relative min-w-0 sm:shrink-0 sm:min-w-[135px] ${availableCreators.length === 0 ? 'col-span-2 sm:col-span-1' : ''}`}>
              <select
                id="invoices-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="w-full h-10 appearance-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-7 pl-6 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-slate-500/20 focus:border-slate-400 outline-none cursor-pointer shadow-2xs"
              >
                <option value="date-desc">جدیدترین تاریخ</option>
                <option value="date-asc">قدیمی‌ترین تاریخ</option>
                {!isWarehouse && <option value="total-desc">بیشترین مبلغ</option>}
                {!isWarehouse && <option value="total-asc">کمترین مبلغ</option>}
                {!isWarehouse && <option value="debt-desc">بیشترین مانده طلب</option>}
                <option value="customer-asc">نام خریدار</option>
              </select>
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Reset & Counter Row on Mobile / Inline on Desktop */}
            <div className="col-span-2 sm:col-span-1 flex items-center justify-between sm:justify-end gap-2 sm:mr-auto pt-1 sm:pt-0 border-t border-slate-200/60 dark:border-slate-700/60 sm:border-t-0">
              {(statusFilter !== 'all' || docTypeFilter !== 'all' || creatorFilter !== 'all' || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setDocTypeFilter('all');
                    setCreatorFilter('all');
                    setSearchQuery('');
                  }}
                  className="flex items-center gap-1 h-9 sm:h-10 px-2.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                  title="پاک کردن همه فیلترها"
                >
                  <RotateCcw className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                  <span>حذف فیلترها</span>
                </button>
              )}

              {/* Counter */}
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap mr-auto sm:mr-0">
                نمایش <strong className="text-slate-800 dark:text-slate-100 font-mono">{toPersianDigits(filteredInvoices.length)}</strong> از <strong className="text-slate-800 dark:text-slate-100 font-mono">{toPersianDigits(invoices.length)}</strong> سند
              </div>
            </div>
          </div>
        </div>

        {/* 4. Mobile View: High-Contrast Striped Cards with Bold Separators (Hidden on Desktop) */}
        <div className="block sm:hidden divide-y-2 divide-slate-300 dark:divide-slate-700/80 border-y border-slate-200 dark:border-slate-700/80">
          {filteredInvoices.length === 0 ? (
            <div className="text-center py-12 text-slate-400 bg-white dark:bg-slate-900 p-6 space-y-2.5">
              <ReceiptText className="w-10 h-10 mx-auto text-slate-300" />
              <div className="text-sm font-bold text-slate-600 dark:text-slate-300">هیچ فاکتوری با این مشخصات یافت نشد</div>
              {(searchQuery || statusFilter !== 'all' || docTypeFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                    setDocTypeFilter('all');
                  }}
                  className="px-4 py-2 bg-slate-900 dark:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  پاک کردن همه فیلترها
                </button>
              )}
            </div>
          ) : (
            paginateArray(filteredInvoices, currentPage, pageSize).map((inv, index) => {
              const globalIndex = pageSize > 0 ? (currentPage - 1) * pageSize + index : index;
              const debtInfo = getInvoiceDebtInfo(inv);
              const isPaid = debtInfo.effectivePaymentStatus === 'paid';
              const isPartial = debtInfo.effectivePaymentStatus === 'partial';
              const remainingDebt = debtInfo.remainingDebt;

              return (
                <div
                  key={inv.id}
                  id={`mobile-invoice-card-${inv.id}`}
                  onClick={() => setQuickDetailsInvoice(inv)}
                  className={`${
                    globalIndex % 2 === 1
                      ? 'bg-slate-100/85 dark:bg-slate-800/60 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                      : 'bg-white dark:bg-slate-900 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30'
                  } p-3.5 transition-colors cursor-pointer active:bg-emerald-50/70 dark:active:bg-emerald-950/40 space-y-2.5 overflow-hidden`}
                >
                  {/* Row 1: Row Index, Number, Date, Type & Payment Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {toPersianDigits(globalIndex + 1)}.
                      </span>
                      <span className="font-mono font-black text-slate-900 dark:text-slate-100 text-xs bg-white dark:bg-slate-900 px-2 py-0.5 rounded-lg border border-slate-300/80 dark:border-slate-600/80 shadow-2xs tabular-nums shrink-0">
                        {toPersianDigits(inv.invoiceNumber)}
                      </span>
                      {inv.isProforma && (
                        <>
                          <span
                            className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 shrink-0"
                            title="پیش‌فاکتور"
                          >
                            <FileClock className="w-3.5 h-3.5" />
                          </span>
                          {!isReadOnly && !inv.convertedAt && (() => {
                            const daysAge = getInvoiceDaysAge(inv.date, inv.createdAt);
                            if (daysAge < 7) return null;
                            return (
                              <button
                                type="button"
                                onClick={(e) => handleSendTelegramReminder(e, inv)}
                                disabled={sendingReminderId === inv.id}
                                className={`inline-flex items-center justify-center w-6 h-6 rounded-lg cursor-pointer transition-all disabled:opacity-50 shrink-0 ${
                                  inv.proformaReminderSentAt
                                    ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 border border-sky-200 dark:border-sky-800/70 hover:bg-sky-100 dark:hover:bg-sky-900/60'
                                    : 'bg-amber-500 text-white hover:bg-amber-600 shadow-2xs'
                                }`}
                                title={
                                  inv.proformaReminderSentAt
                                    ? `${toPersianDigits(daysAge)} روز گذشته (یادآوری ارسال شده - کلیک جهت ارسال مجدد به تلگرام)`
                                    : `پیگیری پیش‌فاکتور (${toPersianDigits(daysAge)} روز گذشته) - کلیک جهت ارسال هشدار تلگرام`
                                }
                              >
                                {sendingReminderId === inv.id ? (
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Send className="w-3.5 h-3.5" />
                                )}
                              </button>
                            );
                          })()}
                        </>
                      )}
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                        {toPersianDigits(inv.date)}
                      </span>
                    </div>

                    {!isWarehouse && (
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold text-[10px] flex items-center gap-1 border shrink-0 whitespace-nowrap ${
                        isPaid
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                          : isPartial
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                          : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                      }`}
                    >
                      {isPaid ? 'تسویه کامل' : isPartial ? 'بیعانه' : 'نسیه'}
                    </span>
                    )}
                  </div>

                  {/* Row 2: Full-width Customer Name & Wrapped Amounts (or Item Count for Warehouse) */}
                  <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-1.5 min-w-0">
                    <div className="font-bold text-slate-900 dark:text-slate-100 text-[13px] leading-snug break-words" title={inv.customerName}>
                      {inv.customerName}
                    </div>
                    {isWarehouse ? (
                      <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        <span>{toPersianDigits(inv.items?.length || 0)} ردیف کالا</span>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] tabular-nums">
                        <span className="font-black font-mono text-slate-800 dark:text-slate-100 whitespace-nowrap">
                          {formatPrice(inv.finalTotal, settings.currency)}
                        </span>
                        {!isPaid ? (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] font-mono">
                            {debtInfo.effectivePaid > 0 && (
                              <span
                                className="text-emerald-700 dark:text-emerald-300 font-bold whitespace-nowrap"
                                title={
                                  debtInfo.settledViaLedger
                                    ? `مجموع واریزی‌های ثبت‌شده برای همین فاکتور (شامل ${formatPrice(debtInfo.ledgerAllocated, settings.currency)} واریزی لینک‌شده به این فاکتور)`
                                    : 'مجموع واریزی‌های ثبت‌شده برای همین فاکتور'
                                }
                              >
                                واریزی: {formatPrice(debtInfo.effectivePaid, settings.currency)}
                              </span>
                            )}
                            <span
                              className="text-rose-600 dark:text-rose-400 font-bold whitespace-nowrap"
                              title={
                                debtInfo.settledViaLedger
                                  ? `مانده بر اساس واریزی‌های همین فاکتور (با کسر ${formatPrice(debtInfo.ledgerAllocated, settings.currency)} واریزی ثبت‌شده برای این فاکتور)`
                                  : 'مانده بر اساس واریزی‌های ثبت‌شده برای همین فاکتور'
                              }
                            >
                              مانده: {formatPrice(remainingDebt, settings.currency)}
                            </span>
                          </div>
                        ) : debtInfo.settledViaLedger ? (
                          <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-medium whitespace-nowrap">
                            تسویه (واریزی فاکتور)
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* Row 3: Dedicated Non-Overlapping Actions Bar */}
                  <div
                    className="flex items-center justify-end gap-1.5 flex-wrap pt-2 border-t border-slate-200/60 dark:border-slate-700/60"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {canSettle && !isPaid && (
                      <button
                        type="button"
                        onClick={() => handleOpenPaymentModal(inv)}
                        className="min-h-[34px] px-2.5 py-1.5 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                        title="ثبت دریافتی و تسویه"
                      >
                        <Coins className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>تسویه</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setQuickDetailsInvoice(inv)}
                      className="min-h-[34px] px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>جزئیات</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onViewInvoice(inv)}
                      className="min-h-[34px] px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-200/80 dark:border-slate-700 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                      title="چاپ فاکتور"
                    >
                      <Printer className="w-3.5 h-3.5 shrink-0" />
                      <span>چاپ</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 5. Desktop View: Ultra-Clean Single-Row Table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-right border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80 select-none">
                <th className="py-3 px-3 font-bold text-center w-10">#</th>
                <th className="py-3 px-3 font-bold">شماره سند</th>
                <th className="py-3 px-3 font-bold">خریدار / مشتری</th>
                <th className="py-3 px-3 font-bold">ثبت‌کننده</th>
                <th className="py-3 px-3 font-bold">تاریخ</th>
                <th className="py-3 px-3 font-bold text-left">{isWarehouse ? 'تعداد اقلام' : 'مبلغ کل و وضعیت / مانده'}</th>
                <th className="py-3 px-3 font-bold text-center w-36">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-14 text-slate-400 bg-white dark:bg-slate-900">
                    <ReceiptText className="w-9 h-9 mx-auto mb-2 text-slate-300" />
                    <div className="text-sm font-bold text-slate-600 dark:text-slate-300">هیچ فاکتوری با مشخصات انتخابی یافت نشد</div>
                  </td>
                </tr>
              ) : (
                paginateArray(filteredInvoices, currentPage, pageSize).map((inv, index) => {
                  const globalIndex = pageSize > 0 ? (currentPage - 1) * pageSize + index : index;
                  const debtInfo = getInvoiceDebtInfo(inv);
                  const isPaid = debtInfo.effectivePaymentStatus === 'paid';
                  const isPartial = debtInfo.effectivePaymentStatus === 'partial';
                  const remainingDebt = debtInfo.remainingDebt;

                  return (
                    <tr 
                      key={inv.id} 
                      onClick={() => setQuickDetailsInvoice(inv)}
                      className={`${globalIndex % 2 === 1 ? 'bg-slate-50/70 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'} hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer group`}
                    >
                      {/* Row index */}
                      <td className="py-3 px-3 text-center text-slate-400 font-mono font-bold text-[11px]">
                        {toPersianDigits(globalIndex + 1)}
                      </td>

                      {/* Invoice Number */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono font-black text-slate-900 dark:text-slate-100 text-xs flex items-center gap-1.5">
                          <span className="bg-slate-100 dark:bg-slate-800 group-hover:bg-white dark:group-hover:bg-slate-700 px-2.5 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700/80 dark:group-hover:border-slate-600 transition-colors">
                            {toPersianDigits(inv.invoiceNumber)}
                          </span>
                          {inv.isProforma && (
                            <>
                              <span
                                className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 shrink-0"
                                title="پیش‌فاکتور"
                              >
                                <FileClock className="w-3.5 h-3.5" />
                              </span>
                              {!isReadOnly && !inv.convertedAt && (() => {
                                const daysAge = getInvoiceDaysAge(inv.date, inv.createdAt);
                                if (daysAge < 7) return null;
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => handleSendTelegramReminder(e, inv)}
                                    disabled={sendingReminderId === inv.id}
                                    className={`inline-flex items-center justify-center w-6 h-6 rounded-lg cursor-pointer transition-all disabled:opacity-50 shrink-0 ${
                                      inv.proformaReminderSentAt
                                        ? 'bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-600 dark:text-sky-400 border border-sky-200 dark:border-sky-800/70'
                                        : 'bg-amber-500 hover:bg-amber-600 text-white shadow-2xs'
                                    }`}
                                    title={
                                      inv.proformaReminderSentAt
                                        ? `${toPersianDigits(daysAge)} روز گذشته (یادآوری ارسال شده - کلیک جهت ارسال مجدد به تلگرام)`
                                        : `پیگیری پیش‌فاکتور (${toPersianDigits(daysAge)} روز گذشته) - کلیک جهت ارسال هشدار تلگرام`
                                    }
                                  >
                                    {sendingReminderId === inv.id ? (
                                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Send className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                );
                              })()}
                            </>
                          )}
                        </div>
                      </td>

                      {/* Customer Name */}
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-xs text-xs" title={inv.customerName}>
                            {inv.customerName}
                          </span>
                          {inv.customerPhone && (
                            <span className="text-[10px] text-slate-400 font-mono hidden lg:inline">
                              ({toPersianDigits(inv.customerPhone)})
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Created By User */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                          <UserCheck className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate max-w-[100px]">{inv.createdByName || 'مدیر سیستم'}</span>
                        </span>
                      </td>

                      {/* Issue Date */}
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300 font-mono text-xs whitespace-nowrap">
                        {toPersianDigits(inv.date)}
                      </td>

                      {/* Amount & Status (or Item Count for Warehouse) */}
                      <td className="py-3 px-3 text-left whitespace-nowrap font-['Vazirmatn']">
                        {isWarehouse ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[11px] font-mono">
                            {toPersianDigits(inv.items?.length || 0)} ردیف
                          </span>
                        ) : (
                        <div className="flex items-center justify-end gap-2">
                          <div className="text-left">
                            <span className="font-black text-slate-900 dark:text-slate-100 text-xs font-mono block">
                              {formatPrice(inv.finalTotal, settings.currency)}
                            </span>
                            {!isPaid ? (
                              <div className="space-y-0.5">
                                {debtInfo.effectivePaid > 0 && (
                                  <span
                                    className="text-[9.5px] text-emerald-700 dark:text-emerald-300 font-bold block font-mono"
                                    title={
                                      debtInfo.settledViaLedger
                                        ? `مجموع واریزی‌های همین فاکتور (شامل ${formatPrice(debtInfo.ledgerAllocated, settings.currency)} واریزی ثبت‌شده در صورتحساب بابت همین فاکتور)`
                                        : 'مجموع واریزی‌های ثبت‌شده برای همین فاکتور'
                                    }
                                  >
                                    واریزی: {formatPrice(debtInfo.effectivePaid, settings.currency)}
                                  </span>
                                )}
                                <span
                                  className="text-[10px] text-rose-600 dark:text-rose-400 font-bold block font-mono"
                                  title={
                                    debtInfo.settledViaLedger
                                      ? `مانده بر اساس واریزی‌های همین فاکتور (با کسر ${formatPrice(debtInfo.ledgerAllocated, settings.currency)} واریزی لینک‌شده به این فاکتور)`
                                      : 'مانده بر اساس واریزی‌های همین فاکتور'
                                  }
                                >
                                  مانده: {formatPrice(remainingDebt, settings.currency)}
                                </span>
                              </div>
                            ) : debtInfo.settledViaLedger ? (
                              <span
                                className="text-[9.5px] text-emerald-700/90 dark:text-emerald-300/90 font-medium block"
                                title={`تسویه‌شده بر اساس واریزی‌های ثبت‌شده برای همین فاکتور (${formatPrice(debtInfo.ledgerAllocated, settings.currency)} در صورتحساب)`}
                              >
                                تسویه (واریزی فاکتور)
                              </span>
                            ) : null}
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold text-[10px] border shrink-0 ${
                              isPaid
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                                : isPartial
                                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                                : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                            }`}
                            title={
                              debtInfo.settledViaLedger
                                ? isPaid
                                  ? `تسویه شده با واریزی‌های ثبت‌شده برای همین فاکتور (${formatPrice(debtInfo.ledgerAllocated, settings.currency)})`
                                  : `بخشی از فاکتور با واریزی‌های ثبت‌شده برای همین فاکتور پوشش داده شده است (${formatPrice(debtInfo.ledgerAllocated, settings.currency)})`
                                : undefined
                            }
                          >
                            {isPaid ? 'تسویه' : isPartial ? 'بیعانه' : 'نسیه'}
                          </span>
                        </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setQuickDetailsInvoice(inv)}
                            className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            title="مشاهده اطلاعات کامل، اقلام و عملیات فاکتور"
                          >
                            <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>جزئیات</span>
                          </button>

                          <button
                            id={`view-invoice-btn-${inv.id}`}
                            type="button"
                            onClick={() => onViewInvoice(inv)}
                            title="مشاهده و چاپ مستقیم"
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>

                          {canManageShareLinks && (
                            <button
                              id={`share-link-btn-${inv.id}`}
                              type="button"
                              onClick={() => handleOpenShareModal(inv)}
                              title="ارسال و اشتراک لینک نسخه تحت وب برای مشتری"
                              className="p-1.5 text-sky-600 dark:text-sky-400 hover:text-sky-800 dark:hover:text-sky-200 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded-lg transition-colors cursor-pointer"
                            >
                              <Globe className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filteredInvoices.length > 0 && (
          <div className="p-3 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/40">
            <SmartPagination
              currentPage={currentPage}
              totalItems={filteredInvoices.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="فاکتور"
            />
          </div>
        )}

        {/* 6. Summary Footer Bar */}
        {filteredInvoices.length > 0 && (
          <div className="bg-slate-50 dark:bg-slate-800/70 p-3 sm:p-4 rounded-b-2xl border-t border-slate-200/80 dark:border-slate-700/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-4 text-slate-600 dark:text-slate-300">
              <span>
                تعداد کل: <strong className="text-slate-900 dark:text-slate-100 font-mono">{toPersianDigits(filteredInvoices.length)}</strong> فقره سند
              </span>
              {!isWarehouse && (
                <>
                  <span className="hidden sm:inline text-slate-300">|</span>
                  <span className="hidden sm:inline">
                    جمع وصول شده: <strong className="text-emerald-700 dark:text-emerald-300 font-bold">{formatPrice(filteredSummary.totalCollected, settings.currency)}</strong>
                  </span>
                </>
              )}
            </div>

            {!isWarehouse && (
              <div className="flex items-center gap-3">
                {filteredSummary.totalDebt > 0 && (
                  <span className="text-amber-800 dark:text-amber-300 font-bold">
                    مانده طلب فیلترشده: {formatPrice(filteredSummary.totalDebt, settings.currency)}
                  </span>
                )}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 px-3 py-1.5 rounded-xl font-bold text-slate-900 dark:text-slate-100 shadow-2xs">
                  جمع کل مبلغ فیلترشده: <span className="font-black text-emerald-800 dark:text-emerald-300 font-mono">{formatPrice(filteredSummary.totalAmount, settings.currency)}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* MODAL 1: Quick Payment Status Update Modal */}
      {paymentModalInvoice && (() => {
        const modalPrevPaid = Math.max(0, Number(paymentModalInvoice.paidAmount) || 0);
        const modalRemaining = Math.max(0, paymentModalInvoice.finalTotal - modalPrevPaid);
        const modalHistory = Array.isArray(paymentModalInvoice.paymentHistory)
          ? paymentModalInvoice.paymentHistory
          : [];
        return (
        <div
          id="update-payment-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700/80 text-right space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50">
                  <Banknote className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    ثبت دریافت و تسویه حساب
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    فاکتور #{toPersianDigits(paymentModalInvoice.invoiceNumber)} - {paymentModalInvoice.customerName}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalInvoice(null)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Invoice financial summary */}
            <div className="grid grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 text-xs">
              <div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block">مبلغ کل:</span>
                <span className="font-bold text-slate-900 dark:text-slate-100 font-mono text-[11px]">
                  {formatPrice(paymentModalInvoice.finalTotal, settings.currency)}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block">پرداخت‌شده:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-300 font-mono text-[11px]">
                  {formatPrice(modalPrevPaid, settings.currency)}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block">مانده فعلی:</span>
                <span className="font-bold text-rose-700 dark:text-rose-300 font-mono text-[11px]">
                  {formatPrice(modalRemaining, settings.currency)}
                </span>
              </div>
            </div>
            {(() => {
              const modalDebtInfo = getInvoiceDebtInfo(paymentModalInvoice);
              if (modalDebtInfo.ledgerAllocated <= 0) return null;
              return (
                <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 text-[11px] font-bold text-sky-900 dark:text-sky-200 leading-relaxed">
                  مبلغ {formatPrice(modalDebtInfo.ledgerAllocated, settings.currency)} واریزی مرتبط با همین فاکتور در صورتحساب مشتری «{paymentModalInvoice.customerName}» ثبت شده است؛ مانده با احتساب آن: {formatPrice(modalDebtInfo.remainingDebt, settings.currency)}.
                </div>
              );
            })()}

            {/* Previous recorded payments list */}
            {modalHistory.length > 0 && (
              <div className="bg-slate-50/70 dark:bg-slate-800/40 p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-700/70 space-y-1.5">
                <div className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                  دریافتی‌های ثبت‌شده قبلی ({toPersianDigits(modalHistory.length)} مورد):
                </div>
                <div className="max-h-24 overflow-y-auto space-y-1">
                  {modalHistory.map((p, idx) => (
                    <div
                      key={p.id || idx}
                      className="flex items-center justify-between gap-2 text-[10.5px] bg-white dark:bg-slate-900 rounded-lg px-2 py-1 border border-slate-200/70 dark:border-slate-700/60"
                    >
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        {toPersianDigits(p.date || paymentModalInvoice.date)} •{' '}
                        {p.paymentMethod === 'cheque'
                          ? 'چک'
                          : p.paymentMethod === 'cash'
                          ? 'نقد'
                          : p.paymentMethod === 'pos'
                          ? 'کارتخوان'
                          : p.paymentMethod === 'transfer'
                          ? 'حواله'
                          : 'دریافتی'}
                      </span>
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {formatPrice(p.amount, settings.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Status & Receive Method Selection */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                نوع ثبت دریافت جدید:
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentReceiveMode('paid');
                    setPaymentNewStatus('paid');
                    setPaymentNewAmount(modalRemaining);
                    setPaymentModalError('');
                  }}
                  className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    paymentReceiveMode === 'paid'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  <span>تسویه کامل مانده</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPaymentReceiveMode('partial');
                    setPaymentNewStatus('partial');
                    setPaymentNewAmount(0);
                    setPaymentModalError('');
                  }}
                  className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    paymentReceiveMode === 'partial'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>بیعانه / قسط جدید</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPaymentReceiveMode('cheque');
                    setPaymentNewAmount(modalRemaining);
                    setPaymentNewStatus(modalRemaining > 0 ? 'paid' : paymentModalInvoice.paymentStatus);
                    if (!paymentChequeName && paymentModalInvoice.customerName) {
                      setPaymentChequeName(paymentModalInvoice.customerName);
                    }
                    setPaymentModalError('');
                  }}
                  className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    paymentReceiveMode === 'cheque'
                      ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <CreditCard className="w-4 h-4 shrink-0" />
                  <span>دریافت چک جدید</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPaymentReceiveMode('unpaid');
                    setPaymentNewStatus('unpaid');
                    setPaymentNewAmount(0);
                    setPaymentModalError('');
                  }}
                  className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    paymentReceiveMode === 'unpaid'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>بازگشت به نسیه</span>
                </button>
              </div>
            </div>

            {/* Method + Note for paid or partial */}
            {(paymentReceiveMode === 'paid' || paymentReceiveMode === 'partial') && modalRemaining > 0 && (
              <div className="space-y-2.5 p-3 bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 rounded-xl">
                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">روش دریافت وجه:</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([
                      { key: 'cash', label: 'نقد' },
                      { key: 'pos', label: 'کارتخوان' },
                      { key: 'transfer', label: 'حواله بانکی' },
                    ] as const).map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setPaymentEntryMethod(m.key)}
                        className={`py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                          paymentEntryMethod === m.key
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {paymentReceiveMode === 'paid' && (
                  <div className="flex items-center justify-between text-[11px] bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 rounded-lg px-2.5 py-2 text-emerald-900 dark:text-emerald-200">
                    <span>مبلغ این دریافت جدید (تسویه مانده):</span>
                    <strong className="font-mono">{formatPrice(modalRemaining, settings.currency)}</strong>
                  </div>
                )}

                {paymentReceiveMode === 'partial' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="partial-paid-amount-input" className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                        مبلغ این دریافت جدید ({settings.currency}):
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentNewAmount(modalRemaining);
                          setPaymentModalError('');
                        }}
                        className="text-[10px] font-bold text-amber-700 dark:text-amber-300 underline cursor-pointer"
                      >
                        کل مانده
                      </button>
                    </div>
                    <NumericInput
                      id="partial-paid-amount-input"
                      value={paymentNewAmount}
                      onChange={(num) => {
                        setPaymentNewAmount(num);
                        setPaymentModalError('');
                      }}
                      min={0}
                      max={modalRemaining}
                      currency={settings.currency}
                      showWords={true}
                      className="w-full min-h-[44px] bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-700 dark:text-slate-300 pt-0.5">
                      <span>جمع پرداختی پس از این ثبت:</span>
                      <strong className="text-emerald-700 dark:text-emerald-300 font-mono">
                        {formatPrice(Math.min(paymentModalInvoice.finalTotal, modalPrevPaid + Math.max(0, paymentNewAmount)), settings.currency)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-amber-900 dark:text-amber-200">
                      <span>مانده طلب پس از این دریافت:</span>
                      <strong className="text-rose-700 dark:text-rose-300 font-mono">
                        {formatPrice(Math.max(0, modalRemaining - Math.max(0, paymentNewAmount)), settings.currency)}
                      </strong>
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">
                    توضیح / شماره پیگیری (اختیاری):
                  </label>
                  <input
                    type="text"
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    placeholder="مثلاً شماره فیش، نام بانک یا توضیح قسط..."
                    className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                  />
                </div>
              </div>
            )}

            {/* If Receive Cheque mode, show cheque details + amount */}
            {paymentReceiveMode === 'cheque' && modalRemaining > 0 && (
              <div className="space-y-3 p-3.5 bg-sky-50/70 dark:bg-sky-950/45 border border-sky-200/90 rounded-xl">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-sky-200/80 dark:border-sky-800/70">
                  <span className="text-xs font-bold text-sky-950 dark:text-sky-200 flex items-center gap-1.5">
                    <CreditCard className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>مشخصات چک دریافتی جدید (صیادی)</span>
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                    paymentNewAmount >= modalRemaining
                      ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                      : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                  }`}>
                    {paymentNewAmount >= modalRemaining ? 'تسویه مانده با چک' : 'بخشی از مانده'}
                  </span>
                </div>

                {/* Cheque Amount */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="cheque-paid-amount-input" className="text-[11px] font-bold text-sky-900 dark:text-sky-200">
                      مبلغ این چک ({settings.currency}):
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentNewAmount(modalRemaining);
                        setPaymentModalError('');
                      }}
                      className="text-[10px] font-bold text-sky-700 dark:text-sky-300 hover:text-sky-900 dark:hover:text-sky-200 underline cursor-pointer"
                    >
                      کل مانده فاکتور
                    </button>
                  </div>
                  <NumericInput
                    id="cheque-paid-amount-input"
                    value={paymentNewAmount}
                    onChange={(num) => {
                      setPaymentNewAmount(num);
                      setPaymentModalError('');
                    }}
                    min={0}
                    max={modalRemaining}
                    currency={settings.currency}
                    showWords={true}
                    className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700/80 rounded-xl px-3 py-1.5 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 outline-none"
                  />
                  <div className="flex items-center justify-between text-[11px] text-sky-900 dark:text-sky-200">
                    <span>مانده طلب پس از ثبت این چک:</span>
                    <strong className="text-rose-700 dark:text-rose-300 font-mono">
                      {formatPrice(Math.max(0, modalRemaining - Math.max(0, paymentNewAmount)), settings.currency)}
                    </strong>
                  </div>
                </div>

                {/* Cheque Number */}
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-sky-900 dark:text-sky-200 block">
                    شماره چک / شناسه ۱۶ رقمی صیادی:
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={paymentChequeNumber}
                    onChange={(e) => {
                      setPaymentChequeNumber(e.target.value);
                      setPaymentModalError('');
                    }}
                    placeholder="مثلاً 1234567890123456"
                    className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700/80 rounded-xl px-3 py-1.5 text-xs font-mono text-left text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 outline-none"
                  />
                </div>

                {/* Due Date & Owner/Bank */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-sky-900 dark:text-sky-200 block">
                      تاریخ سررسید چک:
                    </label>
                    <JalaliDatePicker
                      value={paymentChequeDueDate}
                      onChange={(val) => {
                        setPaymentChequeDueDate(val);
                        setPaymentModalError('');
                      }}
                      placeholder="انتخاب تاریخ سررسید"
                      buttonClassName="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700/80 rounded-xl px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-sky-900 dark:text-sky-200 block">
                      صاحب حساب / نام بانک:
                    </label>
                    <input
                      type="text"
                      value={paymentChequeName}
                      onChange={(e) => setPaymentChequeName(e.target.value)}
                      placeholder="نام صاحب چک یا بانک..."
                      className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700/80 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-sky-900 dark:text-sky-200 block">
                    توضیحات (اختیاری):
                  </label>
                  <input
                    type="text"
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    placeholder="توضیح دلخواه درباره این چک..."
                    className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700/80 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 outline-none"
                  />
                </div>
              </div>
            )}

            {paymentReceiveMode === 'unpaid' && modalPrevPaid > 0 && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200 text-xs leading-relaxed">
                با ذخیره در حالت «بازگشت به نسیه»، تمام دریافتی‌های ثبت‌شده قبلی این فاکتور پاک شده و کل مبلغ به بدهی مشتری برمی‌گردد.
              </div>
            )}

            {paymentReceiveMode !== 'unpaid' && modalRemaining <= 0 && (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200 text-xs">
                این فاکتور قبلاً به طور کامل تسویه شده است.
              </div>
            )}

            {/* Inline Validation Message */}
            {paymentModalError && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{paymentModalError}</span>
              </div>
            )}

            {/* Modal Actions */}
            <div className="flex items-center gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPaymentModalInvoice(null)}
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleSavePaymentStatus}
                className={`flex-1 min-h-[44px] py-2.5 px-4 rounded-xl text-xs font-bold text-white shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  paymentReceiveMode === 'cheque'
                    ? 'bg-sky-600 hover:bg-sky-700 shadow-sky-200'
                    : paymentReceiveMode === 'unpaid'
                    ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-200'
                    : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-200 dark:shadow-emerald-950/50'
                }`}
              >
                <Check className="w-4 h-4" />
                <span>
                  {paymentReceiveMode === 'cheque'
                    ? 'ثبت چک جدید'
                    : paymentReceiveMode === 'unpaid'
                    ? 'بازگشت به نسیه'
                    : 'ثبت دریافت جدید'}
                </span>
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* MODAL 2: Delete Invoice Confirmation Modal */}
      {invoiceToDelete && (
        <div 
          id="delete-invoice-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700/80 text-right">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center mb-4 mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 text-center mb-2">
              حذف فاکتور
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 text-center mb-6 leading-relaxed">
              آیا از حذف فاکتور شماره <span className="font-bold text-slate-800 dark:text-slate-100 font-mono">«{invoiceToDelete.invoiceNumber}»</span> (مشتری: {invoiceToDelete.customerName}) اطمینان دارید؟
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                id="cancel-delete-invoice-btn"
                onClick={() => setInvoiceToDelete(null)}
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                id="confirm-delete-invoice-btn"
                onClick={() => {
                  onDeleteInvoice(invoiceToDelete.id);
                  setInvoiceToDelete(null);
                }}
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 shadow-sm shadow-rose-200 dark:shadow-rose-950/50 transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>بله، حذف شود</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Return Invoice to Stock Confirmation Modal */}
      {invoiceToReturn && (
        <div 
          id="return-invoice-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700/80 text-right">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center mb-4 mx-auto">
              <RotateCcw className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 text-center mb-2">
              مرجوعی فاکتور و بازگشت اقلام به انبار
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 text-center mb-6 leading-relaxed">
              آیا از مرجوع کردن فاکتور شماره <span className="font-bold text-slate-800 dark:text-slate-100 font-mono">«{invoiceToReturn.invoiceNumber}»</span> و بازگرداندن کلیه اقلام آن به موجودی انبار اطمینان دارید؟
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                id="cancel-return-invoice-btn"
                onClick={() => setInvoiceToReturn(null)}
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                id="confirm-return-invoice-btn"
                onClick={() => {
                  onReturnInvoiceToStock(invoiceToReturn);
                  setInvoiceToReturn(null);
                }}
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 shadow-sm shadow-amber-200 dark:shadow-amber-950/50 transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                <span>تایید مرجوعی</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: Convert Proforma to Invoice Modal */}
      {proformaToConvert && (
        <div
          id="convert-proforma-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700/80 text-right overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
              <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300">
                <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50">
                  <ArrowRightLeft className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    تبدیل پیش‌فاکتور به فاکتور رسمی فروش
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    نهایی‌سازی سند و کسر خودکار اقلام از موجودی انبار
                  </span>
                </div>
              </div>
              <button
                type="button"
                id="close-convert-proforma-modal-btn"
                onClick={() => setProformaToConvert(null)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-4 pr-1 text-xs">
              {/* Summary card */}
              <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl p-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <span className="text-[11px] text-slate-400 block">شماره پیش‌فاکتور:</span>
                  <strong className="text-slate-800 dark:text-slate-100 font-mono">{toPersianDigits(proformaToConvert.invoiceNumber)}</strong>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">خریدار:</span>
                  <strong className="text-slate-800 dark:text-slate-100">{proformaToConvert.customerName}</strong>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">تاریخ صدور:</span>
                  <strong className="text-slate-800 dark:text-slate-100 font-mono">{proformaToConvert.date}</strong>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">جمع کل مبلغ:</span>
                  <strong className="text-slate-900 dark:text-slate-100 font-bold">{formatPrice(proformaToConvert.finalTotal, settings.currency)}</strong>
                </div>
              </div>

              {/* New Invoice Number Input */}
              <div className="space-y-1">
                <label htmlFor="conversion-new-number-input" className="font-bold text-slate-700 dark:text-slate-200 block">
                  شماره فاکتور رسمی جدید:
                </label>
                <input
                  type="text"
                  id="conversion-new-number-input"
                  value={conversionNewNumber}
                  onChange={(e) => setConversionNewNumber(e.target.value)}
                  placeholder="مثال: INV-1001"
                  className="w-full min-h-[44px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none"
                />
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                  پیش‌فرض بر اساس پیشوند فاکتورهای قطعی (INV-) ایجاد شده و قابل ویرایش است.
                </span>
              </div>

              {/* Inventory Stock Verification Check */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <PackageCheck className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                    <span>بررسی وضعیت موجودی انبار برای اقلام پیش‌فاکتور:</span>
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {toPersianDigits(proformaToConvert.items.length)} ردیف کالا
                  </span>
                </div>

                <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                      <tr>
                        <th className="p-2 font-bold">نام کالا</th>
                        <th className="p-2 font-bold text-center">تعداد فاکتور</th>
                        <th className="p-2 font-bold text-center">موجودی فعلی انبار</th>
                        <th className="p-2 font-bold text-center">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {proformaToConvert.items.map((item, idx) => {
                        const rowIsService = !item.productId || isServiceItem(item, products);
                        const prod = !rowIsService ? products.find((p) => p.id === item.productId) : undefined;
                        const currentStock = prod ? getAvailableStockForItem(prod, item.variantId) : 0;
                        const isSufficient = rowIsService || !prod ? true : currentStock >= item.quantity;
                        const remaining = currentStock - item.quantity;

                        return (
                          <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                            <td className="p-2 font-medium text-slate-800 dark:text-slate-100">
                              {item.productName}
                              {item.variantName && !item.productName.includes(item.variantName) && (
                                <span className="text-slate-400 text-[10.5px] mr-1">
                                  ({item.variantName})
                                </span>
                              )}
                            </td>
                            <td className="p-2 text-center font-bold font-mono">
                              {toPersianDigits(item.quantity)} {item.unit}
                            </td>
                            <td className="p-2 text-center font-mono text-slate-700 dark:text-slate-200">
                              {rowIsService ? (
                                <span className="text-slate-400">—</span>
                              ) : prod ? (
                                <span>{toPersianDigits(currentStock)} {item.unit}</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="p-2 text-center">
                              {rowIsService ? (
                                <span className="inline-flex items-center gap-1 text-[11px] text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 px-2 py-0.5 rounded font-bold">
                                  خدمت / غیرانباری
                                </span>
                              ) : !prod ? (
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded font-bold">
                                  ناموجود در کاتالوگ
                                </span>
                              ) : isSufficient ? (
                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded font-bold">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>کافی (باقی: {toPersianDigits(remaining)})</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 px-2 py-0.5 rounded font-bold">
                                  <AlertCircle className="w-3 h-3" />
                                  <span>کسری موجودی ({toPersianDigits(Math.abs(remaining))})</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Explanation Note */}
              <div className="bg-indigo-50/70 dark:bg-indigo-950/45 border border-indigo-100 dark:border-indigo-900/50 rounded-xl p-3 text-indigo-900 dark:text-indigo-200 leading-relaxed text-xs">
                <strong>توجه:</strong> با تایید این عملیات، این سند بلافاصله از حالت پیش‌فاکتور خارج شده و با شماره انتخابی به فاکتور قطعی تبدیل می‌گردد؛ همچنین کلیه اقلام فوق از کاردکس و موجودی انبار کسر خواهند شد.
              </div>

              {settings.telegramBotEnabled && (settings.telegramAutoSendInvoice || settings.telegramAutoSendOnProformaConvert) && (
                <div className="bg-[#229ED9]/10 border border-[#229ED9]/30 rounded-xl p-2.5 text-[#006699] text-[11px] flex items-center gap-2">
                  <span className="text-base">✈️</span>
                  <span><strong>اتوماسیون فعال:</strong> بلافاصله پس از تایید تبدیل، فایل PDF فاکتور رسمی به تلگرام ارسال خواهد شد.</span>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center gap-3 pt-4 border-t border-slate-100 dark:border-slate-800 mt-2">
              <button
                type="button"
                id="cancel-convert-proforma-btn"
                onClick={() => setProformaToConvert(null)}
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                id="confirm-convert-proforma-btn"
                onClick={handleConfirmConvert}
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-sm shadow-indigo-200 dark:shadow-indigo-950/50 transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>تایید تبدیل و کسر از انبار</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INVOICE QUICK DETAILS MODAL */}
      <InvoiceQuickDetailsModal
        isOpen={Boolean(quickDetailsInvoice)}
        invoice={quickDetailsInvoice}
        settings={settings}
        currentUser={currentUser}
        onClose={() => setQuickDetailsInvoice(null)}
        onViewInvoice={(inv) => {
          setQuickDetailsInvoice(null);
          onViewInvoice(inv);
        }}
        onEditInvoice={canCreate && onEditInvoice ? (inv) => {
          setQuickDetailsInvoice(null);
          onEditInvoice(inv);
        } : undefined}
        onOpenPaymentModal={canSettle ? (inv) => {
          setQuickDetailsInvoice(null);
          handleOpenPaymentModal(inv);
        } : undefined}
        onOpenShareLinkModal={!isReadOnly ? (inv) => {
          setQuickDetailsInvoice(null);
          handleOpenShareModal(inv);
        } : undefined}
        onConvertProforma={canCreate ? (inv) => {
          setQuickDetailsInvoice(null);
          handleOpenConvertModal(inv);
        } : undefined}
        onReturnInvoiceToStock={canDelete ? (inv) => {
          setQuickDetailsInvoice(null);
          setInvoiceToReturn(inv);
        } : undefined}
        onDeleteInvoice={canDelete ? (invId) => {
          const inv = invoices.find((i) => i.id === invId);
          setQuickDetailsInvoice(null);
          if (inv) setInvoiceToDelete(inv);
        } : undefined}
        onExportCustomer={(inv) => {
          setQuickDetailsInvoice(null);
          const found = customersList.find((c) => c.id === inv.customerId || c.name.trim().toLowerCase() === inv.customerName.trim().toLowerCase());
          setCustomerExportSelected(found || {
            id: inv.customerId || `cust-${inv.customerName}`,
            name: inv.customerName,
            phone: inv.customerPhone || '',
            createdAt: inv.date,
          });
          setIsCustomerExportModalOpen(true);
        }}
      />

      {/* CUSTOMER INVOICES & EXIT SLIPS EXCEL EXPORT MODAL */}
      {isCustomerExportModalOpen && (
        <CustomerExportModal
          isOpen={isCustomerExportModalOpen}
          onClose={() => {
            setIsCustomerExportModalOpen(false);
            setCustomerExportSelected(null);
          }}
          initialCustomerId={customerExportSelected?.id}
          initialReportType="invoices"
          customers={customersList}
          invoices={invoices}
          settings={settings}
        />
      )}

      {/* MODAL: CHOOSE CUSTOMER FOR BULK SETTLEMENT */}
      {isBulkPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-slate-900 dark:bg-slate-800 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-amber-400" />
                <h3 className="font-black text-sm sm:text-base">
                  انتخاب مشتری جهت تسویه یکباره فاکتورها
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsBulkPickerOpen(false);
                  setBulkPickerSearch('');
                }}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={bulkPickerSearch}
                  onChange={(e) => setBulkPickerSearch(e.target.value)}
                  placeholder="جستجوی نام یا شماره مشتری..."
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-9 pl-3 py-2 text-xs outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>
            </div>

            <div className="p-4 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 max-h-[50vh]">
              {debtorCustomers.filter((d) => 
                d.customer.name.toLowerCase().includes(bulkPickerSearch.toLowerCase()) ||
                (d.customer.phone && d.customer.phone.includes(bulkPickerSearch))
              ).length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-xs">
                  هیچ مشتری با بدهی تسویه‌نشده یافت نشد.
                </div>
              ) : (
                debtorCustomers
                  .filter((d) => 
                    d.customer.name.toLowerCase().includes(bulkPickerSearch.toLowerCase()) ||
                    (d.customer.phone && d.customer.phone.includes(bulkPickerSearch))
                  )
                  .map(({ customer, debt, count }) => (
                    <button
                      key={customer.id}
                      type="button"
                      onClick={() => {
                        setIsBulkPickerOpen(false);
                        setBulkPickerSearch('');
                        setBulkPaymentCustomer(customer);
                      }}
                      className="w-full p-3 flex items-center justify-between text-right hover:bg-amber-50/60 dark:hover:bg-amber-950/40 transition-colors rounded-xl group cursor-pointer"
                    >
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs group-hover:text-amber-900 dark:group-hover:text-amber-300">
                          {customer.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {toPersianDigits(count)} فاکتور تسویه‌نشده
                          {customer.phone && ` | تلفن: ${toPersianDigits(customer.phone)}`}
                        </div>
                      </div>
                      <div className="text-left shrink-0">
                        <div className="text-xs font-black text-rose-700 dark:text-rose-300 font-mono">
                          {formatPrice(debt, settings.currency)}
                        </div>
                        <span className="text-[10px] text-amber-700 dark:text-amber-300 font-bold group-hover:underline">
                          تسویه فاکتورها ←
                        </span>
                      </div>
                    </button>
                  ))
              )}
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setIsBulkPickerOpen(false);
                  setBulkPickerSearch('');
                }}
                className="px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOMER BULK PAYMENT MODAL */}
      {bulkPaymentCustomer && (
        <CustomerBulkPaymentModal
          isOpen={!!bulkPaymentCustomer}
          onClose={() => setBulkPaymentCustomer(null)}
          customer={bulkPaymentCustomer}
          invoices={invoices}
          settings={settings}
          onConfirmPayment={(updates, details) => {
            if (onBatchUpdatePaymentStatus) {
              onBatchUpdatePaymentStatus(updates, details);
            }
          }}
        />
      )}

      {/* INVOICE PUBLIC WEB SHARE LINK MODAL */}
      {selectedShareLinkInvoice && (
        <InvoiceShareLinkModal
          isOpen={!!selectedShareLinkInvoice}
          invoice={selectedShareLinkInvoice}
          settings={settings}
          onClose={() => setSelectedShareLinkInvoice(null)}
          onUpdateInvoice={(updated) => {
            setSelectedShareLinkInvoice(updated);
          }}
        />
      )}
    </div>
  );
};
