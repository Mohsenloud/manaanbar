import { Product, ProductVariant } from '../types';

export const hasActiveVariants = (prod?: Product | null): boolean => {
  return Boolean(prod && prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0);
};

export const getProductVariant = (
  prod?: Product | null,
  variantId?: string
): ProductVariant | undefined => {
  if (!prod || !variantId || !Array.isArray(prod.variants)) return undefined;
  return prod.variants.find((v) => v.id === variantId);
};

export const getProductEffectiveStock = (prod?: Product | null): number => {
  if (!prod) return 0;
  if (hasActiveVariants(prod)) {
    return prod.variants!.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
  }
  return Number(prod.stock) || 0;
};

export const getAvailableStockForItem = (
  prod?: Product | null,
  variantId?: string
): number => {
  if (!prod) return 0;
  if (hasActiveVariants(prod)) {
    if (variantId) {
      const matched = getProductVariant(prod, variantId);
      return matched ? Number(matched.stock) || 0 : 0;
    }
    return getProductEffectiveStock(prod);
  }
  return Number(prod.stock) || 0;
};

export const getProductEffectiveBuyPrice = (
  prod: Product,
  variant?: ProductVariant
): number => {
  if (variant && typeof variant.buyPrice === 'number' && variant.buyPrice > 0) {
    return variant.buyPrice;
  }
  return Number(prod.buyPrice) || Number(prod.purchasePrice) || 0;
};

export const getProductEffectiveSellPrice = (
  prod: Product,
  variant?: ProductVariant
): number => {
  if (variant && typeof variant.sellPrice === 'number' && variant.sellPrice > 0) {
    return variant.sellPrice;
  }
  return Number(prod.sellPrice) || 0;
};

export const getProductBuyValuation = (prod: Product): number => {
  if (hasActiveVariants(prod)) {
    return prod.variants!.reduce((sum, v) => {
      const unitValue =
        (typeof v.buyPrice === 'number' && v.buyPrice > 0 ? v.buyPrice : 0) ||
        Number(prod.buyPrice) ||
        Number(prod.purchasePrice) ||
        (typeof v.sellPrice === 'number' && v.sellPrice > 0 ? v.sellPrice : 0) ||
        Number(prod.sellPrice) ||
        0;
      return sum + (Number(v.stock) || 0) * unitValue;
    }, 0);
  }
  const unitValue =
    Number(prod.buyPrice) ||
    Number(prod.purchasePrice) ||
    Number(prod.sellPrice) ||
    0;
  return (Number(prod.stock) || 0) * unitValue;
};

export const getProductExactBuyValue = (prod: Product): number => {
  if (hasActiveVariants(prod)) {
    return prod.variants!.reduce((sum, v) => {
      const unitBuy =
        (typeof v.buyPrice === 'number' && v.buyPrice > 0 ? v.buyPrice : 0) ||
        Number(prod.buyPrice) ||
        Number(prod.purchasePrice) ||
        0;
      return sum + (Number(v.stock) || 0) * unitBuy;
    }, 0);
  }
  return (Number(prod.stock) || 0) * (Number(prod.buyPrice) || Number(prod.purchasePrice) || 0);
};

export const getProductExactSellValue = (prod: Product): number => {
  if (hasActiveVariants(prod)) {
    return prod.variants!.reduce((sum, v) => {
      const unitSell = getProductEffectiveSellPrice(prod, v);
      return sum + (Number(v.stock) || 0) * unitSell;
    }, 0);
  }
  return (Number(prod.stock) || 0) * (Number(prod.sellPrice) || 0);
};

export const isProductLowStock = (prod: Product): boolean => {
  return getProductEffectiveStock(prod) <= (Number(prod.minStockAlert) || 0);
};
