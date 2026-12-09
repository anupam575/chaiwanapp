// src/components/section/product.tsx
// Ab ye route file nahi hai. Tabs layout (CategoryContext ka `slug`) isse overlay me dikhata hai:
//   <CategoryProducts slug={slug} />
//   - slug ho  -> us category ke products
//        - seedhi products wali category: 3 column grid (Blinkit card) + lazy loading
//        - subcategory wali category: har subcategory ka 3-column vertical grid
//   - slug na ho -> saare products (3 column grid, lazy loading)
// Category badalna (breadcrumb / View all / filter me parent) route push nahi karta,
// balki context ka setSlug() use karta hai, jisse Panel ka active tab bhi badal jata hai.
//
// Product card = shop screen (Product.tsx) jaisa Blinkit design:
//   image box + unit strip + overlap ADD button -> ADD ke baad stepper ( − n + )
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  ImageBackground,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  ToastAndroid,
  useWindowDimensions,
  View,
} from "react-native";
import { useRouter, type Href } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import { MaterialIcons } from "@expo/vector-icons";

import API, { createAbortController } from "../../utils/axiosInstance";
import { getProductAvailability } from "./productAvailability";
import ProductQuantityBadge from "./ProductQuantityBadge";
import {
  addToCart,
  updateCartItem,
  removeCartItem,
  fetchCart,
} from "../../redux/slices/cartSlice";
import { useCategory } from "../../context/CategoryContext";

// .env: EXPO_PUBLIC_API_URL=https://ecomapi.disgenservices.in/api/v1
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
// Images server root se aati hain (/api/v1 ke bina)
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

// Grid: Blinkit style 3 column (shop screen jaisa)
const NUM_COLUMNS = 3;
const GRID_GAP = 10;
const GRID_ROW_GAP = 20; // ADD button neeche latakta hai, isliye rows ke beech zyada gap
const GRID_HORIZONTAL_PADDING = 10;
// Neeche floating "View cart" bar + tab bar ke liye jagah
const LIST_BOTTOM_SPACE = 132;

const SORT_OPTIONS = [
  { value: "newest", label: "Newest Arrivals" },
  { value: "price_low", label: "Price: Low to High" },
  { value: "price_high", label: "Price: High to Low" },
  { value: "rating", label: "Avg. Customer Review" },
];
// UI sort value -> /product/all ka sort param
const SORT_API_MAP: Record<string, string> = {
  newest: "newest",
  price_low: "price-low",
  price_high: "price-high",
  rating: "popularity",
};
const RATING_OPTIONS = [4, 3, 2, 1];
// Ek baar me kitne products load honge (lazy loading batch size)
const PAGE_SIZE_DEFAULT = 18;

const ALL_PRODUCTS_CATEGORY = {
  name: "All Products",
  description: "Browse everything we have in store.",
};

/**
 * CHAI-WAN logo palette: black wordmark + gold emblem on white.
 * (Key names `gold*` purane hi rakhe hain taaki baaki code na badalna pade.)
 */
const COLORS = {
  bg: "#f7f6f2",
  card: "#ffffff",
  border: "#e7e3d9",
  line: "#ece8df",
  gold: "#b8860b", // logo gold
  goldLight: "#f6dc8a", // banner par text/icons ke liye
  goldDark: "#7a5a08", // dark gold (text / icons)
  goldSoft: "#fcf7e8",
  goldBorder: "#e8d49a",
  ink: "#111111", // logo black
  text: "#0b0c13",
  muted: "#667085",
  faint: "#9aa3ad",
  dark: "#111111",
  star: "#f5a623",
};

/* Blinkit-style product card colors (shop screen jaisa) */
const BK = {
  green: "#b8860b", // ADD border / stepper background (logo gold)
  greenText: "#7a5a08", // ADD text (dark gold)
  greenBg: "#fbf4e3", // ADD background (cream)
  greenPressed: "#f6e9c3",
  offText: "#a67c1a", // "₹xx OFF" text + dashed underline
  star: "#f5b50a",
  starEmpty: "#d9d6cc",
  boxBorder: "#e9e5da",
  boxBg: "#ffffff",
  stripBg: "#f6f3ea",
};

/* ---------------- helpers ---------------- */

const notify = (message: string) => {
  if (Platform.OS === "android") ToastAndroid.show(message, ToastAndroid.SHORT);
  else Alert.alert(message);
};

const inr = (n: number | string) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

// Relative path ko IMAGE_BASE ke saath full URL banao
const resolveUrl = (raw?: string): string => {
  if (!raw || typeof raw !== "string") return "";
  const value = raw.trim().replace(/\\/g, "/").replace(/ /g, "%20");
  if (!value) return "";
  if (/^(https?:|data:|blob:)/i.test(value)) return value;
  return `${IMAGE_BASE}${value.startsWith("/") ? "" : "/"}${value}`;
};

const resolveImageUrl = (product: any): string =>
  resolveUrl(product?.thumbnail?.url || product?.images?.[0]?.url || "");

const getPricing = (product: any) => {
  const regularPrice = Number(product?.general?.regularPrice || 0);
  const salePrice = Number(product?.general?.salePrice || 0);
  const finalPrice =
    salePrice > 0 && salePrice < regularPrice ? salePrice : regularPrice;
  const discount =
    regularPrice > 0 && finalPrice < regularPrice
      ? Math.round(((regularPrice - finalPrice) / regularPrice) * 100)
      : 0;
  return { regularPrice, finalPrice, discount };
};

const isInStock = (product: any) => getProductAvailability(product).available;

const productKey = (p: any) => String(p?.id ?? p?._id);

// Naye aaye products ko purani list me jodo (duplicates hata ke)
const appendUnique = (prev: any[], next: any[]) => {
  const seen = new Set(prev.map(productKey));
  return [...prev, ...next.filter((p) => !seen.has(productKey(p)))];
};

// All-products mode me brand filter ke options loaded products se
const buildBrandOptions = (list: any[]) => {
  const map = new Map<string, { brandId: any; name: string; count: number }>();
  list.forEach((p) => {
    (Array.isArray(p?.brands) ? p.brands : []).forEach((b: any) => {
      if (!b?.name) return;
      const existing = map.get(b.name);
      if (existing) existing.count += 1;
      else map.set(b.name, { brandId: b.id ?? b._id ?? b.brandId ?? b.name, name: b.name, count: 1 });
    });
  });
  return Array.from(map.values());
};

const isCancelled = (err: any) => err?.isCancelled || err?.code === "ERR_CANCELED";

/* ---------------------------------------------------------
   STOCK / LIMIT LOGIC — backend cart controller jaisa
   (getAvailableStock + getMaxQuantityPerCustomer)
   number => tracked stock, null => no limit
--------------------------------------------------------- */
const getAvailableStock = (p: any): number | null => {
  const inv = p?.inventory;
  if (!inv) return null;

  if (inv.stockStatus === "out_of_stock") return 0;
  if (inv.stockStatus === "backorder") return null;
  if (!inv.manageStock) return null;

  const n = Number(inv.currentStock);
  return Number.isFinite(n) ? Math.max(0, n) : null;
};

const getMaxPerCustomer = (p: any): number | null => {
  const limit = Number(p?.inventory?.maxQuantityPerCustomer ?? 0);
  return limit > 0 ? limit : null;
};

// Stepper kitne tak ja sakta hai (stock + per-customer limit). null = no limit.
const getMaxQty = (p: any): number | null => {
  const stock = getAvailableStock(p);
  const perCustomer = getMaxPerCustomer(p);
  if (stock === null) return perCustomer;
  if (perCustomer === null) return stock;
  return Math.min(stock, perCustomer);
};

/* Stock left (Blinkit "3 left") — sirf tab dikhta hai jab stock tracked ho aur kam bacha ho.
   Hamesha dikhana ho to LOW_STOCK_SHOW_AT = Infinity kar do. */
const LOW_STOCK_SHOW_AT = 10;

const getStockLeft = (p: any): number | null => {
  const stock = getAvailableStock(p);
  return stock !== null && stock > 0 && stock <= LOW_STOCK_SHOW_AT ? stock : null;
};

// Cart item se PRODUCT id nikalo. Backend item = { id: cartItemId, productId, product }.
// item.id cartItem ki id hai, isliye fallback me use nahi karte.
const cartItemProductId = (item: any): string => {
  if (item?.productId != null) return String(item.productId);
  const p = item?.product;
  if (p && typeof p === "object") return String(p.id ?? p._id ?? "");
  if (p != null) return String(p);
  return "";
};

const getErrorMessage = (err: any, fallback: string): string => {
  if (typeof err === "string") return err;
  return err?.message || fallback;
};

const noticeText = (notice: any): string | null => {
  if (!notice) return null;
  return typeof notice === "string" ? notice : notice?.message || null;
};

/* ---------------- entry ---------------- */

interface CategoryProductsProps {
  slug?: string | null;
}

// key={slug}: category badalte hi poora state (filters, scroll, lists) fresh ho jata hai
export default function CategoryProducts({ slug }: CategoryProductsProps) {
  return <CategoryProductsInner key={slug ?? "__all__"} slug={slug || undefined} />;
}

/* ---------------- screen ---------------- */

function CategoryProductsInner({ slug }: { slug?: string }) {
  const router = useRouter();
  const dispatch = useDispatch<any>();
  const { setSlug } = useCategory();
  const { width } = useWindowDimensions();

  // slug nahi hai => saare products dikhao
  const isAllMode = !slug;

  // Header/Panel upar tabs layout me hain, isliye yahan top padding nahi chahiye
  const screenStyle = styles.screen;

  // Grid card ki exact width (3 column, barabar)
  const gridCardWidth = Math.floor(
    Math.max(
      0,
      (width - GRID_HORIZONTAL_PADDING * 2 - GRID_GAP * (NUM_COLUMNS - 1)) / NUM_COLUMNS
    )
  );


  // data = category meta (name, subCategories, breadcrumb, filters...)
  const [data, setData] = useState<any>(null);
  // items = ab tak load hue products (grid mode me lazy loading se badhte hain)
  const [items, setItems] = useState<any[]>([]);
  const [serverTotal, setServerTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Subcategory mode: har subcategory ka alag row {category, products, total}
  const [subCategoryRows, setSubCategoryRows] = useState<any[]>([]);
  const [subCategoryLoading, setSubCategoryLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Filters
  const [sort, setSort] = useState("newest");
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedRating, setSelectedRating] = useState(0);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [selectedSubcategory, setSelectedSubcategory] = useState("");

  // Jis product pe add/update chal raha hai (spinner + double-tap block)
  const [busyId, setBusyId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const pageRef = useRef(1);
  const totalPagesRef = useRef(1);
  const loadingMoreRef = useRef(false);
  const requestIdRef = useRef(0); // purane requests ka result ignore karne ke liye

  const brandsKey = selectedBrands.join(",");
  // All-products mode me brand/rating client-side filter hote hain, isliye refetch nahi chahiye
  const brandDep = slug ? brandsKey : "";
  const ratingDep = slug ? selectedRating : 0;

  /* ---------- cart (cartSlice: state.cart.cart.items = ACTIVE items) ---------- */
  const cartItems = useSelector((state: any) => state.cart?.cart?.items);

  // productId -> cart me kitni quantity hai
  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!Array.isArray(cartItems)) return map;
    cartItems.forEach((item: any) => {
      const id = cartItemProductId(item);
      if (!id) return;
      map.set(id, (map.get(id) || 0) + Number(item?.quantity ?? 0));
    });
    return map;
  }, [cartItems]);

  // Lists ko tab refresh karna hai jab quantity / busy badle
  const cartSignature = useMemo(
    () => [...cartQtyMap.entries()].map(([id, q]) => `${id}:${q}`).join(","),
    [cartQtyMap]
  );
  const listExtra = `${busyId}|${cartSignature}`;

  // Pehle se cart me jo items hain unka stepper bhi dikhe — isliye cart load karo.
  useEffect(() => {
    dispatch(fetchCart());
  }, [dispatch]);

  // ADD: cart me 1 quantity. Uske baad card pe stepper dikhega (cartQtyMap se).
  const handleAddToCart = useCallback(
    async (
      product: any,
      animationOrigin?: {
        x: number;
        y: number;
        width: number;
        height: number;
        imageUrl?: string;
        productName?: string;
      }
    ) => {
      if (!product?.id || busyId) return;

      // Backend jaisa stock check — out of stock cart me nahi jayega
      if (!isInStock(product)) {
        notify(`${product?.productName || "This product"} is out of stock`);
        return;
      }

      const id = String(product.id);
      setBusyId(id);
      try {
        const res: any = await dispatch(
          addToCart({ productId: product.id, quantity: 1, animationOrigin })
        ).unwrap();
        // Backend limit/stock cap hone par `notice` bhejta hai
        const notice = noticeText(res?.notice);
        if (notice) notify(notice);
      } catch (err: any) {
        notify(getErrorMessage(err, "Couldn't add to cart. Try again."));
      } finally {
        setBusyId((cur) => (cur === id ? null : cur));
      }
    },
    [dispatch, busyId]
  );

  // Stepper: absolute quantity bhejte hain (backend updateCartItem delta nahi leta).
  // quantity 0 => item cart se remove.
  const handleQty = useCallback(
    async (product: any, quantity: number) => {
      if (!product?.id || quantity < 0 || busyId) return;

      const maxQty = getMaxQty(product);
      if (maxQty !== null && quantity > maxQty) {
        notify(
          maxQty === getMaxPerCustomer(product)
            ? `This item has a limit of ${maxQty} per customer.`
            : `Only ${maxQty} left in stock.`
        );
        return;
      }

      const id = String(product.id);
      setBusyId(id);
      try {
        if (quantity === 0) {
          await dispatch(removeCartItem(product.id)).unwrap();
        } else {
          const res: any = await dispatch(
            updateCartItem({ productId: product.id, quantity })
          ).unwrap();
          const notice = noticeText(res?.notice);
          if (notice) notify(notice);
        }
      } catch (err: any) {
        notify(getErrorMessage(err, "Couldn't update cart. Try again."));
      } finally {
        setBusyId((cur) => (cur === id ? null : cur));
      }
    },
    [dispatch, busyId]
  );

  /* ---------- fetch: pehla batch (reset) ---------- */
  const loadFirst = useCallback(
    async ({ silent = false } = {}) => {
      abortRef.current?.abort();
      const controller = createAbortController();
      abortRef.current = controller;
      const requestId = ++requestIdRef.current;

      if (silent) setRefreshing(true);
      else setLoading(true);
      setError("");
      loadingMoreRef.current = false;
      setLoadingMore(false);

      try {
        /* ----- Koi category select nahi: saare products ----- */
        if (!slug) {
          const response = await API.get("/product/all", {
            signal: controller.signal,
            params: {
              page: 1,
              limit: PAGE_SIZE_DEFAULT,
              sort: SORT_API_MAP[sort] || "newest",
            },
          });
          if (requestId !== requestIdRef.current) return;

          const d = response?.data;
          const list = Array.isArray(d?.products) ? d.products : [];
          const totalPages = Number(d?.totalPages || d?.pagination?.totalPages || 1);
          const total = Number(
            d?.filteredProductsCount ?? d?.totalProducts ?? d?.pagination?.total ?? list.length
          );

          pageRef.current = 1;
          totalPagesRef.current = totalPages;
          setData({
            category: ALL_PRODUCTS_CATEGORY,
            subCategories: [],
            breadcrumb: [],
            parentCategory: null,
            filters: { brands: [] },
          });
          setItems(list);
          setServerTotal(total);
          setHasMore(totalPages > 1);
          setSubCategoryRows([]);
          return;
        }

        /* ----- Category select hai ----- */
        const response = await API.get(`/category/slug/${slug}`, {
          signal: controller.signal,
          params: {
            page: 1,
            sort,
            brand: brandsKey || undefined,
            rating: selectedRating || undefined,
          },
        });
        if (requestId !== requestIdRef.current) return;

        if (!response?.data?.success || !response?.data?.data) {
          throw new Error(response?.data?.message || "Unable to load category");
        }

        const categoryData = response.data.data;
        const children = Array.isArray(categoryData?.subCategories)
          ? categoryData.subCategories.filter((item: any) => item?.slug)
          : [];

        setData(categoryData);

        if (children.length > 0) {
          // Subcategory wali category: page turant dikhao, rows baad me load honge
          setItems([]);
          setServerTotal(0);
          setHasMore(false);
          setLoading(false);
          setSubCategoryLoading(true);

          const availableBrands = Array.isArray(categoryData?.filters?.brands)
            ? categoryData.filters.brands
            : [];
          const selectedBrandIds = selectedBrands
            .map((name) => availableBrands.find((b: any) => b.name === name)?.brandId)
            .filter(Boolean);

          const rows = await Promise.all(
            children.map(async (child: any) => {
              try {
                const res = await API.get("/product/all", {
                  signal: controller.signal,
                  params: {
                    page: 1,
                    limit: 100,
                    category: child._id ?? child.id,
                    brand: selectedBrandIds.length ? selectedBrandIds.join(",") : undefined,
                    sort: SORT_API_MAP[sort] || "newest",
                  },
                });
                const d = res?.data;
                const prods = Array.isArray(d?.products)
                  ? d.products.filter(
                      (p: any) => Number(p?.ratings || 0) >= (selectedRating || 0)
                    )
                  : [];
                return {
                  category: child,
                  products: prods,
                  total: Number(d?.filteredProductsCount ?? prods.length),
                };
              } catch (childError: any) {
                if (isCancelled(childError)) throw childError;
                return { category: child, products: [], total: 0 };
              }
            })
          );
          if (requestId !== requestIdRef.current) return;

          setSubCategoryRows(rows);
        } else {
          // Seedhi products wali category: server se page by page
          const list = Array.isArray(categoryData?.products) ? categoryData.products : [];
          const totalPages = Number(categoryData?.pagination?.totalPages || 1);
          const total = Number(categoryData?.pagination?.total ?? list.length);

          pageRef.current = 1;
          totalPagesRef.current = totalPages;
          setSubCategoryRows([]);
          setItems(list);
          setServerTotal(total);
          setHasMore(totalPages > 1);
        }
      } catch (err: any) {
        if (isCancelled(err)) return;
        if (requestId !== requestIdRef.current) return;
        setError(
          err?.response?.data?.message || err?.message || "Products could not be loaded."
        );
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
          setSubCategoryLoading(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slug, sort, brandDep, ratingDep]
  );

  useEffect(() => {
    loadFirst();
    return () => abortRef.current?.abort();
  }, [loadFirst]);

  /* ---------- fetch: agla batch (lazy loading, sirf grid mode) ---------- */
  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current) return;
    if (pageRef.current >= totalPagesRef.current) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);

    const requestId = requestIdRef.current;
    const signal = abortRef.current?.signal;
    const nextPage = pageRef.current + 1;

    try {
      let list: any[] = [];

      if (!slug) {
        const response = await API.get("/product/all", {
          signal,
          params: {
            page: nextPage,
            limit: PAGE_SIZE_DEFAULT,
            sort: SORT_API_MAP[sort] || "newest",
          },
        });
        list = Array.isArray(response?.data?.products) ? response.data.products : [];
      } else {
        const response = await API.get(`/category/slug/${slug}`, {
          signal,
          params: {
            page: nextPage,
            sort,
            brand: brandsKey || undefined,
            rating: selectedRating || undefined,
          },
        });
        const cat = response?.data?.data;
        list = Array.isArray(cat?.products) ? cat.products : [];
      }

      // Beech me filter/category badal gaya ho to ye result ignore karo
      if (requestId !== requestIdRef.current) return;

      pageRef.current = nextPage;
      setItems((prev) => appendUnique(prev, list));
      setHasMore(nextPage < totalPagesRef.current && list.length > 0);
    } catch (err: any) {
      if (isCancelled(err)) return;
      notify("Couldn't load more products.");
    } finally {
      if (requestId === requestIdRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [slug, sort, brandsKey, selectedRating]);

  /* ---------- filter handlers ---------- */
  const changeSort = (value: string) => setSort(value);
  const toggleBrand = (name: string) =>
    setSelectedBrands((cur) =>
      cur.includes(name) ? cur.filter((b) => b !== name) : [...cur, name]
    );
  const toggleRating = (value: number) =>
    setSelectedRating((cur) => (cur === value ? 0 : value));
  const clearFilters = () => {
    setSelectedBrands([]);
    setSelectedRating(0);
    setMinPrice("");
    setMaxPrice("");
    setSelectedSubcategory("");
  };

  /* ---------- derived ---------- */
  const category = data?.category ?? (data?.name ? data : null);
  const subCategories: any[] = Array.isArray(data?.subCategories) ? data.subCategories : [];
  const breadcrumb: any[] = Array.isArray(data?.breadcrumb) ? data.breadcrumb : [];
  // Subcategory sections and direct categories both use vertical product grids
  const isSubMode = !isAllMode && subCategories.length > 0;
  const bannerUrl = resolveUrl(category?.bannerUrl);

  const brandOptions: any[] = useMemo(
    () =>
      isAllMode
        ? buildBrandOptions(items)
        : Array.isArray(data?.filters?.brands)
        ? data.filters.brands
        : [],
    [isAllMode, items, data]
  );

  const activeFilterCount =
    selectedBrands.length +
    (selectedRating ? 1 : 0) +
    (minPrice || maxPrice ? 1 : 0) +
    (selectedSubcategory ? 1 : 0);

  const isWithinPriceRange = useCallback(
    (product: any) => {
      const price = getPricing(product).finalPrice;
      const min = minPrice === "" ? null : Number(minPrice);
      const max = maxPrice === "" ? null : Number(maxPrice);
      return (min === null || price >= min) && (max === null || price <= max);
    },
    [minPrice, maxPrice]
  );

  // Price hamesha client-side; All-products mode me brand + rating bhi client-side
  const matchesClientFilters = useCallback(
    (product: any) => {
      if (!isWithinPriceRange(product)) return false;
      if (!isAllMode) return true;

      if (selectedRating && Number(product?.ratings || 0) < selectedRating) return false;
      if (selectedBrands.length > 0) {
        const names = (Array.isArray(product?.brands) ? product.brands : []).map(
          (b: any) => b?.name
        );
        if (!selectedBrands.some((b) => names.includes(b))) return false;
      }
      return true;
    },
    [isAllMode, isWithinPriceRange, selectedRating, selectedBrands]
  );

  // Grid mode ke products
  const visibleProducts = useMemo(
    () => items.filter(matchesClientFilters),
    [items, matchesClientFilters]
  );

  // Subcategory mode ke rows (subcategory + price filter ke baad)
  const visibleRows = useMemo(
    () =>
      subCategoryRows
        .filter((row) => !selectedSubcategory || row.category.slug === selectedSubcategory)
        .map((row) => ({ ...row, products: row.products.filter(isWithinPriceRange) })),
    [subCategoryRows, selectedSubcategory, isWithinPriceRange]
  );
  const rowsHaveProducts = visibleRows.some((row) => row.products.length > 0);

  const hasClientFilter =
    !!(minPrice || maxPrice) || (isAllMode && (selectedRating || selectedBrands.length > 0));
  const totalCount = hasClientFilter ? visibleProducts.length : serverTotal;

  // Banner ke stat chips ke liye
  const heroProductCount = isSubMode
    ? subCategoryRows.reduce((sum, row) => sum + Number(row.total || 0), 0)
    : serverTotal;

  const handleEndReached = useCallback(() => {
    if (loading || refreshing || isSubMode) return;
    loadMore();
  }, [loading, refreshing, isSubMode, loadMore]);

  // Category badalna = context slug badalna (Panel ka active tab bhi apne aap badlega)
  const goCategory = (s: string) => setSlug(s);
  const goHome = () => setSlug(null);
  const goProduct = (id: string) => router.push(`/product/${id}` as Href);

  /* ---------- render states ---------- */
  if (loading) return <CategorySkeleton cardWidth={gridCardWidth} />;

  if (error || !data || !category) {
    return (
      <View style={styles.center}>
        <View style={styles.errorIconWrap}>
          <MaterialIcons name="error-outline" size={38} color="#f43f5e" />
        </View>
        <Text style={styles.errorTitle}>
          {isAllMode ? "Products unavailable" : "Category unavailable"}
        </Text>
        <Text style={[styles.muted, { textAlign: "center", marginTop: 8 }]}>
          {error || (isAllMode ? "Products could not be loaded." : "This category could not be found.")}
        </Text>
        <Pressable style={styles.goldBtn} onPress={() => loadFirst({ silent: true })}>
          <MaterialIcons name="refresh" size={18} color="#fff" />
          <Text style={styles.goldBtnText}>Try again</Text>
        </Pressable>
        <Pressable style={styles.outlineBtn} onPress={goHome}>
          <Text style={styles.outlineBtnText}>Back to home</Text>
        </Pressable>
      </View>
    );
  }

  const cardProps = (product: any) => ({
    product,
    onPress: () => goProduct(product.id),
    onAddToCart: handleAddToCart,
    onQty: handleQty,
    busy: busyId === String(product.id),
    cartQty: cartQtyMap.get(String(product.id)) || 0,
  });

  /* ---------- header (hero + controls) ---------- */
  const Header = (
    <View>
      <CategoryHero
        category={category}
        breadcrumb={breadcrumb}
        isAllMode={isAllMode}
        bannerUrl={bannerUrl}
        productCount={heroProductCount}
        collectionCount={subCategories.length}
        onHome={goHome}
        onCategory={goCategory}
      />

      <View style={styles.controls}>
        {/* Row 1: Filters + sort */}
        <View style={styles.controlsRow}>
          <Pressable
            style={[styles.filterBtn, activeFilterCount > 0 && styles.filterBtnActive]}
            onPress={() => setFiltersOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Open filters"
          >
            <MaterialIcons
              name="tune"
              size={18}
              color={activeFilterCount > 0 ? COLORS.goldDark : COLORS.text}
            />
            <Text
              style={[styles.filterBtnText, activeFilterCount > 0 && { color: COLORS.goldDark }]}
            >
              Filters
            </Text>
            {activeFilterCount > 0 && (
              <View style={styles.filterBadge}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            )}
          </Pressable>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingRight: 12 }}
          >
            {SORT_OPTIONS.map((opt) => {
              const active = sort === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => changeSort(opt.value)}
                  style={[styles.chip, active && styles.chipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  {active && <MaterialIcons name="check" size={14} color="#fff" />}
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Row 2 (sirf subcategory wali category me): collections quick-switch */}
        {isSubMode && (
          <View>
            <View style={styles.collectionsLabelRow}>
              <View style={styles.accentBar} />
              <Text style={styles.collectionsLabel}>Collections</Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.collectionsRow}
            >
              <CollectionChip
                label="All"
                active={!selectedSubcategory}
                onPress={() => setSelectedSubcategory("")}
              />
              {subCategories.map((item: any) => (
                <CollectionChip
                  key={item._id || item.slug}
                  label={item.name}
                  active={selectedSubcategory === item.slug}
                  onPress={() =>
                    setSelectedSubcategory((cur) => (cur === item.slug ? "" : item.slug))
                  }
                />
              ))}
            </ScrollView>
          </View>
        )}
      </View>
    </View>
  );

  const filtersModal = (
    <FiltersModal
      visible={filtersOpen}
      onClose={() => setFiltersOpen(false)}
      category={category}
      parentCategory={data?.parentCategory}
      subCategories={subCategories}
      selectedSubcategory={selectedSubcategory}
      onSelectSubcategory={(s: string) => setSelectedSubcategory(s)}
      goCategory={(s: string) => {
        setFiltersOpen(false);
        goCategory(s);
      }}
      brandOptions={brandOptions}
      selectedBrands={selectedBrands}
      onToggleBrand={toggleBrand}
      selectedRating={selectedRating}
      onToggleRating={toggleRating}
      minPrice={minPrice}
      maxPrice={maxPrice}
      onApplyPrice={(min: string, max: string) => {
        setMinPrice(min);
        setMaxPrice(max);
      }}
      onClear={clearFilters}
      // Web me rating filter sirf bina-subcategory wali category me hota hai
      showRating={!isSubMode}
    />
  );

  /* ---------- body: subcategory sections with vertical 3-column grids ---------- */
  if (isSubMode) {
    return (
      <View style={screenStyle}>
        <FlatList
          data={rowsHaveProducts && !subCategoryLoading ? visibleRows : []}
          keyExtractor={(row, i) => String(row.category._id ?? row.category.slug ?? i)}
          extraData={listExtra}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: LIST_BOTTOM_SPACE, gap: 16 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadFirst({ silent: true })}
              tintColor={COLORS.gold}
              colors={[COLORS.gold]}
            />
          }
          ListHeaderComponent={Header}
          ListEmptyComponent={
            subCategoryLoading ? (
              <View style={{ gap: 24 }}>
                {subCategories.map((item: any) => (
                  <View key={item._id || item.slug} style={styles.rowSkeletonCard}>
                    <View style={styles.skeletonSectionTitle}>
                      <View style={[styles.skel, { width: 150, height: 20 }]} />
                    </View>
                    <View style={styles.categoryGrid}>
                      {[1, 2, 3].map((n) => (
                        <View key={n} style={{ width: gridCardWidth }}>
                          <View style={[styles.skel, { width: gridCardWidth, height: gridCardWidth * 0.78, borderRadius: 12 }]} />
                          <View style={[styles.skel, { width: "72%", height: 12, marginTop: 14 }]} />
                          <View style={[styles.skel, { width: "92%", height: 10, marginTop: 8 }]} />
                        </View>
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <View style={[styles.emptyBox, { margin: 12 }]}>
                <MaterialIcons name="inventory-2" size={32} color={COLORS.muted} />
                <Text style={styles.emptyTitle}>No products in these collections yet</Text>
                <Text style={styles.muted}>Please check back soon for new arrivals.</Text>
              </View>
            )
          }
          renderItem={({ item: row }) => (
            <CategoryProductGrid
              row={row}
              cardWidth={gridCardWidth}
              onViewAll={() => goCategory(row.category.slug)}
              renderCard={(product: any) => (
                <ProductCard {...cardProps(product)} width={gridCardWidth} />
              )}
            />
          )}
        />
        {filtersModal}
      </View>
    );
  }

  /* ---------- body: 3-column Blinkit grid + lazy loading ---------- */
  return (
    <View style={screenStyle}>
      <FlatList
        data={visibleProducts}
        keyExtractor={(p, i) => String(p.id ?? i)}
        extraData={listExtra}
        numColumns={NUM_COLUMNS}
        showsVerticalScrollIndicator={false}
        columnWrapperStyle={{
          gap: GRID_GAP,
          paddingHorizontal: GRID_HORIZONTAL_PADDING,
          justifyContent: "flex-start",
        }}
        contentContainerStyle={{ paddingBottom: LIST_BOTTOM_SPACE, gap: GRID_ROW_GAP }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadFirst({ silent: true })}
            tintColor={COLORS.gold}
            colors={[COLORS.gold]}
          />
        }
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.6}
        initialNumToRender={9}
        windowSize={7}
        ListHeaderComponent={
          <View>
            {Header}
            <View style={styles.countRow}>
              <View style={styles.accentBar} />
              <Text style={styles.countText}>
                {totalCount > 0 ? (
                  <>
                    Showing <Text style={styles.countStrong}>{visibleProducts.length}</Text> of{" "}
                    <Text style={styles.countStrong}>{totalCount}</Text> products
                  </>
                ) : (
                  "No products found"
                )}
              </Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={[styles.emptyBox, { margin: 12 }]}>
            <MaterialIcons name="search-off" size={34} color={COLORS.muted} />
            <Text style={styles.emptyTitle}>
              {isAllMode ? "No products found" : "No products in this category"}
            </Text>
            <Text style={styles.muted}>Try another sub-category or adjust your filters.</Text>
          </View>
        }
        ListFooterComponent={
          loadingMore || hasMore ? (
            <View style={styles.footerLoader}>
              <ActivityIndicator color={COLORS.gold} />
            </View>
          ) : visibleProducts.length > 0 ? (
            <Text style={styles.endText}>You’ve reached the end</Text>
          ) : null
        }
        renderItem={({ item }) => <ProductCard {...cardProps(item)} width={gridCardWidth} />}
      />
      {filtersModal}
    </View>
  );
}

/* ---------------- Hero banner (full-width rectangle) ----------------
   - screen ke left/right/top edge se chipka hua: koi margin/gap nahi
   - 4 corners equal (borderRadius 0) => seedha rectangle
   - ~176px height: banner products ko dhakta nahi
   - image ke upar halka tint + neeche dark scrim, taaki text hamesha padhne layak ho
   - breadcrumb "glass" pill me, neeche title + 1 line description + chhote stat chips
   - banner na ho to dark + gold decorative circles wala premium fallback
------------------------------------------------------------------------------- */

// Bina extra library ke "gradient": transparent se dark tak stacked bands
function Scrim({ height = "70%", max = 0.82, steps = 12 }: { height?: any; max?: number; steps?: number }) {
  return (
    <View pointerEvents="none" style={[styles.scrim, { height }]}>
      {Array.from({ length: steps }).map((_, i) => {
        const t = (i + 1) / steps;
        return (
          <View
            key={i}
            style={{ flex: 1, backgroundColor: `rgba(8,6,2,${(max * Math.pow(t, 1.7)).toFixed(3)})` }}
          />
        );
      })}
    </View>
  );
}

function CategoryHero({
  category,
  breadcrumb,
  isAllMode,
  bannerUrl,
  productCount,
  collectionCount,
  onHome,
  onCategory,
}: any) {
  const hasBanner = !!bannerUrl;
  const [bannerFailed, setBannerFailed] = useState(false);
  const useBanner = hasBanner && !bannerFailed;

  const content = (
    <View style={styles.heroInner}>
      {/* Breadcrumb (glass pill) */}
      <View style={styles.crumbPill}>
        <Pressable onPress={onHome} hitSlop={6} style={styles.crumbHome}>
          <MaterialIcons name="home" size={13} color={COLORS.goldLight} />
          <Text style={styles.crumbLink}>Home</Text>
        </Pressable>

        {isAllMode && (
          <>
            <MaterialIcons name="chevron-right" size={15} color="rgba(255,255,255,0.7)" />
            <Text style={styles.crumbCurrent} numberOfLines={1}>
              All Products
            </Text>
          </>
        )}

        {breadcrumb.map((crumb: any, i: number) => {
          const last = i === breadcrumb.length - 1;
          return (
            <View key={crumb._id ?? i} style={[styles.crumbHome, last && { flexShrink: 1 }]}>
              <MaterialIcons name="chevron-right" size={15} color="rgba(255,255,255,0.7)" />
              {last ? (
                <Text style={styles.crumbCurrent} numberOfLines={1}>
                  {crumb.name}
                </Text>
              ) : (
                <Pressable onPress={() => onCategory(crumb.slug)} hitSlop={6}>
                  <Text style={styles.crumbLink} numberOfLines={1}>
                    {crumb.name}
                  </Text>
                </Pressable>
              )}
            </View>
          );
        })}
      </View>

      {/* Title block */}
      <View style={styles.heroBottom}>
        <Text style={styles.heroTitle} numberOfLines={1}>
          {category.name}
        </Text>

        {!!category.description && (
          <Text style={styles.heroDescription} numberOfLines={1}>
            {category.description}
          </Text>
        )}

        {(productCount > 0 || collectionCount > 0) && (
          <View style={styles.statRow}>
            {productCount > 0 && (
              <View style={styles.statChip}>
                <MaterialIcons name="inventory-2" size={12} color={COLORS.goldLight} />
                <Text style={styles.statText}>
                  {productCount} {productCount === 1 ? "product" : "products"}
                </Text>
              </View>
            )}
            {collectionCount > 0 && (
              <View style={styles.statChip}>
                <MaterialIcons name="grid-view" size={12} color={COLORS.goldLight} />
                <Text style={styles.statText}>
                  {collectionCount} {collectionCount === 1 ? "collection" : "collections"}
                </Text>
              </View>
            )}
          </View>
        )}
      </View>
    </View>
  );

  if (useBanner) {
    return (
      <View style={styles.heroShadow}>
        <ImageBackground
          source={{ uri: bannerUrl }}
          resizeMode="cover"
          onError={() => setBannerFailed(true)}
          style={styles.hero}
        >
          <View pointerEvents="none" style={styles.heroTint} />
          <Scrim height="100%" max={0.78} />
          {content}
        </ImageBackground>
      </View>
    );
  }

  return (
    <View style={styles.heroShadow}>
      <View style={[styles.hero, styles.heroPlain]}>
        <View pointerEvents="none" style={styles.decorA} />
        <View pointerEvents="none" style={styles.decorB} />
        <View pointerEvents="none" style={styles.decorC} />
        {content}
      </View>
    </View>
  );
}

function CollectionChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.collectionChip, active && styles.collectionChipActive]}
    >
      <Text
        style={[styles.collectionChipText, active && styles.collectionChipTextActive]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/* ---------------- Subcategory product grid ---------------- */

function CategoryProductGrid({ row, cardWidth, onViewAll, renderCard }: any) {
  const { category, products, total } = row;
  const count = Number(total || products.length || 0);

  return (
    <View style={styles.categorySection}>
      <View style={styles.categoryHead}>
        <View style={styles.categoryIcon}>
          <MaterialIcons name="grid-view" size={18} color={COLORS.goldDark} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.categoryTitle} numberOfLines={1}>{category.name}</Text>
          <Text style={styles.categorySub}>
            {count > 0 ? `${count} ${count === 1 ? "product" : "products"}` : "Explore the collection"}
          </Text>
        </View>
        <Pressable onPress={onViewAll} hitSlop={8} style={styles.viewAllBtn}
          accessibilityRole="button" accessibilityLabel={`View all ${category.name}`}>
          <Text style={styles.viewAll}>View all</Text>
          <MaterialIcons name="arrow-forward" size={14} color={COLORS.goldDark} />
        </Pressable>
      </View>
      {products.length > 0 ? (
        <View style={styles.categoryGrid}>
          {products.map((product: any, index: number) => (
            <View key={String(product?.id ?? index)} style={{ width: cardWidth }}>
              {renderCard(product)}
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.categoryEmpty}>No products in this collection yet.</Text>
      )}
    </View>
  );
}

/* ---------------- Filters panel ---------------- */

function FiltersModal(props: any) {
  const {
    visible,
    onClose,
    category,
    parentCategory,
    subCategories,
    selectedSubcategory,
    onSelectSubcategory,
    goCategory,
    brandOptions,
    selectedBrands,
    onToggleBrand,
    selectedRating,
    onToggleRating,
    minPrice,
    maxPrice,
    onApplyPrice,
    onClear,
    showRating,
  } = props;

  const [draftMin, setDraftMin] = useState(minPrice);
  const [draftMax, setDraftMax] = useState(maxPrice);

  useEffect(() => {
    setDraftMin(minPrice);
    setDraftMax(maxPrice);
  }, [minPrice, maxPrice, visible]);

  const hasSubs = subCategories.length > 0;
  const activeCount =
    (selectedSubcategory ? 1 : 0) +
    selectedBrands.length +
    (selectedRating ? 1 : 0) +
    (minPrice ? 1 : 0) +
    (maxPrice ? 1 : 0);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.filterScreen}>
        <View style={styles.filterHeader}>
          <View style={styles.filterHeaderTitleWrap}>
            <Text style={styles.filterHeading}>Filters</Text>
            <Text style={styles.filterSubheading}>
              Refine products to find what you need
            </Text>
          </View>

          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close filters"
            style={styles.filterCloseButton}
          >
            <MaterialIcons name="close" size={20} color="#39393b" />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.filterContent}
        >
          <View style={styles.filterContextCard}>
            <Text style={styles.filterContextLabel}>SHOPPING IN</Text>
            <Text style={styles.filterContextValue} numberOfLines={1}>
              {category?.name || "All products"}
            </Text>
          </View>

          {/* Categories */}
          <View style={styles.filterSection}>
            <View style={styles.filterSectionHeading}>
              <Text style={styles.filterTitle}>Categories</Text>
              {hasSubs && (
                <Text style={styles.filterSectionHint}>
                  {subCategories.length} options
                </Text>
              )}
            </View>

            {!hasSubs && parentCategory?.slug && (
              <Pressable
                onPress={() => goCategory(parentCategory.slug)}
                style={styles.filterBackCategory}
              >
                <Text style={styles.filterBackCategoryText}>
                  ‹ {parentCategory.name}
                </Text>
              </Pressable>
            )}

            {hasSubs ? (
              <>
                <Pressable
                  onPress={() => onSelectSubcategory("")}
                  style={[
                    styles.filterOptionRow,
                    !selectedSubcategory && styles.filterOptionSelected,
                  ]}
                >
                  <Radio checked={!selectedSubcategory} />
                  <Text
                    style={[
                      styles.filterOptionText,
                      !selectedSubcategory && styles.filterOptionTextSelected,
                    ]}
                  >
                    All {category.name}
                  </Text>
                </Pressable>

                {subCategories.map((item: any) => {
                  const selected = selectedSubcategory === item.slug;

                  return (
                    <Pressable
                      key={item._id || item.slug}
                      onPress={() => onSelectSubcategory(item.slug)}
                      style={[
                        styles.filterOptionRow,
                        selected && styles.filterOptionSelected,
                      ]}
                    >
                      <Radio checked={selected} />
                      <Text
                        style={[
                          styles.filterOptionText,
                          selected && styles.filterOptionTextSelected,
                        ]}
                      >
                        {item.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </>
            ) : (
              <View style={styles.filterCurrentCategory}>
                <Text style={styles.filterCurrentCategoryText}>
                  {category?.name || "All products"}
                </Text>
              </View>
            )}
          </View>

          {/* Brands */}
          {brandOptions.length > 0 && (
            <View style={styles.filterSection}>
              <View style={styles.filterSectionHeading}>
                <Text style={styles.filterTitle}>Brand</Text>
                <Text style={styles.filterSectionHint}>
                  {selectedBrands.length > 0
                    ? `${selectedBrands.length} selected`
                    : `${brandOptions.length} available`}
                </Text>
              </View>

              {brandOptions.map((option: any) => {
                const checked = selectedBrands.includes(option.name);

                return (
                  <Pressable
                    key={option.brandId}
                    onPress={() => onToggleBrand(option.name)}
                    style={[
                      styles.filterOptionRow,
                      checked && styles.filterOptionSelected,
                    ]}
                  >
                    <Checkbox checked={checked} />
                    <Text
                      style={[
                        styles.filterOptionText,
                        checked && styles.filterOptionTextSelected,
                      ]}
                    >
                      {option.name}
                    </Text>

                    {option.count != null && (
                      <Text style={styles.filterCount}>{option.count}</Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
          )}

          {/* Price */}
          <View style={styles.filterSection}>
            <View style={styles.filterSectionHeading}>
              <Text style={styles.filterTitle}>Price range</Text>
              <Text style={styles.filterSectionHint}>INR</Text>
            </View>

            <Text style={styles.filterHelper}>
              Enter the minimum and maximum price
            </Text>

            <View style={styles.filterPriceRow}>
              <View style={styles.filterPriceInputWrap}>
                <Text style={styles.filterInputLabel}>MINIMUM</Text>
                <View style={styles.filterInputBox}>
                  <Text style={styles.filterRupee}>₹</Text>
                  <TextInput
                    value={draftMin}
                    onChangeText={setDraftMin}
                    placeholder="0"
                    keyboardType="numeric"
                    placeholderTextColor="#9a9a96"
                    style={styles.filterPriceInput}
                  />
                </View>
              </View>

              <View style={styles.filterPriceDash}>
                <Text style={styles.filterPriceDashText}>—</Text>
              </View>

              <View style={styles.filterPriceInputWrap}>
                <Text style={styles.filterInputLabel}>MAXIMUM</Text>
                <View style={styles.filterInputBox}>
                  <Text style={styles.filterRupee}>₹</Text>
                  <TextInput
                    value={draftMax}
                    onChangeText={setDraftMax}
                    placeholder="Any"
                    keyboardType="numeric"
                    placeholderTextColor="#9a9a96"
                    style={styles.filterPriceInput}
                  />
                </View>
              </View>
            </View>

            <Pressable
              style={styles.filterApplyPriceButton}
              onPress={() => onApplyPrice(draftMin, draftMax)}
            >
              <Text style={styles.filterApplyPriceText}>Apply price range</Text>
            </Pressable>
          </View>

          {/* Rating */}
          {showRating && (
            <View style={styles.filterSection}>
              <View style={styles.filterSectionHeading}>
                <Text style={styles.filterTitle}>Customer rating</Text>
                <Text style={styles.filterSectionHint}>Minimum rating</Text>
              </View>

              {RATING_OPTIONS.map((value) => {
                const selected = selectedRating === value;

                return (
                  <Pressable
                    key={value}
                    onPress={() => onToggleRating(value)}
                    style={[
                      styles.filterOptionRow,
                      selected && styles.filterOptionSelected,
                    ]}
                  >
                    <Radio checked={selected} />
                    <FilterStars value={value} />
                    <Text
                      style={[
                        styles.filterOptionText,
                        selected && styles.filterOptionTextSelected,
                      ]}
                    >
                      & Up
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </ScrollView>

        <View style={styles.filterFooter}>
          <Pressable
            style={styles.filterClearButton}
            onPress={() => {
              onClear();
              setDraftMin("");
              setDraftMax("");
            }}
          >
            <Text style={styles.filterClearText}>Clear all</Text>
          </Pressable>

          <Pressable style={styles.filterResultsButton} onPress={onClose}>
            <Text style={styles.filterResultsText}>
              Show results{activeCount > 0 ? ` (${activeCount})` : ""}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/* ---------------- Product card (Blinkit style — shop screen jaisa) ----------------
   - sirf image box rounded (image + unit strip)
   - ADD button box ke bottom-right corner par overlap
   - ADD dabane ke baad wahi jagah stepper ( − n + ) aa jata hai
   - text content bina border ke neeche
------------------------------------------------------------------------------- */

function CardStepper({
  quantity,
  busy,
  plusDisabled,
  onMinus,
  onPlus,
}: {
  quantity: number;
  busy: boolean;
  plusDisabled: boolean;
  onMinus: () => void;
  onPlus: () => void;
}) {
  return (
    <View style={styles.bkStepper}>
      <Pressable
        onPress={onMinus}
        disabled={busy}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Decrease quantity"
        style={styles.bkStepBtn}
      >
        <MaterialIcons name="remove" size={16} color="#fff" />
      </Pressable>

      <View style={styles.bkStepValue}>
        {busy ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Text style={styles.bkStepValueText}>{quantity}</Text>
        )}
      </View>

      <Pressable
        onPress={onPlus}
        disabled={busy || plusDisabled}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy || plusDisabled }}
        accessibilityLabel="Increase quantity"
        style={[styles.bkStepBtn, plusDisabled && styles.bkStepBtnDisabled]}
      >
        <MaterialIcons name="add" size={16} color="#fff" />
      </Pressable>
    </View>
  );
}

function CardStars({ value }: { value: number }) {
  const rounded = Math.round(value);
  return (
    <View style={{ flexDirection: "row" }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Text
          key={i}
          style={{ fontSize: 12, lineHeight: 14, color: i <= rounded ? BK.star : BK.starEmpty }}
        >
          ★
        </Text>
      ))}
    </View>
  );
}

function StockLeft({ count }: { count: number }) {
  return (
    <View style={styles.stockLeftRow}>
      <View style={styles.stockIcon}>
        <View style={styles.stockIconFill} />
      </View>
      <Text style={styles.stockLeftText}>{count} left</Text>
    </View>
  );
}

function ProductCard({
  product,
  width,
  cartQty = 0,
  busy,
  onPress,
  onAddToCart,
  onQty,
}: any) {
  const [imgFailed, setImgFailed] = useState(false);
  const imageRef = useRef<View>(null);

  const { regularPrice, finalPrice } = getPricing(product);
  const hasDiscount = regularPrice > finalPrice;
  const savings = hasDiscount ? regularPrice - finalPrice : 0;

  const inStock = getProductAvailability(product).available;
  const rating = Number(product?.ratings || 0);
  const reviews = Number(product?.numOfReviews || 0);
  const productName = product?.productName || "Product";
  const imageUrl = resolveImageUrl(product);
  const showImage = !!imageUrl && !imgFailed;
  const stockLeft = getStockLeft(product);

  const addDisabled = !inStock || busy;
  const maxQty = getMaxQty(product);
  const plusDisabled = maxQty !== null && cartQty >= maxQty;
  // Stock khatam ho chuka ho to stepper nahi, SOLD OUT dikhega
  const showStepper = inStock && cartQty > 0;

  const handleAddPress = () => {
    if (addDisabled) return;
    imageRef.current?.measureInWindow((x, y, measuredWidth, measuredHeight) => {
      onAddToCart?.(product, {
        x,
        y,
        width: measuredWidth,
        height: measuredHeight,
        imageUrl: showImage ? imageUrl : undefined,
        productName,
      });
    });
  };

  return (
    <View style={[styles.bkCard, { width }]}>
      {/* IMAGE BOX + UNIT STRIP + ADD/STEPPER (overlap) */}
      <View style={styles.bkBoxOuter}>
        <View style={styles.bkImageBox}>
          <View ref={imageRef} collapsable={false} style={styles.bkImageArea}>
            <Pressable onPress={onPress} style={StyleSheet.absoluteFill}>
              {showImage ? (
                <Image
                  source={{ uri: imageUrl }}
                  style={styles.bkImage}
                  resizeMode="contain"
                  onError={() => setImgFailed(true)}
                  accessibilityLabel={productName}
                />
              ) : (
                <View style={styles.bkNoImage}>
                  <MaterialIcons name="image-not-supported" size={26} color="#94a3b8" />
                </View>
              )}
            </Pressable>

            {!inStock && (
              <View pointerEvents="none" style={styles.bkOosOverlay}>
                <View style={styles.bkOosPill}>
                  <Text style={styles.bkOosText}>Out of stock</Text>
                </View>
              </View>
            )}
          </View>

          {/* "1 unit" / "0.5 kg" strip */}
          <View style={[styles.bkUnitStrip, showStepper && { paddingRight: 70 }]}>
            <ProductQuantityBadge
              product={product}
              style={{
                backgroundColor: "transparent",
                borderWidth: 0,
                paddingHorizontal: 0,
                paddingVertical: 0,
                marginTop: 0,
              }}
            />
          </View>
        </View>

        {showStepper ? (
          <View style={styles.bkStepperWrap}>
            <CardStepper
              quantity={cartQty}
              busy={busy}
              plusDisabled={plusDisabled}
              onMinus={() => onQty?.(product, cartQty - 1)}
              onPlus={() => onQty?.(product, cartQty + 1)}
            />
          </View>
        ) : (
          <Pressable
            onPress={handleAddPress}
            disabled={addDisabled}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityState={{ disabled: addDisabled, busy }}
            accessibilityLabel={inStock ? `Add ${productName} to cart` : "Out of stock"}
            style={({ pressed }) => [
              styles.bkAddBtn,
              !inStock && styles.bkAddBtnDisabled,
              pressed && !addDisabled && styles.bkAddBtnPressed,
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={BK.green} />
            ) : (
              <Text style={[styles.bkAddBtnText, !inStock && { color: COLORS.faint }]}>
                {inStock ? "ADD" : "SOLD OUT"}
              </Text>
            )}
          </Pressable>
        )}
      </View>

      {/* TEXT CONTENT */}
      <Pressable onPress={onPress} style={styles.bkBody}>
        <View style={styles.bkPriceRow}>
          <Text style={styles.bkPrice} numberOfLines={1}>
            {inr(finalPrice)}
          </Text>
          {hasDiscount && <Text style={styles.bkMrp}>{inr(regularPrice)}</Text>}
        </View>

        {hasDiscount && (
          <View style={styles.bkOffWrap}>
            <Text style={styles.bkOffText}>{inr(savings)} OFF</Text>
          </View>
        )}

        <Text style={styles.bkName} numberOfLines={2}>
          {productName}
        </Text>

        {rating > 0 && reviews > 0 && (
          <View style={styles.bkRatingRow}>
            <CardStars value={rating} />
            <Text style={styles.bkReviews}>{reviews.toLocaleString("en-IN")}</Text>
          </View>
        )}

        {stockLeft !== null && <StockLeft count={stockLeft} />}
      </Pressable>
    </View>
  );
}

/* ---------------- small UI bits ---------------- */

// Filter panel ke rating rows ke liye
function FilterStars({ value = 0 }: { value?: number }) {
  const numeric = Math.max(0, Math.min(5, Number(value || 0)));
  return (
    <View style={styles.row} accessibilityLabel={`${numeric} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Text key={star} style={{ fontSize: 14, color: numeric >= star ? COLORS.star : COLORS.border }}>
          ★
        </Text>
      ))}
    </View>
  );
}

const Radio = ({ checked }: { checked: boolean }) => (
  <View style={[styles.radio, checked && { borderColor: COLORS.gold }]}>
    {checked && <View style={styles.radioDot} />}
  </View>
);

const Checkbox = ({ checked }: { checked: boolean }) => (
  <View style={[styles.checkbox, checked && { backgroundColor: COLORS.gold, borderColor: COLORS.gold }]}>
    {checked && <MaterialIcons name="check" size={13} color="#fff" />}
  </View>
);

function CategorySkeleton({ cardWidth }: { cardWidth: number }) {
  return (
    <View style={styles.screen}>
      <View style={styles.heroSkeleton}>
        <View style={[styles.skelDark, { width: 150, height: 24, borderRadius: 12 }]} />
        <View style={{ gap: 8 }}>
          <View style={[styles.skelDark, { width: 200, height: 26 }]} />
          <View style={[styles.skelDark, { width: 260, height: 12 }]} />
        </View>
      </View>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          columnGap: GRID_GAP,
          rowGap: GRID_ROW_GAP,
          paddingHorizontal: GRID_HORIZONTAL_PADDING,
          paddingTop: 20,
        }}
      >
        {Array.from({ length: 9 }).map((_, i) => (
          <View key={i} style={{ width: cardWidth }}>
            <View style={[styles.skel, { width: "100%", aspectRatio: 1, borderRadius: 12 }]} />
            <View style={{ paddingTop: 16, gap: 6 }}>
              <View style={[styles.skel, { width: "55%", height: 14 }]} />
              <View style={[styles.skel, { width: "100%", height: 10 }]} />
              <View style={[styles.skel, { width: "70%", height: 10 }]} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/* ---------------- styles ---------------- */

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: COLORS.bg },
  row: { flexDirection: "row", alignItems: "center" },
  muted: { fontSize: 13, color: COLORS.muted },

  /* ---------- Hero banner (full-width rectangle, no gap, no radius) ---------- */
  heroShadow: {
    backgroundColor: "#1a1409",
    // Screen ke 4 sides se chipka: koi margin nahi, koi rounded corner nahi
    borderRadius: 0,
    margin: 0,
    width: "100%",
  },
  hero: {
    overflow: "hidden",
    borderRadius: 0,
    width: "100%",
    backgroundColor: "#1a1409",
  },
  heroPlain: { backgroundColor: "#17120a" },
  heroTint: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(10,7,2,0.22)" },
  scrim: { position: "absolute", left: 0, right: 0, bottom: 0 },
  decorA: {
    position: "absolute",
    right: -50,
    top: -60,
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: "rgba(184,134,11,0.30)",
  },
  decorB: {
    position: "absolute",
    right: 40,
    bottom: -70,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: "rgba(184,134,11,0.14)",
  },
  decorC: {
    position: "absolute",
    left: -40,
    top: 70,
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: "rgba(246,220,138,0.08)",
  },
  heroInner: {
    minHeight: 176,
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 16,
  },
  crumbPill: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingLeft: 8,
    paddingRight: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(10,7,2,0.45)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  crumbHome: { flexDirection: "row", alignItems: "center", gap: 3, minWidth: 0 },
  crumbLink: { fontSize: 12, fontWeight: "600", color: COLORS.goldLight },
  crumbCurrent: { flexShrink: 1, fontSize: 12, fontWeight: "700", color: "#fff" },
  heroBottom: { gap: 5 },
  heroTitle: {
    fontSize: 26,
    lineHeight: 31,
    fontWeight: "800",
    letterSpacing: -0.4,
    color: "#fff",
    textShadowColor: "rgba(0,0,0,0.55)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  heroDescription: {
    fontSize: 12.5,
    lineHeight: 17,
    color: "rgba(255,255,255,0.92)",
    textShadowColor: "rgba(0,0,0,0.55)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  statRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
  statChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
  },
  statText: { fontSize: 11, fontWeight: "700", color: "#fff" },
  heroSkeleton: {
    minHeight: 176,
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 16,
    backgroundColor: "#17120a",
    borderRadius: 0,
    margin: 0,
    width: "100%",
  },
  skelDark: { backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 8 },

  /* ---------- Controls (filters / sort / collections) ---------- */
  controls: { paddingTop: 14, paddingBottom: 4, gap: 12 },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 12,
  },
  filterBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#fff",
    shadowColor: "#111",
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  filterBtnActive: { borderColor: COLORS.goldBorder, backgroundColor: COLORS.goldSoft },
  filterBtnText: { fontSize: 13.5, fontWeight: "700", color: COLORS.text },
  filterBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.gold,
  },
  filterBadgeText: { fontSize: 10, fontWeight: "800", color: "#fff" },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 8,
    backgroundColor: "#fff",
  },
  chipActive: { backgroundColor: COLORS.ink, borderColor: COLORS.ink },
  chipText: { fontSize: 13, fontWeight: "500", color: COLORS.text },
  chipTextActive: { color: "#fff", fontWeight: "700" },

  collectionsLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  collectionsLabel: { fontSize: 15, fontWeight: "800", color: COLORS.ink },
  collectionsRow: { paddingHorizontal: 12, gap: 8 },
  collectionChip: {
    maxWidth: 220,
    height: 36,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1.2,
    borderColor: COLORS.goldBorder,
    backgroundColor: COLORS.goldSoft,
  },
  collectionChipActive: { backgroundColor: COLORS.gold, borderColor: COLORS.gold },
  collectionChipText: { fontSize: 13, fontWeight: "600", color: COLORS.goldDark },
  collectionChipTextActive: { color: "#fff", fontWeight: "800" },

  accentBar: { width: 4, height: 18, borderRadius: 2, backgroundColor: COLORS.gold },
  countRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 16,
  },
  countText: { fontSize: 13.5, color: COLORS.muted },
  countStrong: { fontWeight: "800", color: COLORS.ink },

  /* ---------- Subcategory sections with 3-column product grids ---------- */
  categorySection: { paddingTop: 4 },
  categoryHead: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: GRID_HORIZONTAL_PADDING + 2,
    marginBottom: 12,
  },
  categoryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: GRID_GAP,
    rowGap: GRID_ROW_GAP,
    paddingHorizontal: GRID_HORIZONTAL_PADDING,
    paddingBottom: 12,
  },
  categoryIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
  },
  categoryTitle: { fontSize: 17, fontWeight: "800", letterSpacing: -0.2, color: COLORS.ink },
  categorySub: { marginTop: 2, fontSize: 12, fontWeight: "500", color: COLORS.muted },
  viewAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  viewAll: { fontSize: 12, fontWeight: "800", color: COLORS.goldDark },
  categoryEmpty: { paddingVertical: 20, textAlign: "center", fontSize: 13, color: "#78716c" },
  rowSkeletonCard: { paddingTop: 4 },
  skeletonSectionTitle: { paddingHorizontal: GRID_HORIZONTAL_PADDING + 2, marginBottom: 12 },

  /* ---------- Blinkit product card (shop screen jaisa) ---------- */
  bkCard: { backgroundColor: "transparent" },
  // wrapper: overflow visible taaki ADD/stepper rounded box ke bahar latak sake
  bkBoxOuter: { position: "relative" },
  bkImageBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BK.boxBorder,
    backgroundColor: BK.boxBg,
    overflow: "hidden", // sirf image box rounded
  },
  bkImageArea: { aspectRatio: 1, width: "100%", backgroundColor: BK.boxBg, padding: 6 },
  bkImage: { width: "100%", height: "100%" },
  bkNoImage: { flex: 1, alignItems: "center", justifyContent: "center" },
  bkOosOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.72)",
  },
  bkOosPill: {
    borderRadius: 999,
    backgroundColor: "rgba(11,27,51,0.9)",
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  bkOosText: { fontSize: 9, fontWeight: "700", color: "#fff" },

  bkUnitStrip: {
    height: 32,
    justifyContent: "center",
    paddingLeft: 6,
    paddingRight: 52, // ADD button ke liye jagah
    backgroundColor: BK.stripBg,
    borderTopWidth: 1,
    borderTopColor: BK.boxBorder,
  },

  /* ADD button — bottom-right corner par overlap */
  bkAddBtn: {
    position: "absolute",
    right: -3,
    bottom: -9,
    minWidth: 50,
    height: 30,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    borderWidth: 1.4,
    borderColor: BK.green,
    backgroundColor: BK.greenBg,
  },
  bkAddBtnText: { fontSize: 12, fontWeight: "800", color: BK.greenText, letterSpacing: 0.3 },
  bkAddBtnPressed: { backgroundColor: BK.greenPressed },
  bkAddBtnDisabled: { borderColor: COLORS.line, backgroundColor: "#f4f2ec" },

  /* stepper ( − n + ) — ADD ki jagah */
  bkStepperWrap: { position: "absolute", right: -3, bottom: -9 },
  bkStepper: {
    height: 30,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 9,
    borderWidth: 1.4,
    borderColor: BK.green,
    backgroundColor: BK.green,
    overflow: "hidden",
  },
  bkStepBtn: { width: 22, height: "100%", alignItems: "center", justifyContent: "center" },
  bkStepBtnDisabled: { opacity: 0.4 },
  bkStepValue: { minWidth: 20, alignItems: "center", justifyContent: "center" },
  bkStepValueText: { fontSize: 12.5, fontWeight: "800", color: "#fff" },

  bkBody: { paddingHorizontal: 1, paddingTop: 16 },
  bkPriceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 5 },
  bkPrice: { fontSize: 16, fontWeight: "800", color: COLORS.ink },
  bkMrp: { fontSize: 11, color: COLORS.muted, textDecorationLine: "line-through" },
  bkOffWrap: {
    alignSelf: "flex-start",
    marginTop: 3,
    borderBottomWidth: 1,
    borderBottomColor: BK.offText,
    borderStyle: "dashed",
  },
  bkOffText: { fontSize: 10.5, fontWeight: "700", color: BK.offText },
  bkName: {
    marginTop: 4,
    minHeight: 32,
    fontSize: 12.5,
    fontWeight: "500",
    lineHeight: 16,
    color: COLORS.ink,
  },
  bkRatingRow: { marginTop: 6, flexDirection: "row", alignItems: "center", gap: 4 },
  bkReviews: { fontSize: 10.5, fontWeight: "500", color: COLORS.muted },

  /* stock left */
  stockLeftRow: { marginTop: 6, flexDirection: "row", alignItems: "center", gap: 5 },
  stockIcon: {
    width: 15,
    height: 9,
    borderRadius: 2.5,
    borderWidth: 1.2,
    borderColor: "#6b7280",
    padding: 1,
  },
  stockIconFill: { width: "35%", height: "100%", borderRadius: 1, backgroundColor: "#6b7280" },
  stockLeftText: { fontSize: 10.5, fontWeight: "600", color: "#4b5563" },

  // Lazy loading footer
  footerLoader: { paddingVertical: 20, alignItems: "center", justifyContent: "center" },
  endText: { textAlign: "center", paddingVertical: 20, fontSize: 12, color: COLORS.muted },

  // Empty / error
  emptyBox: { backgroundColor: "#fff", borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, padding: 24, alignItems: "center", gap: 6 },
  emptyTitle: { fontSize: 17, fontWeight: "600", color: COLORS.text, textAlign: "center" },
  errorIconWrap: {
    height: 72,
    width: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff1f2",
    marginBottom: 12,
  },
  errorTitle: { fontSize: 20, fontWeight: "700", color: COLORS.text },
  goldBtn: { marginTop: 16, flexDirection: "row", gap: 8, backgroundColor: COLORS.ink, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 999, alignItems: "center" },
  goldBtnText: { fontSize: 14, fontWeight: "600", color: "#fff" },
  outlineBtn: { marginTop: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: "#fff", paddingHorizontal: 24, paddingVertical: 12, borderRadius: 999, alignItems: "center" },
  outlineBtnText: { fontSize: 14, color: COLORS.text },

  // Radio / checkbox
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: "#a8a29e", alignItems: "center", justifyContent: "center" },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.gold },
  checkbox: { width: 18, height: 18, borderRadius: 4, borderWidth: 2, borderColor: "#a8a29e", alignItems: "center", justifyContent: "center" },

  skel: { backgroundColor: "#ebe8e0", borderRadius: 8 },

  // ---------- Filters panel ----------
  filterScreen: {
    flex: 1,
    backgroundColor: "#f7f5f0",
  },
  filterHeader: {
    minHeight: 78,
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#ece8df",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  filterHeaderTitleWrap: {
    flex: 1,
  },
  filterHeading: {
    fontSize: 22,
    fontWeight: "800",
    color: COLORS.ink,
  },
  filterSubheading: {
    marginTop: 3,
    fontSize: 12,
    color: "#7d7a72",
  },
  filterCloseButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#f3f1ec",
    alignItems: "center",
    justifyContent: "center",
  },
  filterContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 14,
  },
  filterContextCard: {
    padding: 15,
    borderRadius: 14,
    backgroundColor: "#fbf4df",
    borderWidth: 1,
    borderColor: "#ebddb0",
  },
  filterContextLabel: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
    color: "#8a7440",
  },
  filterContextValue: {
    marginTop: 4,
    fontSize: 16,
    fontWeight: "700",
    color: COLORS.goldDark,
  },
  filterSection: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#ece8df",
  },
  filterSectionHeading: {
    marginBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  filterTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: COLORS.ink,
  },
  filterSectionHint: {
    fontSize: 11,
    fontWeight: "600",
    color: "#8c8a83",
  },
  filterHelper: {
    marginTop: -4,
    marginBottom: 12,
    fontSize: 12,
    color: "#7d7a72",
  },
  filterBackCategory: {
    marginBottom: 8,
    alignSelf: "flex-start",
    paddingVertical: 5,
  },
  filterBackCategoryText: {
    color: COLORS.goldDark,
    fontSize: 13,
    fontWeight: "700",
  },
  filterOptionRow: {
    minHeight: 46,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 10,
  },
  filterOptionSelected: {
    backgroundColor: "#fbf5e4",
  },
  filterOptionText: {
    flex: 1,
    fontSize: 14,
    color: "#474640",
  },
  filterOptionTextSelected: {
    color: COLORS.goldDark,
    fontWeight: "700",
  },
  filterCount: {
    minWidth: 28,
    textAlign: "right",
    color: "#8c8a83",
    fontSize: 12,
  },
  filterCurrentCategory: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#fbf5e4",
  },
  filterCurrentCategoryText: {
    color: COLORS.goldDark,
    fontSize: 13,
    fontWeight: "700",
  },
  filterPriceRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
  },
  filterPriceInputWrap: {
    flex: 1,
  },
  filterInputLabel: {
    marginBottom: 6,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.8,
    color: "#8c8a83",
  },
  filterInputBox: {
    height: 48,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#e0dcd2",
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
  },
  filterRupee: {
    marginRight: 5,
    fontSize: 15,
    fontWeight: "700",
    color: "#5f5c54",
  },
  filterPriceInput: {
    flex: 1,
    padding: 0,
    fontSize: 15,
    color: COLORS.ink,
  },
  filterPriceDash: {
    height: 48,
    justifyContent: "center",
  },
  filterPriceDashText: {
    color: "#a09d94",
  },
  filterApplyPriceButton: {
    marginTop: 12,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: "#fbf5e4",
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  filterApplyPriceText: {
    color: COLORS.goldDark,
    fontSize: 13,
    fontWeight: "700",
  },
  filterFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    flexDirection: "row",
    gap: 10,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#ece8df",
  },
  filterClearButton: {
    minHeight: 50,
    minWidth: 112,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e0dcd2",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  filterClearText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#474640",
  },
  filterResultsButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.ink,
  },
  filterResultsText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#FFFFFF",
  },
});


