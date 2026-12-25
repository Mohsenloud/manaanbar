import { SavedVehicle } from '../../types';
import { getCurrentJalaliDate } from '../jalali';
import { AppTombstones, STORAGE_KEYS } from './constants';
import { safeLocalStorageGet, safeLocalStorageSet } from './localCache';
import { initialSavedVehicles } from './seedData';

export const vehicleMethods = {
  // ----------------------------------------------------
  // مدیریت ماشین‌های ثبت‌شده و ناوگان تحویل گیرنده کالا
  // ----------------------------------------------------
  getSavedVehicles(this: any): SavedVehicle[] {
    try {
      const raw = safeLocalStorageGet(STORAGE_KEYS.SAVED_VEHICLES);
      const tombstones = this.getDeletedTombstones();
      const vehDelSet = new Set(tombstones.savedVehicles || []);

      if (!raw) {
        const clean = initialSavedVehicles.filter((v) => !vehDelSet.has(v.id));
        safeLocalStorageSet(STORAGE_KEYS.SAVED_VEHICLES, JSON.stringify(clean));
        return clean;
      }
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : initialSavedVehicles;
      return list.filter((v: SavedVehicle) => !vehDelSet.has(v.id));
    } catch {
      return initialSavedVehicles;
    }
  },

  saveSavedVehicles(this: any, vehicles: SavedVehicle[]): void {
    try {
      const safe = Array.isArray(vehicles) ? vehicles : [];
      safeLocalStorageSet(STORAGE_KEYS.SAVED_VEHICLES, JSON.stringify(safe));
      this.notifyChange();
      this.pushToServer({ savedVehicles: safe });
    } catch (e) {
      console.error('Failed to save vehicles:', e);
    }
  },

  addOrUpdateSavedVehicle(this: any, data: {
    id?: string;
    vehicleType?: string;
    vehicleInfo: string;
    driverName?: string;
    driverPhone?: string;
    plateNumber?: string;
    colorDesc?: string;
    notes?: string;
  }): SavedVehicle {
    const list = this.getSavedVehicles();
    const cleanInfo = String(data?.vehicleInfo || '').trim();
    const cleanDriver = String(data?.driverName || '').trim();
    const cleanPhone = String(data?.driverPhone || '').trim();
    const normInfo = cleanInfo.toLowerCase();
    const normDriver = cleanDriver.toLowerCase();
    const normPhone = cleanPhone.replace(/\D/g, '');

    // Match by id, or by vehicleInfo (+ driverName), or for driver-only entries by driverName (+ phone)
    const existingIdx = data?.id
      ? list.findIndex((v: any) => v.id === data.id)
      : normInfo
      ? list.findIndex((v: any) => {
          const vInfo = String(v?.vehicleInfo || '').trim().toLowerCase();
          const vDriver = String(v?.driverName || '').trim().toLowerCase();
          return vInfo === normInfo && (!normDriver || !vDriver || vDriver === normDriver);
        })
      : normDriver
      ? list.findIndex((v: any) => {
          const vDriver = String(v?.driverName || '').trim().toLowerCase();
          const vPhone = String(v?.driverPhone || '').replace(/\D/g, '');
          return vDriver === normDriver && (!normPhone || !vPhone || vPhone === normPhone);
        })
      : -1;

    let savedVehicle: SavedVehicle;

    if (existingIdx !== -1) {
      const existing = list[existingIdx];
      savedVehicle = {
        ...existing,
        vehicleType: data?.vehicleType || existing.vehicleType || 'وانت باربری',
        vehicleInfo: cleanInfo || existing.vehicleInfo || '',
        driverName: cleanDriver || existing.driverName || '',
        driverPhone: cleanPhone || existing.driverPhone || '',
        plateNumber: data?.plateNumber?.trim() || existing.plateNumber || '',
        colorDesc: data?.colorDesc?.trim() || existing.colorDesc || '',
        notes: data?.notes?.trim() || existing.notes || '',
      };
      // Move recently used driver/vehicle to the top for fast selection
      list.splice(existingIdx, 1);
      list.unshift(savedVehicle);
    } else {
      savedVehicle = {
        id: data?.id || `veh-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        vehicleType: data?.vehicleType || (cleanInfo ? 'وانت باربری' : 'راننده / تحویل‌گیرنده'),
        vehicleInfo: cleanInfo,
        driverName: cleanDriver,
        driverPhone: cleanPhone,
        plateNumber: data?.plateNumber?.trim() || '',
        colorDesc: data?.colorDesc?.trim() || '',
        notes: data?.notes?.trim() || '',
        createdAt: getCurrentJalaliDate(),
      };
      list.unshift(savedVehicle);
    }

    this.saveSavedVehicles(list);
    this.logActivity({
      category: 'warehouse',
      actionType: existingIdx !== -1 ? 'edit_vehicle' : 'create_vehicle',
      actionTitle: existingIdx !== -1 ? 'ویرایش مشخصات راننده / خودرو' : 'ثبت راننده / خودرو جدید',
      details: `${existingIdx !== -1 ? 'ویرایش' : 'ثبت'} ${savedVehicle.driverName ? `راننده «${savedVehicle.driverName}»` : 'خودرو'}${savedVehicle.vehicleInfo ? ` — ${savedVehicle.vehicleInfo}` : ''}${savedVehicle.plateNumber ? ` — پلاک: ${savedVehicle.plateNumber}` : ''}`,
      severity: existingIdx !== -1 ? 'warning' : 'info',
      entityType: 'vehicle',
      entityId: savedVehicle.id,
      entityLabel: savedVehicle.driverName || savedVehicle.vehicleInfo || savedVehicle.plateNumber || savedVehicle.id,
      metadata: {
        vehicleType: savedVehicle.vehicleType || null,
        driverName: savedVehicle.driverName || null,
        driverPhone: savedVehicle.driverPhone || null,
        plateNumber: savedVehicle.plateNumber || null,
      },
    });
    return savedVehicle;
  },

  deleteSavedVehicle(this: any, id: string, vehicleInfo?: string): void {
    const cleanId = String(id || '').trim();
    if (cleanId) {
      this.recordTombstone('savedVehicles', cleanId);
    }

    const targetInfo = String(vehicleInfo || '').trim().toLowerCase();
    if (targetInfo) {
      this.recordTombstone('savedVehicles', `info::${targetInfo}`);
    }

    const list = this.getSavedVehicles();
    const removed = list.find((v: any) => v && ((cleanId && v.id === cleanId) || (targetInfo && String(v.vehicleInfo || '').trim().toLowerCase() === targetInfo)));
    const updated = list.filter((v: any) => {
      if (!v) return false;
      if (cleanId && v.id === cleanId) return false;
      const vInfo = String(v.vehicleInfo || '').trim().toLowerCase();
      if (targetInfo && vInfo === targetInfo) return false;
      return true;
    });

    this.saveSavedVehicles(updated);
    this.logActivity({
      category: 'warehouse',
      actionType: 'delete_vehicle',
      actionTitle: 'حذف خودرو از ناوگان',
      details: `حذف خودرو «${removed?.vehicleInfo || vehicleInfo || cleanId}» از فهرست ناوگان تحویل`,
      severity: 'critical',
      entityType: 'vehicle',
      entityId: cleanId || targetInfo,
      entityLabel: removed?.vehicleInfo || vehicleInfo || cleanId,
    });
    this.notifyChange();
  },

  clearAllSavedVehicles(this: any): void {
    const current = this.getExitSlipVehicles();
    current.forEach((v: any) => {
      if (v?.id) {
        this.recordTombstone('savedVehicles', v.id);
      }
      if (v?.vehicleInfo) {
        this.recordTombstone('savedVehicles', `info::${String(v.vehicleInfo).trim().toLowerCase()}`);
      }
    });
    this.saveSavedVehicles([]);
    this.logActivity({
      category: 'warehouse',
      actionType: 'clear_vehicles',
      actionTitle: 'پاکسازی کامل فهرست ناوگان',
      details: `حذف دسته‌جمعی ${current.length} خودرو از فهرست ناوگان تحویل`,
      severity: 'critical',
      entityType: 'vehicle',
      metadata: { clearedCount: current.length },
    });
    this.notifyChange();
  },

  getTombstones(this: any): AppTombstones {
    return this.getDeletedTombstones();
  },

  // دریافت تمام خودروها و رانندگان ثبت‌شده در حواله‌های خروج (هم ناوگان ذخیره‌شده و هم سوابق تحویل فاکتورها، به استثنای موارد حذف‌شده)
  getExitSlipVehicles(this: any): Array<SavedVehicle & { sourceLabel?: string }> {
    try {
      const tombstones = this.getDeletedTombstones();
      const vehDelSet = new Set(tombstones?.savedVehicles || []);

      const fleet = (this.getSavedVehicles() || []).filter((v: any) => {
        if (!v || !v.id) return false;
        if (vehDelSet.has(v.id)) return false;
        const vInfo = String(v.vehicleInfo || '').trim().toLowerCase();
        if (!vInfo) return true;
        const infoKey = `info::${vInfo}`;
        if (vehDelSet.has(infoKey) || vehDelSet.has(vInfo)) return false;
        return true;
      });

      const result: Array<SavedVehicle & { sourceLabel?: string }> = fleet.map((v: any) => ({
        ...v,
        vehicleInfo: String(v.vehicleInfo || ''),
        sourceLabel: 'ناوگان ثبت‌شده',
      }));

      // همچنین بررسی تمام حواله‌های خروج (و مراحل تحویل) ثبت‌شده در فاکتورهای فروش
      const invoices = this.getInvoices() || [];
      const seenInfo = new Set(
        fleet.map((v: any) => String(v.vehicleInfo || '').trim().toLowerCase()).filter(Boolean)
      );
      const seenDrivers = new Set(
        fleet.map((v: any) => String(v.driverName || '').trim().toLowerCase()).filter(Boolean)
      );

      const maybePushDeliveryRecord = (
        customId: string,
        rawVehicleInfo: string | undefined,
        rawDriverName: string | undefined,
        rawDriverPhone: string | undefined,
        createdAt: string,
        sourceLabel: string
      ) => {
        const vInfo = String(rawVehicleInfo || '').trim();
        const dName = String(rawDriverName || '').trim();
        if (!vInfo && !dName) return;
        const vKey = vInfo.toLowerCase();
        const dKey = dName.toLowerCase();
        if (vehDelSet.has(customId)) return;
        if (vKey && (vehDelSet.has(`info::${vKey}`) || vehDelSet.has(vKey))) return;

        if (vKey) {
          if (seenInfo.has(vKey)) return;
          seenInfo.add(vKey);
          if (dKey) seenDrivers.add(dKey);
        } else {
          if (seenDrivers.has(dKey)) return;
          seenDrivers.add(dKey);
        }

        result.push({
          id: customId,
          vehicleType: vInfo ? 'وانت / خودرو تحویل' : 'راننده / تحویل‌گیرنده',
          vehicleInfo: vInfo,
          driverName: dName,
          driverPhone: String(rawDriverPhone || '').trim(),
          createdAt,
          sourceLabel,
        });
      };

      invoices.forEach((inv: any) => {
        const exitSlip = inv.exitSlip;
        if (!exitSlip) return;
        if (Array.isArray(exitSlip.deliveryBatches)) {
          exitSlip.deliveryBatches.forEach((batch: any, idx: any) => {
            maybePushDeliveryRecord(
              `inv-veh-${inv.id}-b-${batch.id || idx}`,
              batch.vehicleInfo,
              batch.receiverName,
              batch.receiverPhone,
              batch.deliveredAt || inv.date,
              `حواله خروج فاکتور ${inv.invoiceNumber}`
            );
          });
        }
        maybePushDeliveryRecord(
          `inv-veh-${inv.id}`,
          exitSlip.vehicleInfo,
          exitSlip.receiverName,
          exitSlip.receiverPhone,
          exitSlip.deliveredAt || inv.date,
          `حواله خروج فاکتور ${inv.invoiceNumber}`
        );
      });

      return result;
    } catch (err) {
      console.error('Error in getExitSlipVehicles:', err);
      return [];
    }
  },

};
