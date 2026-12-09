import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { router, type Href } from "expo-router";
import {
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Trash2,
  Truck,
} from "lucide-react-native";
import Toast from "react-native-toast-message";

import API from "../../../utils/axiosInstance";
import {
  fetchCart,
  updateCartItem,
  removeCartItem,
  clearCart,
  addToCart,
  selectIsLoggedIn,
} from "../../../redux/slices/cartSlice";
// NOTE: path apne project ke hisaab se adjust karein
import ProductQuantityBadge from "../../../components/section/ProductQuantityBadge";

/* =========================================================
   CONFIG
========================================================= */

// .env: EXPO_PUBLIC_API_URL=https://ecomapi.disgenservices.in/api/v1
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
// Images server root se aati hain (/api/v1 ke bina)
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

const ROUTES = {
  home: "/",
  products: "/(app)/(tabs)/shop",
  cart: "/cart",
  shipping: "/shipping",
  login: "/auth/login",
} as const;

/* ---------------------------------------------------------
   THEME: CHAI-WAN logo palette (Navy + Gold + warm white)
   Green hata diya gaya hai; positive/saving states bhi gold mein.
   rose = sirf errors / unavailable, amber = sirf warnings.
--------------------------------------------------------- */
const C = {
  // surfaces
  bg: "#f4f1e8",
  white: "#ffffff",

  // neutrals (warm)
  slate50: "#faf8f3",
  slate100: "#f1eee5",
  slate200: "#e9e5da",
  slate300: "#d3cec0",
  slate400: "#9ca3af",
  slate500: "#6b7280",
  slate600: "#4b5563",
  slate700: "#2d3a52",
  slate800: "#1b2a44",
  slate900: "#0b1b33",

  // brand
  navy: "#0b1b33",
  gold: "#c99a2e",
  goldDark: "#a67c1a",
  goldSoft: "#fbf4e3",
  goldLine: "#ead8a4",
  goldBright: "#e0b84f",

  // status
  rose50: "#fff1f2",
  rose600: "#e11d48",
  rose700: "#be123c",
  amber600: "#d97706",
};

// Sticky checkout bar ki height (content ke neeche itna gap chahiye)
const STICKY_BAR_SPACE = 92;

// Similar products grid: 3 columns
const REC_COLS = 3;
const REC_GAP = 10;
const REC_PAD = 16;
const REC_ROW_GAP = 22;

// Remove / clear ke baad Undo bar kitni der dikhega (ms)
const UNDO_MS = 5000;

/* =========================================================
   TYPES
========================================================= */

type Id = string | number;

interface ImageObject {
  url?: string;
  secure_url?: string;
  path?: string;
  src?: string;
}

type ImageValue = string | ImageObject | null | undefined;

interface CartProduct {
  id?: Id;
  _id?: Id;
  productName?: string;
  shortDescription?: string;
  thumbnail?: ImageValue;
  thumbnailUrl?: string;
  image?: ImageValue;
  mainImage?: ImageValue;
  images?: ImageValue[];
  thumbnails?: ImageValue[];
  inventory?: {
    sku?: string;
    stockStatus?: string;
    manageStock?: boolean;
    currentStock?: number;
  };
  general?: {
    sku?: string;
    regularPrice?: number | string;
    salePrice?: number | string;
  };
  sku?: string;
  brands?: Array<{ name?: string }>;
  ratings?: number;
  numOfReviews?: number;
}

interface CartItem {
  id?: Id;
  product?: CartProduct;
  quantity: number;
  unitPrice?: number;
  unitMrp?: number;
  discountPercent?: number;
  isAvailable?: boolean;
  stockLeft?: number | null; // null = not tracked
  priceDrop?: number;
  priceIncrease?: number;
}

interface Pricing {
  itemCount: number;
  totalMrp: number;
  totalDiscount: number;
  shipping: number;
  grandTotal: number;
  youSave: number;
  freeDeliveryEligible: boolean;
  amountToFreeDelivery: number;
  hasUnavailableItems: boolean;
  canCheckout: boolean;
}

interface CartData {
  items?: CartItem[];
  pricing?: Pricing;
}

interface ThunkResult {
  notice?: string;
}

interface ThunkError {
  message?: string;
  loginRequired?: boolean;
}

interface UndoEntry {
  productId: Id;
  quantity: number;
}

interface UndoState {
  key: number;
  title: string;
  name: string;
  entries: UndoEntry[];
}

/* =========================================================
   HELPERS
========================================================= */

// Price display only: 100% backend se (item.unitPrice = live price)
const EMPTY_PRICING: Pricing = {
  itemCount: 0,
  totalMrp: 0,
  totalDiscount: 0,
  shipping: 0,
  grandTotal: 0,
  youSave: 0,
  freeDeliveryEligible: false,
  amountToFreeDelivery: 0,
  hasUnavailableItems: false,
  canCheckout: false,
};

const formatPrice = (value: unknown): string =>
  Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

const getProductId = (product?: CartProduct | null): Id | undefined => product?.id ?? product?._id;

function pickUrl(value: ImageValue): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value.url || value.secure_url || value.path || value.src || "";
}

function resolveUrl(raw: string): string {
  const value = raw.trim().replace(/\\/g, "/").replace(/ /g, "%20");
  if (!value) return "";
  if (/^(https?:|data:)/i.test(value)) return value;
  return `${IMAGE_BASE}${value.startsWith("/") ? "" : "/"}${value}`;
}

function getImageUrl(product?: CartProduct | null): string {
  if (!product) return "";
  const candidates: ImageValue[] = [
    product.thumbnail,
    product.thumbnailUrl,
    product.mainImage,
    product.images?.[0],
    product.thumbnails?.[0],
    product.image,
  ];
  for (const candidate of candidates) {
    const url = pickUrl(candidate);
    if (url) return resolveUrl(url);
  }
  return "";
}

const toastNotice = (notice?: string) => {
  if (notice) Toast.show({ type: "info", text1: notice });
};

/* =========================================================
   ANIMATION PRIMITIVES
========================================================= */

function FadeInUp({
  children,
  delay = 0,
  distance = 18,
}: {
  children: React.ReactNode;
  delay?: number;
  distance?: number;
}) {
  const v = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(v, {
      toValue: 1,
      duration: 420,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [v, delay]);

  return (
    <Animated.View
      style={{
        opacity: v,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

function ScalePressable({
  children,
  style,
  outerStyle,
  onPress,
  disabled,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  outerStyle?: StyleProp<ViewStyle>;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (value: number) =>
    Animated.spring(scale, { toValue: value, speed: 40, bounciness: 6, useNativeDriver: true }).start();

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
      style={outerStyle}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

/* =========================================================
   SMALL UI PIECES
========================================================= */

function ProductImage({
  uri,
  contain = true,
  grayscale = false,
  style,
}: {
  uri: string;
  contain?: boolean;
  grayscale?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const [failed, setFailed] = useState(false);
  const show = !!uri && !failed;

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  return (
    <View style={[styles.imageBox, style]}>
      {show ? (
        <Image
          source={{ uri }}
          resizeMode={contain ? "contain" : "cover"}
          onError={(event) => {
            if (__DEV__) {
              console.warn("Cart image failed:", uri, event.nativeEvent?.error);
            }
            setFailed(true);
          }}
          style={[styles.imageFill, grayscale && styles.grayscale]}
        />
      ) : (
        <View style={styles.imagePlaceholder}>
          <ImageOff size={22} color={C.slate400} />
        </View>
      )}
    </View>
  );
}

function PriceRow({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={styles.priceRow}>
      <Text style={styles.priceRowLabel}>{label}</Text>
      <Text style={[styles.priceRowValue, accent && { color: C.goldDark }]}>{value}</Text>
    </View>
  );
}

/* =========================================================
   UNDO BAR (item remove / cart clear ke baad)
========================================================= */

function UndoBar({
  title,
  name,
  restoring,
  bottom,
  onUndo,
}: {
  title: string;
  name: string;
  restoring: boolean;
  bottom: number;
  onUndo: () => void;
}) {
  const progress = useRef(new Animated.Value(1)).current;
  const enter = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(enter, { toValue: 1, speed: 16, bounciness: 8, useNativeDriver: true }).start();
    Animated.timing(progress, {
      toValue: 0,
      duration: UNDO_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    }).start();
  }, [progress, enter]);

  const width = progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] });

  return (
    <Animated.View
      style={[
        styles.undoBar,
        {
          bottom,
          opacity: enter,
          transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) }],
        },
      ]}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.undoRow}>
        <View style={styles.undoIcon}>
          <Trash2 size={16} color="#fff" />
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.undoTitle}>{title}</Text>
          <Text style={styles.undoName} numberOfLines={1}>
            {name}
          </Text>
        </View>

        <Pressable
          onPress={onUndo}
          disabled={restoring}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Undo"
          style={({ pressed }) => [styles.undoBtn, pressed && styles.pressed]}
        >
          {restoring ? (
            <ActivityIndicator size="small" color={C.navy} />
          ) : (
            <>
              <RotateCcw size={14} color={C.navy} />
              <Text style={styles.undoBtnText}>Undo</Text>
            </>
          )}
        </Pressable>
      </View>

      <View style={styles.undoTrack}>
        <Animated.View style={[styles.undoFill, { width }]} />
      </View>
    </Animated.View>
  );
}

/* =========================================================
   FREE DELIVERY BANNER
========================================================= */

function DeliveryBanner({ pricing }: { pricing: Pricing }) {
  const progress = pricing.freeDeliveryEligible
    ? 100
    : Math.min(
        95,
        Math.max(
          8,
          (pricing.totalMrp / Math.max(1, pricing.totalMrp + pricing.amountToFreeDelivery)) * 100,
        ),
      );

  const fill = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fill, {
      toValue: progress,
      duration: 800,
      delay: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [progress, fill]);

  return (
    <View style={styles.deliveryBanner}>
      <View style={styles.deliveryIcon}>
        <Truck size={18} color={C.goldDark} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.deliveryTitle}>
          {pricing.freeDeliveryEligible
            ? "You’ve unlocked free delivery"
            : `Add ₹${formatPrice(pricing.amountToFreeDelivery)} more for free delivery`}
        </Text>
        <View style={styles.progressTrack}>
          <Animated.View
            style={[
              styles.progressFill,
              { width: fill.interpolate({ inputRange: [0, 100], outputRange: ["0%", "100%"] }) },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

/* =========================================================
   CART ROW (Blinkit style)
   Image | Name + qty-badge | Stepper + (MRP / Price)
   Minus par qty 1 -> 0 hone par item remove + Undo bar
========================================================= */

interface CartRowProps {
  item: CartItem;
  busy: boolean;
  isLast: boolean;
  onOpen: (productId?: Id) => void;
  onQty: (productId: Id | undefined, quantity: number) => void;
}

const CartRow = memo(function CartRow({ item, busy, isLast, onOpen, onQty }: CartRowProps) {
  const product = item.product;
  const productId = getProductId(product);

  const quantity = Number(item.quantity || 0);
  const finalPrice = Number(item.unitPrice ?? 0);
  const regularPrice = Number(item.unitMrp ?? finalPrice);
  const available = item.isAvailable !== false;
  const stockLeft = item.stockLeft;
  const atMaxStock = stockLeft != null && quantity >= stockLeft;
  const lowStock = available && stockLeft != null && stockLeft <= 5;

  const lineTotal = finalPrice * quantity;
  const lineMrp = regularPrice * quantity;
  const hasDiscount = lineMrp > lineTotal;

  const plusDisabled = busy || !available || atMaxStock;

  return (
    <View style={[styles.row, !isLast && styles.rowBorder, !available && { opacity: 0.85 }]}>
      <Pressable
        onPress={() => onOpen(productId)}
        accessibilityRole="button"
        accessibilityLabel={product?.productName || "Product"}
      >
        <ProductImage uri={getImageUrl(product)} contain grayscale={!available} style={styles.rowImage} />
      </Pressable>

      <View style={styles.rowInfo}>
        <Pressable onPress={() => onOpen(productId)}>
          <Text style={styles.rowName} numberOfLines={2}>
            {product?.productName || "Product"}
          </Text>
        </Pressable>

        <View style={styles.rowBadgeWrap}>
          <ProductQuantityBadge product={product as any} />
        </View>

        {!available ? (
          <Text style={[styles.rowNote, { color: C.rose600 }]}>Currently unavailable</Text>
        ) : lowStock ? (
          <Text style={[styles.rowNote, { color: C.amber600 }]}>Only {stockLeft} left</Text>
        ) : null}

        {!!item.priceDrop && item.priceDrop > 0 && (
          <Text style={[styles.rowNote, { color: C.goldDark }]}>
            Price dropped by ₹{formatPrice(item.priceDrop)}
          </Text>
        )}
        {!!item.priceIncrease && item.priceIncrease > 0 && (
          <Text style={[styles.rowNote, { color: C.amber600 }]}>
            Price increased by ₹{formatPrice(item.priceIncrease)}
          </Text>
        )}
      </View>

      <View style={styles.rowRight}>
        <View style={[styles.stepper, busy && { opacity: 0.7 }]}>
          <Pressable
            onPress={() => onQty(productId, quantity - 1)}
            disabled={busy}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Decrease quantity"
            style={styles.stepBtn}
          >
            <Minus size={15} color="#fff" strokeWidth={3} />
          </Pressable>

          <View style={styles.stepValue}>
            {busy ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={styles.stepValueText}>{quantity}</Text>
            )}
          </View>

          <Pressable
            onPress={() => onQty(productId, quantity + 1)}
            disabled={plusDisabled}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Increase quantity"
            style={styles.stepBtn}
          >
            <Plus size={15} color={plusDisabled ? "rgba(255,255,255,0.35)" : "#fff"} strokeWidth={3} />
          </Pressable>
        </View>

        <View style={styles.rowPriceCol}>
          {hasDiscount && <Text style={styles.rowMrp}>₹{formatPrice(lineMrp)}</Text>}
          <Text style={styles.rowPrice}>₹{formatPrice(lineTotal)}</Text>
        </View>
      </View>
    </View>
  );
});

/* =========================================================
   SHIPMENT CARD
========================================================= */

function ShipmentCard({
  items,
  totalQty,
  busyProductId,
  updatingProductId,
  onOpen,
  onQty,
}: {
  items: CartItem[];
  totalQty: number;
  busyProductId: Id | null;
  updatingProductId: Id | null;
  onOpen: (productId?: Id) => void;
  onQty: (productId: Id | undefined, quantity: number) => void;
}) {
  return (
    <View style={[styles.card, { padding: 0, overflow: "hidden" }]}>
      <View style={styles.shipHeader}>
        <View style={styles.shipIcon}>
          <Truck size={20} color={C.goldDark} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.shipTitle}>Your items</Text>
          <Text style={styles.shipSub}>
            Shipment of {totalQty} {totalQty === 1 ? "item" : "items"}
          </Text>
        </View>
      </View>

      {items.map((item, index) => {
        const productId = getProductId(item.product);
        const busy =
          (updatingProductId != null && updatingProductId === productId) ||
          (busyProductId != null && busyProductId === productId);

        return (
          <FadeInUp key={String(productId ?? item.id ?? index)} delay={Math.min(index, 5) * 60} distance={12}>
            <CartRow
              item={item}
              busy={busy}
              isLast={index === items.length - 1}
              onOpen={onOpen}
              onQty={onQty}
            />
          </FadeInUp>
        );
      })}
    </View>
  );
}

/* =========================================================
   BILL DETAILS
========================================================= */

function OrderSummary({
  pricing,
  containsGift,
  onToggleGift,
}: {
  pricing: Pricing;
  containsGift: boolean;
  onToggleGift: () => void;
}) {
  return (
    <View style={[styles.card, { padding: 0, overflow: "hidden" }]}>
      <View style={styles.summaryBody}>
        <Text style={styles.summaryLabel}>Bill details</Text>

        <View style={styles.priceRows}>
          <PriceRow
            label={`Items total (${pricing.itemCount} item${pricing.itemCount === 1 ? "" : "s"})`}
            value={`₹${formatPrice(pricing.totalMrp)}`}
          />
          {pricing.totalDiscount > 0 && (
            <PriceRow label="Discount" value={`− ₹${formatPrice(pricing.totalDiscount)}`} accent />
          )}
          <PriceRow
            label="Delivery charge"
            value={pricing.shipping > 0 ? `₹${formatPrice(pricing.shipping)}` : "FREE"}
            accent={pricing.shipping === 0}
          />
        </View>

        <View style={styles.dashed} />

        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Grand total</Text>
          <Text style={styles.totalValue}>₹{formatPrice(pricing.grandTotal)}</Text>
        </View>

        {pricing.youSave > 0 && (
          <Text style={styles.saveBanner}>You will save ₹{formatPrice(pricing.youSave)} on this order</Text>
        )}

        {pricing.hasUnavailableItems && (
          <Text style={styles.warnBanner}>
            Some items are unavailable. Reduce their quantity to 0 to remove them and continue.
          </Text>
        )}

        <Pressable
          onPress={onToggleGift}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: containsGift }}
          style={[styles.giftRow, containsGift && styles.giftRowOn]}
        >
          <View style={[styles.checkbox, containsGift && styles.checkboxOn]}>
            {containsGift && <Check size={13} color="#fff" strokeWidth={3} />}
          </View>
          <Text style={styles.giftText}>This order contains a gift</Text>
        </Pressable>

        <View style={styles.trustRow}>
          <ShieldCheck size={15} color={C.goldDark} />
          <BadgeCheck size={15} color={C.goldDark} />
          <Text style={styles.trustText}>GST invoice included • Secure payment</Text>
        </View>
      </View>
    </View>
  );
}

/* =========================================================
   STICKY CHECKOUT BAR
========================================================= */

function StickyCheckout({ pricing, onPlaceOrder }: { pricing: Pricing; onPlaceOrder: () => void }) {
  const enabled = pricing.canCheckout;

  return (
    <View style={styles.sticky}>
      <ScalePressable
        onPress={onPlaceOrder}
        disabled={!enabled}
        outerStyle={{ flex: 1 }}
        style={[styles.placeOrder, !enabled && styles.placeOrderDisabled]}
      >
        <View>
          <Text style={styles.placeTotal}>₹{formatPrice(pricing.grandTotal)}</Text>
          <Text style={styles.placeTotalLabel}>
            {pricing.youSave > 0 ? `SAVED ₹${formatPrice(pricing.youSave)}` : "TOTAL"}
          </Text>
        </View>

        <View style={styles.placeRight}>
          <Text style={styles.placeOrderText}>Place Order</Text>
          <ChevronRight size={20} color={enabled ? C.gold : "#fff"} strokeWidth={3} />
        </View>
      </ScalePressable>
    </View>
  );
}

/* =========================================================
   SIMILAR PRODUCTS (based on cart)
========================================================= */

/* Product-card colors (shop.tsx jaisa), logo gold */
const BK = {
  gold: "#b8860b",
  goldText: "#7a5a08",
  goldBg: "#fbf4e3",
  goldPressed: "#f6e9c3",
  offText: "#a67c1a",
  star: "#f5b50a",
  starEmpty: "#d9d6cc",
  boxBorder: "#e9e5da",
  boxBg: "#ffffff",
  stripBg: "#f6f3ea",
};

const inr = (n: number | string) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

// Stock / per-customer limit: backend cart logic jaisa. null = no limit
const getAvailableStock = (p: any): number | null => {
  const inv = p?.inventory;
  if (!inv) return null;
  if (inv.stockStatus === "out_of_stock") return 0;
  if (inv.stockStatus === "backorder") return null;
  if (!inv.manageStock) return null;
  const n = Number(inv.currentStock);
  return Number.isFinite(n) ? Math.max(0, n) : null;
};

const getMaxQty = (p: any): number | null => {
  const stock = getAvailableStock(p);
  const limit = Number(p?.inventory?.maxQuantityPerCustomer ?? 0);
  const perCustomer = limit > 0 ? limit : null;
  if (stock === null) return perCustomer;
  if (perCustomer === null) return stock;
  return Math.min(stock, perCustomer);
};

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

function RecStepper({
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
    <View style={styles.recStepper}>
      <Pressable
        onPress={onMinus}
        disabled={busy}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Decrease quantity"
        style={styles.recStepBtn}
      >
        <Minus size={15} color="#fff" strokeWidth={3} />
      </Pressable>

      <View style={styles.recStepValue}>
        {busy ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Text style={styles.recStepValueText}>{quantity}</Text>
        )}
      </View>

      <Pressable
        onPress={onPlus}
        disabled={busy || plusDisabled}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Increase quantity"
        style={[styles.recStepBtn, plusDisabled && styles.recStepBtnDisabled]}
      >
        <Plus size={15} color="#fff" strokeWidth={3} />
      </Pressable>
    </View>
  );
}

function RecommendationCard({
  product,
  width,
  qty,
  busy,
  onOpen,
  onAdd,
  onQty,
}: {
  product: CartProduct;
  width: number;
  qty: number;
  busy: boolean;
  onOpen: (productId?: Id) => void;
  onAdd: (product: CartProduct) => void;
  onQty: (product: CartProduct, quantity: number) => void;
}) {
  const id = getProductId(product);
  const regularPrice = Number(product.general?.regularPrice || 0);
  const salePrice = Number(product.general?.salePrice || 0);
  const hasDiscount = salePrice > 0 && salePrice < regularPrice;
  const price = hasDiscount ? salePrice : regularPrice;
  const savings = hasDiscount ? regularPrice - price : 0;
  const inStock =
    product.inventory?.stockStatus !== "out_of_stock" &&
    (!product.inventory?.manageStock || Number(product.inventory?.currentStock || 0) > 0);
  const rating = Number(product.ratings || 0);
  const reviews = Number(product.numOfReviews) || 0;

  const maxQty = getMaxQty(product);
  const plusDisabled = maxQty !== null && qty >= maxQty;
  const showStepper = inStock && qty > 0;
  const addDisabled = !inStock || busy;

  return (
    <Pressable
      onPress={() => onOpen(id)}
      accessibilityRole="button"
      accessibilityLabel={product.productName || "Product"}
      style={({ pressed }) => [styles.recCard, { width }, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.recBoxOuter}>
        <View style={styles.recImageBox}>
          <View style={styles.recImageArea}>
            <ProductImage uri={getImageUrl(product)} contain style={styles.recImage} />

            {!inStock && (
              <View style={styles.recOosOverlay}>
                <View style={styles.recOosPill}>
                  <Text style={styles.recOosText}>Out of stock</Text>
                </View>
              </View>
            )}
          </View>

          <View style={[styles.recUnitStrip, showStepper && { paddingRight: 70 }]}>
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

        {showStepper ? (
          <View style={styles.recStepperWrap}>
            <RecStepper
              quantity={qty}
              busy={busy}
              plusDisabled={plusDisabled}
              onMinus={() => onQty(product, qty - 1)}
              onPlus={() => onQty(product, qty + 1)}
            />
          </View>
        ) : (
          <Pressable
            onPress={() => {
              if (!addDisabled) onAdd(product);
            }}
            disabled={addDisabled}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityState={{ disabled: addDisabled, busy }}
            accessibilityLabel={
              inStock ? `Add ${product.productName || "product"} to cart` : "Out of stock"
            }
            style={({ pressed }) => [
              styles.recAddBtn,
              !inStock && styles.recAddBtnDisabled,
              pressed && !addDisabled && styles.recAddBtnPressed,
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={BK.gold} />
            ) : (
              <Text style={[styles.recAddText, !inStock && { color: C.slate400 }]}>
                {inStock ? "ADD" : "SOLD OUT"}
              </Text>
            )}
          </Pressable>
        )}
      </View>

      <View style={styles.recBody}>
        <View style={styles.recPriceRow}>
          <Text style={styles.recPrice}>{inr(price)}</Text>
          {hasDiscount && <Text style={styles.recMrp}>{inr(regularPrice)}</Text>}
        </View>

        {hasDiscount && (
          <View style={styles.recOffWrap}>
            <Text style={styles.recOffText}>{inr(savings)} OFF</Text>
          </View>
        )}

        <Text style={styles.recName} numberOfLines={2}>
          {product.productName || "Product"}
        </Text>

        {rating > 0 && reviews > 0 && (
          <View style={styles.recRatingLine}>
            <Stars value={rating} />
            <Text style={styles.recReviews}>{reviews.toLocaleString("en-IN")}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

function RecSkeleton({ cardWidth }: { cardWidth: number }) {
  const pulse = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={styles.recSkelRow}>
      {Array.from({ length: 3 }, (_, i) => (
        <Animated.View key={i} style={[styles.recSkel, { width: cardWidth, opacity: pulse }]} />
      ))}
    </View>
  );
}

function CartRecommendations({
  cartItems,
  onOpen,
  onBrowseAll,
}: {
  cartItems: CartItem[];
  onOpen: (productId?: Id) => void;
  onBrowseAll: () => void;
}) {
  const dispatch = useDispatch<any>();
  const { width: screenWidth } = useWindowDimensions();
  // shop.tsx jaisa 3-column grid (scroll nahi): screen - content padding(24) - grid padding(32) - gaps
  const cardWidth = Math.floor((screenWidth - 24 - REC_PAD * 2 - REC_GAP * (REC_COLS - 1) - 2) / REC_COLS);

  const [catalog, setCatalog] = useState<CartProduct[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const fetchedKey = useRef("");

  const cartIdsKey = cartItems
    .map((item) => String(getProductId(item.product) ?? ""))
    .filter(Boolean)
    .join(",");

  // productId -> cart quantity
  const qtyMap = useMemo(() => {
    const map = new Map<string, number>();
    cartItems.forEach((item) => {
      const id = String(getProductId(item.product) ?? "");
      if (id) map.set(id, (map.get(id) || 0) + Number(item.quantity || 0));
    });
    return map;
  }, [cartItems]);

  // Recommendations sirf ek baar load hote hain, taaki add karne ke baad card
  // gayab na ho aur uska stepper dikhta rahe.
  useEffect(() => {
    if (!cartIdsKey || fetchedKey.current) return;
    fetchedKey.current = cartIdsKey;
    let active = true;

    API.get<{ products?: CartProduct[] }>(`/product/similar?ids=${encodeURIComponent(cartIdsKey)}&limit=8`)
      .then(({ data }) => {
        if (active) setCatalog(Array.isArray(data?.products) ? data.products : []);
      })
      .catch((error: unknown) => {
        console.error("Unable to load cart recommendations:", error);
        if (active) setCatalog([]);
      })
      .finally(() => {
        if (active) setLoadingRecs(false);
      });

    return () => {
      active = false;
    };
  }, [cartIdsKey]);

  const addRecommended = useCallback(
    async (product: CartProduct) => {
      const id = getProductId(product);
      if (id == null || busyId) return;
      setBusyId(String(id));
      try {
        await dispatch(addToCart({ productId: id, quantity: 1 })).unwrap();
      } catch (error) {
        Toast.show({
          type: "error",
          text1: (error as ThunkError)?.message || "Unable to add this product",
        });
      } finally {
        setBusyId(null);
      }
    },
    [dispatch, busyId],
  );

  const changeQty = useCallback(
    async (product: CartProduct, quantity: number) => {
      const id = getProductId(product);
      if (id == null || busyId || quantity < 0) return;

      const maxQty = getMaxQty(product);
      if (maxQty !== null && quantity > maxQty) {
        Toast.show({ type: "info", text1: `Only ${maxQty} allowed for this item` });
        return;
      }

      setBusyId(String(id));
      try {
        if (quantity === 0) {
          await dispatch(removeCartItem(id) as any).unwrap();
        } else {
          const result = (await dispatch(updateCartItem({ productId: id, quantity })).unwrap()) as
            | ThunkResult
            | undefined;
          toastNotice(result?.notice);
        }
      } catch (error) {
        Toast.show({
          type: "error",
          text1: (error as ThunkError)?.message || "Unable to update cart",
        });
      } finally {
        setBusyId(null);
      }
    },
    [dispatch, busyId],
  );

  if (!cartIdsKey || (!loadingRecs && catalog.length === 0)) return null;

  return (
    <View style={[styles.card, { padding: 0, overflow: "hidden" }]}>
      <View style={styles.recHeader}>
        <View style={styles.recHeaderIcon}>
          <Sparkles size={18} color={C.gold} />
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.recEyebrow}>BASED ON YOUR CART</Text>
          <Text style={styles.recTitle} numberOfLines={1}>
            You may also like
          </Text>
        </View>

        <Pressable
          onPress={onBrowseAll}
          hitSlop={8}
          accessibilityRole="button"
          style={({ pressed }) => [styles.browseAll, pressed && styles.pressed]}
        >
          <Text style={styles.browseAllText}>Browse all</Text>
          <ArrowRight size={14} color={C.goldDark} />
        </Pressable>
      </View>

      <Text style={styles.recSub}>Related picks matched by category and brand.</Text>

      {loadingRecs ? (
        <RecSkeleton cardWidth={cardWidth} />
      ) : (
        <View style={styles.recGrid}>
          {catalog.map((product, index) => {
            const id = String(getProductId(product) ?? index);
            return (
              <FadeInUp key={id} delay={Math.min(index, 8) * 50} distance={10}>
                <RecommendationCard
                  product={product}
                  width={cardWidth}
                  qty={qtyMap.get(id) || 0}
                  busy={busyId === id}
                  onOpen={onOpen}
                  onAdd={addRecommended}
                  onQty={changeQty}
                />
              </FadeInUp>
            );
          })}
        </View>
      )}
    </View>
  );
}

/* =========================================================
   EMPTY / SKELETON
========================================================= */

function EmptyCart({ onShop }: { onShop: () => void }) {
  return (
    <FadeInUp distance={10}>
      <View style={styles.emptyState}>
        <View style={styles.emptyIcon}>
          <ShoppingCart size={34} color={C.goldDark} strokeWidth={2.1} />
        </View>
        <Text style={styles.emptyTitle}>Your cart is empty</Text>
        <Text style={styles.emptyText}>
          Find something you love from our teas, spices, dry fruits and handcrafted collection.
        </Text>
        <ScalePressable
          onPress={onShop}
          style={styles.emptyBtn}
          accessibilityLabel="Explore products"
        >
          <Text style={styles.emptyBtnText}>Explore Products</Text>
          <ArrowRight size={18} color={C.goldBright} />
        </ScalePressable>
      </View>
    </FadeInUp>
  );
}

function CartSkeleton() {
  const pulse = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={styles.screen}>
      <View style={styles.content}>
        <Animated.View style={[styles.skel, { height: 64, opacity: pulse }]} />
        <Animated.View style={[styles.skel, { height: 70, opacity: pulse }]} />
        <Animated.View style={[styles.skel, { height: 360, opacity: pulse }]} />
        <Animated.View style={[styles.skel, { height: 180, opacity: pulse }]} />
      </View>
    </View>
  );
}

/* =========================================================
   SCREEN
========================================================= */

export default function CartScreen() {
  const dispatch = useDispatch<any>();
  const { cart, loading } = useSelector((state: any) => state.cart) as {
    cart?: CartData;
    loading?: boolean;
  };
  const isLoggedIn = Boolean(useSelector(selectIsLoggedIn as (state: any) => unknown));

  const [updatingProductId, setUpdatingProductId] = useState<Id | null>(null); // qty stepper
  const [busyProductId, setBusyProductId] = useState<Id | null>(null); // remove
  const [clearingCart, setClearingCart] = useState(false);
  const [containsGift, setContainsGift] = useState(false);

  // Undo (item remove / cart clear ke baad)
  const [undo, setUndo] = useState<UndoState | null>(null);
  const [restoring, setRestoring] = useState(false);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    dispatch(fetchCart());
  }, [dispatch, isLoggedIn]);

  useEffect(() => {
    return () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    };
  }, []);

  const items = useMemo(() => cart?.items ?? [], [cart?.items]);
  const pricing = cart?.pricing ?? EMPTY_PRICING;
  const totalQty = useMemo(
    () => items.reduce((sum, entry) => sum + Number(entry.quantity || 0), 0),
    [items],
  );

  /* ----- navigation ----- */

  const goHome = () => router.push(ROUTES.home as Href);
  const goProducts = useCallback(() => router.push(ROUTES.products as Href), []);
  const openProduct = useCallback((productId?: Id) => {
    if (productId == null) return;
    router.push({ pathname: "/product/[id]", params: { id: String(productId) } });
  }, []);
  const goLogin = (redirect: string) =>
    router.push({ pathname: ROUTES.login, params: { redirect } } as Href);

  /* ----- undo helper ----- */

  const showUndo = useCallback((next: Omit<UndoState, "key">) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ key: Date.now(), ...next });
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  }, []);

  /* ----- actions ----- */

  // Qty 0 par item remove + Undo bar (Blinkit jaisa)
  const removeWithUndo = useCallback(
    async (productId: Id) => {
      const target = items.find((entry) => getProductId(entry.product) === productId);

      try {
        setBusyProductId(productId);
        const result = (await dispatch(removeCartItem(productId) as any).unwrap()) as ThunkResult | undefined;
        toastNotice(result?.notice);

        if (!target) return;

        showUndo({
          title: "Removed from cart",
          name: target.product?.productName || "Item",
          entries: [{ productId, quantity: Number(target.quantity || 1) }],
        });
      } catch (error) {
        const err = error as ThunkError;
        if (err?.loginRequired) {
          Toast.show({ type: "info", text1: "Please login to continue" });
          goLogin(ROUTES.cart);
          return;
        }
        Toast.show({ type: "error", text1: err?.message || "Unable to remove item" });
      } finally {
        setBusyProductId(null);
      }
    },
    [dispatch, items, showUndo],
  );

  // Quantity stepper. Qty 0 => remove.
  const handleQty = useCallback(
    async (productId: Id | undefined, quantity: number) => {
      if (productId == null || quantity < 0) return;

      if (quantity === 0) {
        await removeWithUndo(productId);
        return;
      }

      try {
        setUpdatingProductId(productId);
        const result = (await dispatch(updateCartItem({ productId, quantity })).unwrap()) as
          | ThunkResult
          | undefined;
        toastNotice(result?.notice);
      } catch (error) {
        Toast.show({
          type: "error",
          text1: (error as ThunkError)?.message || "Unable to update item quantity",
        });
      } finally {
        setUpdatingProductId(null);
      }
    },
    [dispatch, removeWithUndo],
  );

  // Clear cart: confirmation modal nahi, seedha clear + Undo bar (poora cart restore ho sakta hai)
  const handleClear = useCallback(async () => {
    if (clearingCart || items.length === 0) return;

    const entries: UndoEntry[] = items
      .map((entry) => ({
        productId: getProductId(entry.product) as Id,
        quantity: Number(entry.quantity || 1),
      }))
      .filter((entry) => entry.productId != null);

    try {
      setClearingCart(true);
      await dispatch(clearCart()).unwrap();

      showUndo({
        title: "Cart cleared",
        name: `${entries.length} ${entries.length === 1 ? "item" : "items"} removed`,
        entries,
      });
    } catch (error) {
      Toast.show({
        type: "error",
        text1: (error as ThunkError)?.message || "Unable to clear cart",
      });
    } finally {
      setClearingCart(false);
    }
  }, [dispatch, items, clearingCart, showUndo]);

  const handleUndo = useCallback(async () => {
    if (!undo || restoring) return;

    if (undoTimer.current) clearTimeout(undoTimer.current);

    const { entries } = undo;
    let failed = 0;

    setRestoring(true);
    for (const entry of entries) {
      try {
        await dispatch(addToCart({ productId: entry.productId, quantity: entry.quantity })).unwrap();
      } catch {
        failed += 1;
      }
    }
    setRestoring(false);
    setUndo(null);

    if (failed === 0) {
      Toast.show({
        type: "success",
        text1: entries.length > 1 ? "Cart restored" : "Item restored to cart",
      });
    } else {
      Toast.show({
        type: "error",
        text1: failed === entries.length ? "Unable to restore" : `${failed} item(s) could not be restored`,
      });
    }
  }, [dispatch, undo, restoring]);

  const handlePlaceOrder = () => {
    if (isLoggedIn) router.push(ROUTES.shipping as Href);
    else goLogin(ROUTES.shipping);
  };

  /* ----- render ----- */

  if (loading) return <CartSkeleton />;

  const hasItems = items.length > 0;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, hasItems && { paddingBottom: STICKY_BAR_SPACE + 16 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.checkoutHeader}>
          <Pressable onPress={goHome} hitSlop={10} style={styles.backButton} accessibilityLabel="Go back">
            <ChevronLeft size={22} color={C.slate800} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.checkoutTitle}>My Cart</Text>
            <Text style={styles.checkoutSub}>
              {totalQty} {totalQty === 1 ? "item" : "items"} • Review and checkout
            </Text>
          </View>
          {hasItems && (
            <Pressable
              onPress={handleClear}
              disabled={clearingCart}
              hitSlop={8}
              style={({ pressed }) => [styles.clearPill, (pressed || clearingCart) && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Clear cart"
            >
              {clearingCart ? (
                <ActivityIndicator size="small" color={C.slate700} />
              ) : (
                <Trash2 size={14} color={C.slate700} />
              )}
              <Text style={styles.clearCartText}>Clear</Text>
            </Pressable>
          )}
        </View>

        {!hasItems ? (
          <EmptyCart onShop={goProducts} />
        ) : (
          <>
            <FadeInUp>
              <DeliveryBanner pricing={pricing} />
            </FadeInUp>

            <ShipmentCard
              items={items}
              totalQty={totalQty}
              busyProductId={busyProductId}
              updatingProductId={updatingProductId}
              onOpen={openProduct}
              onQty={handleQty}
            />

            <OrderSummary
              pricing={pricing}
              containsGift={containsGift}
              onToggleGift={() => setContainsGift((value) => !value)}
            />

            <CartRecommendations cartItems={items} onOpen={openProduct} onBrowseAll={goProducts} />
          </>
        )}
      </ScrollView>

      {hasItems && <StickyCheckout pricing={pricing} onPlaceOrder={handlePlaceOrder} />}

      {undo && (
        <UndoBar
          key={undo.key}
          title={undo.title}
          name={undo.name}
          restoring={restoring}
          bottom={hasItems ? STICKY_BAR_SPACE : 16}
          onUndo={handleUndo}
        />
      )}
    </View>
  );
}

/* =========================================================
   STYLES
========================================================= */

const cardShadow = Platform.select({
  ios: {
    shadowColor: "#0b1b33",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  android: { elevation: 1 },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  content: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 32, gap: 12 },
  pressed: { opacity: 0.88 },
  grayscale: { opacity: 0.55 },

  /* header */
  checkoutHeader: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 2,
    paddingBottom: 4,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: C.slate200,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.white,
  },
  checkoutTitle: { fontSize: 21, fontWeight: "800", color: C.slate900, letterSpacing: -0.4 },
  checkoutSub: { marginTop: 1, fontSize: 12, color: C.slate500 },
  clearPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.slate200,
  },
  clearCartText: { fontSize: 13, fontWeight: "700", color: C.slate700 },

  card: {
    backgroundColor: C.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.slate200,
    padding: 16,
    ...cardShadow,
  },

  /* delivery banner */
  deliveryBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: C.goldSoft,
    borderWidth: 1,
    borderColor: C.goldLine,
  },
  deliveryIcon: {
    height: 40,
    width: 40,
    borderRadius: 20,
    backgroundColor: C.white,
    alignItems: "center",
    justifyContent: "center",
  },
  deliveryTitle: { fontSize: 13, fontWeight: "800", color: C.navy },
  progressTrack: {
    marginTop: 8,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#f1e3b8",
    overflow: "hidden",
  },
  progressFill: { height: "100%", borderRadius: 4, backgroundColor: C.gold },

  /* images */
  imageBox: { backgroundColor: C.slate50, overflow: "hidden" },
  imageFill: { width: "100%", height: "100%" },
  imagePlaceholder: { flex: 1, alignItems: "center", justifyContent: "center" },

  /* shipment card */
  shipHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: C.slate100,
  },
  shipIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: C.goldSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  shipTitle: { fontSize: 17, fontWeight: "800", color: C.slate900, letterSpacing: -0.2 },
  shipSub: { marginTop: 2, fontSize: 12, color: C.slate500 },

  /* cart row (blinkit) */
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: C.slate100 },
  rowImage: { width: 64, height: 64, borderRadius: 12, borderWidth: 1, borderColor: C.slate100 },
  rowInfo: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 14, fontWeight: "700", lineHeight: 19, color: C.slate900 },
  rowBadgeWrap: { marginTop: 4, alignItems: "flex-start" },
  rowNote: { marginTop: 4, fontSize: 11, fontWeight: "700" },

  rowRight: { alignItems: "flex-end", gap: 8 },
  stepper: {
    height: 34,
    minWidth: 88,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 10,
    backgroundColor: C.navy,
    paddingHorizontal: 4,
  },
  stepBtn: { width: 26, height: 30, alignItems: "center", justifyContent: "center" },
  stepValue: { minWidth: 22, alignItems: "center", justifyContent: "center" },
  stepValueText: { fontSize: 15, fontWeight: "800", color: "#fff" },
  rowPriceCol: { alignItems: "flex-end" },
  rowMrp: { fontSize: 12, color: C.slate400, textDecorationLine: "line-through" },
  rowPrice: { fontSize: 15, fontWeight: "800", color: C.slate900 },

  /* undo bar */
  undoBar: {
    position: "absolute",
    left: 12,
    right: 12,
    borderRadius: 18,
    backgroundColor: C.slate900,
    overflow: "hidden",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.25,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
      },
      android: { elevation: 12 },
    }),
  },
  undoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  undoIcon: {
    height: 34,
    width: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  undoTitle: { fontSize: 13, fontWeight: "800", color: "#fff" },
  undoName: { marginTop: 1, fontSize: 12, color: "rgba(255,255,255,0.7)" },
  undoBtn: {
    minWidth: 78,
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: C.gold,
  },
  undoBtnText: { fontSize: 13, fontWeight: "800", color: C.navy },
  undoTrack: { height: 3, backgroundColor: "rgba(255,255,255,0.12)" },
  undoFill: { height: "100%", backgroundColor: C.goldBright },

  /* bill details */
  summaryBody: { padding: 16 },
  summaryLabel: { fontSize: 16, fontWeight: "800", color: C.slate900 },
  priceRows: { marginTop: 14, gap: 12 },
  priceRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 },
  priceRowLabel: { fontSize: 14, color: C.slate600 },
  priceRowValue: { fontSize: 14, fontWeight: "700", color: C.slate900 },
  dashed: {
    marginVertical: 14,
    borderTopWidth: 1,
    borderStyle: "dashed",
    borderColor: C.slate200,
  },
  totalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  totalLabel: { fontSize: 16, fontWeight: "800", color: C.slate900 },
  totalValue: { fontSize: 20, fontWeight: "800", color: C.navy, letterSpacing: -0.4 },
  saveBanner: {
    marginTop: 14,
    borderRadius: 12,
    backgroundColor: C.goldSoft,
    borderWidth: 1,
    borderColor: C.goldLine,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    fontWeight: "700",
    color: C.goldDark,
    overflow: "hidden",
  },
  warnBanner: {
    marginTop: 10,
    borderRadius: 12,
    backgroundColor: C.rose50,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 12,
    fontWeight: "600",
    color: C.rose700,
    overflow: "hidden",
  },
  giftRow: {
    marginTop: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: C.slate200,
    backgroundColor: C.slate50,
    padding: 12,
  },
  giftRowOn: { borderColor: C.goldLine, backgroundColor: C.goldSoft },
  checkbox: {
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: C.slate300,
    backgroundColor: C.white,
  },
  checkboxOn: { backgroundColor: C.navy, borderColor: C.navy },
  giftText: { fontSize: 14, fontWeight: "600", color: C.slate700 },
  trustRow: { marginTop: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  trustText: { fontSize: 12, color: C.slate500 },

  /* sticky checkout */
  sticky: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: C.white,
    borderTopWidth: 1,
    borderTopColor: C.slate200,
    ...Platform.select({
      ios: {
        shadowColor: "#0b1b33",
        shadowOpacity: 0.08,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: -3 },
      },
      android: { elevation: 10 },
    }),
  },
  placeOrder: {
    height: 58,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    borderRadius: 16,
    backgroundColor: C.navy,
  },
  placeOrderDisabled: { backgroundColor: "#c9c5b8" },
  placeTotal: { fontSize: 18, fontWeight: "800", color: "#fff", letterSpacing: -0.3 },
  placeTotalLabel: { marginTop: 1, fontSize: 10, fontWeight: "800", letterSpacing: 0.8, color: C.goldBright },
  placeRight: { flexDirection: "row", alignItems: "center", gap: 4 },
  placeOrderText: { fontSize: 17, fontWeight: "800", color: "#fff" },

  /* similar products */
  recHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  recHeaderIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: C.navy,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: C.navy,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 4,
  },
  recEyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.4, color: C.goldDark },
  recTitle: { marginTop: 2, fontSize: 19, fontWeight: "800", color: C.slate900, letterSpacing: -0.3 },
  recSub: { paddingHorizontal: 16, paddingTop: 8, fontSize: 12, color: C.slate500 },
  browseAll: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: C.goldSoft,
    borderWidth: 1,
    borderColor: C.goldLine,
  },
  browseAllText: { fontSize: 12, fontWeight: "800", color: C.goldDark },
  recGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: REC_GAP,
    rowGap: REC_ROW_GAP,
    paddingHorizontal: REC_PAD,
    paddingTop: 14,
    paddingBottom: 20,
  },
  recSkelRow: { flexDirection: "row", gap: REC_GAP, paddingHorizontal: REC_PAD, paddingTop: 14, paddingBottom: 18 },
  recSkel: { height: 230, borderRadius: 14, backgroundColor: C.slate100 },

  recCard: { backgroundColor: "transparent" },
  recBoxOuter: { position: "relative" },
  recImageBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BK.boxBorder,
    backgroundColor: BK.boxBg,
    overflow: "hidden",
  },
  recImageArea: { aspectRatio: 1, backgroundColor: BK.boxBg, padding: 6 },
  recImage: { width: "100%", height: "100%", backgroundColor: "transparent" },
  recOosOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.72)",
  },
  recOosPill: {
    borderRadius: 999,
    backgroundColor: "rgba(11,27,51,0.9)",
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  recOosText: { fontSize: 9, fontWeight: "700", color: "#fff" },
  recUnitStrip: {
    height: 32,
    justifyContent: "center",
    paddingLeft: 6,
    paddingRight: 52,
    backgroundColor: BK.stripBg,
    borderTopWidth: 1,
    borderTopColor: BK.boxBorder,
  },

  recAddBtn: {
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
    borderColor: BK.gold,
    backgroundColor: BK.goldBg,
  },
  recAddText: { fontSize: 12, fontWeight: "800", color: BK.goldText, letterSpacing: 0.3 },
  recAddBtnPressed: { backgroundColor: BK.goldPressed },
  recAddBtnDisabled: { borderColor: C.slate200, backgroundColor: "#f4f2ec" },

  recStepperWrap: { position: "absolute", right: -3, bottom: -9 },
  recStepper: {
    height: 30,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 9,
    borderWidth: 1.4,
    borderColor: BK.gold,
    backgroundColor: BK.gold,
    overflow: "hidden",
  },
  recStepBtn: { width: 22, height: "100%", alignItems: "center", justifyContent: "center" },
  recStepBtnDisabled: { opacity: 0.4 },
  recStepValue: { minWidth: 20, alignItems: "center", justifyContent: "center" },
  recStepValueText: { fontSize: 12.5, fontWeight: "800", color: "#fff" },

  recBody: { paddingHorizontal: 1, paddingTop: 16 },
  recPriceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 5 },
  recPrice: { fontSize: 16, fontWeight: "800", color: C.slate900 },
  recMrp: { fontSize: 11, color: C.slate500, textDecorationLine: "line-through" },
  recOffWrap: {
    alignSelf: "flex-start",
    marginTop: 3,
    borderBottomWidth: 1,
    borderBottomColor: BK.offText,
    borderStyle: "dashed",
  },
  recOffText: { fontSize: 10.5, fontWeight: "700", color: BK.offText },
  recName: {
    marginTop: 4,
    minHeight: 32,
    fontSize: 12.5,
    fontWeight: "500",
    lineHeight: 16,
    color: C.slate900,
  },
  recRatingLine: { marginTop: 6, flexDirection: "row", alignItems: "center", gap: 4 },
  recReviews: { fontSize: 10.5, fontWeight: "500", color: C.slate500 },

  /* compact empty cart state; no enclosing card */
  emptyState: {
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 42,
    paddingBottom: 30,
  },
  emptyIcon: {
    width: 88,
    height: 88,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 44,
    backgroundColor: C.goldSoft,
    borderWidth: 1,
    borderColor: C.goldLine,
  },
  emptyTitle: {
    marginTop: 20,
    fontSize: 22,
    fontWeight: "800",
    textAlign: "center",
    color: C.slate900,
    letterSpacing: -0.35,
  },
  emptyText: {
    marginTop: 8,
    maxWidth: 330,
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
    color: C.slate500,
  },
  emptyBtn: {
    marginTop: 22,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 24,
    borderRadius: 15,
    backgroundColor: C.navy,
  },
  emptyBtnText: { fontSize: 15, fontWeight: "800", color: "#fff" },

  /* skeleton */
  skel: { borderRadius: 18, backgroundColor: "#ece8dc" },
});

