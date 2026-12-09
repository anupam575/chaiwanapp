import AsyncStorage from "@react-native-async-storage/async-storage";
import { DeviceEventEmitter, EmitterSubscription } from "react-native";

const RECENT_VIEWS_KEY = "chaiwaneco_recent_product_views";
const RECENT_VIEW_LIMIT = 24;
export const PRODUCT_VIEW_EVENT = "chaiwaneco:product-view";

type Id = string | number;

interface EntityRef {
  id?: Id;
  _id?: Id;
  brandId?: Id;
}

export interface Product {
  id?: Id;
  _id?: Id;
  productName?: string;
  categories?: EntityRef[];
  brands?: EntityRef[];
  ratings?: number | string;
  numOfReviews?: number | string;
  inStock?: boolean;
  general?: {
    regularPrice?: number | string;
    salePrice?: number | string;
  };
  inventory?: {
    stockStatus?: "in_stock" | "out_of_stock" | "backorder" | string;
    manageStock?: boolean;
    currentStock?: number | string;
  };
}

// ---------- Recent views (AsyncStorage) ----------

export async function recordProductView(productId: Id | null | undefined): Promise<void> {
  if (productId == null) return;

  try {
    const raw = await AsyncStorage.getItem(RECENT_VIEWS_KEY);
    const parsed: unknown = JSON.parse(raw || "[]");
    const current = Array.isArray(parsed) ? parsed.map(String) : [];
    const id = String(productId);

    const next = [id, ...current.filter((item) => item !== id)].slice(0, RECENT_VIEW_LIMIT);

    await AsyncStorage.setItem(RECENT_VIEWS_KEY, JSON.stringify(next));
    DeviceEventEmitter.emit(PRODUCT_VIEW_EVENT, next);
  } catch {
    // If storage fails, recommendations fall back to popular picks.
  }
}

export async function readRecentProductViews(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_VIEWS_KEY);
    const value: unknown = JSON.parse(raw || "[]");
    return Array.isArray(value) ? value.map(String).slice(0, RECENT_VIEW_LIMIT) : [];
  } catch {
    return [];
  }
}

// Replaces window.addEventListener from the web version
export function subscribeToProductViews(
  callback: (ids: string[]) => void
): EmitterSubscription {
  return DeviceEventEmitter.addListener(PRODUCT_VIEW_EVENT, callback);
}

// ---------- Helpers ----------

const productId = (product?: Product | null): string =>
  String(product?.id ?? product?._id ?? "");

const productPrice = (product?: Product | null): number =>
  Number(product?.general?.salePrice || product?.general?.regularPrice || 0);

const categoryIds = (product?: Product | null): Set<string> =>
  new Set(
    (product?.categories || [])
      .map((item) => String(item?.id ?? item?._id ?? ""))
      .filter(Boolean)
  );

const brandIds = (product?: Product | null): Set<string> =>
  new Set(
    (product?.brands || [])
      .map((item) => String(item?.id ?? item?._id ?? item?.brandId ?? ""))
      .filter(Boolean)
  );

const isAvailable = (product: Product): boolean => {
  const inventory = product?.inventory;
  if (inventory?.stockStatus === "out_of_stock") return false;
  if (inventory?.manageStock && inventory?.stockStatus !== "backorder") {
    return Number(inventory?.currentStock ?? 0) > 0;
  }
  return product?.inStock !== false;
};

const clampRating = (value: unknown): number =>
  Math.max(0, Math.min(5, Number(value || 0)));

// ---------- Recommendations ----------

export function getRecommendedProducts(
  products: Product[] | null | undefined,
  recentViews: Id[] | null | undefined,
  limit = 10
): Product[] {
  if (!Array.isArray(products) || products.length === 0) return [];

  const byId = new Map<string, Product>(products.map((p) => [productId(p), p]));
  const viewedIds = new Set((recentViews || []).map(String));
  const viewed = (recentViews || [])
    .map(String)
    .map((id) => byId.get(id))
    .filter((p): p is Product => Boolean(p));

  // Compute each seed's category/brand sets once, not per candidate
  const seedSets = viewed.map((seed) => ({
    categories: categoryIds(seed),
    brands: brandIds(seed),
  }));

  return products
    .filter((p) => productId(p) && !viewedIds.has(productId(p)))
    .map((product) => {
      const categories = categoryIds(product);
      const brands = brandIds(product);
      let affinity = 0;

      seedSets.forEach((seed, index) => {
        const weight = Math.max(0.35, 1 - index * 0.08);
        const sharedCategories = [...categories].filter((id) => seed.categories.has(id)).length;
        const sharedBrands = [...brands].filter((id) => seed.brands.has(id)).length;
        affinity += (sharedCategories * 4 + sharedBrands * 2.5) * weight;
      });

      const rating = clampRating(product?.ratings);
      const reviews = Math.max(0, Number(product?.numOfReviews || 0));
      const regular = Number(product?.general?.regularPrice || 0);
      const sale = Number(product?.general?.salePrice || 0);
      const discounted = sale > 0 && regular > sale;
      const popularity =
        rating * 1.5 +
        Math.log1p(reviews) +
        (isAvailable(product) ? 2 : -4) +
        (discounted ? 0.4 : 0);

      return { product, score: affinity + popularity };
    })
    .sort((a, b) => b.score - a.score || productPrice(a.product) - productPrice(b.product))
    .slice(0, limit)
    .map(({ product }) => product);
}

export function getSimilarProducts(
  products: Product[] | null | undefined,
  seedProducts: Array<Product | null | undefined> | null | undefined,
  excludedIds: Id[] = [],
  limit = 8
): Product[] {
  if (!Array.isArray(products) || products.length === 0) return [];

  const seeds = (seedProducts || []).filter((p): p is Product => Boolean(p));
  const excluded = new Set((excludedIds || []).map(String));

  const seedData = seeds.map((seed) => ({
    categories: categoryIds(seed),
    brands: brandIds(seed),
    nameWords: String(seed?.productName || "")
      .toLowerCase()
      .split(/\W+/)
      .filter((word) => word.length > 3),
  }));

  const candidates = products
    .filter((p) => productId(p) && !excluded.has(productId(p)) && isAvailable(p))
    .map((product) => {
      const categories = categoryIds(product);
      const brands = brandIds(product);
      const name = String(product?.productName || "").toLowerCase();
      let affinity = 0;

      seedData.forEach((seed) => {
        const sharedCategories = [...categories].filter((id) => seed.categories.has(id)).length;
        const sharedBrands = [...brands].filter((id) => seed.brands.has(id)).length;
        const sharedNameWords = seed.nameWords.filter((word) => name.includes(word)).length;
        affinity += sharedCategories * 5 + sharedBrands * 3 + sharedNameWords;
      });

      const reviews = Math.max(0, Number(product?.numOfReviews || 0));
      const popularity = clampRating(product?.ratings) * 1.5 + Math.log1p(reviews);

      return { product, affinity, score: affinity + popularity };
    })
    .sort((a, b) => b.score - a.score || productPrice(a.product) - productPrice(b.product));

  // Prefer products that share something with the seeds; otherwise fall back to popular ones
  const matched = candidates.filter(({ affinity }) => affinity > 0);
  return (matched.length ? matched : candidates).slice(0, limit).map(({ product }) => product);
}