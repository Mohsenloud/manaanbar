import { Product, StockMovement } from '../../types';
import {
  ensureProductCodesAndBarcodes,
  generateNextProductCode,
  generateProductBarcode,
  generateVariantBarcode,
  generateVariantCode,
  renameCategoryCode,
} from '../codeGenerator';
import { getCurrentJalaliDate } from '../jalali';
import { normalizeCategoryName, categoryKey, STORAGE_KEYS } from './constants';
import { compactProductsForLocalStorage, safeLocalStorageGet, safeLocalStorageSet } from './localCache';

export const categoryMethods = {
  // CATEGORIES MANAGEMENT (دسته‌بندی‌های محصولات)
  // -------------------------------------------------------------
  getCategories(this: any): string[] {
    const defaultCategories = [
      'عمومی',
      'قطعات',
      'لوازم جانبی',
      'مواد اولیه',
      'ابزارآلات',
      'ملزومات اداری',
      'ذخیره‌سازی',
      'کابل و رابط',
    ];
    const defaultKey = categoryKey('عمومی');

    const dedupeNormalized = (list: string[], delSet: Set<string>): string[] => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const rawItem of list) {
        const clean = normalizeCategoryName(rawItem);
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (key !== defaultKey && delSet.has(key)) continue;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(key === defaultKey ? 'عمومی' : clean);
      }
      if (!seen.has(defaultKey)) {
        out.unshift('عمومی');
      }
      return out;
    };

    try {
      const tombstones = this.getDeletedTombstones();
      const catDelSet = new Set<string>(
        (tombstones.categories || [])
          .map((c: string) => categoryKey(c))
          .filter((k: string) => Boolean(k) && k !== defaultKey)
      );

      const products = this.getProducts();
      const productCategories: string[] = products
        .map((p: any) => normalizeCategoryName(p.category))
        .filter((c: any): c is string => Boolean(c) && !catDelSet.has(c.toLowerCase()));
      const raw = safeLocalStorageGet(STORAGE_KEYS.CATEGORIES);

      if (!raw) {
        const merged = dedupeNormalized([...defaultCategories, ...productCategories], catDelSet);
        safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(merged));
        return merged;
      }

      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const merged = dedupeNormalized(
          [...parsed.map((c) => String(c || '')), ...productCategories],
          catDelSet
        );
        const changed =
          merged.length !== parsed.length ||
          merged.some((item, idx) => item !== parsed[idx]);
        if (changed) {
          safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(merged));
        }
        return merged;
      }
      return dedupeNormalized([...defaultCategories, ...productCategories], catDelSet);
    } catch {
      return defaultCategories;
    }
  },

  unrecordCategoryTombstone(this: any, categoryNames: string | string[]) {
    try {
      const names = (Array.isArray(categoryNames) ? categoryNames : [categoryNames])
        .map((c) => normalizeCategoryName(c))
        .filter(Boolean);
      if (names.length === 0) return;

      const keySet = new Set(names.map((n) => n.toLowerCase()));
      const current = this.getDeletedTombstones();
      const before = current.categories || [];
      const after = before.filter((c: any) => !keySet.has(categoryKey(c)));
      if (after.length !== before.length) {
        current.categories = after;
        safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(current));
      }
      this.queuePushToServer({ reviveCategories: names, tombstones: current });
    } catch (e) {
      console.error('Failed to unrecord category tombstone:', e);
    }
  },

  saveCategories(this: any, categories: string[], revivedNames?: string[]) {
    const normalizedRevived = (revivedNames || []).map((n) => normalizeCategoryName(n)).filter(Boolean);
    if (normalizedRevived.length > 0) {
      this.unrecordCategoryTombstone(normalizedRevived);
    }
    const defaultKey = categoryKey('عمومی');
    const tombstones = this.getDeletedTombstones();
    const catDelSet = new Set(
      (tombstones.categories || [])
        .map((c: any) => categoryKey(c))
        .filter((k: any) => Boolean(k) && k !== defaultKey)
    );
    const seenLower = new Set<string>();
    const clean: string[] = [];
    for (const rawCat of categories) {
      const trimmed = normalizeCategoryName(rawCat);
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      if (lower !== defaultKey && catDelSet.has(lower)) continue;
      if (seenLower.has(lower)) continue;
      seenLower.add(lower);
      clean.push(lower === defaultKey ? 'عمومی' : trimmed);
    }
    if (!seenLower.has(defaultKey)) {
      clean.unshift('عمومی');
    }
    safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(clean));
    this.queuePushToServer({
      categories: clean,
      ...(normalizedRevived.length > 0 ? { reviveCategories: normalizedRevived } : {}),
    });
    this.notifyChange();
  },

  reorderCategories(this: any, newOrderedCategories: string[]): void {
    this.saveCategories(newOrderedCategories);
  },

  batchAssignCategory(this: any, productIds: string[], targetCategory: string): number {
    const cleanCategory = normalizeCategoryName(targetCategory) || 'عمومی';
    const targetKey = cleanCategory.toLowerCase();
    this.unrecordCategoryTombstone(cleanCategory);
    const currentCats = this.getCategories();
    const canonicalCategory =
      currentCats.find((c: any) => categoryKey(c) === targetKey) || cleanCategory;
    if (!currentCats.some((c: any) => categoryKey(c) === targetKey)) {
      this.saveCategories([...currentCats, canonicalCategory], [canonicalCategory]);
    }

    const products = this.getProducts();
    const idSet = new Set(productIds);
    let updatedCount = 0;
    const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const updatedProducts = products.map((p: any) => {
      if (idSet.has(p.id) && categoryKey(p.category || 'عمومی') !== targetKey) {
        updatedCount++;
        return { ...p, category: canonicalCategory, updatedAt: nowShamsi };
      }
      return p;
    });

    if (updatedCount > 0) {
      this.saveProducts(updatedProducts);
      this.logActivity({
        category: 'warehouse',
        actionType: 'edit_product',
        actionTitle: 'تغییر گروهی دسته‌بندی کالاها',
        details: `انتقال ${updatedCount} قلم کالا به دسته‌بندی «${canonicalCategory}»`,
        severity: 'info',
        entityType: 'category',
        entityId: canonicalCategory,
        entityLabel: canonicalCategory,
        metadata: { targetCategory: canonicalCategory, updatedCount },
      });
      this.notifyChange();
    }
    return updatedCount;
  },

  batchUpdateProductsAttributes(
    this: any,
    productIds: string[],
    updates: { category?: string; unit?: string; minStockAlert?: number }
  ): number {
    const idSet = new Set(productIds);
    if (idSet.size === 0) return 0;

    let canonicalCat: string | undefined;
    if (updates.category !== undefined) {
      const cleanCat = normalizeCategoryName(updates.category) || 'عمومی';
      this.unrecordCategoryTombstone(cleanCat);
      const currentCats = this.getCategories();
      canonicalCat = currentCats.find((c: any) => categoryKey(c) === cleanCat.toLowerCase()) || cleanCat;
      if (!currentCats.some((c: any) => categoryKey(c) === cleanCat.toLowerCase())) {
        this.saveCategories([...currentCats, canonicalCat], [canonicalCat]);
      }
    }

    const products = this.getProducts();
    let updatedCount = 0;
    const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const cleanUnit = updates.unit !== undefined ? normalizeCategoryName(updates.unit) : undefined;
    const cleanMinStock =
      updates.minStockAlert !== undefined && !isNaN(updates.minStockAlert)
        ? Math.max(0, Number(updates.minStockAlert))
        : undefined;

    const updatedProducts = products.map((p: any) => {
      if (!idSet.has(p.id)) return p;
      updatedCount++;
      return {
        ...p,
        ...(canonicalCat !== undefined ? { category: canonicalCat } : {}),
        ...(cleanUnit ? { unit: cleanUnit } : {}),
        ...(cleanMinStock !== undefined ? { minStockAlert: cleanMinStock } : {}),
        updatedAt: nowShamsi,
      };
    });

    if (updatedCount > 0) {
      this.saveProducts(updatedProducts);
      const changedParts: string[] = [];
      if (canonicalCat !== undefined) changedParts.push(`دسته: ${canonicalCat}`);
      if (cleanUnit) changedParts.push(`واحد: ${cleanUnit}`);
      if (cleanMinStock !== undefined) changedParts.push(`حد هشدار: ${cleanMinStock}`);
      this.logActivity({
        category: 'warehouse',
        actionType: 'edit_product',
        actionTitle: 'ویرایش گروهی مشخصات کالاها',
        details: `بروزرسانی ${updatedCount} قلم کالا (${changedParts.join(' • ')})`,
        severity: 'info',
        entityType: 'product',
        entityId: 'batch_update',
        entityLabel: `${updatedCount} کالا`,
        metadata: {
          updatedCount,
          category: canonicalCat ?? null,
          unit: cleanUnit ?? null,
          minStockAlert: cleanMinStock ?? null,
        },
      });
      this.notifyChange();
    }
    return updatedCount;
  },

  quickSaveProduct(this: any, productData: Partial<Product> & { name: string }): Product {
    const cleanName = productData.name.replace(/\s+/g, ' ').trim();
    const cleanCatRaw = normalizeCategoryName(productData.category) || 'عمومی';
    this.unrecordCategoryTombstone(cleanCatRaw);
    const currentCats = this.getCategories();
    const cleanCat =
      currentCats.find((c: any) => categoryKey(c) === cleanCatRaw.toLowerCase()) || cleanCatRaw;
    if (!currentCats.some((c: any) => categoryKey(c) === cleanCatRaw.toLowerCase())) {
      this.saveCategories([...currentCats, cleanCat], [cleanCat]);
    }

    const products = this.getProducts();
    const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    let savedProduct: Product;
    if (productData.id) {
      const idx = products.findIndex((p: any) => p.id === productData.id);
      if (idx !== -1) {
        const existing = products[idx];
        const hasVars = Boolean(existing.hasVariants && existing.variants && existing.variants.length > 0);
        const oldBuy = Number(existing.buyPrice ?? existing.purchasePrice) || 0;
        const oldSell = Number(existing.sellPrice) || 0;
        const oldWholesale = Number(existing.wholesalePrice) || 0;

        const newBuy =
          productData.buyPrice !== undefined ? Math.max(0, Number(productData.buyPrice) || 0) : oldBuy;
        const newSell =
          productData.sellPrice !== undefined ? Math.max(0, Number(productData.sellPrice) || 0) : oldSell;
        const newWholesale =
          productData.wholesalePrice !== undefined
            ? Math.max(0, Number(productData.wholesalePrice) || 0) || undefined
            : existing.wholesalePrice;

        // Protect variant stock integrity: variant-based products derive stock from their variants
        const newStock = hasVars
          ? (existing.variants || []).reduce((sum: any, v: any) => sum + (Number(v.stock) || 0), 0)
          : Math.max(0, Number(productData.stock ?? existing.stock) || 0);

        const prevHistory = Array.isArray(existing.priceHistory) ? [...existing.priceHistory] : [];
        const priceChanged =
          newBuy !== oldBuy || newSell !== oldSell || (newWholesale || 0) !== oldWholesale;
        if (priceChanged && (newBuy > 0 || newSell > 0)) {
          prevHistory.unshift({
            id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            date: nowShamsi,
            buyPrice: newBuy,
            sellPrice: newSell,
            wholesalePrice: newWholesale,
            note: 'ویرایش سریع در مرکز مدیریت کالا و دسته‌بندی',
          });
        }

        savedProduct = {
          ...existing,
          ...productData,
          code: (productData.code !== undefined ? productData.code : existing.code || '').trim(),
          name: cleanName,
          category: cleanCat,
          unit: normalizeCategoryName(productData.unit || existing.unit || 'عدد') || 'عدد',
          buyPrice: newBuy,
          purchasePrice: newBuy,
          sellPrice: newSell,
          wholesalePrice: newWholesale,
          stock: newStock,
          minStockAlert: Math.max(0, Number(productData.minStockAlert ?? existing.minStockAlert) || 0),
          priceHistory: prevHistory.slice(0, 30),
          updatedAt: nowShamsi,
        };

        const updatedList = [...products];
        updatedList[idx] = savedProduct;
        this.saveProducts(updatedList);

        // Log kardex stock movement if stock changed for non-variant product
        if (!hasVars && Number(existing.stock) !== newStock) {
          const diff = newStock - (Number(existing.stock) || 0);
          const movements = this.getMovements();
          const adjustMov: StockMovement = {
            id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            productId: savedProduct.id,
            productName: savedProduct.name,
            type: 'adjustment',
            quantity: diff,
            remainingStock: newStock,
            date: nowShamsi,
            note: `اصلاح سریع موجودی (قبلی: ${existing.stock}، جدید: ${newStock})`,
          };
          this.saveMovements([adjustMov, ...movements]);
        }

        this.logActivity({
          category: 'warehouse',
          actionType: 'edit_product',
          actionTitle: 'ویرایش سریع مشخصات کالا',
          details: `ویرایش کالای «${savedProduct.name}» (دسته: ${savedProduct.category} • موجودی: ${savedProduct.stock} ${savedProduct.unit} • فروش: ${savedProduct.sellPrice.toLocaleString('fa-IR')})`,
          severity: 'warning',
          entityType: 'product',
          entityId: savedProduct.id,
          entityLabel: `${savedProduct.name} (${savedProduct.code || ''})`,
        });

        this.notifyChange();
        return this.getProducts().find((p: any) => p.id === savedProduct.id) || savedProduct;
      }
    }

    const initBuy = Math.max(0, Number(productData.buyPrice) || 0);
    const initSell = Math.max(0, Number(productData.sellPrice) || 0);
    const initWholesale = productData.wholesalePrice ? Math.max(0, Number(productData.wholesalePrice)) : undefined;
    const initStock = Math.max(0, Number(productData.stock) || 0);
    const finalCode =
      (productData.code || '').trim() || generateNextProductCode(products, cleanCat, this.getCategories());
    const finalBarcode =
      (productData.barcode || '').trim() || generateProductBarcode(finalCode, products);

    savedProduct = {
      id: productData.id || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: finalCode,
      barcode: finalBarcode,
      name: cleanName,
      category: cleanCat,
      unit: normalizeCategoryName(productData.unit || 'عدد') || 'عدد',
      buyPrice: initBuy,
      purchasePrice: initBuy,
      sellPrice: initSell,
      wholesalePrice: initWholesale,
      stock: initStock,
      minStockAlert: Math.max(0, Number(productData.minStockAlert ?? 5) || 0),
      description: productData.description || '',
      priceHistory:
        initBuy > 0 || initSell > 0
          ? [
              {
                id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                date: nowShamsi,
                buyPrice: initBuy,
                sellPrice: initSell,
                wholesalePrice: initWholesale,
                note: 'ثبت اولیه در تعریف سریع کالا',
              },
            ]
          : [],
      updatedAt: nowShamsi,
    };

    const updatedList = [savedProduct, ...products];
    this.saveProducts(updatedList);

    if (initStock > 0) {
      const movements = this.getMovements();
      const initialMov: StockMovement = {
        id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: savedProduct.id,
        productName: savedProduct.name,
        type: 'purchase',
        quantity: initStock,
        remainingStock: initStock,
        date: nowShamsi,
        note: 'موجودی اولیه هنگام تعریف سریع کالا',
      };
      this.saveMovements([initialMov, ...movements]);
    }

    const finalSaved = this.getProducts().find((p: any) => p.id === savedProduct.id) || savedProduct;
    this.logActivity({
      category: 'warehouse',
      actionType: 'create_product',
      actionTitle: 'تعریف سریع کالای جدید',
      details: `ثبت کالای جدید «${finalSaved.name}» (کد: ${finalSaved.code || '-'} • دسته: ${finalSaved.category} • موجودی: ${finalSaved.stock} ${finalSaved.unit})`,
      severity: 'info',
      entityType: 'product',
      entityId: finalSaved.id,
      entityLabel: `${finalSaved.name} (${finalSaved.code || ''})`,
    });

    this.notifyChange();
    return finalSaved;
  },

  addCategory(this: any, name: string): boolean {
    const clean = normalizeCategoryName(name);
    if (!clean) return false;
    const key = clean.toLowerCase();
    this.unrecordCategoryTombstone(clean);
    const current = this.getCategories();
    if (current.some((c: any) => categoryKey(c) === key)) return false;
    this.saveCategories([...current, clean], [clean]);
    this.logActivity({
      category: 'warehouse',
      actionType: 'create_category',
      actionTitle: 'تعریف دسته‌بندی کالای جدید',
      details: `ایجاد دسته‌بندی «${clean}» در فهرست دسته‌بندی‌های کالا`,
      severity: 'info',
      entityType: 'category',
      entityId: clean,
      entityLabel: clean,
    });
    return true;
  },

  renameCategory(this: any, oldName: string, newName: string, updateProducts = true): boolean {
    const cleanOld = normalizeCategoryName(oldName);
    const cleanNew = normalizeCategoryName(newName);
    const oldKey = cleanOld.toLowerCase();
    const newKey = cleanNew.toLowerCase();
    const defaultKey = categoryKey('عمومی');
    if (!cleanOld || !cleanNew || oldKey === defaultKey || cleanOld === cleanNew) return false;

    // Unrecord newName from tombstones in case it was deleted in the past
    this.unrecordCategoryTombstone(cleanNew);

    const current = this.getCategories();
    const updatedCategories = current.map((c: any) => (categoryKey(c) === oldKey ? cleanNew : c));
    if (oldKey !== newKey) {
      this.recordTombstone('categories', cleanOld);
    }
    this.saveCategories(updatedCategories, [cleanNew]);
    renameCategoryCode(cleanOld, cleanNew);

    let updatedCount = 0;
    if (updateProducts) {
      const products = this.getProducts();
      let changed = false;
      const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      const updatedProducts = products.map((p: any) => {
        if (categoryKey(p.category) === oldKey) {
          changed = true;
          updatedCount++;
          return { ...p, category: cleanNew, updatedAt: nowShamsi };
        }
        return p;
      });
      if (changed) {
        this.saveProducts(updatedProducts);
      }
    }
    this.logActivity({
      category: 'warehouse',
      actionType: 'edit_category',
      actionTitle: 'تغییر نام دسته‌بندی کالا',
      details: `تغییر نام دسته‌بندی از «${cleanOld}» به «${cleanNew}»${updateProducts ? ` (${updatedCount} کالا بروزرسانی شد)` : ''}`,
      severity: 'warning',
      entityType: 'category',
      entityId: cleanNew,
      entityLabel: `${cleanOld} -> ${cleanNew}`,
      metadata: {
        oldName: cleanOld,
        newName: cleanNew,
        updatedProductsCount: updatedCount,
      },
    });
    this.notifyChange();
    return true;
  },

  deleteCategory(this: any, categoryName: string, reassignTo = 'عمومی'): boolean {
    const clean = normalizeCategoryName(categoryName);
    const cleanKey = clean.toLowerCase();
    const defaultKey = categoryKey('عمومی');
    if (!clean || cleanKey === defaultKey) return false;

    const cleanTargetRaw = normalizeCategoryName(reassignTo) || 'عمومی';
    const targetKey = cleanTargetRaw.toLowerCase();
    if (targetKey === cleanKey) return false;

    this.unrecordCategoryTombstone(cleanTargetRaw);
    this.recordTombstone('categories', clean);

    const current = this.getCategories();
    const canonicalTarget =
      current.find((c: any) => categoryKey(c) === targetKey) ||
      (targetKey === defaultKey ? 'عمومی' : cleanTargetRaw);
    const filtered = current.filter((c: any) => categoryKey(c) !== cleanKey);
    if (!filtered.some((c: any) => categoryKey(c) === targetKey)) {
      filtered.push(canonicalTarget);
    }
    this.saveCategories(filtered, [canonicalTarget]);

    const products = this.getProducts();
    let changed = false;
    let movedProductsCount = 0;
    const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const updatedProducts = products.map((p: any) => {
      if (categoryKey(p.category) === cleanKey) {
        changed = true;
        movedProductsCount++;
        return { ...p, category: canonicalTarget, updatedAt: nowShamsi };
      }
      return p;
    });
    if (changed) {
      this.saveProducts(updatedProducts);
    }
    this.logActivity({
      category: 'warehouse',
      actionType: 'delete_category',
      actionTitle: 'حذف دسته‌بندی کالا',
      details: `حذف دسته‌بندی «${clean}» و انتقال ${movedProductsCount} کالا به دسته «${canonicalTarget}»`,
      severity: 'critical',
      entityType: 'category',
      entityId: clean,
      entityLabel: clean,
      metadata: {
        deletedCategory: clean,
        reassignedTo: canonicalTarget,
        movedProductsCount,
      },
    });
    this.notifyChange();
    return true;
  },

  cleanupEmptyCategories(this: any): { removedCount: number; removedCategories: string[] } {
    const defaultKey = categoryKey('عمومی');
    const products = this.getProducts();
    const usedCatKeys = new Set(
      products.map((p: any) => categoryKey(p.category || 'عمومی')).filter(Boolean)
    );
    usedCatKeys.add(defaultKey);

    const current = this.getCategories();
    const removedCategories: string[] = [];
    const remaining: string[] = [];

    current.forEach((cat: any) => {
      const trimmed = normalizeCategoryName(cat);
      if (!trimmed) return;
      if (usedCatKeys.has(trimmed.toLowerCase())) {
        remaining.push(trimmed);
      } else {
        removedCategories.push(trimmed);
      }
    });

    if (removedCategories.length > 0) {
      this.recordTombstone('categories', removedCategories);
      this.saveCategories(remaining);
      this.logActivity({
        category: 'warehouse',
        actionType: 'delete_category',
        actionTitle: 'پاکسازی دسته‌بندی‌های خالی',
        details: `حذف ${removedCategories.length} دسته‌بندی بدون کالا: ${removedCategories.join('، ')}`,
        severity: 'warning',
        entityType: 'category',
        entityId: 'cleanup_empty',
        entityLabel: `${removedCategories.length} دسته‌بندی خالی`,
        metadata: { removedCategories: removedCategories.join('، ') },
      });
      this.notifyChange();
    }
    return { removedCount: removedCategories.length, removedCategories };
  },

  normalizeAndDeduplicateCategories(this: any): { fixedProductsCount: number; mergedCategoriesCount: number } {
    const defaultKey = categoryKey('عمومی');
    const products = this.getProducts();
    const rawStored = (() => {
      try {
        const parsed = JSON.parse(safeLocalStorageGet(STORAGE_KEYS.CATEGORIES) || '[]');
        return Array.isArray(parsed) ? parsed.map((x) => String(x || '')) : this.getCategories();
      } catch {
        return this.getCategories();
      }
    })();

    const canonicalMap = new Map<string, string>();
    let mergedCategoriesCount = 0;
    const cleanCats: string[] = [];
    const removedRawNames: string[] = [];

    rawStored.forEach((raw: any) => {
      const norm = normalizeCategoryName(raw);
      if (!norm) return;
      const key = norm.toLowerCase();
      const canonicalVal = key === defaultKey ? 'عمومی' : norm;
      if (!canonicalMap.has(key)) {
        canonicalMap.set(key, canonicalVal);
        cleanCats.push(canonicalVal);
        if (raw !== canonicalVal) {
          mergedCategoriesCount++;
          removedRawNames.push(raw);
        }
      } else {
        mergedCategoriesCount++;
        if (raw !== canonicalMap.get(key)) {
          removedRawNames.push(raw);
        }
      }
    });

    if (!canonicalMap.has(defaultKey)) {
      canonicalMap.set(defaultKey, 'عمومی');
      cleanCats.unshift('عمومی');
    }

    let fixedProductsCount = 0;
    const updatedProducts = products.map((p: any) => {
      const norm = normalizeCategoryName(p.category) || 'عمومی';
      const key = norm.toLowerCase();
      let canonical = canonicalMap.get(key);
      if (!canonical) {
        canonical = key === defaultKey ? 'عمومی' : norm;
        canonicalMap.set(key, canonical);
        cleanCats.push(canonical);
      }
      if (p.category !== canonical) {
        fixedProductsCount++;
        return { ...p, category: canonical };
      }
      return p;
    });

    if (fixedProductsCount > 0) {
      this.saveProducts(updatedProducts);
    }
    if (removedRawNames.length > 0) {
      const staleToTombstone = removedRawNames.filter(
        (r) => !canonicalMap.has(r.trim().toLowerCase()) && categoryKey(r) !== defaultKey
      );
      if (staleToTombstone.length > 0) {
        this.recordTombstone('categories', staleToTombstone);
      }
    }
    this.saveCategories(cleanCats, cleanCats);

    if (fixedProductsCount > 0 || mergedCategoriesCount > 0) {
      this.logActivity({
        category: 'warehouse',
        actionType: 'edit_category',
        actionTitle: 'یکپارچه‌سازی و استانداردسازی دسته‌بندی‌ها',
        details: `استانداردسازی ${fixedProductsCount} کالا و ادغام ${mergedCategoriesCount} عنوان دسته‌بندی تکراری یا غیراستاندارد`,
        severity: 'info',
        entityType: 'category',
        entityId: 'normalize_categories',
        entityLabel: 'یکپارچه‌سازی دسته‌بندی‌ها',
        metadata: { fixedProductsCount, mergedCategoriesCount },
      });
    }

    this.notifyChange();
    return { fixedProductsCount, mergedCategoriesCount };
  },

  /**
   * Batch update prices for products in a category (or all categories via '__ALL__')
   * Supports percentage change, fixed amount change, or setting sellPrice by margin % over buyPrice
   */
  batchRepriceCategory(
    this: any,
    categoryName: string,
    targetPrice: 'sellPrice' | 'buyPrice' | 'wholesalePrice' | 'both',
    valueChange: number,
    roundTo: number = 1000,
    mode: 'percent' | 'fixed_amount' | 'margin_from_buy' = 'percent',
    includeVariants: boolean = true
  ): { count: number; changedCount: number } {
    const products = this.getProducts();
    const isAll = categoryName === '__ALL__';
    const targetCatKey = categoryKey(categoryName);
    const factor = 1 + valueChange / 100;
    let changedCount = 0;
    let categoryProductCount = 0;

    const round = (val: number, step: number) => {
      if (step <= 1) return Math.round(val);
      return Math.round(val / step) * step;
    };

    const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const updated = products.map((p: any) => {
      const pCatKey = categoryKey(p.category || 'عمومی');
      if (isAll || pCatKey === targetCatKey) {
        categoryProductCount++;
        const oldSell = Number(p.sellPrice) || 0;
        const oldBuy = Number(p.buyPrice ?? p.purchasePrice) || 0;
        const oldWholesale = Number(p.wholesalePrice) || 0;

        let newSell = oldSell;
        let newBuy = oldBuy;
        let newWholesale = oldWholesale;

        if (mode === 'margin_from_buy') {
          if (oldBuy > 0) {
            newSell = Math.max(0, round(oldBuy * (1 + valueChange / 100), roundTo));
          }
        } else if (mode === 'fixed_amount') {
          if (targetPrice === 'sellPrice' || targetPrice === 'both') {
            if (oldSell > 0 || valueChange > 0) {
              newSell = Math.max(0, round(oldSell + valueChange, roundTo));
            }
          }
          if (targetPrice === 'buyPrice' || targetPrice === 'both') {
            if (oldBuy > 0 || valueChange > 0) {
              newBuy = Math.max(0, round(oldBuy + valueChange, roundTo));
            }
          }
          if (targetPrice === 'wholesalePrice') {
            if (oldWholesale > 0 || valueChange > 0) {
              newWholesale = Math.max(0, round(oldWholesale + valueChange, roundTo));
            }
          }
        } else {
          // mode === 'percent'
          if (targetPrice === 'sellPrice' || targetPrice === 'both') {
            if (oldSell > 0) {
              newSell = Math.max(0, round(oldSell * factor, roundTo));
            }
          }
          if (targetPrice === 'buyPrice' || targetPrice === 'both') {
            if (oldBuy > 0) {
              newBuy = Math.max(0, round(oldBuy * factor, roundTo));
            }
          }
          if (targetPrice === 'wholesalePrice') {
            if (oldWholesale > 0) {
              newWholesale = Math.max(0, round(oldWholesale * factor, roundTo));
            }
          }
        }

        // Also update variant custom prices if enabled and present
        let variantsChanged = false;
        let nextVariants = p.variants;
        if (includeVariants && p.hasVariants && Array.isArray(p.variants) && p.variants.length > 0 && mode !== 'margin_from_buy') {
          nextVariants = p.variants.map((v: any) => {
            let vSell = v.sellPrice;
            let vWhole = v.wholesalePrice;
            if ((targetPrice === 'sellPrice' || targetPrice === 'both') && typeof v.sellPrice === 'number' && v.sellPrice > 0) {
              const computed = mode === 'fixed_amount'
                ? Math.max(0, round(v.sellPrice + valueChange, roundTo))
                : Math.max(0, round(v.sellPrice * factor, roundTo));
              if (computed !== v.sellPrice) {
                vSell = computed;
                variantsChanged = true;
              }
            }
            if (targetPrice === 'wholesalePrice' && typeof v.wholesalePrice === 'number' && v.wholesalePrice > 0) {
              const computed = mode === 'fixed_amount'
                ? Math.max(0, round(v.wholesalePrice + valueChange, roundTo))
                : Math.max(0, round(v.wholesalePrice * factor, roundTo));
              if (computed !== v.wholesalePrice) {
                vWhole = computed;
                variantsChanged = true;
              }
            }
            return { ...v, sellPrice: vSell, wholesalePrice: vWhole };
          });
        }

        if (newSell !== oldSell || newBuy !== oldBuy || newWholesale !== oldWholesale || variantsChanged) {
          changedCount++;
          const historyEntry = {
            id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            date: nowShamsi,
            buyPrice: newBuy,
            sellPrice: newSell,
            wholesalePrice: newWholesale > 0 ? newWholesale : undefined,
            note:
              mode === 'margin_from_buy'
                ? `تنظیم حاشیه سود (${valueChange}% روی خرید)`
                : mode === 'fixed_amount'
                ? `تعدیل گروهی مبلغ ثابت (${valueChange > 0 ? '+' : ''}${valueChange})`
                : `تعدیل گروهی درصدی (${valueChange > 0 ? '+' : ''}${valueChange}%)`,
          };
          const prevHistory = Array.isArray(p.priceHistory) ? p.priceHistory : [];

          return {
            ...p,
            sellPrice: newSell,
            buyPrice: newBuy,
            purchasePrice: newBuy,
            ...(newWholesale > 0 || p.wholesalePrice !== undefined ? { wholesalePrice: newWholesale } : {}),
            ...(variantsChanged ? { variants: nextVariants } : {}),
            updatedAt: nowShamsi,
            priceHistory: [historyEntry, ...prevHistory].slice(0, 30),
          };
        }
      }
      return p;
    });

    if (changedCount > 0) {
      this.saveProducts(updated);
      const catLabel = isAll ? 'همه دسته‌بندی‌ها' : `دسته «${normalizeCategoryName(categoryName)}»`;
      const targetLabel =
        mode === 'margin_from_buy'
          ? `فروش بر اساس ${valueChange}٪ سود روی خرید`
          : targetPrice === 'sellPrice'
          ? 'قیمت فروش'
          : targetPrice === 'buyPrice'
          ? 'قیمت خرید'
          : targetPrice === 'wholesalePrice'
          ? 'قیمت همکار'
          : 'قیمت خرید و فروش';
      this.logActivity({
        category: 'warehouse',
        actionType: 'edit_product',
        actionTitle: 'تعدیل گروهی قیمت کالاها',
        details: `تعدیل ${targetLabel} برای ${changedCount} از ${categoryProductCount} کالا در ${catLabel} (${mode === 'fixed_amount' ? `${valueChange > 0 ? '+' : ''}${valueChange}` : `${valueChange > 0 ? '+' : ''}${valueChange}%`})`,
        severity: 'warning',
        entityType: 'category',
        entityId: isAll ? '__ALL__' : normalizeCategoryName(categoryName),
        entityLabel: catLabel,
        metadata: { categoryName, targetPrice, valueChange, roundTo, mode, changedCount, count: categoryProductCount },
      });
      this.notifyChange();
    }
    return { count: categoryProductCount, changedCount };
  },

};
