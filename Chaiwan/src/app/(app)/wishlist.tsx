import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, type Href } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import Toast from "react-native-toast-message";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";

import { fetchWishlist, removeFromWishlist } from "@/redux/slices/wishlistSlice";
import type { WishlistState, ProductId } from "@/redux/slices/wishlistSlice";
import {
  addToCart,
  updateCartItem,
  removeCartItem,
  fetchCart,
} from "@/redux/slices/cartSlice";
import type { AppDispatch, RootState } from "@/redux/store";
import ProductQuantityBadge from "../../components/section/ProductQuantityBadge";
import FloatingCartBar from "@/components/section/FloatingCartBar";

// ============================================================
// CONFIG
// ============================================================

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

const ROUTES = {
  products: "/products",
  productDetail: "/product/[id]",
  cart: "/(app)/(tabs)/cart",
} as const;

// Grid: 3 column (product listing / cart "You might also like" jaisa)
const NUM_COLUMNS = 3;
const GRID_GAP = 10;
const GRID_ROW_GAP = 18; // ADD button neeche latakta hai, isliye rows ke beech zyada gap
const GRID_HORIZONTAL_PADDING = 12;

// "3 left" tab dikhega jab stock itna ya kam ho
const LOW_STOCK_SHOW_AT = 10;

/* ---------------------------------------------------------
   THEME — CHAI-WAN logo ke colors (Navy + Gold)
   Key names (green*) purane rakhe hain taaki baaki code na toote,
   lekin values gold/navy hain.
--------------------------------------------------------- */
const COLORS = {
  bg: "#faf8f3",
  card: "#ffffff",
  border: "#e9e5da",
  line: "#f1eee5",
  ink: "#0b1b33", // logo navy
  navy: "#0b1b33",
  navyPressed: "#162a4a",
  body: "#2d3a52",
  muted: "#6f777f",
  green: "#c99a2e", // logo gold
  greenDark: "#a67c1a",
  greenSoft: "#fbf4e3",
  greenChip: "#f5e6bd",
  greenLine: "#ead8a4",
  red: "#c0392b",
  redSoft: "#fdeeee",
  imageBg: "#faf8f3",
};

/* Blinkit-style product card colors (product listing / cart page ke same) */
const BK = {
  green: "#b8860b", // ADD border / stepper background
  greenText: "#7a5a08", // ADD text
  greenBg: "#fbf4e3", // ADD background
  greenPressed: "#f6e9c3",
  offText: "#a67c1a", // "₹xx OFF"
  star: "#f5b50a",
  starEmpty: "#d9d6cc",
  boxBorder: "#e9e5da",
  boxBg: "#ffffff",
  stripBg: "#f6f3ea",
};

// ============================================================
// TYPES
// ============================================================

type ImageRef =
  | string
  | { url?: string; secure_url?: string; path?: string; src?: string };

type NamedRef = string | { name?: string };

type StockStatus = "in_stock" | "out_of_stock" | "backorder";

export interface Product {
  id: ProductId;
  productName?: string;
  name?: string;
  title?: string;

  thumbnail?: ImageRef;
  mainImage?: ImageRef;
  images?: ImageRef[];

  general?: { regularPrice?: number | string; salePrice?: number | string };
  regularPrice?: number | string;
  salePrice?: number | string;
  price?: number | string;

  // Mirrors backend ProductInventory (see getAvailableStock in cart controller)
  inventory?: {
    currentStock?: number | string | null;
    manageStock?: boolean;
    stockStatus?: StockStatus;
    maxQuantityPerCustomer?: number | string | null;
  };
  isAvailable?: boolean;

  ratings?: number | string;
  numOfReviews?: number | string;

  brands?: NamedRef[];
  brand?: NamedRef;
  categories?: NamedRef[];
  category?: NamedRef;

  wishlistAddedAt?: string;
  createdAt?: string;
}

type SortValue = "newest" | "price-low" | "price-high" | "discount" | "name";
type AvailabilityValue = "all" | "in-stock" | "out-of-stock";

const SORT_OPTIONS: { value: SortValue; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "price-low", label: "Price: Low → High" },
  { value: "price-high", label: "Price: High → Low" },
  { value: "discount", label: "Discount" },
  { value: "name", label: "Name" },
];

const AVAILABILITY_OPTIONS: { value: AvailabilityValue; label: string }[] = [
  { value: "all", label: "All" },
  { value: "in-stock", label: "In stock" },
  { value: "out-of-stock", label: "Out of stock" },
];

// ============================================================
// HELPERS
// ============================================================

const formatPrice = (value: unknown): string =>
  Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });

const objUrl = (ref?: ImageRef): string | undefined =>
  ref && typeof ref === "object" ? ref.url : undefined;

const getProductImage = (product: Product): string | null => {
  const raw: ImageRef | undefined =
    objUrl(product?.thumbnail) ||
    product?.mainImage ||
    objUrl(product?.images?.[0]) ||
    product?.images?.[0] ||
    product?.thumbnail;

  if (!raw) return null;

  const value =
    typeof raw === "object"
      ? raw.url || raw.secure_url || raw.path || raw.src
      : raw;

  if (!value || typeof value !== "string") return null;

  const clean = value.trim().replace(/\\/g, "/").replace(/ /g, "%20");
  if (!clean) return null;

  if (/^(https?:|data:|file:)/i.test(clean)) return clean;

  return `${IMAGE_BASE}${clean.startsWith("/") ? "" : "/"}${clean}`;
};

// Same rule as backend getLiveProductPrice: sale price if > 0, else regular.
const getProductPrice = (product: Product) => {
  const regularPrice = Number(
    product?.general?.regularPrice || product?.regularPrice || product?.price || 0,
  );
  const salePrice = Number(
    product?.general?.salePrice || product?.salePrice || regularPrice,
  );
  const finalPrice = salePrice > 0 ? salePrice : regularPrice;
  const discount =
    regularPrice > finalPrice
      ? Math.round(((regularPrice - finalPrice) / regularPrice) * 100)
      : 0;

  return { regularPrice, finalPrice, discount };
};

/**
 * Same rules as backend getAvailableStock():
 *   number => tracked stock (currentStock)
 *   null   => no limit (stock not managed, or backorder allowed)
 * initialStock is only the opening stock — never use it here.
 */
const getAvailableStock = (product: Product): number | null => {
  const inv = product?.inventory;
  if (!inv) return null;

  if (inv.stockStatus === "out_of_stock") return 0;
  if (inv.stockStatus === "backorder") return null;
  if (!inv.manageStock) return null;

  const n = Number(inv.currentStock);
  return Number.isFinite(n) ? Math.max(0, n) : null;
};

const isProductAvailable = (product: Product): boolean => {
  if (typeof product?.isAvailable === "boolean") return product.isAvailable;
  const stock = getAvailableStock(product);
  return stock === null || stock > 0;
};

// Same as backend getMaxQuantityPerCustomer(): null = no limit.
const getMaxPerCustomer = (product: Product): number | null => {
  const limit = Number(product?.inventory?.maxQuantityPerCustomer ?? 0);
  return limit > 0 ? limit : null;
};

// Highest quantity the stepper may reach (stock + per-customer limit).
// null = no limit.
const getMaxQty = (product: Product): number | null => {
  const stock = getAvailableStock(product);
  const perCustomer = getMaxPerCustomer(product);
  if (stock === null) return perCustomer;
  if (perCustomer === null) return stock;
  return Math.min(stock, perCustomer);
};

const nameOf = (ref?: NamedRef): string | undefined =>
  typeof ref === "string" ? ref : ref?.name;

const getBrandName = (product: Product): string =>
  nameOf(product?.brands?.[0]) || nameOf(product?.brand) || "Marketplace";

const getCategoryName = (product: Product): string =>
  nameOf(product?.categories?.[0]) || nameOf(product?.category) || "General";

const getProductTitle = (product: Product): string =>
  product?.productName || product?.name || product?.title || "Product";

const getMessage = (error: unknown, fallback: string): string => {
  if (typeof error === "string") return error;
  const message = (error as { message?: string })?.message;
  return message || fallback;
};

// Cart item se PRODUCT id nikalo. Backend item = { id: cartItemId, productId, product }.
// NOTE: item.id cartItem ki id hai, product ki nahi — isliye fallback me use nahi karte.
const cartItemProductId = (item: any): string => {
  if (item?.productId != null) return String(item.productId);
  const p = item?.product;
  if (p && typeof p === "object") return String(p.id ?? p._id ?? "");
  if (p != null) return String(p);
  return "";
};

const showSuccess = (text: string) => Toast.show({ type: "success", text1: text });
const showError = (text: string) => Toast.show({ type: "error", text1: text });
const showNotice = (text: string) => Toast.show({ type: "info", text1: text });

// ============================================================
// SCREEN
// ============================================================

export default function WishlistScreen() {
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  const isAuthenticated = useSelector((state: any) => Boolean(state.auth?.isAuthenticated));
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  // Grid card ki exact width (3 column, barabar)
  const cardWidth = Math.floor(
    Math.max(
      0,
      (width - GRID_HORIZONTAL_PADDING * 2 - GRID_GAP * (NUM_COLUMNS - 1)) / NUM_COLUMNS,
    ),
  );

  const wishlist = useSelector(
    (state: RootState) => (state as { wishlist?: WishlistState }).wishlist,
  );

  const items = (wishlist?.items ?? []) as unknown as Product[];
  const loading = wishlist?.loading ?? false;
  const error = wishlist?.error ?? "";

  /* ---------- cart ---------- */
  // Backend getCart/addToCart etc. return cart.items = ACTIVE items only
  // (saved-for-later alag `savedItems` me aate hain).
  const cartItems =
    useSelector(
      (state: any) =>
        state.cart?.cart?.items || state.cart?.cartItems || state.cart?.items,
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
        (map.get(id) || 0) + Number(item?.quantity ?? item?.qty ?? item?.count ?? 1),
      );
    });
    return map;
  }, [cartItems]);

  // FlatList ko tab refresh karna hai jab kisi product ki quantity badle
  // (sirf map.size dekhne se quantity change miss ho jata tha).
  const cartSignature = useMemo(
    () => [...cartQtyMap.entries()].map(([id, q]) => `${id}:${q}`).join(","),
    [cartQtyMap],
  );

  const [cartBusyId, setCartBusyId] = useState<string | null>(null);
  const [bulkProcessing, setBulkProcessing] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortBy, setSortBy] = useState<SortValue>("newest");
  const [availabilityFilter, setAvailabilityFilter] =
    useState<AvailabilityValue>("all");
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [showClearModal, setShowClearModal] = useState(false);

  // Signed-out users must authenticate before opening wishlist data.
  useEffect(() => {
    if (!isAuthenticated || (error && !items.length)) {
      router.replace("/auth/otp" as Href);
    }
  }, [isAuthenticated, error, items.length, router]);

  // Wishlist and cart load only after authentication is available.
  useEffect(() => {
    if (!isAuthenticated) return;
    dispatch(fetchWishlist());
    dispatch(fetchCart() as any);
  }, [dispatch, isAuthenticated]);

  const onRefresh = useCallback(async () => {
    if (!isAuthenticated) return;
    setRefreshing(true);
    try {
      await Promise.all([
        dispatch(fetchWishlist()),
        dispatch(fetchCart() as any),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [dispatch, isAuthenticated]);

  const brands = useMemo(
    () =>
      [...new Set(items.map(getBrandName).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [items],
  );

  const categories = useMemo(
    () =>
      [...new Set(items.map(getCategoryName).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [items],
  );

  const filteredItems = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return [...items]
      .filter((product) => {
        const name = getProductTitle(product).toLowerCase();
        const brand = getBrandName(product);
        const category = getCategoryName(product);
        const available = isProductAvailable(product);

        return (
          (!query ||
            name.includes(query) ||
            brand.toLowerCase().includes(query) ||
            category.toLowerCase().includes(query)) &&
          (availabilityFilter === "all" ||
            (availabilityFilter === "in-stock" && available) ||
            (availabilityFilter === "out-of-stock" && !available)) &&
          (selectedBrand === "all" || brand === selectedBrand) &&
          (selectedCategory === "all" || category === selectedCategory)
        );
      })
      .sort((first, second) => {
        const a = getProductPrice(first);
        const b = getProductPrice(second);

        if (sortBy === "price-low") return a.finalPrice - b.finalPrice;
        if (sortBy === "price-high") return b.finalPrice - a.finalPrice;
        if (sortBy === "discount") return b.discount - a.discount;
        if (sortBy === "name") {
          return getProductTitle(first).localeCompare(getProductTitle(second));
        }

        return (
          new Date(second?.wishlistAddedAt || second?.createdAt || 0).getTime() -
          new Date(first?.wishlistAddedAt || first?.createdAt || 0).getTime()
        );
      });
  }, [items, searchTerm, sortBy, availabilityFilter, selectedBrand, selectedCategory]);

  const activeFilterCount =
    (availabilityFilter !== "all" ? 1 : 0) +
    (selectedBrand !== "all" ? 1 : 0) +
    (selectedCategory !== "all" ? 1 : 0) +
    (sortBy !== "newest" ? 1 : 0);

  // ---------------- handlers ----------------

  // ADD: cart me 1 quantity add (wishlist me product rehta hai)
  const handleAddToCart = async (
    product: Product,
    animationOrigin?: {
      x: number;
      y: number;
      width: number;
      height: number;
      imageUrl?: string;
      productName?: string;
    },
  ) => {
    if (product?.id === undefined || bulkProcessing || cartBusyId) return;

    if (!isProductAvailable(product)) {
      showError("This product is currently out of stock");
      return;
    }

    const id = String(product.id);
    try {
      setCartBusyId(id);
      const res: any = await dispatch(
        addToCart({ productId: product.id, quantity: 1, animationOrigin } as any),
      ).unwrap();
      // Backend limit/stock cap hone par `notice` bhejta hai
      if (res?.notice) showNotice(res.notice);
    } catch (err) {
      showError(getMessage(err, "Couldn't add to cart. Try again."));
    } finally {
      setCartBusyId((cur) => (cur === id ? null : cur));
    }
  };

  // Stepper: quantity 0 hote hi product cart se remove
  const handleQty = async (product: Product, quantity: number) => {
    if (product?.id === undefined || quantity < 0 || cartBusyId) return;

    // Limit se upar jaane ki koshish — request bhejne se pehle hi rok do
    const maxQty = getMaxQty(product);
    if (maxQty !== null && quantity > maxQty) {
      showNotice(
        maxQty === getMaxPerCustomer(product)
          ? `This item has a limit of ${maxQty} per customer.`
          : `Only ${maxQty} left in stock.`,
      );
      return;
    }

    const id = String(product.id);
    try {
      setCartBusyId(id);
      if (quantity === 0) {
        await dispatch(removeCartItem(product.id as any)).unwrap();
      } else {
        const res: any = await dispatch(
          updateCartItem({ productId: product.id, quantity } as any),
        ).unwrap();
        if (res?.notice) showNotice(res.notice);
      }
    } catch (err) {
      showError(getMessage(err, "Couldn't update cart. Try again."));
    } finally {
      setCartBusyId((cur) => (cur === id ? null : cur));
    }
  };

  const handleClearWishlist = async () => {
    if (bulkProcessing) return;

    try {
      setBulkProcessing(true);

      for (const product of items) {
        await dispatch(removeFromWishlist(product.id)).unwrap();
      }

      setShowClearModal(false);
      showSuccess("Wishlist cleared");
    } catch (err) {
      showError(getMessage(err, "Some products could not be removed"));
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleShareWishlist = async () => {
    try {
      const lines = items.map(
        (product) =>
          `• ${getProductTitle(product)} — ₹${formatPrice(
            getProductPrice(product).finalPrice,
          )}`,
      );

      await Share.share({
        title: "My Wishlist",
        message: `Take a look at my saved products:\n\n${lines.join("\n")}`,
      });
    } catch {
      // User dismissed the share sheet.
    }
  };

  const resetFilters = () => {
    setSearchTerm("");
    setAvailabilityFilter("all");
    setSelectedBrand("all");
    setSelectedCategory("all");
    setSortBy("newest");
  };

  const goShopping = () => router.push(ROUTES.products as Href);

  // ---------------- states ----------------

  if (loading && !items.length) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.green} />
          <Text style={[styles.mutedText, { marginTop: 12 }]}>Loading your wishlist…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!isAuthenticated || (error && !items.length)) return null;

  // ---------------- header ----------------

  const header = (
    <View>
      {/* App bar — white, minimal (Blinkit / Flipkart style) */}
      <View style={styles.appBar}>
        <View style={styles.topBar}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={22} color={COLORS.ink} />
          </Pressable>

          <View style={styles.topTitleWrap}>
            <Text style={styles.title} numberOfLines={1}>
              My Wishlist
            </Text>
            {!!items.length && (
              <Text style={styles.headerCount} numberOfLines={1}>
                {filteredItems.length !== items.length
                  ? `${filteredItems.length} of ${items.length} items`
                  : `${items.length} ${items.length === 1 ? "item" : "items"}`}
              </Text>
            )}
          </View>

          {!!items.length && (
            <Pressable
              onPress={() => setSearchOpen((open) => !open)}
              hitSlop={6}
              style={({ pressed }) => [
                styles.iconButton,
                (pressed || searchOpen) && styles.iconButtonPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Search wishlist"
            >
              <Ionicons
                name={searchOpen ? "close" : "search"}
                size={21}
                color={COLORS.ink}
              />
            </Pressable>
          )}

          {!!items.length && (
            <Pressable
              onPress={handleShareWishlist}
              hitSlop={6}
              style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}
              accessibilityRole="button"
              accessibilityLabel="Share wishlist"
            >
              <Ionicons name="share-social-outline" size={20} color={COLORS.ink} />
            </Pressable>
          )}
        </View>

        {searchOpen && (
          <View style={styles.searchWrap}>
            <Ionicons name="search" size={17} color={COLORS.muted} />
            <TextInput
              value={searchTerm}
              onChangeText={setSearchTerm}
              placeholder="Search in wishlist"
              placeholderTextColor={COLORS.muted}
              selectionColor={COLORS.green}
              returnKeyType="search"
              autoCorrect={false}
              autoFocus
              style={styles.searchField}
              accessibilityLabel="Search wishlist"
            />
            {!!searchTerm && (
              <Pressable onPress={() => setSearchTerm("")} hitSlop={8}>
                <Ionicons name="close-circle" size={17} color={COLORS.muted} />
              </Pressable>
            )}
          </View>
        )}
      </View>

      {/* Toolbar: Filters + Clear all */}
      {!!items.length && (
        <View style={styles.toolbar}>
          <Pressable
            onPress={() => setFiltersOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Open filters"
            style={[
              styles.toolbarButton,
              activeFilterCount > 0 && styles.toolbarButtonActive,
            ]}
          >
            <Ionicons
              name="options-outline"
              size={15}
              color={activeFilterCount > 0 ? COLORS.greenDark : COLORS.body}
            />
            <Text
              style={[
                styles.toolbarText,
                activeFilterCount > 0 && { color: COLORS.greenDark },
              ]}
            >
              Filters
            </Text>
            {activeFilterCount > 0 && (
              <View style={styles.filterCount}>
                <Text style={styles.filterCountText}>{activeFilterCount}</Text>
              </View>
            )}
          </Pressable>

          <Pressable
            onPress={() => setShowClearModal(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear wishlist"
          >
            <Text style={styles.clearText}>Clear all</Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <FlatList
        key={`wish-grid-${NUM_COLUMNS}`}
        data={filteredItems}
        keyExtractor={(item) => String(item.id)}
        numColumns={NUM_COLUMNS}
        columnWrapperStyle={styles.gridRow}
        ListHeaderComponent={header}
        extraData={`${cartBusyId}|${cartSignature}|${bulkProcessing}`}
        ListEmptyComponent={
          items.length ? (
            <View style={styles.noMatch}>
              <View style={[styles.stateIcon, { backgroundColor: COLORS.greenSoft }]}>
                <Ionicons name="search-outline" size={28} color={COLORS.green} />
              </View>
              <Text style={styles.stateTitle}>No matching products</Text>
              <Text style={[styles.mutedText, { textAlign: "center", marginTop: 6 }]}>
                Try changing or clearing your filters.
              </Text>
              <OutlineButton
                label="Reset filters"
                onPress={resetFilters}
                style={{ marginTop: 16, paddingHorizontal: 24 }}
              />
            </View>
          ) : (
            <EmptyWishlist onShop={goShopping} />
          )
        }
        renderItem={({ item }) => (
          <WishlistCard
            product={item}
            cardWidth={cardWidth}
            cartQty={cartQtyMap.get(String(item.id)) || 0}
            cartBusy={cartBusyId === String(item.id)}
            disabled={bulkProcessing}
            onPress={() =>
              router.push({
                pathname: ROUTES.productDetail,
                params: { id: String(item.id) },
              } as Href)
            }
            onAdd={(origin) => handleAddToCart(item, origin)}
            onQty={(qty) => handleQty(item, qty)}
          />
        )}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.listContent,
          // neeche floating "View cart" bar ke liye jagah
          { paddingBottom: Math.max(insets.bottom, 16) + 96 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.green}
            colors={[COLORS.green]}
            progressViewOffset={Platform.OS === "android" ? 12 : 0}
          />
        }
      />

      <FilterDrawer
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        activeCount={activeFilterCount}
        resultCount={filteredItems.length}
        sortBy={sortBy}
        setSortBy={setSortBy}
        availability={availabilityFilter}
        setAvailability={setAvailabilityFilter}
        brands={brands}
        selectedBrand={selectedBrand}
        setSelectedBrand={setSelectedBrand}
        categories={categories}
        selectedCategory={selectedCategory}
        setSelectedCategory={setSelectedCategory}
        onReset={resetFilters}
      />

      <ConfirmModal
        visible={showClearModal}
        loading={bulkProcessing}
        onCancel={() => setShowClearModal(false)}
        onConfirm={handleClearWishlist}
      />

      {/* Wishlist tabs ke bahar hai, isliye bar yahin lagana padta hai.
          Screen par fixed rehta hai (FlatList ke bahar), scroll nahi hota. */}
      <FloatingCartBar />
    </SafeAreaView>
  );
}

// ============================================================
// FILTER DRAWER (left side)
// ============================================================

interface FilterDrawerProps {
  visible: boolean;
  onClose: () => void;
  activeCount: number;
  resultCount: number;
  sortBy: SortValue;
  setSortBy: (value: SortValue) => void;
  availability: AvailabilityValue;
  setAvailability: (value: AvailabilityValue) => void;
  brands: string[];
  selectedBrand: string;
  setSelectedBrand: (value: string) => void;
  categories: string[];
  selectedCategory: string;
  setSelectedCategory: (value: string) => void;
  onReset: () => void;
}

const FilterDrawer = ({
  visible,
  onClose,
  activeCount,
  resultCount,
  sortBy,
  setSortBy,
  availability,
  setAvailability,
  brands,
  selectedBrand,
  setSelectedBrand,
  categories,
  selectedCategory,
  setSelectedCategory,
  onReset,
}: FilterDrawerProps) => {
  const [open, setOpen] = useState({
    sort: true,
    availability: true,
    brand: true,
    category: true,
  });

  const toggle = (key: keyof typeof open) =>
    setOpen((prev) => ({ ...prev, [key]: !prev[key] }));

  const sortLabel = SORT_OPTIONS.find((o) => o.value === sortBy)?.label;
  const availabilityLabel = AVAILABILITY_OPTIONS.find(
    (o) => o.value === availability,
  )?.label;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.modalRoot}>
        <SafeAreaView edges={["top", "bottom"]} style={styles.drawer}>
          {/* Header */}
          <View style={styles.drawerHeader}>
            <View style={styles.drawerHeaderLeft}>
              <View style={styles.drawerIconWrap}>
                <Ionicons name="options-outline" size={20} color={COLORS.green} />
              </View>
              <View>
                <Text style={styles.drawerTitle}>Filters</Text>
                <Text style={styles.drawerSub}>
                  {activeCount > 0 ? `${activeCount} applied` : "Refine your wishlist"}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close filters"
              style={styles.drawerClose}
            >
              <Ionicons name="close" size={20} color={COLORS.body} />
            </Pressable>
          </View>

          {/* Body */}
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 16 }}
          >
            <DrawerSection
              title="Sort by"
              value={sortBy !== "newest" ? sortLabel : undefined}
              open={open.sort}
              onToggle={() => toggle("sort")}
            >
              {SORT_OPTIONS.map((option) => (
                <OptionRow
                  key={option.value}
                  label={option.label}
                  selected={sortBy === option.value}
                  onPress={() => setSortBy(option.value)}
                />
              ))}
            </DrawerSection>

            <DrawerSection
              title="Availability"
              value={availability !== "all" ? availabilityLabel : undefined}
              open={open.availability}
              onToggle={() => toggle("availability")}
            >
              {AVAILABILITY_OPTIONS.map((option) => (
                <OptionRow
                  key={option.value}
                  label={option.label}
                  selected={availability === option.value}
                  onPress={() => setAvailability(option.value)}
                />
              ))}
            </DrawerSection>

            {brands.length > 1 && (
              <DrawerSection
                title="Brand"
                value={selectedBrand !== "all" ? selectedBrand : undefined}
                open={open.brand}
                onToggle={() => toggle("brand")}
              >
                <ChipWrap
                  options={[
                    { value: "all", label: "All brands" },
                    ...brands.map((b) => ({ value: b, label: b })),
                  ]}
                  value={selectedBrand}
                  onChange={setSelectedBrand}
                />
              </DrawerSection>
            )}

            {categories.length > 1 && (
              <DrawerSection
                title="Category"
                value={selectedCategory !== "all" ? selectedCategory : undefined}
                open={open.category}
                onToggle={() => toggle("category")}
              >
                <ChipWrap
                  options={[
                    { value: "all", label: "All categories" },
                    ...categories.map((c) => ({ value: c, label: c })),
                  ]}
                  value={selectedCategory}
                  onChange={setSelectedCategory}
                />
              </DrawerSection>
            )}
          </ScrollView>

          {/* Footer */}
          <View style={styles.drawerFooter}>
            <Pressable onPress={onReset} style={styles.drawerReset}>
              <Text style={styles.drawerResetText}>Reset all</Text>
            </Pressable>
            <Pressable onPress={onClose} style={styles.drawerApply}>
              <Text style={styles.drawerApplyText}>
                Show {resultCount} {resultCount === 1 ? "item" : "items"}
              </Text>
            </Pressable>
          </View>
        </SafeAreaView>

        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityLabel="Close filters"
        />
      </View>
    </Modal>
  );
};

const DrawerSection = ({
  title,
  value,
  open,
  onToggle,
  children,
}: {
  title: string;
  value?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) => (
  <View style={styles.section}>
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      style={styles.sectionHead}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {!!value && (
          <Text style={styles.sectionValue} numberOfLines={1}>
            {value}
          </Text>
        )}
      </View>
      <View style={[styles.sectionChevron, open && styles.sectionChevronOpen]}>
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={16}
          color={COLORS.greenDark}
        />
      </View>
    </Pressable>
    {open && <View style={styles.sectionBody}>{children}</View>}
  </View>
);

const OptionRow = ({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="radio"
    accessibilityState={{ selected }}
    style={[styles.optionRow, selected && styles.optionRowOn]}
  >
    <View style={[styles.radio, selected && styles.radioOn]}>
      {selected && <View style={styles.radioDot} />}
    </View>
    <Text style={[styles.optionText, selected && styles.optionTextOn]}>{label}</Text>
  </Pressable>
);

interface ChipOption {
  value: string;
  label: string;
}

const ChipWrap = ({
  options,
  value,
  onChange,
}: {
  options: ChipOption[];
  value: string;
  onChange: (value: string) => void;
}) => (
  <View style={styles.chipWrap}>
    {options.map((option) => {
      const active = option.value === value;

      return (
        <Pressable
          key={option.value}
          onPress={() => onChange(option.value)}
          accessibilityRole="radio"
          accessibilityState={{ selected: active }}
          style={[styles.chip, active && styles.chipActive]}
        >
          {active && <Ionicons name="checkmark" size={14} color={COLORS.greenDark} />}
          <Text style={[styles.chipText, active && styles.chipTextActive]}>
            {option.label}
          </Text>
        </Pressable>
      );
    })}
  </View>
);

// ============================================================
// WISHLIST CARD (Blinkit style — product listing / cart ke jaisa)
// ============================================================

type AnimationOrigin = {
  x: number;
  y: number;
  width: number;
  height: number;
  imageUrl?: string;
  productName?: string;
};

interface WishlistCardProps {
  product: Product;
  cardWidth: number;
  cartQty: number;
  cartBusy: boolean;
  disabled: boolean;
  onPress: () => void;
  onAdd: (origin?: AnimationOrigin) => void;
  onQty: (quantity: number) => void;
}

// ADD dabane ke baad ye stepper dikhta hai: ( −  1  + )
function CardStepper({
  quantity,
  busy,
  plusDisabled,
  onMinus,
  onPlus,
}: {
  quantity: number;
  busy: boolean;
  plusDisabled?: boolean;
  onMinus: () => void;
  onPlus: () => void;
}) {
  return (
    <View style={styles.rcStepper}>
      <Pressable
        onPress={onMinus}
        disabled={busy}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Decrease quantity"
        style={styles.rcStepBtn}
      >
        <MaterialIcons name="remove" size={15} color="#fff" />
      </Pressable>

      <View style={styles.rcStepValue}>
        {busy ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Text style={styles.rcStepValueText}>{quantity}</Text>
        )}
      </View>

      <Pressable
        onPress={onPlus}
        disabled={busy || plusDisabled}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!(busy || plusDisabled) }}
        accessibilityLabel="Increase quantity"
        style={[styles.rcStepBtn, plusDisabled && styles.rcStepBtnDisabled]}
      >
        <MaterialIcons name="add" size={15} color="#fff" />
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
          style={{ fontSize: 11, lineHeight: 13, color: i <= rounded ? BK.star : BK.starEmpty }}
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

const WishlistCard = ({
  product,
  cardWidth,
  cartQty,
  cartBusy,
  disabled,
  onPress,
  onAdd,
  onQty,
}: WishlistCardProps) => {
  const [imageFailed, setImageFailed] = useState(false);
  const imageRef = React.useRef<View>(null);

  const { regularPrice, finalPrice } = getProductPrice(product);
  const available = isProductAvailable(product);
  const stock = getAvailableStock(product);
  const stockLeft =
    available && stock !== null && stock > 0 && stock <= LOW_STOCK_SHOW_AT ? stock : null;
  const maxQty = getMaxQty(product);
  const plusDisabled = maxQty !== null && cartQty >= maxQty;
  const rating = Number(product?.ratings || 0);
  const reviewCount = Number(product?.numOfReviews || 0);
  const title = getProductTitle(product);
  const uri = getProductImage(product);
  const showImage = !!uri && !imageFailed;
  const hasDiscount = regularPrice > finalPrice;

  const inCart = cartQty > 0;
  const addDisabled = !available || cartBusy || disabled;

  useEffect(() => {
    setImageFailed(false);
  }, [uri]);

  const handleAddPress = () => {
    if (addDisabled) return;
    imageRef.current?.measureInWindow((x, y, w, h) => {
      onAdd({
        x,
        y,
        width: w,
        height: h,
        imageUrl: uri || undefined,
        productName: title,
      });
    });
  };

  return (
    <View style={[styles.rcCard, { width: cardWidth }]}>
      {/* IMAGE BOX + UNIT STRIP + ADD/STEPPER (overlap) */}
      <View style={styles.rcBoxOuter}>
        <View style={styles.rcBox}>
          <View ref={imageRef} collapsable={false} style={styles.rcImageWrap}>
            <Pressable onPress={onPress} style={StyleSheet.absoluteFill}>
              {showImage ? (
                <Image
                  source={{ uri: uri as string }}
                  accessibilityLabel={title}
                  onError={() => setImageFailed(true)}
                  resizeMode="contain"
                  style={styles.rcImage}
                />
              ) : (
                <View style={[styles.rcImage, styles.rcImageFallback]}>
                  <Text style={styles.rcImageFallbackText}>
                    {title.trim().charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
            </Pressable>

            {!available && (
              <View pointerEvents="none" style={styles.rcSoldOut}>
                <Text style={styles.rcSoldOutText}>Sold out</Text>
              </View>
            )}
          </View>

          {/* "1 unit" / "0.5 kg" strip */}
          <View style={[styles.rcUnitStrip, inCart && { paddingRight: 62 }]}>
            <ProductQuantityBadge
              product={product as any}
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

        {inCart ? (
          <View style={styles.rcStepperWrap}>
            <CardStepper
              quantity={cartQty}
              busy={cartBusy || disabled}
              plusDisabled={plusDisabled}
              onMinus={() => onQty(cartQty - 1)}
              onPlus={() => onQty(cartQty + 1)}
            />
          </View>
        ) : (
          <Pressable
            disabled={addDisabled}
            onPress={handleAddPress}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityState={{ disabled: addDisabled, busy: cartBusy }}
            accessibilityLabel={!available ? "Out of stock" : `Add ${title} to cart`}
            style={({ pressed }) => [
              styles.rcAdd,
              !available && styles.rcAddDisabled,
              pressed && !addDisabled && styles.rcAddPressed,
            ]}
          >
            {cartBusy ? (
              <ActivityIndicator size="small" color={BK.green} />
            ) : (
              <Text style={[styles.rcAddText, !available && { color: "#9ca3af" }]}>
                {!available ? "SOLD OUT" : "ADD"}
              </Text>
            )}
          </Pressable>
        )}
      </View>

      {/* TEXT CONTENT */}
      <Pressable onPress={onPress} style={styles.rcBody}>
        <View style={styles.rcPriceRow}>
          <Text style={styles.rcPrice} numberOfLines={1}>
            ₹{formatPrice(finalPrice)}
          </Text>
          {hasDiscount && <Text style={styles.rcMrp}>₹{formatPrice(regularPrice)}</Text>}
        </View>

        {hasDiscount && (
          <View style={styles.rcOffWrap}>
            <Text style={styles.rcOffText}>₹{formatPrice(regularPrice - finalPrice)} OFF</Text>
          </View>
        )}

        <Text style={styles.rcName} numberOfLines={2}>
          {title}
        </Text>

        {rating > 0 && reviewCount > 0 && (
          <View style={styles.rcRatingRow}>
            <CardStars value={rating} />
            <Text style={styles.rcReviews}>{reviewCount.toLocaleString("en-IN")}</Text>
          </View>
        )}

        {stockLeft !== null && <StockLeft count={stockLeft} />}
      </Pressable>
    </View>
  );
};

// ============================================================
// SMALL COMPONENTS
// ============================================================

interface ButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  style?: object;
}

const PrimaryButton = ({ label, onPress, disabled, icon, style }: ButtonProps) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    style={({ pressed }) => [
      styles.btn,
      {
        backgroundColor: pressed ? COLORS.navyPressed : COLORS.navy,
        borderColor: COLORS.navy,
      },
      disabled && styles.btnDisabled,
      style,
    ]}
  >
    {!!icon && <Ionicons name={icon} size={15} color={COLORS.green} />}
    <Text style={[styles.btnText, { color: "#fff" }]} numberOfLines={1}>
      {label}
    </Text>
  </Pressable>
);

const OutlineButton = ({ label, onPress, disabled, icon, style }: ButtonProps) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    style={({ pressed }) => [
      styles.btn,
      {
        backgroundColor: pressed ? COLORS.greenSoft : "#fff",
        borderColor: COLORS.greenLine,
      },
      disabled && styles.btnDisabled,
      style,
    ]}
  >
    {!!icon && <Ionicons name={icon} size={15} color={COLORS.greenDark} />}
    <Text style={[styles.btnText, { color: COLORS.greenDark }]} numberOfLines={1}>
      {label}
    </Text>
  </Pressable>
);

const EmptyWishlist = ({ onShop }: { onShop: () => void }) => (
  <View style={styles.emptyState}>
    <View style={[styles.emptyStateIcon, { backgroundColor: COLORS.greenSoft }]}>
      <Ionicons name="heart-outline" size={32} color={COLORS.greenDark} />
    </View>
    <Text style={styles.emptyStateTitle}>Your wishlist is empty</Text>
    <Text style={styles.emptyStateText}>
      Save the products you love and they’ll be ready whenever you are.
    </Text>
    <PrimaryButton
      label="Explore products"
      icon="compass-outline"
      onPress={onShop}
      style={styles.emptyStateButton}
    />
  </View>
);

const ConfirmModal = ({
  visible,
  loading,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  loading: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
    <Pressable style={styles.modalBackdrop} onPress={onCancel}>
      <Pressable style={styles.modalCard} onPress={() => {}}>
        <View style={[styles.stateIcon, { backgroundColor: COLORS.redSoft }]}>
          <Ionicons name="trash-outline" size={26} color={COLORS.red} />
        </View>
        <Text style={[styles.stateTitle, { marginTop: 14 }]}>Clear your wishlist?</Text>
        <Text style={[styles.mutedText, { textAlign: "center", marginTop: 8 }]}>
          Every saved product will be removed. This action cannot be undone.
        </Text>

        <View style={styles.modalButtons}>
          <OutlineButton
            label="Cancel"
            onPress={onCancel}
            disabled={loading}
            style={{ flex: 1, paddingVertical: 13 }}
          />

          <Pressable
            onPress={onConfirm}
            disabled={loading}
            style={[
              styles.btn,
              {
                flex: 1,
                paddingVertical: 13,
                backgroundColor: COLORS.red,
                borderColor: COLORS.red,
              },
              loading && styles.btnDisabled,
            ]}
          >
            <Text style={[styles.btnText, { color: "#fff" }]}>
              {loading ? "Clearing…" : "Clear all"}
            </Text>
          </Pressable>
        </View>
      </Pressable>
    </Pressable>
  </Modal>
);

// ============================================================
// STYLES
// ============================================================

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },

  /* app bar */
  appBar: {
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  topBar: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  iconButtonPressed: { backgroundColor: "#f2efe7" },
  topTitleWrap: { flex: 1, minWidth: 0, paddingHorizontal: 4 },
  title: { fontSize: 18, fontWeight: "800", color: COLORS.ink, letterSpacing: -0.2 },
  headerCount: { marginTop: 1, fontSize: 12, fontWeight: "500", color: COLORS.muted },

  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 42,
    marginHorizontal: 12,
    marginBottom: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "#f4f2ec",
  },
  searchField: {
    flex: 1,
    height: "100%",
    paddingVertical: 0,
    fontSize: 14,
    color: COLORS.ink,
  },

  /* toolbar */
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 14,
  },
  toolbarButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#fff",
  },
  toolbarButtonActive: { borderColor: COLORS.greenLine, backgroundColor: COLORS.greenSoft },
  toolbarText: { fontSize: 13, fontWeight: "700", color: COLORS.body },
  filterCount: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.navy,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  filterCountText: { fontSize: 10, fontWeight: "800", color: "#fff" },
  clearText: { fontSize: 13, fontWeight: "600", color: COLORS.muted },

  /* filter drawer */
  modalRoot: { flex: 1, flexDirection: "row" },
  drawer: {
    width: "90%",
    maxWidth: 380,
    backgroundColor: "#fff",
    borderTopRightRadius: 24,
    borderBottomRightRadius: 24,
    overflow: "hidden",
  },
  backdrop: { flex: 1, backgroundColor: "rgba(11,27,51,0.5)" },
  drawerHeader: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: COLORS.greenSoft,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.greenLine,
  },
  drawerHeaderLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  drawerIconWrap: {
    height: 40,
    width: 40,
    borderRadius: 13,
    backgroundColor: COLORS.navy,
    alignItems: "center",
    justifyContent: "center",
  },
  drawerTitle: { fontSize: 18, fontWeight: "800", color: COLORS.ink },
  drawerSub: { marginTop: 1, fontSize: 12, color: COLORS.muted },
  drawerClose: {
    height: 36,
    width: 36,
    borderRadius: 18,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },

  section: { borderBottomWidth: 1, borderBottomColor: COLORS.line },
  sectionHead: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  sectionTitle: { fontSize: 15, fontWeight: "800", color: COLORS.ink },
  sectionValue: { marginTop: 2, fontSize: 12, fontWeight: "600", color: COLORS.greenDark },
  sectionChevron: {
    height: 28,
    width: 28,
    borderRadius: 14,
    backgroundColor: COLORS.greenSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionChevronOpen: { backgroundColor: COLORS.greenChip },
  sectionBody: { paddingHorizontal: 12, paddingBottom: 14 },

  optionRow: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  optionRowOn: { backgroundColor: COLORS.greenSoft },
  radio: {
    height: 20,
    width: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "#d3cec0",
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { borderColor: COLORS.navy, backgroundColor: COLORS.navy },
  radioDot: { height: 8, width: 8, borderRadius: 4, backgroundColor: "#fff" },
  optionText: { flex: 1, fontSize: 14, fontWeight: "500", color: COLORS.body },
  optionTextOn: { fontWeight: "800", color: COLORS.greenDark },

  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 4 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#fff",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  chipActive: { borderColor: COLORS.green, backgroundColor: COLORS.greenSoft },
  chipText: { fontSize: 13, fontWeight: "600", color: COLORS.muted },
  chipTextActive: { fontWeight: "800", color: COLORS.greenDark },

  drawerFooter: {
    flexDirection: "row",
    gap: 12,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: "#fff",
  },
  drawerReset: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  drawerResetText: { fontSize: 14, fontWeight: "700", color: COLORS.body },
  drawerApply: {
    flex: 1.4,
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.navy,
    alignItems: "center",
    justifyContent: "center",
  },
  drawerApplyText: { fontSize: 14, fontWeight: "800", color: "#fff" },

  /* list (3-column grid) */
  listContent: { flexGrow: 1, gap: GRID_ROW_GAP },
  gridRow: {
    gap: GRID_GAP,
    paddingHorizontal: GRID_HORIZONTAL_PADDING,
    justifyContent: "flex-start",
  },
  mutedText: { fontSize: 14, color: COLORS.muted, lineHeight: 20 },

  /* ---------- Product card (Blinkit style) ---------- */
  rcCard: { backgroundColor: "transparent" },
  // wrapper: overflow visible taaki ADD/stepper rounded box ke bahar latak sake
  rcBoxOuter: { position: "relative" },
  rcBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BK.boxBorder,
    backgroundColor: BK.boxBg,
    overflow: "hidden",
  },
  rcImageWrap: { aspectRatio: 1, width: "100%", padding: 6, backgroundColor: BK.boxBg },
  rcImage: { width: "100%", height: "100%", backgroundColor: BK.boxBg },
  rcImageFallback: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.greenSoft,
    borderRadius: 8,
  },
  rcImageFallbackText: { fontSize: 28, fontWeight: "800", color: COLORS.greenDark },
  rcSoldOut: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  rcSoldOutText: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(11,27,51,0.9)",
    fontSize: 9,
    fontWeight: "700",
    color: "#fff",
    overflow: "hidden",
  },
  rcUnitStrip: {
    height: 30,
    justifyContent: "center",
    paddingLeft: 6,
    paddingRight: 46, // ADD button ke liye jagah
    backgroundColor: BK.stripBg,
    borderTopWidth: 1,
    borderTopColor: BK.boxBorder,
  },
  rcAdd: {
    position: "absolute",
    right: -3,
    bottom: -9,
    minWidth: 44,
    height: 28,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    borderWidth: 1.4,
    borderColor: BK.green,
    backgroundColor: BK.greenBg,
  },
  rcAddText: { fontSize: 12, fontWeight: "800", color: BK.greenText, letterSpacing: 0.3 },
  rcAddPressed: { backgroundColor: BK.greenPressed },
  rcAddDisabled: { borderColor: COLORS.border, backgroundColor: "#f4f2ec" },

  // stepper ( − 1 + )
  rcStepperWrap: { position: "absolute", right: -3, bottom: -9 },
  rcStepper: {
    height: 28,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 9,
    borderWidth: 1.4,
    borderColor: BK.green,
    backgroundColor: BK.green,
    overflow: "hidden",
  },
  rcStepBtn: { width: 20, height: "100%", alignItems: "center", justifyContent: "center" },
  rcStepBtnDisabled: { opacity: 0.4 },
  rcStepValue: { minWidth: 18, alignItems: "center", justifyContent: "center" },
  rcStepValueText: { fontSize: 12, fontWeight: "800", color: "#fff" },

  rcBody: { paddingHorizontal: 1, paddingTop: 16 },
  rcPriceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 5 },
  rcPrice: { fontSize: 14, fontWeight: "800", color: COLORS.ink, letterSpacing: -0.2 },
  rcMrp: { fontSize: 11, fontWeight: "500", color: "#6b7280", textDecorationLine: "line-through" },
  rcOffWrap: {
    alignSelf: "flex-start",
    marginTop: 3,
    borderBottomWidth: 1,
    borderBottomColor: BK.offText,
    borderStyle: "dashed",
  },
  rcOffText: { fontSize: 10.5, fontWeight: "700", color: BK.offText },
  rcName: {
    marginTop: 4,
    minHeight: 32,
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 16,
    color: COLORS.ink,
  },
  rcRatingRow: { marginTop: 6, flexDirection: "row", alignItems: "center", gap: 4 },
  rcReviews: { fontSize: 10.5, fontWeight: "500", color: "#6b7280" },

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

  /* buttons */
  btn: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  btnText: { fontSize: 13, fontWeight: "700" },
  btnDisabled: { opacity: 0.45 },

  /* empty wishlist state: inline on the page, without a card container */
  emptyState: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingTop: 42,
    paddingBottom: 28,
  },
  emptyStateIcon: {
    width: 78,
    height: 78,
    borderRadius: 39,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.greenLine,
  },
  emptyStateTitle: {
    marginTop: 18,
    fontSize: 20,
    fontWeight: "800",
    color: COLORS.ink,
    textAlign: "center",
    letterSpacing: -0.25,
  },
  emptyStateText: {
    maxWidth: 320,
    marginTop: 7,
    fontSize: 14,
    lineHeight: 21,
    color: COLORS.muted,
    textAlign: "center",
  },
  emptyStateButton: {
    marginTop: 20,
    alignSelf: "center",
    paddingHorizontal: 22,
    paddingVertical: 13,
  },
  noMatch: { alignItems: "center", paddingHorizontal: 24, paddingVertical: 36 },

  /* confirm modal */
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(11,27,51,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: "#fff",
    borderRadius: 24,
    padding: 24,
    alignItems: "center",
  },
  modalButtons: { flexDirection: "row", gap: 12, marginTop: 24, alignSelf: "stretch" },
});

