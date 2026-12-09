import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  ToastAndroid,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, type Href } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useDispatch, useSelector } from "react-redux";

import useProducts from "../../../hooks/useProducts";
import CategoryFilter from "../../../components/section/UI/CategoryFilter";
import BrandFilter from "../../../components/section/UI/BrandFilter";
import ProductQuantityBadge from "../../../components/section/ProductQuantityBadge";
import {
  fetchWishlist,
} from "../../../redux/slices/wishlistSlice";
import {
  fetchCart,
  updateCartItem,
  removeCartItem,
} from "../../../redux/slices/cartSlice";
import type { AppDispatch, RootState } from "../../../redux/store";
import type { ProductQuantitySource } from "../../../utils/productQuantity";

/* =========================================================
   TYPES
========================================================= */

type PriceRange = [number, number];
type BrandId = string | number;

interface RatingOption {
  value: number;
  count?: number;
}

interface ProductItem extends ProductQuantitySource {
  id: string;
  ratings?: number | string;
  numOfReviews?: number | string;
  sponsored?: boolean;
  brands?: { name?: string }[];
}

interface ProductHelpers {
  getPrice: (p: ProductItem) => number | string;
  getOriginalPrice: (p: ProductItem) => number | string;
  getDiscount: (p: ProductItem) => number | string;
  isInStock: (p: ProductItem) => boolean;
  getName: (p: ProductItem) => string;
  getThumbnail: (p: ProductItem) => string | undefined;
  getRatingOptions: () => RatingOption[];
}

type AnimationOrigin = {
  x: number;
  y: number;
  width: number;
  height: number;
  imageUrl?: string;
  productName?: string;
};

interface UseProductsResult {
  products: ProductItem[];
  categories: unknown;
  setCategories: (value: any) => void;
  selectedCategory: string;
  setSelectedCategory: (value: string) => void;
  loading: boolean;
  loadingMore: boolean;
  page: number;
  setPage: (updater: number | ((current: number) => number)) => void;
  totalPages: number;
  priceRange: PriceRange;
  setPriceRange: (value: PriceRange) => void;
  handleAddToCart: (args: {
    productId: string;
    quantity: number;
    animationOrigin?: AnimationOrigin;
  }) => void | Promise<unknown>;
  helpers: ProductHelpers;
}

/* =========================================================
   CONFIG / HELPERS
========================================================= */

/* THEME — CHAI-WAN logo colors (Navy + Gold) */
const COLORS = {
  ink: "#0b1b33",
  navy: "#0b1b33",
  navyPressed: "#162a4a",
  text: "#1f2a3d",
  muted: "#667085",
  faint: "#9aa3ad",
  line: "#e9e5da",
  lineSoft: "#f1eee5",
  bg: "#faf8f3",
  white: "#ffffff",
  imageBg: "#faf8f3",
  green: "#c99a2e", // logo gold
  greenDark: "#a67c1a",
  greenSoft: "#fbf4e3",
  greenLine: "#ead8a4",
  amber: "#f59e0b",
  amberBg: "#fff6dc",
  amberText: "#8a5a00",
  save: "#15803d",
  saveBg: "#e8f6ec",
  rose: "#f43f5e",
  roseBg: "#fff1f2",
};

/* Blinkit-style product card colors */
const BK = {
  green: "#b8860b", // ADD button border / stepper background (logo gold)
  greenText: "#7a5a08", // ADD button text (dark gold)
  greenBg: "#fbf4e3", // ADD button background (cream)
  greenPressed: "#f6e9c3",
  offText: "#a67c1a", // "₹xx OFF" text + dashed underline
  star: "#f5b50a",
  starEmpty: "#d9d6cc",
  boxBorder: "#e9e5da",
  boxBg: "#ffffff",
  stripBg: "#f6f3ea",
};

const MAX_PRICE = 90000;

/* Blinkit-style grid: 3 columns, tight spacing */
const NUM_COLUMNS = 3;
const GAP = 10;
const ROW_GAP = 20;
const PAD = 10;

const SORT_OPTIONS: { id: string; label: string; arrow?: "up" | "down" }[] = [
  { id: "relevance", label: "Relevance", arrow: "down" },
  { id: "price-low", label: "Price: Low to High", arrow: "up" },
  { id: "price-high", label: "Price: High to Low", arrow: "down" },
];

const showToast = (message: string) => {
  if (Platform.OS === "android") {
    ToastAndroid.show(message, ToastAndroid.SHORT);
  } else {
    Alert.alert(message);
  }
};

const toggleArrayValue = <T,>(
  setter: React.Dispatch<React.SetStateAction<T[]>>,
  value: T,
) => {
  setter((previous) => {
    const list = Array.isArray(previous) ? previous : [];
    return list.includes(value)
      ? list.filter((item) => item !== value)
      : [...list, value];
  });
};

const inr = (n: number | string) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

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

/* =========================================================
   ICONS
========================================================= */

const FilterIcon = ({ size = 20, color = COLORS.text }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M3 5h18M6 12h12M10 19h4" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

const CloseIcon = ({ size = 20, color = COLORS.muted }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M6 6l12 12M18 6L6 18" stroke={color} strokeWidth={2} strokeLinecap="round" />
  </Svg>
);

const ChevronIcon = ({ size = 18, color = COLORS.greenDark }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M6 9l6 6 6-6" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

const MinusIcon = ({ size = 15, color = "#fff" }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M5 12h14" stroke={color} strokeWidth={3} strokeLinecap="round" />
  </Svg>
);

const PlusIcon = ({ size = 15, color = "#fff" }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M12 5v14M5 12h14" stroke={color} strokeWidth={3} strokeLinecap="round" />
  </Svg>
);

const ArrowIcon = ({
  direction = "up",
  size = 14,
  color = COLORS.muted,
}: {
  direction?: "up" | "down";
  size?: number;
  color?: string;
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {direction === "up" ? (
      <Path d="M12 20V5M5.5 11.5L12 5l6.5 6.5" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
    ) : (
      <Path d="M12 4v15M5.5 12.5L12 19l6.5-6.5" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
    )}
  </Svg>
);

/* =========================================================
   FILTER SECTION (accordion)
========================================================= */

function Section({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.sectionHead}
      >
        <Text style={styles.sectionTitle}>{title}</Text>
        <View style={styles.sectionChevron}>
          <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}>
            <ChevronIcon size={16} />
          </View>
        </View>
      </Pressable>
      {open && <View style={styles.sectionBody}>{children}</View>}
    </View>
  );
}

/* =========================================================
   FILTER CONTENT (drawer)
========================================================= */

interface FilterContentProps {
  categories: unknown;
  setCategories: (value: any) => void;
  selectedCategory: string;
  setSelectedCategory: (value: string) => void;
  priceRange: PriceRange;
  setPriceRange: (value: PriceRange) => void;
  selectedBrands: BrandId[];
  setSelectedBrands: React.Dispatch<React.SetStateAction<BrandId[]>>;
  ratingOptions?: RatingOption[];
  selectedRatings?: number[];
  setSelectedRatings: React.Dispatch<React.SetStateAction<number[]>>;
  activeCount: number;
  onClose: () => void;
}

const toDraft = (range: PriceRange): [string, string] => [
  Number(range[0]) === 0 ? "" : String(range[0]),
  Number(range[1]) >= MAX_PRICE ? "" : String(range[1]),
];

function FilterContent({
  categories,
  setCategories,
  selectedCategory,
  setSelectedCategory,
  priceRange,
  setPriceRange,
  selectedBrands,
  setSelectedBrands,
  ratingOptions = [],
  selectedRatings = [],
  setSelectedRatings,
  activeCount,
  onClose,
}: FilterContentProps) {
  const [draft, setDraft] = useState<[string, string]>(toDraft(priceRange));
  const [openSections, setOpenSections] = useState({
    category: true,
    price: true,
    brand: false,
    rating: true,
  });

  useEffect(() => {
    setDraft(toDraft(priceRange));
  }, [priceRange]);

  const toggleSection = (section: keyof typeof openSections) =>
    setOpenSections((prev) => ({ ...prev, [section]: !prev[section] }));

  const applyPrice = () => {
    const min = Math.max(0, Number(draft[0]) || 0);
    const max = Math.max(min, Number(draft[1]) || MAX_PRICE);
    setPriceRange([min, max]);
  };

  const handleClearAll = () => {
    setSelectedBrands([]);
    setSelectedCategory("");
    setPriceRange([0, MAX_PRICE]);
    setDraft(["", ""]);
    setSelectedRatings([]);
  };

  return (
    <View style={styles.flex1}>
      <View style={styles.drawerHeader}>
        <View style={styles.row}>
          <View style={styles.drawerIconWrap}>
            <FilterIcon size={18} color={COLORS.green} />
          </View>
          <View>
            <Text style={styles.drawerTitle}>Filters</Text>
            <Text style={styles.drawerSub}>
              {activeCount > 0 ? `${activeCount} applied` : "Refine your results"}
            </Text>
          </View>
        </View>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close filters"
          style={styles.closeBtn}
        >
          <CloseIcon />
        </Pressable>
      </View>

      <ScrollView
        style={styles.flex1}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 16 }}
      >
        <Section
          title="Categories"
          open={openSections.category}
          onToggle={() => toggleSection("category")}
        >
          <CategoryFilter
            categories={categories as any}
            setCategories={setCategories}
            selectedCategory={selectedCategory}
            setSelectedCategory={setSelectedCategory as any}
          />
        </Section>

        <Section
          title="Price"
          open={openSections.price}
          onToggle={() => toggleSection("price")}
        >
          <View style={styles.priceRow}>
            {(["Min", "Max"] as const).map((label, index) => (
              <View key={label} style={styles.flex1}>
                <Text style={styles.priceLabel}>{label}</Text>
                <View style={styles.priceInputBox}>
                  <Text style={styles.priceRupee}>₹</Text>
                  <TextInput
                    value={draft[index]}
                    onChangeText={(text) =>
                      setDraft((cur) => {
                        const next: [string, string] = [...cur] as [string, string];
                        next[index] = text.replace(/[^0-9]/g, "");
                        return next;
                      })
                    }
                    keyboardType="number-pad"
                    placeholder={index === 0 ? "0" : "Any"}
                    placeholderTextColor={COLORS.faint}
                    selectionColor={COLORS.green}
                    style={styles.priceInput}
                  />
                </View>
              </View>
            ))}
          </View>
          <Pressable onPress={applyPrice} style={styles.applyPriceBtn}>
            <Text style={styles.applyPriceText}>Apply price</Text>
          </Pressable>
        </Section>

        <Section
          title="Brand"
          open={openSections.brand}
          onToggle={() => toggleSection("brand")}
        >
          <BrandFilter
            selectedBrands={selectedBrands}
            setSelectedBrands={setSelectedBrands}
          />
        </Section>

        <Section
          title="Customer Ratings"
          open={openSections.rating}
          onToggle={() => toggleSection("rating")}
        >
          {ratingOptions.length > 0 ? (
            ratingOptions.map((rating) => {
              const checked = selectedRatings.includes(rating.value);
              return (
                <Pressable
                  key={rating.value}
                  onPress={() => toggleArrayValue(setSelectedRatings, rating.value)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  style={[styles.ratingRow, checked && styles.ratingRowOn]}
                >
                  <View style={[styles.checkbox, checked && styles.checkboxOn]}>
                    {checked && <Text style={styles.checkMark}>✓</Text>}
                  </View>
                  <Text style={[styles.ratingText, checked && styles.ratingTextOn]}>
                    {rating.value}
                    <Text style={styles.starAmber}> ★</Text> & above
                  </Text>
                  {typeof rating.count === "number" && (
                    <Text style={styles.ratingCount}>{rating.count}</Text>
                  )}
                </Pressable>
              );
            })
          ) : (
            <Text style={styles.noRatings}>No ratings available</Text>
          )}
        </Section>
      </ScrollView>

      <View style={styles.drawerFooter}>
        <Pressable onPress={handleClearAll} style={styles.clearAllBtn}>
          <Text style={styles.clearAllText}>Clear all</Text>
        </Pressable>
        <Pressable onPress={onClose} style={styles.applyBtn}>
          <Text style={styles.applyText}>Apply filters</Text>
        </Pressable>
      </View>
    </View>
  );
}

/* =========================================================
   PRODUCT CARD  (Blinkit style)
   - sirf image box rounded (image + unit strip)
   - ADD button box ke bottom-right corner par overlap
   - ADD dabane ke baad wahi jagah stepper ( − n + ) aa jata hai
   - text content bina border ke neeche
========================================================= */

/* Stock left (Blinkit "3 left") — sirf tab dikhta hai jab stock tracked ho aur kam bacha ho.
   Hamesha dikhana ho to LOW_STOCK_SHOW_AT = Infinity kar do. */
const LOW_STOCK_SHOW_AT = 10;

const getStockLeft = (p: any): number | null => {
  const stock = getAvailableStock(p);
  return stock !== null && stock > 0 && stock <= LOW_STOCK_SHOW_AT ? stock : null;
};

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

function Stars({ value }: { value: number }) {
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
    <View style={styles.stepper}>
      <Pressable
        onPress={onMinus}
        disabled={busy}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Decrease quantity"
        style={styles.stepBtn}
      >
        <MinusIcon />
      </Pressable>

      <View style={styles.stepValue}>
        {busy ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Text style={styles.stepValueText}>{quantity}</Text>
        )}
      </View>

      <Pressable
        onPress={onPlus}
        disabled={busy || plusDisabled}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy || plusDisabled }}
        accessibilityLabel="Increase quantity"
        style={[styles.stepBtn, plusDisabled && styles.stepBtnDisabled]}
      >
        <PlusIcon />
      </Pressable>
    </View>
  );
}

interface ProductCardProps {
  product: ProductItem;
  width: number;
  imageUrl?: string;
  name: string;
  price: number;
  originalPrice: number;
  discount: number;
  inStock: boolean;
  cartQty: number;
  busy: boolean;
  onOpen: () => void;
  onAddToCart: (origin: AnimationOrigin) => void;
  onQty: (quantity: number) => void;
}

function ProductCard({
  product,
  width,
  imageUrl,
  name,
  price,
  originalPrice,
  discount,
  inStock,
  cartQty,
  busy,
  onOpen,
  onAddToCart,
  onQty,
}: ProductCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const imageWrapRef = useRef<View>(null);
  const showImage = !!imageUrl && !imageFailed;

  const addDisabled = !inStock || busy;

  const handleAddPress = () => {
    if (addDisabled) return;
    imageWrapRef.current?.measureInWindow((x, y, measuredWidth, measuredHeight) => {
      onAddToCart({
        x,
        y,
        width: measuredWidth,
        height: measuredHeight,
        imageUrl: showImage ? imageUrl : undefined,
        productName: name,
      });
    });
  };

  const rating = Number(product?.ratings || 0);
  const stockLeft = getStockLeft(product);
  const reviews = Number(product?.numOfReviews || 0);
  const isSponsored = Boolean(product?.sponsored);
  const hasDiscount = discount > 0 && originalPrice > price;
  const savings = hasDiscount ? originalPrice - price : 0;

  const maxQty = getMaxQty(product);
  const plusDisabled = maxQty !== null && cartQty >= maxQty;
  // Stock khatam ho chuka ho to stepper nahi, SOLD OUT dikhega
  const showStepper = inStock && cartQty > 0;

  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [styles.card, { width }, pressed && styles.cardPressed]}
    >
      {/* IMAGE BOX + UNIT STRIP + ADD/STEPPER (overlap) */}
      <View style={styles.boxOuter}>
        <View style={styles.imageBox}>
          <View ref={imageWrapRef} collapsable={false} style={styles.imageArea}>
            {showImage ? (
              <Image
                source={{ uri: imageUrl }}
                onError={() => setImageFailed(true)}
                resizeMode="contain"
                style={styles.cardImage}
                accessibilityLabel={name || "Product"}
              />
            ) : (
              <View style={styles.noImage}>
                <Text style={styles.noImageText}>No image</Text>
              </View>
            )}

            {!inStock && (
              <View style={styles.oosOverlay}>
                <View style={styles.oosPill}>
                  <Text style={styles.oosText}>Out of stock</Text>
                </View>
              </View>
            )}
          </View>

          {/* "1 unit" / "0.5 kg" strip */}
          <View style={[styles.unitStrip, showStepper && { paddingRight: 70 }]}>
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
          <View style={styles.stepperWrap}>
            <CardStepper
              quantity={cartQty}
              busy={busy}
              plusDisabled={plusDisabled}
              onMinus={() => onQty(cartQty - 1)}
              onPlus={() => onQty(cartQty + 1)}
            />
          </View>
        ) : (
          <Pressable
            onPress={handleAddPress}
            disabled={addDisabled}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityState={{ disabled: addDisabled, busy }}
            accessibilityLabel={inStock ? `Add ${name} to cart` : "Out of stock"}
            style={({ pressed }) => [
              styles.addBtn,
              !inStock && styles.addBtnDisabled,
              pressed && !addDisabled && styles.addBtnPressed,
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={BK.green} />
            ) : (
              <Text style={[styles.addBtnText, !inStock && { color: COLORS.faint }]}>
                {inStock ? "ADD" : "SOLD OUT"}
              </Text>
            )}
          </Pressable>
        )}
      </View>

      {/* TEXT CONTENT */}
      <View style={styles.cardBody}>
        <View style={styles.priceRow}>
          <Text style={styles.price}>{inr(price)}</Text>
          {originalPrice > price && (
            <Text style={styles.originalPrice}>{inr(originalPrice)}</Text>
          )}
        </View>

        {hasDiscount && (
          <View style={styles.offWrap}>
            <Text style={styles.offText}>{inr(savings)} OFF</Text>
          </View>
        )}
        {isSponsored && <Text style={styles.sponsored}>Sponsored</Text>}

        <Text style={styles.cardName} numberOfLines={2}>
          {name}
        </Text>

        {rating > 0 && reviews > 0 && (
          <View style={styles.ratingLine}>
            <Stars value={rating} />
            <Text style={styles.reviews}>{reviews.toLocaleString("en-IN")}</Text>
          </View>
        )}

        {stockLeft !== null && <StockLeft count={stockLeft} />}
      </View>
    </Pressable>
  );
}

/* =========================================================
   SKELETON
========================================================= */

const ProductSkeleton = ({ width }: { width: number }) => (
  <View style={[styles.card, { width }]}>
    <View style={styles.imageBox}>
      <View style={[styles.imageArea, { backgroundColor: "#ece8dc" }]} />
    </View>
    <View style={styles.cardBody}>
      <View style={[styles.skel, { width: "55%", height: 14 }]} />
      <View style={[styles.skel, { marginTop: 8, width: "100%", height: 10 }]} />
      <View style={[styles.skel, { marginTop: 5, width: "70%", height: 10 }]} />
    </View>
  </View>
);

/* =========================================================
   MAIN SCREEN
========================================================= */

export default function Product() {
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  const { width: screenWidth } = useWindowDimensions();

  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [selectedSort, setSelectedSort] = useState("relevance");
  const [selectedBrands, setSelectedBrands] = useState<BrandId[]>([]);
  const [selectedRatings, setSelectedRatings] = useState<number[]>([]);

  // Jis product pe add/update chal raha hai (spinner + double-tap block)
  const [busyId, setBusyId] = useState<string | null>(null);

  const {
    products,
    categories,
    setCategories,
    selectedCategory,
    setSelectedCategory,
    loading,
    loadingMore,
    page,
    setPage,
    totalPages,
    priceRange,
    setPriceRange,
    handleAddToCart,
    helpers,
  } = useProducts(
    dispatch,
    selectedBrands,
    selectedSort,
  ) as unknown as UseProductsResult;

  const {
    getPrice,
    getOriginalPrice,
    getDiscount,
    isInStock,
    getName,
    getThumbnail,
    getRatingOptions,
  } = helpers;

  const cardWidth = Math.floor(
    (screenWidth - PAD * 2 - GAP * (NUM_COLUMNS - 1)) / NUM_COLUMNS,
  );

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

  // FlatList ko tab refresh karna hai jab kisi product ki quantity badle
  const cartSignature = useMemo(
    () => [...cartQtyMap.entries()].map(([id, q]) => `${id}:${q}`).join(","),
    [cartQtyMap],
  );

  // Pehle se cart me jo items hain unka stepper bhi dikhe — isliye cart load karo.
  useEffect(() => {
    dispatch(fetchCart());
  }, [dispatch]);

  /* WISHLIST (Redux-connected) */
  const { isAuthenticated } = useSelector(
    (state: RootState) => (state as any).auth || {},
  ) as { isAuthenticated?: boolean };

  useEffect(() => {
    if (isAuthenticated) dispatch(fetchWishlist());
  }, [dispatch, isAuthenticated]);

  const ratingOptions = getRatingOptions();

  /* FILTERED PRODUCTS */
  const filteredProducts = useMemo(() => {
    if (!Array.isArray(products)) return [];
    let list = products;

    if (selectedRatings.length > 0) {
      const minRating = Math.min(...selectedRatings);
      list = list.filter((p) => Number(p?.ratings || 0) >= minRating);
    }
    return list;
  }, [products, selectedRatings]);

  const priceApplied =
    Number(priceRange?.[0]) > 0 || Number(priceRange?.[1]) < MAX_PRICE;

  const hasAnyFilterApplied =
    selectedBrands.length > 0 || selectedRatings.length > 0 || priceApplied;

  const activeCount =
    selectedBrands.length + selectedRatings.length + (priceApplied ? 1 : 0);

  const clearAllAppliedFilters = () => {
    setSelectedBrands([]);
    setSelectedRatings([]);
    setPriceRange([0, MAX_PRICE]);
  };

  /* INFINITE SCROLL */
  const handleEndReached = useCallback(() => {
    if (loading || loadingMore || page >= totalPages) return;
    setPage((current) => current + 1);
  }, [loading, loadingMore, page, totalPages, setPage]);

  /* ---------- cart handlers ---------- */

  // ADD: cart me 1 quantity (useProducts ka handleAddToCart animation/feedback sambhalta hai).
  // Uske baad card pe stepper dikhega (cartQtyMap se).
  const onAdd = useCallback(
    async (product: ProductItem, animationOrigin: AnimationOrigin) => {
      if (busyId) return;

      // Backend jaisa stock check — out of stock cart me nahi jayega
      if (!isInStock(product)) {
        showToast("This product is currently out of stock");
        return;
      }

      const id = String(product.id);
      try {
        setBusyId(id);
        await Promise.resolve(
          handleAddToCart({ productId: product.id, quantity: 1, animationOrigin }),
        );
      } finally {
        setBusyId((cur) => (cur === id ? null : cur));
      }
    },
    [busyId, handleAddToCart, isInStock],
  );

  // Stepper: absolute quantity bhejte hain (backend updateCartItem delta nahi leta).
  // quantity 0 => item cart se remove.
  const onQty = useCallback(
    async (product: ProductItem, quantity: number) => {
      if (quantity < 0 || busyId) return;

      const maxQty = getMaxQty(product);
      if (maxQty !== null && quantity > maxQty) {
        showToast(
          maxQty === getMaxPerCustomer(product)
            ? `This item has a limit of ${maxQty} per customer.`
            : `Only ${maxQty} left in stock.`,
        );
        return;
      }

      const id = String(product.id);
      try {
        setBusyId(id);
        if (quantity === 0) {
          await dispatch(removeCartItem(product.id as any)).unwrap();
        } else {
          const res: any = await dispatch(
            updateCartItem({ productId: product.id as any, quantity }),
          ).unwrap();
          const notice = noticeText(res?.notice);
          if (notice) showToast(notice);
        }
      } catch (err: any) {
        showToast(getErrorMessage(err, "Couldn't update cart. Try again."));
      } finally {
        setBusyId((cur) => (cur === id ? null : cur));
      }
    },
    [busyId, dispatch],
  );

  /* RENDER PIECES */
  const renderItem = ({ item: product }: { item: ProductItem }) => {
    const price = Number(getPrice(product) || 0);
    const originalPrice = Number(getOriginalPrice(product) || price);
    const calculatedDiscount =
      originalPrice > price
        ? Math.round(((originalPrice - price) / originalPrice) * 100)
        : 0;
    const discount = Number(getDiscount(product) || calculatedDiscount);
    const id = String(product.id);

    return (
      <ProductCard
        product={product}
        width={cardWidth}
        imageUrl={getThumbnail(product)}
        name={getName(product)}
        price={price}
        originalPrice={originalPrice}
        discount={discount}
        inStock={isInStock(product)}
        cartQty={cartQtyMap.get(id) || 0}
        busy={busyId === id}
        onOpen={() => router.push(`/product/${product.id}` as Href)}
        onAddToCart={(animationOrigin) => onAdd(product, animationOrigin)}
        onQty={(qty) => onQty(product, qty)}
      />
    );
  };

  const ListHeader = (
    <View style={styles.header}>
      {/* Filter and sort controls */}
      <View style={styles.toolbar}>
        <Pressable
          onPress={() => setFilterOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={activeCount > 0 ? `Filters, ${activeCount} applied` : "Open filters"}
          style={[styles.filterBtn, activeCount > 0 && styles.filterBtnActive]}
        >
          <FilterIcon size={17} color={activeCount > 0 ? COLORS.greenDark : COLORS.text} />
          <Text style={[styles.filterBtnText, activeCount > 0 && { color: COLORS.greenDark }]}>Filters</Text>
          {activeCount > 0 && (
            <View style={styles.filterBadge}>
              <Text style={styles.filterBadgeText}>{activeCount}</Text>
            </View>
          )}
        </Pressable>

        <View style={styles.toolbarDivider} />

        <Pressable
          onPress={() => setSortOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`Sort products. Current sort: ${SORT_OPTIONS.find((option) => option.id === selectedSort)?.label || "Relevance"}`}
          accessibilityState={{ expanded: sortOpen }}
          style={styles.sortButton}
        >
          <View style={styles.sortButtonIcon}>
            <ArrowIcon direction={selectedSort === "price-low" ? "up" : "down"} size={16} color={COLORS.navy} />
          </View>
          <View style={styles.sortButtonCopy}>
            <Text style={styles.sortButtonCaption}>Sort by</Text>
            <Text style={styles.sortButtonValue} numberOfLines={1}>
              {SORT_OPTIONS.find((option) => option.id === selectedSort)?.label || "Relevance"}
            </Text>
          </View>
          <ChevronIcon size={16} color={COLORS.muted} />
        </Pressable>
      </View>
      {/* Applied filter chips */}
      {hasAnyFilterApplied && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.appliedRow}
        >
          {priceApplied && (
            <Pressable
              onPress={() => setPriceRange([0, MAX_PRICE])}
              style={styles.appliedChip}
            >
              <Text style={styles.appliedChipText}>
                {inr(priceRange[0])} – {Number(priceRange[1]) >= MAX_PRICE ? "Any" : inr(priceRange[1])}
              </Text>
              <CloseIcon size={12} color={COLORS.greenDark} />
            </Pressable>
          )}
          {selectedRatings.map((value) => (
            <Pressable
              key={`rating-${value}`}
              onPress={() => toggleArrayValue(setSelectedRatings, value)}
              style={styles.appliedChip}
            >
              <Text style={styles.appliedChipText}>{value}★ & above</Text>
              <CloseIcon size={12} color={COLORS.greenDark} />
            </Pressable>
          ))}
          {selectedBrands.length > 0 && (
            <Pressable onPress={() => setSelectedBrands([])} style={styles.appliedChip}>
              <Text style={styles.appliedChipText}>
                {selectedBrands.length} brand{selectedBrands.length > 1 ? "s" : ""}
              </Text>
              <CloseIcon size={12} color={COLORS.greenDark} />
            </Pressable>
          )}
          <Pressable onPress={clearAllAppliedFilters} hitSlop={6}>
            <Text style={styles.clearLink}>Clear all</Text>
          </Pressable>
        </ScrollView>
      )}

    </View>
  );

  const ListFooter = loadingMore ? (
    <View style={styles.footer}>
      <ActivityIndicator color={COLORS.green} />
      <Text style={styles.footerText}>Loading more products…</Text>
    </View>
  ) : !loading && filteredProducts.length > 0 && page >= totalPages ? (
    <View style={styles.footer}>
      <View style={styles.footerLine} />
      <Text style={styles.footerEnd}>You’ve reached the end</Text>
    </View>
  ) : null;

  const ListEmpty = loading ? (
    <View style={styles.skelGrid}>
      {Array.from({ length: 9 }).map((_, i) => (
        <ProductSkeleton key={i} width={cardWidth} />
      ))}
    </View>
  ) : (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <FilterIcon size={34} color={COLORS.green} />
      </View>
      <Text style={styles.emptyTitle}>No products found</Text>
      <Text style={styles.emptyText}>
        We couldn’t find products matching your filters. Try changing the
        category, price range or other options.
      </Text>
      {hasAnyFilterApplied && (
        <Pressable onPress={clearAllAppliedFilters} style={styles.emptyBtn}>
          <Text style={styles.emptyBtnText}>Clear all filters</Text>
        </Pressable>
      )}
    </View>
  );

  return (
    <View style={styles.screen}>
      <FlatList
        data={loading ? [] : filteredProducts}
        keyExtractor={(item, index) => String(item?.id ?? index)}
        renderItem={renderItem}
        extraData={`${busyId}|${cartSignature}`}
        numColumns={NUM_COLUMNS}
        columnWrapperStyle={{
          gap: GAP,
          paddingHorizontal: PAD,
        }}
        contentContainerStyle={{ gap: ROW_GAP, paddingTop: 14, paddingBottom: 104 }}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={ListEmpty}
        ListFooterComponent={ListFooter}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.6}
        showsVerticalScrollIndicator={false}
      />

      {/* SORT OPTIONS */}
      <Modal
        visible={sortOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSortOpen(false)}
      >
        <View style={styles.sortModalRoot}>
          <Pressable style={styles.sortBackdrop} onPress={() => setSortOpen(false)} />
          <SafeAreaView edges={["bottom"]} style={styles.sortSheet}>
            <View style={styles.sortHandle} />
            <View style={styles.sortSheetHeader}>
              <View>
                <Text style={styles.sortSheetTitle}>Sort products</Text>
                <Text style={styles.sortSheetSubtitle}>Choose how you want to browse</Text>
              </View>
              <Pressable onPress={() => setSortOpen(false)} style={styles.sortCloseButton} accessibilityLabel="Close sort options">
                <CloseIcon size={18} />
              </Pressable>
            </View>
            {SORT_OPTIONS.map((option) => {
              const active = selectedSort === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => { setSelectedSort(option.id); setSortOpen(false); }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  style={[styles.sortOption, active && styles.sortOptionActive]}
                >
                  <View style={[styles.sortOptionIcon, active && styles.sortOptionIconActive]}>
                    <ArrowIcon direction={option.arrow || "down"} size={16} color={active ? COLORS.greenDark : COLORS.muted} />
                  </View>
                  <Text style={[styles.sortOptionText, active && styles.sortOptionTextActive]}>{option.label}</Text>
                  {active && <Text style={styles.sortCheck}>✓</Text>}
                </Pressable>
              );
            })}
          </SafeAreaView>
        </View>
      </Modal>
      {/* FILTER DRAWER */}
      <Modal
        visible={filterOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setFilterOpen(false)}
      >
        <View style={styles.modalRoot}>
          <SafeAreaView edges={["top", "bottom"]} style={styles.drawer}>
            <FilterContent
              categories={categories}
              setCategories={setCategories}
              selectedCategory={selectedCategory}
              setSelectedCategory={setSelectedCategory}
              priceRange={priceRange}
              setPriceRange={setPriceRange}
              selectedBrands={selectedBrands}
              setSelectedBrands={setSelectedBrands}
              ratingOptions={ratingOptions}
              selectedRatings={selectedRatings}
              setSelectedRatings={setSelectedRatings}
              activeCount={activeCount}
              onClose={() => setFilterOpen(false)}
            />
          </SafeAreaView>
          <Pressable
            style={styles.backdrop}
            onPress={() => setFilterOpen(false)}
            accessibilityLabel="Close filters"
          />
        </View>
      </Modal>
    </View>
  );
}

/* =========================================================
   STYLES
========================================================= */

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  screen: { flex: 1, backgroundColor: COLORS.bg },

  /* header: toolbar + chips */
  header: { paddingBottom: 12 },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  filterBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.white,
  },
  filterBtnActive: { borderColor: COLORS.greenLine, backgroundColor: COLORS.greenSoft },
  filterBtnText: { fontSize: 13, fontWeight: "700", color: COLORS.text },
  filterBadge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: COLORS.navy,
    alignItems: "center",
    justifyContent: "center",
  },
  filterBadgeText: { fontSize: 10, fontWeight: "800", color: "#fff" },
  toolbarDivider: { width: 1, height: 22, backgroundColor: COLORS.line },
  sortButton: { flex: 1, minWidth: 0, height: 44, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white },
  sortButtonIcon: { height: 30, width: 30, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: COLORS.greenSoft },
  sortButtonCopy: { flex: 1, minWidth: 0 },
  sortButtonCaption: { fontSize: 10, fontWeight: "600", color: COLORS.muted },
  sortButtonValue: { marginTop: 1, fontSize: 12, fontWeight: "700", color: COLORS.ink },
  sortModalRoot: { flex: 1, justifyContent: "flex-end" },
  sortBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(11,27,51,0.45)" },
  sortSheet: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 10, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: COLORS.white },
  sortHandle: { alignSelf: "center", width: 38, height: 4, marginBottom: 14, borderRadius: 2, backgroundColor: COLORS.line },
  sortSheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  sortSheetTitle: { fontSize: 18, fontWeight: "800", color: COLORS.ink },
  sortSheetSubtitle: { marginTop: 3, fontSize: 12, color: COLORS.muted },
  sortCloseButton: { height: 34, width: 34, alignItems: "center", justifyContent: "center", borderRadius: 17, backgroundColor: COLORS.bg },
  sortOption: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 10, marginBottom: 6, borderRadius: 13, backgroundColor: COLORS.bg },
  sortOptionActive: { backgroundColor: COLORS.greenSoft, borderWidth: 1, borderColor: COLORS.greenLine },
  sortOptionIcon: { height: 32, width: 32, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: COLORS.white },
  sortOptionIconActive: { backgroundColor: "rgba(201,154,46,0.16)" },
  sortOptionText: { flex: 1, fontSize: 14, fontWeight: "600", color: COLORS.text },
  sortOptionTextActive: { color: COLORS.ink, fontWeight: "800" },
  sortCheck: { fontSize: 18, fontWeight: "800", color: COLORS.greenDark },

  appliedRow: {
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 12,
  },
  appliedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: COLORS.greenSoft,
    borderWidth: 1,
    borderColor: COLORS.greenLine,
  },
  appliedChipText: { fontSize: 12, fontWeight: "600", color: COLORS.greenDark },
  clearLink: { fontSize: 12, fontWeight: "700", color: COLORS.greenDark, paddingHorizontal: 4 },

  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: PAD + 2,
    paddingTop: 14,
    paddingBottom: 4,
  },
  resultCount: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
  resultAccent: { flex: 1, height: 1, backgroundColor: COLORS.greenLine },

  /* card (Blinkit style, 3-up) — no border / background / shadow */
  card: { backgroundColor: "transparent" },
  cardPressed: { opacity: 0.85 },

  // wrapper keeps overflow visible so ADD can hang outside the rounded box
  boxOuter: { position: "relative" },
  imageBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BK.boxBorder,
    backgroundColor: BK.boxBg,
    overflow: "hidden", // sirf image box rounded
  },
  imageArea: { aspectRatio: 1, backgroundColor: BK.boxBg, padding: 6 },
  cardImage: { height: "100%", width: "100%" },
  noImage: { flex: 1, alignItems: "center", justifyContent: "center" },
  noImageText: { fontSize: 10, color: COLORS.faint },
  oosOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.72)",
  },
  oosPill: {
    borderRadius: 999,
    backgroundColor: "rgba(11,27,51,0.9)",
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  oosText: { fontSize: 9, fontWeight: "700", color: "#fff" },

  unitStrip: {
    height: 32,
    justifyContent: "center",
    paddingLeft: 6,
    paddingRight: 52, // ADD button ke liye jagah
    backgroundColor: BK.stripBg,
    borderTopWidth: 1,
    borderTopColor: BK.boxBorder,
  },

  /* ADD button — bottom-right corner par overlap */
  addBtn: {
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
  addBtnText: { fontSize: 12, fontWeight: "800", color: BK.greenText, letterSpacing: 0.3 },
  addBtnPressed: { backgroundColor: BK.greenPressed },
  addBtnDisabled: { borderColor: COLORS.line, backgroundColor: "#f4f2ec" },

  /* stepper ( − n + ) — ADD ki jagah */
  stepperWrap: { position: "absolute", right: -3, bottom: -9 },
  stepper: {
    height: 30,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 9,
    borderWidth: 1.4,
    borderColor: BK.green,
    backgroundColor: BK.green,
    overflow: "hidden",
  },
  stepBtn: { width: 22, height: "100%", alignItems: "center", justifyContent: "center" },
  stepBtnDisabled: { opacity: 0.4 },
  stepValue: { minWidth: 20, alignItems: "center", justifyContent: "center" },
  stepValueText: { fontSize: 12.5, fontWeight: "800", color: "#fff" },

  cardBody: { paddingHorizontal: 1, paddingTop: 16 },
  price: { fontSize: 16, fontWeight: "800", color: COLORS.ink },
  priceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 5 },
  originalPrice: {
    fontSize: 11,
    color: COLORS.muted,
    textDecorationLine: "line-through",
  },
  offWrap: {
    alignSelf: "flex-start",
    marginTop: 3,
    borderBottomWidth: 1,
    borderBottomColor: BK.offText,
    borderStyle: "dashed",
  },
  offText: { fontSize: 10.5, fontWeight: "700", color: BK.offText },
  sponsored: { marginTop: 2, fontSize: 9, color: COLORS.faint },
  cardName: {
    marginTop: 4,
    minHeight: 32,
    fontSize: 12.5,
    fontWeight: "500",
    lineHeight: 16,
    color: COLORS.ink,
  },
  ratingLine: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  reviews: { fontSize: 10.5, fontWeight: "500", color: COLORS.muted },

  /* skeleton / empty / footer */
  skelGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: GAP,
    rowGap: ROW_GAP,
    paddingHorizontal: PAD,
    paddingTop: 8,
  },
  skel: { borderRadius: 6, backgroundColor: "#ece8dc" },
  empty: {
    minHeight: 420,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  emptyIcon: {
    height: 76,
    width: 76,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 38,
    backgroundColor: COLORS.greenSoft,
  },
  emptyTitle: { marginTop: 18, fontSize: 19, fontWeight: "800", color: COLORS.ink },
  emptyText: {
    marginTop: 8,
    maxWidth: 320,
    textAlign: "center",
    fontSize: 14,
    lineHeight: 21,
    color: COLORS.muted,
  },
  emptyBtn: {
    marginTop: 18,
    borderRadius: 14,
    backgroundColor: COLORS.navy,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  emptyBtnText: { fontSize: 14, fontWeight: "700", color: "#fff" },
  footer: {
    minHeight: 72,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 16,
  },
  footerLine: { width: 36, height: 3, borderRadius: 2, backgroundColor: COLORS.greenLine },
  footerText: { fontSize: 13, fontWeight: "500", color: COLORS.muted },
  footerEnd: { fontSize: 12, fontWeight: "500", color: COLORS.faint },

  /* drawer */
  modalRoot: { flex: 1, flexDirection: "row" },
  drawer: {
    width: "90%",
    maxWidth: 380,
    backgroundColor: COLORS.white,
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
  closeBtn: {
    height: 36,
    width: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: COLORS.white,
  },

  /* filter section */
  section: { borderBottomWidth: 1, borderBottomColor: COLORS.lineSoft },
  sectionHead: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  sectionTitle: { fontSize: 15, fontWeight: "800", color: COLORS.ink },
  sectionChevron: {
    height: 28,
    width: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: COLORS.greenSoft,
  },
  sectionBody: { paddingHorizontal: 16, paddingBottom: 16 },

  priceRow: { flexDirection: "row", gap: 10 },
  priceLabel: { fontSize: 12, fontWeight: "700", color: COLORS.muted },
  priceInputBox: {
    marginTop: 6,
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 12,
    backgroundColor: COLORS.white,
  },
  priceRupee: { marginRight: 6, fontSize: 15, fontWeight: "700", color: COLORS.muted },
  priceInput: { flex: 1, padding: 0, fontSize: 15, color: COLORS.ink },
  applyPriceBtn: {
    marginTop: 12,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: COLORS.greenSoft,
    borderWidth: 1,
    borderColor: COLORS.greenLine,
  },
  applyPriceText: { fontSize: 14, fontWeight: "700", color: COLORS.greenDark },

  ratingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 46,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  ratingRowOn: { backgroundColor: COLORS.greenSoft },
  checkbox: {
    height: 20,
    width: 20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: "#d3cec0",
    backgroundColor: COLORS.white,
  },
  checkboxOn: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  checkMark: { fontSize: 12, fontWeight: "800", color: "#fff", lineHeight: 14 },
  ratingText: { flex: 1, fontSize: 14, color: COLORS.text },
  ratingTextOn: { fontWeight: "700", color: COLORS.greenDark },
  starAmber: { color: COLORS.amber },
  ratingCount: { fontSize: 12, color: COLORS.faint },
  noRatings: { paddingVertical: 8, fontSize: 12, color: COLORS.faint },

  drawerFooter: {
    flexDirection: "row",
    gap: 12,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    backgroundColor: COLORS.white,
  },
  clearAllBtn: {
    flex: 1,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.white,
  },
  clearAllText: { fontSize: 14, fontWeight: "700", color: COLORS.text },
  applyBtn: {
    flex: 1.3,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: COLORS.navy,
  },
  applyText: { fontSize: 14, fontWeight: "800", color: "#fff" },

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
});
