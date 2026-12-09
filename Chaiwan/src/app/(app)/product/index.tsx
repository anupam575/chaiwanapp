// src/app/product/index.tsx
// Route: /product                 -> saare products (2 column grid, lazy loading)
// Route: /product?category=<slug> -> us category ke products
//    - seedhi products wali category: 2 column grid + lazy loading
//    - subcategory wali category: har subcategory ka horizontal carousel (web jaisa)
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
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialIcons } from "@expo/vector-icons";

import API, { createAbortController } from "../../../utils/axiosInstance";
// ⚠️ Paths apne project ke hisaab se adjust karo
import { getProductAvailability } from "../../../components/section/productAvailability";
import { addToCart } from "../../../redux/slices/cartSlice";
import {
  fetchWishlist,
  addToWishlist,
  removeFromWishlist,
} from "../../../redux/slices/wishlistSlice";

// .env: EXPO_PUBLIC_API_URL=https://ecomapi.disgenservices.in/api/v1
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
// Images server root se aati hain (/api/v1 ke bina)
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

// Status bar ke neeche extra gap
const TOP_GAP = 8;

// Grid: 2 column
const NUM_COLUMNS = 2;
const GRID_GAP = 12;
const GRID_HORIZONTAL_PADDING = 12;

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
const PAGE_SIZE_DEFAULT = 12;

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
  goldDark: "#7a5a08", // dark gold (text / icons)
  goldSoft: "#fcf7e8",
  goldBorder: "#e8d49a",
  ink: "#111111", // logo black
  text: "#0b0c13",
  muted: "#667085",
  dark: "#111111",
  star: "#f5a623",
};

/* ---------------- helpers ---------------- */

const notify = (message: string) => {
  if (Platform.OS === "android") ToastAndroid.show(message, ToastAndroid.SHORT);
  else Alert.alert(message);
};

const formatPrice = (value: any) =>
  Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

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

// Cart item se product id nikalo (alag-alag shapes ke liye defensive)
const cartItemProductId = (item: any) => {
  const p = item?.productId ?? item?.product;
  if (p && typeof p === "object") return String(p.id ?? p._id ?? "");
  return String(p ?? item?.id ?? "");
};

/* ---------------- screen ---------------- */

export default function CategoryScreen() {
  const router = useRouter();
  const dispatch = useDispatch<any>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { category: slug } = useLocalSearchParams<{ category?: string }>();

  // slug nahi hai => saare products dikhao
  const isAllMode = !slug;

  const screenStyle = [styles.screen, { paddingTop: insets.top + TOP_GAP }];

  // Carousel card ki width (web: 45% / min 190 / max 250)
  const carouselCardWidth = Math.min(250, Math.max(170, Math.round(width * 0.45)));

  // Grid card ki exact width (2 column, barabar)
  const gridCardWidth = Math.max(
    0,
    (width - GRID_HORIZONTAL_PADDING * 2 - GRID_GAP * (NUM_COLUMNS - 1)) / NUM_COLUMNS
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

  const [addingProductId, setAddingProductId] = useState<string | null>(null);
  const [wishlistUpdatingId, setWishlistUpdatingId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const pageRef = useRef(1);
  const totalPagesRef = useRef(1);
  const loadingMoreRef = useRef(false);
  const requestIdRef = useRef(0); // purane requests ka result ignore karne ke liye

  const brandsKey = selectedBrands.join(",");
  // All-products mode me brand/rating client-side filter hote hain, isliye refetch nahi chahiye
  const brandDep = slug ? brandsKey : "";
  const ratingDep = slug ? selectedRating : 0;

  // Category badalte hi filters reset
  useEffect(() => {
    setSort("newest");
    setSelectedBrands([]);
    setSelectedRating(0);
    setMinPrice("");
    setMaxPrice("");
    setSelectedSubcategory("");
  }, [slug]);

  /* ---------- wishlist ---------- */
  const { isAuthenticated } = useSelector((state: any) => state.auth || {});
  const wishlistItems = useSelector((state: any) => state.wishlist?.items || []);

  const wishlistSet = useMemo(
    () =>
      new Set(
        wishlistItems
          .map((item: any) => (typeof item === "string" ? item : item?.id))
          .filter(Boolean)
      ),
    [wishlistItems]
  );

  useEffect(() => {
    if (isAuthenticated) dispatch(fetchWishlist());
  }, [dispatch, isAuthenticated]);

  const handleToggleWishlist = useCallback(
    (product: any) => {
      const productId = product?.id;
      if (!productId) return;

      if (!isAuthenticated) {
        notify("Please sign in to use your wishlist.");
        router.push("/auth/otp" as Href);
        return;
      }
      if (wishlistUpdatingId) return;

      const already = wishlistSet.has(productId);
      setWishlistUpdatingId(productId);

      dispatch(already ? removeFromWishlist(productId) : addToWishlist(productId))
        .unwrap()
        .then(() => notify(already ? "Removed from wishlist" : "Added to wishlist"))
        .catch((message: any) =>
          notify(
            typeof message === "string"
              ? message
              : already
              ? "Unable to remove from wishlist"
              : "Unable to add to wishlist"
          )
        )
        .finally(() =>
          setWishlistUpdatingId((cur) => (cur === productId ? null : cur))
        );
    },
    [dispatch, isAuthenticated, router, wishlistSet, wishlistUpdatingId]
  );

  /* ---------- cart ---------- */
  const cartItems =
    useSelector(
      (state: any) =>
        state.cart?.cart?.items || state.cart?.cartItems || state.cart?.items
    ) || [];

  // productId -> cart me kitni quantity hai
  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!Array.isArray(cartItems)) return map;
    cartItems.forEach((item: any) => {
      const id = cartItemProductId(item);
      if (!id) return;
      map.set(
        id,
        (map.get(id) || 0) + Number(item?.quantity ?? item?.qty ?? item?.count ?? 1)
      );
    });
    return map;
  }, [cartItems]);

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
      if (!product?.id) return;
      if (!isInStock(product)) {
        notify(`${product?.productName || "This product"} is out of stock`);
        return;
      }
      if (addingProductId) return;

      setAddingProductId(product.id);
      try {
        await dispatch(addToCart({ productId: product.id, quantity: 1, animationOrigin })).unwrap();
      } catch (err: any) {
        notify(
          err?.message ||
            (typeof err === "string" ? err : "Couldn't add to cart. Try again.")
        );
      } finally {
        setAddingProductId((cur) => (cur === product.id ? null : cur));
      }
    },
    [dispatch, addingProductId]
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
  // Subcategory wali category => carousels; warna grid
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

  const handleEndReached = useCallback(() => {
    if (loading || refreshing || isSubMode) return;
    loadMore();
  }, [loading, refreshing, isSubMode, loadMore]);

  const goCategory = (s: string) =>
    router.push(`/product?category=${encodeURIComponent(s)}` as Href);
  const goProduct = (id: string) => router.push(`/product/${id}` as Href);

  /* ---------- render states ---------- */
  if (loading) return <CategorySkeleton />;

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
        <Pressable style={styles.outlineBtn} onPress={() => router.push("/" as Href)}>
          <Text style={styles.outlineBtnText}>Back to home</Text>
        </Pressable>
      </View>
    );
  }

  const cardProps = (product: any) => ({
    product,
    onPress: () => goProduct(product.id),
    onAddToCart: handleAddToCart,
    isAdding: addingProductId === product.id,
    isWishlisted: wishlistSet.has(product.id),
    isWishlistUpdating: wishlistUpdatingId === product.id,
    onToggleWishlist: handleToggleWishlist,
    cartQty: cartQtyMap.get(String(product.id)) || 0,
  });

  /* ---------- header (hero + toolbar) ---------- */
  const onBanner = !!bannerUrl;

  const HeroBody = (
    <View style={[styles.heroCopy, onBanner && styles.heroCopyBanner]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.breadcrumbRow}>
          <Pressable onPress={() => router.push("/" as Href)}>
            <Text style={[styles.crumbLink, onBanner && styles.crumbLinkOnBanner]}>Home</Text>
          </Pressable>
          {isAllMode && (
            <View style={styles.breadcrumbRow}>
              <Text style={[styles.crumbSep, onBanner && styles.crumbSepOnBanner]}> › </Text>
              <Text style={[styles.crumbCurrent, onBanner && styles.textWhite]}>All Products</Text>
            </View>
          )}
          {breadcrumb.map((crumb, i) => {
            const last = i === breadcrumb.length - 1;
            return (
              <View key={crumb._id ?? i} style={styles.breadcrumbRow}>
                <Text style={[styles.crumbSep, onBanner && styles.crumbSepOnBanner]}> › </Text>
                {last ? (
                  <Text style={[styles.crumbCurrent, onBanner && styles.textWhite]}>
                    {crumb.name}
                  </Text>
                ) : (
                  <Pressable onPress={() => goCategory(crumb.slug)}>
                    <Text style={[styles.crumbLink, onBanner && styles.crumbLinkOnBanner]}>
                      {crumb.name}
                    </Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      </ScrollView>

      <View style={[styles.eyebrowPill, onBanner && styles.eyebrowPillOnBanner]}>
        <View style={styles.eyebrowDot} />
        <Text style={[styles.eyebrow, onBanner && { color: "#f4dfaa" }]}>
          {isAllMode ? "SHOP" : "SHOP BY CATEGORY"}
        </Text>
      </View>
      <Text style={[styles.title, onBanner && styles.textWhite]}>{category.name}</Text>
      {!!category.description && (
        <Text
          style={[styles.description, onBanner && styles.descriptionOnBanner]}
          numberOfLines={onBanner ? 3 : undefined}
        >
          {category.description}
        </Text>
      )}
    </View>
  );

  const Hero = bannerUrl ? (
    <ImageBackground
      source={{ uri: bannerUrl }}
      resizeMode="cover"
      style={[styles.hero, styles.heroBanner]}
    >
      <View pointerEvents="none" style={styles.heroOverlay} />
      {HeroBody}
    </ImageBackground>
  ) : (
    <View style={styles.hero}>{HeroBody}</View>
  );

  const Header = (
    <View>
      {Hero}

      <View style={styles.toolbar}>
        <Pressable
          style={[styles.filterBtn, activeFilterCount > 0 && styles.filterBtnActive]}
          onPress={() => setFiltersOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Open filters"
        >
          <MaterialIcons
            name="tune"
            size={17}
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
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
          {SORT_OPTIONS.map((opt) => {
            const active = sort === opt.value;
            return (
              <Pressable
                key={opt.value}
                onPress={() => changeSort(opt.value)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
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

  /* ---------- body: subcategory carousels ---------- */
  if (isSubMode) {
    return (
      <View style={screenStyle}>
        <FlatList
          data={rowsHaveProducts && !subCategoryLoading ? visibleRows : []}
          keyExtractor={(row, i) => String(row.category._id ?? row.category.slug ?? i)}
          contentContainerStyle={{ paddingBottom: 104, gap: 14 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadFirst({ silent: true })} />
          }
          ListHeaderComponent={<View style={{ marginBottom: 2 }}>{Header}</View>}
          ListEmptyComponent={
            subCategoryLoading ? (
              <View style={{ gap: 14, padding: 12 }}>
                {subCategories.map((item: any) => (
                  <View key={item._id || item.slug} style={styles.rowSkeletonCard}>
                    <View style={[styles.skel, { width: 160, height: 20 }]} />
                    <View style={{ flexDirection: "row", gap: 12, marginTop: 14 }}>
                      {[1, 2, 3].map((n) => (
                        <View key={n} style={[styles.skel, { width: 150, height: 220 }]} />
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
            <CategoryProductCarousel
              row={row}
              onViewAll={() => goCategory(row.category.slug)}
              renderCard={(product: any) => (
                <ProductCard
                  {...cardProps(product)}
                  cardStyle={{ width: carouselCardWidth, flex: 0 }}
                />
              )}
            />
          )}
        />
        {filtersModal}
      </View>
    );
  }

  /* ---------- body: 2-column grid + lazy loading ---------- */
  return (
    <View style={screenStyle}>
      <FlatList
        data={visibleProducts}
        keyExtractor={(p, i) => String(p.id ?? i)}
        numColumns={NUM_COLUMNS}
        columnWrapperStyle={{
          gap: GRID_GAP,
          paddingHorizontal: GRID_HORIZONTAL_PADDING,
          justifyContent: "space-between",
        }}
        contentContainerStyle={{ paddingBottom: 104, gap: 12 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadFirst({ silent: true })} />
        }
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.6}
        initialNumToRender={6}
        windowSize={7}
        removeClippedSubviews
        ListHeaderComponent={
          <View style={{ marginBottom: 4 }}>
            {Header}
            <Text style={[styles.muted, { padding: 12 }]}>
              {totalCount > 0
                ? `Showing ${visibleProducts.length} of ${totalCount} products`
                : "No products found"}
            </Text>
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
        renderItem={({ item }) => (
          <ProductCard
            {...cardProps(item)}
            cardStyle={{ width: gridCardWidth, flex: 0 }}
          />
        )}
      />
      {filtersModal}
    </View>
  );
}

/* ---------------- Subcategory carousel ---------------- */

function CategoryProductCarousel({ row, onViewAll, renderCard }: any) {
  const { category, products, total } = row;

  return (
    <View style={styles.carouselSection}>
      <View style={styles.carouselHead}>
        <View style={styles.carouselTitleWrap}>
          <View style={styles.carouselAccent} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.carouselEyebrow}>
              {total ? `${total} PRODUCTS` : "EXPLORE THE COLLECTION"}
            </Text>
            <Text style={styles.carouselTitle} numberOfLines={1}>
              {category.name}
            </Text>
          </View>
        </View>

        <Pressable
          onPress={onViewAll}
          hitSlop={8}
          style={styles.viewAllBtn}
          accessibilityRole="button"
        >
          <Text style={styles.viewAll}>View all</Text>
          <MaterialIcons name="arrow-forward" size={14} color={COLORS.goldDark} />
        </Pressable>
      </View>

      {products.length > 0 ? (
        <FlatList
          data={products}
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(p, i) => String(p.id ?? i)}
          ItemSeparatorComponent={() => <View style={{ width: 12 }} />}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 6 }}
          initialNumToRender={4}
          windowSize={5}
          renderItem={({ item }) => renderCard(item)}
        />
      ) : (
        <Text style={styles.carouselEmpty}>No products in this collection yet.</Text>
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
                    <Stars value={value} />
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

/* ---------------- Product card ---------------- */

function ProductCard({
  product,
  onPress,
  onAddToCart,
  isAdding,
  isWishlisted,
  isWishlistUpdating,
  onToggleWishlist,
  cartQty = 0,
  cardStyle,
}: any) {
  const [imgFailed, setImgFailed] = useState(false);
  const imageRef = useRef<View>(null);
  const { regularPrice, finalPrice, discount } = getPricing(product);
  const available = getProductAvailability(product).available;
  const rating = Number(product?.ratings || 0);
  const reviewCount = Number(product?.numOfReviews || 0);
  const productName = product?.productName || "Product";
  const imageUrl = resolveImageUrl(product);
  const brandName = (Array.isArray(product?.brands) ? product.brands : [])
    .map((b: any) => b?.name)
    .filter(Boolean)
    .join(", ");
  const cartDisabled = !available || isAdding;

  const handleAddPress = () => {
    if (cartDisabled) return;
    imageRef.current?.measureInWindow((x, y, measuredWidth, measuredHeight) => {
      onAddToCart?.(product, {
        x,
        y,
        width: measuredWidth,
        height: measuredHeight,
        imageUrl: imageUrl || undefined,
        productName,
      });
    });
  };

  return (
    <View style={[styles.card, cardStyle]}>
      {/* IMAGE */}
      <View ref={imageRef} collapsable={false} style={styles.cardImageBox}>
        <Pressable onPress={onPress} style={StyleSheet.absoluteFill}>
          {imageUrl && !imgFailed ? (
            <Image
              source={{ uri: imageUrl }}
              style={styles.cardImage}
              resizeMode="contain"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <View style={[styles.cardImage, styles.center, { backgroundColor: "transparent" }]}>
              <MaterialIcons name="image-not-supported" size={30} color="#94a3b8" />
            </View>
          )}
        </Pressable>

        {discount > 0 && (
          <View pointerEvents="none" style={styles.discountBadge}>
            <Text style={styles.discountText}>{discount}% OFF</Text>
          </View>
        )}

        <Pressable
          onPress={() => onToggleWishlist?.(product)}
          disabled={isWishlistUpdating}
          hitSlop={8}
          style={[styles.heartBtn, isWishlistUpdating && styles.disabled]}
          accessibilityRole="button"
          accessibilityLabel={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
        >
          <MaterialIcons
            name={isWishlisted ? "favorite" : "favorite-border"}
            size={19}
            color={isWishlisted ? "#f43f5e" : "#64748b"}
          />
        </Pressable>

        {!available && (
          <View pointerEvents="none" style={styles.soldOutOverlay}>
            <Text style={styles.soldOutText}>Out of stock</Text>
          </View>
        )}
      </View>

      {/* BODY */}
      <Pressable onPress={onPress} style={styles.cardBody}>
        {!!brandName && (
          <Text style={styles.cardBrand} numberOfLines={1}>
            {brandName}
          </Text>
        )}

        <Text style={styles.cardName} numberOfLines={2}>
          {productName}
        </Text>

        <View style={styles.ratingRow}>
          {rating > 0 ? (
            <View style={styles.ratingChip}>
              <Text style={styles.ratingChipText}>{rating.toFixed(1)}</Text>
              <MaterialIcons name="star" size={11} color="#fff" />
            </View>
          ) : null}
          <Text style={styles.reviewCount}>
            {reviewCount > 0
              ? `${reviewCount.toLocaleString("en-IN")} reviews`
              : "No reviews yet"}
          </Text>
        </View>
      </Pressable>

      {/* PRICE + CART ICON */}
      <View style={styles.cardBottom}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.price} numberOfLines={1}>
            ₹{formatPrice(finalPrice)}
          </Text>
          {regularPrice > finalPrice && (
            <Text style={styles.oldPrice} numberOfLines={1}>
              ₹{formatPrice(regularPrice)}
            </Text>
          )}
        </View>

        <Pressable
          onPress={handleAddPress}
          disabled={cartDisabled}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={
            !available ? "Out of stock" : cartQty > 0 ? `Add to cart, ${cartQty} in cart` : "Add to cart"
          }
          style={({ pressed }) => [
            styles.cartBtn,
            cartDisabled && styles.cartBtnDisabled,
            pressed && !cartDisabled && { opacity: 0.85, transform: [{ scale: 0.94 }] },
          ]}
        >
          {isAdding ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <MaterialIcons
              name={available ? "add-shopping-cart" : "remove-shopping-cart"}
              size={20}
              color="#fff"
            />
          )}

          {cartQty > 0 && !isAdding && (
            <View style={styles.cartCountBadge}>
              <Text style={styles.cartCountText}>{cartQty > 99 ? "99+" : cartQty}</Text>
            </View>
          )}
        </Pressable>
      </View>
    </View>
  );
}

/* ---------------- small UI bits ---------------- */

function Stars({ value = 0 }: { value?: number }) {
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

function CategorySkeleton() {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.screen, { paddingTop: insets.top + TOP_GAP }]}>
      <View style={[styles.hero, { gap: 10 }]}>
        <View style={[styles.skel, { width: 160, height: 12 }]} />
        <View style={[styles.skel, { width: 220, height: 28 }]} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, padding: 12 }}>
        {Array.from({ length: 4 }).map((_, i) => (
          <View key={i} style={[styles.skel, { width: "47%", height: 280 }]} />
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
  disabled: { opacity: 0.5 },
  textWhite: { color: "#fff" },

  // Hero
  hero: {
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    padding: 18,
    gap: 8,
  },
  heroBanner: {
    minHeight: 240,
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: "#1c1f24",
    paddingHorizontal: 20,
    paddingVertical: 22,
  },
  heroOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(10,13,15,0.48)",
  },
  heroCopy: {
    width: "100%",
    maxWidth: 620,
    gap: 7,
  },
  heroCopyBanner: {
    maxWidth: "72%",
  },
  breadcrumbRow: { flexDirection: "row", alignItems: "center" },
  crumbLink: { fontSize: 12, color: COLORS.goldDark },
  crumbLinkOnBanner: { color: "#f0d58a" },
  crumbSep: { fontSize: 12, color: "#817560" },
  crumbSepOnBanner: { color: "rgba(255,255,255,0.8)" },
  crumbCurrent: { fontSize: 12, color: COLORS.text, fontWeight: "600" },
  eyebrowPill: { marginTop: 10, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, borderColor: "#efe0b2", backgroundColor: "#fdf8ea", paddingHorizontal: 10, paddingVertical: 4 },
  eyebrowPillOnBanner: { borderColor: "rgba(255,255,255,0.25)", backgroundColor: "rgba(255,255,255,0.1)" },
  eyebrowDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.gold },
  eyebrow: { fontSize: 10, fontWeight: "700", letterSpacing: 1.6, color: COLORS.goldDark },
  title: { fontSize: 28, fontWeight: "700", color: COLORS.dark },
  description: { fontSize: 13, lineHeight: 19, color: COLORS.muted },
  descriptionOnBanner: { color: "rgba(255,255,255,0.9)" },

  // Toolbar
  toolbar: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, backgroundColor: COLORS.card, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  filterBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: "#fff",
  },
  filterBtnActive: { borderColor: COLORS.goldBorder, backgroundColor: COLORS.goldSoft },
  filterBtnText: { fontSize: 13, fontWeight: "600", color: COLORS.text },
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
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, marginRight: 8, backgroundColor: "#fff" },
  chipActive: { backgroundColor: COLORS.ink, borderColor: COLORS.ink },
  chipText: { fontSize: 12, color: COLORS.text },
  chipTextActive: { color: "#fff", fontWeight: "600" },

  // Carousel section (subcategory mode)
  carouselSection: {
    marginHorizontal: 12,
    backgroundColor: "#fff",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingVertical: 14,
  },
  carouselHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  carouselTitleWrap: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 },
  carouselAccent: { width: 4, height: 36, borderRadius: 2, backgroundColor: COLORS.gold },
  carouselEyebrow: { fontSize: 10, fontWeight: "700", letterSpacing: 1.2, color: "#85877e" },
  carouselTitle: { marginTop: 2, fontSize: 20, fontWeight: "700", color: COLORS.ink },
  viewAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  viewAll: { fontSize: 12, fontWeight: "700", color: COLORS.goldDark },
  carouselEmpty: { paddingVertical: 24, textAlign: "center", fontSize: 13, color: "#78716c" },
  rowSkeletonCard: { backgroundColor: "#fff", borderRadius: 16, borderWidth: 1, borderColor: "#e9e6dc", padding: 14 },

  // Product card (width grid/carousel me cardStyle se aati hai)
  card: {
    minWidth: 0,
    backgroundColor: "#fff",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#e8e4da",
    overflow: "hidden",
    shadowColor: "#111111",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  cardImageBox: {
    height: 156,
    width: "100%",
    backgroundColor: "#f8f7f3",
    padding: 8,
  },
  cardImage: { width: "100%", height: "100%" },
  discountBadge: {
    position: "absolute",
    left: 8,
    top: 8,
    borderRadius: 999,
    backgroundColor: COLORS.gold,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  discountText: { fontSize: 10, fontWeight: "800", color: "#fff", letterSpacing: 0.3 },
  heartBtn: {
    position: "absolute",
    right: 8,
    top: 8,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#111111",
    shadowOpacity: 0.1,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  soldOutOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  soldOutText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#e11d48",
    backgroundColor: "#fff1f2",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: "hidden",
  },
  cardBody: { paddingHorizontal: 12, paddingTop: 10 },
  cardBrand: {
    fontSize: 10,
    fontWeight: "700",
    color: COLORS.goldDark,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 2,
  },
  cardName: { fontSize: 14, fontWeight: "600", lineHeight: 19, color: COLORS.ink, minHeight: 38 },
  ratingRow: { marginTop: 6, flexDirection: "row", alignItems: "center", gap: 6 },
  ratingChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: 6,
    backgroundColor: COLORS.gold,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  ratingChipText: { fontSize: 11, fontWeight: "700", color: "#fff" },
  reviewCount: { fontSize: 11, color: "#64748b" },
  cardBottom: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    marginHorizontal: 12,
    marginBottom: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#f1efe8",
  },
  price: { fontSize: 18, fontWeight: "800", color: COLORS.ink },
  oldPrice: { marginTop: 1, fontSize: 12, color: "#94a3b8", textDecorationLine: "line-through" },
  cartBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.ink,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  cartBtnDisabled: { backgroundColor: "#cbd5e1", shadowOpacity: 0, elevation: 0 },
  cartCountBadge: {
    position: "absolute",
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.gold,
    borderWidth: 1.5,
    borderColor: "#fff",
  },
  cartCountText: { fontSize: 9, fontWeight: "800", color: "#fff" },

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