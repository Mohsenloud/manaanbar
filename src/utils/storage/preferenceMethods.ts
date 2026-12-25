import { DEFAULT_PRINT_LAYOUT, PrintLayoutSettings } from '../../types';
import {
  ExitSlipPrintPreferences,
  ExportModalPreferences,
  InvoicePrintPreferences,
  STORAGE_KEYS,
} from './constants';
import { safeLocalStorageGet, safeLocalStorageRemove, safeLocalStorageSet } from './localCache';

export const preferenceMethods = {
  // PRINT & PDF EXPORT PREFERENCES PERSISTENCE
  // ماندگاری آخرین وضعیت تنظیمات چاپ و خروجی PDF در فاکتورها و حواله‌های خروج
  // -------------------------------------------------------------
  getInvoicePrintPreferences(this: any): InvoicePrintPreferences {
    const settings = this.getSettings();
    let template: 'standard' | 'official' | 'thermal' | 'simple' = settings.defaultTemplate || 'standard';
    let pageSize: 'a4' | 'a5' = settings.printLayout?.defaultPageSize || 'a4';
    let orientation: 'portrait' | 'landscape' = settings.printLayout?.defaultOrientation || 'portrait';

    try {
      const raw = safeLocalStorageGet(STORAGE_KEYS.INVOICE_PRINT_PREFERENCES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.template) template = parsed.template;
          if (parsed.pageSize) pageSize = parsed.pageSize;
          if (parsed.orientation) orientation = parsed.orientation;
        }
      } else {
        let migrated = false;
        const legTpl = safeLocalStorageGet('sepehr_last_view_template');
        if (legTpl === 'standard' || legTpl === 'official' || legTpl === 'thermal' || legTpl === 'simple') {
          template = legTpl;
          migrated = true;
        }
        const legSize = safeLocalStorageGet('invoice_paper_size');
        if (legSize === 'a4' || legSize === 'a5') {
          pageSize = legSize;
          migrated = true;
        }
        const legOrient = safeLocalStorageGet('invoice_orientation');
        if (legOrient === 'portrait' || legOrient === 'landscape') {
          orientation = legOrient;
          migrated = true;
        }
        if (migrated) {
          safeLocalStorageSet(STORAGE_KEYS.INVOICE_PRINT_PREFERENCES, JSON.stringify({ template, pageSize, orientation }));
          safeLocalStorageRemove('sepehr_last_view_template');
          safeLocalStorageRemove('invoice_paper_size');
          safeLocalStorageRemove('invoice_orientation');
        }
      }
    } catch {}

    return { template, pageSize, orientation };
  },

  saveInvoicePrintPreferences(this: any, prefs: Partial<InvoicePrintPreferences>): void {
    try {
      const current = this.getInvoicePrintPreferences();
      const updated: InvoicePrintPreferences = { ...current, ...prefs };
      safeLocalStorageSet(STORAGE_KEYS.INVOICE_PRINT_PREFERENCES, JSON.stringify(updated));
      safeLocalStorageRemove('sepehr_last_view_template');
      safeLocalStorageRemove('invoice_paper_size');
      safeLocalStorageRemove('invoice_orientation');
    } catch (e) {
      console.warn('Failed to save invoice print preferences:', e);
    }
  },

  getExitSlipPrintPreferences(this: any): ExitSlipPrintPreferences {
    const settings = this.getSettings();
    let template: 'standard' | 'simple' = settings.defaultExitSlipTemplate || 'standard';
    let pageSize: 'a4' | 'a5' = settings.printLayout?.defaultPageSize || 'a4';
    let orientation: 'portrait' | 'landscape' = settings.printLayout?.defaultOrientation || 'portrait';
    let printLayout: PrintLayoutSettings = {
      ...DEFAULT_PRINT_LAYOUT,
      ...(settings.printLayout || {}),
    };

    try {
      const raw = safeLocalStorageGet(STORAGE_KEYS.EXIT_SLIP_PRINT_PREFERENCES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.template) template = parsed.template;
          if (parsed.pageSize) pageSize = parsed.pageSize;
          if (parsed.orientation) orientation = parsed.orientation;
          if (parsed.printLayout) printLayout = { ...DEFAULT_PRINT_LAYOUT, ...parsed.printLayout };
        }
      } else {
        let migrated = false;
        const legTpl = safeLocalStorageGet('exit_slip_template');
        if (legTpl === 'standard' || legTpl === 'simple') {
          template = legTpl;
          migrated = true;
        }
        const legSize = safeLocalStorageGet('exit_slip_paper_size');
        if (legSize === 'a4' || legSize === 'a5') {
          pageSize = legSize;
          migrated = true;
        }
        const legOrient = safeLocalStorageGet('exit_slip_orientation');
        if (legOrient === 'portrait' || legOrient === 'landscape') {
          orientation = legOrient;
          migrated = true;
        }
        const legLayout = safeLocalStorageGet('exit_slip_print_layout');
        if (legLayout) {
          try {
            printLayout = { ...DEFAULT_PRINT_LAYOUT, ...JSON.parse(legLayout) };
            migrated = true;
          } catch {}
        }
        if (migrated) {
          safeLocalStorageSet(
            STORAGE_KEYS.EXIT_SLIP_PRINT_PREFERENCES,
            JSON.stringify({ template, pageSize, orientation, printLayout })
          );
          safeLocalStorageRemove('exit_slip_template');
          safeLocalStorageRemove('exit_slip_paper_size');
          safeLocalStorageRemove('exit_slip_orientation');
          safeLocalStorageRemove('exit_slip_print_layout');
        }
      }
    } catch {}

    return { template, pageSize, orientation, printLayout };
  },

  saveExitSlipPrintPreferences(this: any, prefs: Partial<ExitSlipPrintPreferences>): void {
    try {
      const current = this.getExitSlipPrintPreferences();
      const updated: ExitSlipPrintPreferences = { ...current, ...prefs };
      safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_PRINT_PREFERENCES, JSON.stringify(updated));
      safeLocalStorageRemove('exit_slip_template');
      safeLocalStorageRemove('exit_slip_paper_size');
      safeLocalStorageRemove('exit_slip_orientation');
      safeLocalStorageRemove('exit_slip_print_layout');
    } catch (e) {
      console.warn('Failed to save exit slip print preferences:', e);
    }
  },

  getExportModalPreferences(this: any): ExportModalPreferences {
    let pdfOrientation: 'landscape' | 'portrait' = 'landscape';
    let activePreviewTab: 'items' | 'invoices' | 'slips' = 'items';
    let docTypeFilter: 'all' | 'regular' | 'proforma' = 'all';
    let deliveryFilter: 'all' | 'delivered' | 'pending' = 'all';
    let reportType: 'exit_slips' | 'invoices' = 'exit_slips';
    let itemTypeFilter: 'all' | 'products' | 'services' = 'all';
    let selectedItemFilter: string = 'all';

    try {
      const raw = safeLocalStorageGet(STORAGE_KEYS.EXPORT_MODAL_PREFERENCES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.pdfOrientation) pdfOrientation = parsed.pdfOrientation;
          if (parsed.activePreviewTab) activePreviewTab = parsed.activePreviewTab;
          if (parsed.docTypeFilter) docTypeFilter = parsed.docTypeFilter;
          if (parsed.deliveryFilter) deliveryFilter = parsed.deliveryFilter;
          if (parsed.reportType) reportType = parsed.reportType;
          if (parsed.itemTypeFilter) itemTypeFilter = parsed.itemTypeFilter;
          if (parsed.selectedItemFilter) selectedItemFilter = parsed.selectedItemFilter;
        }
      }
    } catch {}

    return { pdfOrientation, activePreviewTab, docTypeFilter, deliveryFilter, reportType, itemTypeFilter, selectedItemFilter };
  },

  saveExportModalPreferences(this: any, prefs: Partial<ExportModalPreferences>): void {
    try {
      const current = this.getExportModalPreferences();
      const updated: ExportModalPreferences = { ...current, ...prefs };
      safeLocalStorageSet(STORAGE_KEYS.EXPORT_MODAL_PREFERENCES, JSON.stringify(updated));
    } catch (e) {
      console.warn('Failed to save export modal preferences:', e);
    }
  },

};
