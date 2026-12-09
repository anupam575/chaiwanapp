import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  ToastAndroid,
  View,
  useWindowDimensions,
} from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialIcons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useDispatch, useSelector } from "react-redux";

import {
  fetchProduct,
  clearProduct,
} from "../../../redux/slices/productSlice";
import {
  addToCart,
  updateCartItem,
  removeCartItem,
  fetchCart,
  type CartAnimationOrigin,
} from "../../../redux/slices/cartSlice";
import {
  fetchWishlist,
  addToWishlist,
  removeFromWishlist,
} from "../../../redux/slices/wishlistSlice";
import ReviewSection from "../../../components/section/ReviewSection";
import ProductQuantityBadge from "../../../components/section/ProductQuantityBadge";
import FloatingCartBar from "../../../components/section/FloatingCartBar";
import { recordProductView } from "../../../components/section/recommendations";
import API from "../../../utils/axiosInstance";
import type { AppDispatch, RootState } from "../../../redux/store";
import type { ProductQuantitySource } from "../../../utils/productQuantity";

/* =========================================================
   CONFIG
========================================================= */

// .env: EXPO_PUBLIC_API_URL=https://ecomapi.disgenservices.in/api/v1
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
// Images server root se aati hain (/api/v1 ke bina)
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

const ROUTES = {
  home: "/",
  // Shop tab: src/app/(app)/(tabs)/shop.tsx
  products: "/(app)/(tabs)/shop",
  cart: "/cart",
  login: "/auth/login",
  product: (id: string | number) => `/product/${id}`,
} as const;

// Trust strip — apni store policy ke hisaab se edit ya remove kar lena
const TRUST_ITEMS: { icon: keyof typeof MaterialIcons.glyphMap; label: string }[] = [
  { icon: "verified-user", label: "Secure payment" },
  { icon: "local-shipping", label: "Fast delivery" },
  { icon: "autorenew", label: "Easy returns" },
];

/**
 * CHAI-WAN logo palette: black wordmark + gold emblem on white.
 * (Key names `brand*` purane hi rakhe hain taaki styles me kuch aur na badalna pade.)
 */
const C = {
  bg: "#f7f6f2",
  white: "#ffffff",
  line: "#ece8df",
  ink: "#111111", // logo black
  slate50: "#f8fafc",
  slate100: "#f1f5f9",
  slate200: "#e2e8f0",
  slate300: "#cbd5e1",
  slate400: "#94a3b8",
  slate500: "#64748b",
  slate600: "#475569",
  slate700: "#334155",
  slate800: "#1e293b",
  slate900: "#0f172a",
  brand700: "#7a5a08", // dark gold (text on light gold)
  brand600: "#b8860b", // logo gold
  brand100: "#f6e9c3",
  brand50: "#fcf7e8",
  brand200: "#e8d49a",
  rose500: "#f43f5e",
  rose600: "#e11d48",
  rose50: "#fff1f2",
  amber700: "#b45309",
  amber50: "#fffbeb",
  gold: "#c9971c",
};

// Blinkit-style colors for similar-product cards
const BK = {
  green: "#b8860b", // ADD button border / stepper background (logo gold)
  greenText: "#7a5a08", // ADD button text (dark gold)
  greenBg: "#fbf4e3", // ADD button background (cream)
  offText: "#a67c1a", // "₹xx OFF" text + dashed underline
  star: "#f5b50a",
  boxBorder: "#e9e5da",
  imageBg: "#ffffff",
  stripBg: "#f6f3ea",
};

/* =========================================================
   TYPES
========================================================= */

type ImageLike = string | { url?: string } | null | undefined;

interface NamedItem {
  name?: string;
}

interface ProductData extends ProductQuantitySource {
  id: string | number;
  productName?: string;
  shortDescription?: string;
  description?: string;
  mainImage?: ImageLike;
  images?: ImageLike[];
  thumbnails?: ImageLike[];
  thumbnail?: { url?: string } | null;
  brands?: NamedItem[];
  categories?: NamedItem[];
  ratings?: number | string;
  numOfReviews?: number | string;
  isAvailable?: boolean;
  visibility?: string;
  status?: string;
  approvalStatus?: string;
  partnerId?: number | string | null;
  createdAt?: string;
  updatedAt?: string;
  virtual?: boolean;
  downloadable?: boolean;
  attributes?: {
    id?: number | string;
    name?: string;
    visible?: boolean;
    values?: { value?: string }[];
  }[];
  banner?: ImageLike | { url?: string } | null;
  reviews?: unknown[];
  general?: ProductQuantitySource["general"] & {
    regularPrice?: number | string;
    salePrice?: number | string;
    hsnCode?: string;
    taxStatus?: string;
    taxClass?: string;
    productType?: string;
    virtual?: boolean;
    downloadable?: boolean;
  };
  inventory?: {
    currentStock?: number | string;
    initialStock?: number | string;
    lowStockAlert?: number | string;
    manageStock?: boolean;
    stockStatus?: string;
    maxQuantityPerCustomer?: number | string | null;
    sku?: string;
    barcode?: string;
    unit?: string;
    soldIndividually?: boolean;
  } | null;
  shipping?: {
    weight?: number | string | null;
    weightUnit?: string | null;
    shippingClass?: string;
    dimensions?: {
      length?: number | string;
      width?: number | string;
      height?: number | string;
    } | null;
  } | null;
}

type TabId = "overview" | "specifications" | "tax" | "reviews";
type Row = [string, string | null | undefined];
type IconName = keyof typeof MaterialIcons.glyphMap;

/* =========================================================
   HELPERS
========================================================= */

const showToast = (message: string) => {
  if (Platform.OS === "android") ToastAndroid.show(message, ToastAndroid.SHORT);
  else Alert.alert(message);
};

const getImageUrl = (image: ImageLike): string => {
  if (!image) return "";
  // `images` entries are objects ({ url }), `mainImage`/`thumbnails` are strings
  const value = typeof image === "object" ? image?.url : image;
  if (!value || typeof value !== "string") return "";

  if (/^(https?:|data:)/i.test(value)) return value;
  return `${IMAGE_BASE}${value.startsWith("/") ? "" : "/"}${value}`;
};

const formatPrice = (value: number | string | undefined) =>
  Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

// Wishlist items can be plain ids or full product objects; normalise to string
const getWishlistItemId = (item: unknown): string => {
  const raw =
    typeof item === "object" && item !== null
      ? (item as any)?.id ?? (item as any)?.productId ?? (item as any)?._id
      : item;
  return raw !== undefined && raw !== null ? String(raw) : "";
};

const titleCase = (s: string) =>
  s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const hasValue = (rows: Row[]) => rows.some(([, value]) => !!value);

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

const noticeText = (notice: any): string | null => {
  if (!notice) return null;
  return typeof notice === "string" ? notice : notice?.message || null;
};

/* =========================================================
   MAIN SCREEN
========================================================= */

export default function ProductDetails() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const [similarGridWidth, setSimilarGridWidth] = useState(0);
  // grid: paddingHorizontal 16*2, 2 gaps of 10
  const similarCardWidth = Math.floor(((similarGridWidth || screenWidth) - 32 - 20) / 3);

  const { product, loading, error } = useSelector(
    (state: RootState) => (state as any).product,
  ) as { product: ProductData | null; loading: boolean; error: unknown };

  const { isAuthenticated } = useSelector(
    (state: RootState) => (state as any).auth || {},
  ) as { isAuthenticated?: boolean };

  const wishlistItems = useSelector(
    (state: RootState) => (state as any).wishlist?.items || [],
  ) as unknown[];

  const wishlistIdSet = useMemo(
    () => new Set(wishlistItems.map(getWishlistItemId).filter(Boolean)),
    [wishlistItems],
  );

  /* ---------- cart (cartSlice: state.cart.cart.items = ACTIVE items) ---------- */
  const cartItems = useSelector((state: any) => state.cart?.cart?.items);

  // Cart me kuch hai? (floating "View cart" bar ke liye neeche extra jagah chahiye)
  const hasCartItems = Array.isArray(cartItems) && cartItems.length > 0;

  // productId -> cart me kitni quantity hai
  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!Array.isArray(cartItems)) return map;
    cartItems.forEach((item: any) => {
      const itemId = cartItemProductId(item);
      if (!itemId) return;
      map.set(itemId, (map.get(itemId) || 0) + Number(item?.quantity ?? 0));
    });
    return map;
  }, [cartItems]);

  const [mainImage, setMainImage] = useState("");
  const mainImageRef = useRef<View>(null);
  // Local quantity — sirf tab use hota hai jab product abhi cart me NAHI hai
  const [quantity, setQuantity] = useState(1);
  const [addingToCart, setAddingToCart] = useState(false);
  // Bottom stepper se cart update/remove chal raha hai (spinner + double-tap block)
  const [updatingMain, setUpdatingMain] = useState(false);
  const [wishlistProcessing, setWishlistProcessing] = useState(false);
  const [selectedTab, setSelectedTab] = useState<TabId>("overview");
  const [similarResult, setSimilarResult] = useState<{
    seedId: string;
    products: ProductData[];
  }>({ seedId: "", products: [] });
  // Jis similar product pe add/update chal raha hai (spinner + double-tap block)
  const [addingSimilarId, setAddingSimilarId] = useState<string | null>(null);
  const [reviewSummary, setReviewSummary] = useState<{
    average: number;
    total: number;
  } | null>(null);

  // Stable reference so ReviewSection doesn't refetch in a loop
  const handleReviewSummaryUpdate = useCallback(
    (average: number, total: number) => {
      setReviewSummary((prev) =>
        prev && prev.average === average && prev.total === total
          ? prev
          : { average, total },
      );
    },
    [],
  );

  /* CART FETCH — pehle se cart me jo items hain unka stepper bhi dikhe */
  useEffect(() => {
    dispatch(fetchCart() as any);
  }, [dispatch]);

  /* FETCH PRODUCT */
  useEffect(() => {
    if (!id) return;

    (dispatch(fetchProduct(id) as any) as any)
      .unwrap()
      .then((data: any) => {
        const resolved: ProductData = data?.product || data;
        recordProductView(resolved?.id ?? id);

        const image =
          resolved?.mainImage || resolved?.images?.[0] || resolved?.thumbnails?.[0];
        setMainImage(getImageUrl(image));
      })
      .catch((e: any) => showToast(e?.message || "Failed to fetch product"));

    setReviewSummary(null);
    setQuantity(1);

    return () => {
      dispatch(clearProduct() as any);
    };
  }, [id, dispatch]);

  /* SIMILAR PRODUCTS */
  useEffect(() => {
    const seedId = product?.id;
    if (!seedId) return;

    const controller = new AbortController();
    API.get(`/product/similar?ids=${encodeURIComponent(String(seedId))}&limit=8`, {
      signal: controller.signal,
    })
      .then(({ data }: any) => {
        setSimilarResult({
          seedId: String(seedId),
          products: Array.isArray(data?.products) ? data.products : [],
        });
      })
      .catch((e: any) => {
        if (!controller.signal.aborted) {
          console.error("Unable to load similar products:", e?.message || e);
          setSimilarResult({ seedId: String(seedId), products: [] });
        }
      });

    return () => controller.abort();
  }, [product?.id]);

  /* WISHLIST FETCH */
  useEffect(() => {
    if (isAuthenticated) dispatch(fetchWishlist() as any);
  }, [dispatch, isAuthenticated]);

  /* DERIVED DATA */
  const productImages = useMemo(() => {
    if (!product) return [];
    const values = [
      product.mainImage,
      ...(Array.isArray(product.images) ? product.images : []),
      ...(Array.isArray(product.thumbnails) ? product.thumbnails : []),
      product.banner,
    ]
      .filter(Boolean)
      .map(getImageUrl)
      .filter(Boolean);
    return [...new Set(values)];
  }, [product]);

  const activeImageIndex = Math.max(0, productImages.indexOf(mainImage));

  const regularPrice = Number(product?.general?.regularPrice || 0);
  const salePrice = Number(product?.general?.salePrice || 0);
  const finalPrice =
    salePrice > 0 && salePrice < regularPrice ? salePrice : regularPrice;
  const discountPercentage =
    regularPrice > finalPrice
      ? Math.round(((regularPrice - finalPrice) / regularPrice) * 100)
      : 0;
  const savedAmount = regularPrice > finalPrice ? regularPrice - finalPrice : 0;

  const rating = Number(reviewSummary?.average ?? product?.ratings ?? 0);
  const reviewCount = Number(reviewSummary?.total ?? product?.numOfReviews ?? 0);

  // Live stock (currentStock, not initialStock)
  const availableStock = Number(product?.inventory?.currentStock || 0);
  const lowStockAlert = Number(product?.inventory?.lowStockAlert || 0);
  const isStockTracked =
    !!product?.inventory?.manageStock &&
    product?.inventory?.stockStatus !== "backorder";

  const baseAvailable =
    typeof product?.isAvailable === "boolean"
      ? product.isAvailable
      : product?.inventory?.stockStatus
        ? product.inventory.stockStatus === "in_stock"
        : availableStock > 0;

  const isAvailable = baseAvailable && (!isStockTracked || availableStock > 0);

  const isLowStock =
    isAvailable &&
    isStockTracked &&
    lowStockAlert > 0 &&
    availableStock > 0 &&
    availableStock <= lowStockAlert;

  // Stock + per-customer limit (backend jaisa). Infinity = no limit.
  const maxQtyLimit = getMaxQty(product);
  const maxQuantity: number =
    maxQtyLimit !== null && maxQtyLimit > 0 ? maxQtyLimit : Infinity;

  // Is product ki cart me abhi kitni quantity hai (cart slice se, live)
  const mainCartQty =
    product?.id !== undefined && product?.id !== null
      ? cartQtyMap.get(String(product.id)) || 0
      : 0;
  const inCart = mainCartQty > 0;
  // Bottom bar pe jo quantity dikhani hai: cart me hai to cart wali, warna local
  const displayQty = inCart ? mainCartQty : quantity;

  // Sab kuch product data se; data na ho to wo hissa dikhega hi nahi
  const productName = product?.productName || "";
  const shortText = product?.shortDescription || product?.description || "";
  const longText = product?.description || product?.shortDescription || "";

  const sku = product?.inventory?.sku || "";
  const brandNames =
    product?.brands?.map((b) => b?.name).filter(Boolean).join(", ") || "";
  const categoryNames =
    product?.categories?.map((c) => c?.name).filter(Boolean).join(", ") || "";
  const attributeRows: Row[] = [];
  (product?.attributes || []).forEach((attribute) => {
    const values = (attribute?.values || []).map((item) => item?.value).filter(Boolean);
    if (!attribute?.name || values.length === 0) return;
    attributeRows.push([attribute.name, values.join(", ")]);
  });
  const dimensions = product?.shipping?.dimensions;
  const dimensionsText = dimensions && [dimensions.length, dimensions.width, dimensions.height].some((value) => value !== undefined && value !== null && value !== "")
    ? `${dimensions.length ?? "—"} × ${dimensions.width ?? "—"} × ${dimensions.height ?? "—"} cm`
    : null;

  const totalPrice = finalPrice * displayQty;

  const isWishlisted =
    product?.id !== undefined && product?.id !== null
      ? wishlistIdSet.has(String(product.id))
      : false;

  const stockStatusLabel = !isAvailable
    ? "Out of stock"
    : isLowStock
      ? "Low stock"
      : product?.inventory?.stockStatus
        ? titleCase(product.inventory.stockStatus)
        : "In stock";

  const specRows: Row[] = [
    ["Product Name", productName],
    ["Brand", brandNames],
    ["Category", categoryNames],
    ["SKU", sku],
    ["Barcode", product?.inventory?.barcode],
    ["Unit", product?.inventory?.unit ? product.inventory.unit.toUpperCase() : null],
    ["Stock Status", stockStatusLabel],
    ["Stock Managed", product?.inventory?.manageStock === undefined ? null : product.inventory.manageStock ? "Yes" : "No"],
    ["Available Quantity", isStockTracked ? `${availableStock} ${product?.inventory?.unit || "units"}` : null],
    ["Initial Stock", product?.inventory?.initialStock !== undefined ? `${product.inventory.initialStock} ${product?.inventory?.unit || "units"}` : null],
    ["Sold Individually", product?.inventory?.soldIndividually === undefined ? null : product.inventory.soldIndividually ? "Yes" : "No"],
    [
      "Weight",
      Number(product?.shipping?.weight) > 0
        ? `${product?.shipping?.weight}${product?.shipping?.weightUnit ? ` ${product.shipping.weightUnit}` : ""}`
        : null,
    ],
    ["Dimensions (L × W × H)", dimensionsText],
    [
      "Shipping Class",
      product?.shipping?.shippingClass ? titleCase(product.shipping.shippingClass) : null,
    ],
    ["Product Type", product?.general?.productType ? titleCase(product.general.productType) : null],
    ["Virtual", product?.general?.virtual === undefined ? null : product.general.virtual ? "Yes" : "No"],
    ["Downloadable", product?.general?.downloadable === undefined ? null : product.general.downloadable ? "Yes" : "No"],
    ["Visibility", product?.visibility ? titleCase(product.visibility) : null],
    ["Publication Status", product?.status ? titleCase(product.status) : null],
    ["Approval Status", product?.approvalStatus ? titleCase(product.approvalStatus) : null],
    ...attributeRows,
  ];

  const taxStatus = product?.general?.taxStatus;
  const taxRows: Row[] = [
    ["Tax Status", taxStatus && taxStatus !== "none" ? titleCase(taxStatus) : null],
    ["Tax Class", product?.general?.taxClass ? titleCase(product.general.taxClass) : null],
    ["HSN Code", product?.general?.hsnCode],
  ];

  const tabs: [TabId, string][] = [
    ["overview", "Overview"],
    ["specifications", "Specifications"],
    ...(hasValue(taxRows) ? ([["tax", "Tax Details"]] as [TabId, string][]) : []),
    ["reviews", `Reviews (${reviewCount})`],
  ];
  const activeTab: TabId = tabs.some(([value]) => value === selectedTab)
    ? selectedTab
    : "overview";

  // Cap local quantity automatically when stock drops
  useEffect(() => {
    if (Number.isFinite(maxQuantity) && quantity > maxQuantity) {
      setQuantity(maxQuantity);
    }
  }, [maxQuantity, quantity]);

  /* ACTIONS */
  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(ROUTES.products as Href);
  };

  const measureMainImage = (): Promise<CartAnimationOrigin | undefined> =>
    new Promise((resolve) => {
      if (!mainImageRef.current) {
        resolve(undefined);
        return;
      }
      mainImageRef.current.measureInWindow((x, y, width, height) => {
        resolve({ x, y, width, height, imageUrl: mainImage || undefined, productName });
      });
    });

  const addCurrentToCart = async (animationOrigin?: CartAnimationOrigin): Promise<boolean> => {
    if (!product?.id || !isAvailable) return false;

    if (quantity > maxQuantity) {
      showToast(`Only ${maxQuantity} units available`);
      setQuantity(maxQuantity);
      return false;
    }

    try {
      setAddingToCart(true);
      const res: any = await (
        dispatch(addToCart({ productId: product.id, quantity, animationOrigin }) as any) as any
      ).unwrap();
      // Backend limit/stock cap hone par `notice` bhejta hai
      const notice = noticeText(res?.notice);
      if (notice) showToast(notice);
      return true;
    } catch (e: any) {
      showToast(
        typeof e === "string" ? e : e?.message || "Failed to add product to cart",
      );
      return false;
    } finally {
      setAddingToCart(false);
    }
  };

  const handleAddToCart = async () => {
    // Already cart me hai => button "Go to Cart" ban chuka hai
    if (inCart) {
      router.push(ROUTES.cart as Href);
      return;
    }
    const animationOrigin = await measureMainImage();
    await addCurrentToCart(animationOrigin);
  };

  const handleBuyNow = async () => {
    // Already cart me hai => seedha cart page (dobara add nahi karte)
    if (inCart) {
      router.push(ROUTES.cart as Href);
      return;
    }
    const animationOrigin = await measureMainImage();
    if (await addCurrentToCart(animationOrigin)) router.push(ROUTES.cart as Href);
  };

  // Bottom stepper (product cart me hai): absolute quantity bhejte hain
  // (backend updateCartItem delta nahi leta). quantity 0 => item cart se remove.
  const handleMainQty = async (nextQty: number) => {
    if (!product?.id || nextQty < 0 || updatingMain) return;

    if (nextQty > mainCartQty && Number.isFinite(maxQuantity) && nextQty > maxQuantity) {
      showToast(
        maxQuantity === getMaxPerCustomer(product)
          ? `This item has a limit of ${maxQuantity} per customer.`
          : `Only ${maxQuantity} left in stock.`,
      );
      return;
    }

    try {
      setUpdatingMain(true);
      if (nextQty === 0) {
        await (dispatch(removeCartItem(product.id as any) as any) as any).unwrap();
        setQuantity(1); // cart se hat gaya => local selector 1 se shuru
      } else {
        const res: any = await (
          dispatch(updateCartItem({ productId: product.id as any, quantity: nextQty }) as any) as any
        ).unwrap();
        const notice = noticeText(res?.notice);
        if (notice) showToast(notice);
      }
    } catch (e: any) {
      showToast(
        typeof e === "string" ? e : e?.message || "Couldn't update cart. Try again.",
      );
    } finally {
      setUpdatingMain(false);
    }
  };

  // Similar card ADD: cart me 1 quantity. Uske baad card pe stepper dikhega (cartQtyMap se).
  const handleAddSimilarToCart = async (
    similar: ProductData,
    animationOrigin?: CartAnimationOrigin,
  ) => {
    const similarId = similar?.id;
    if (!similarId || addingSimilarId) return;

    // Backend jaisa stock check — out of stock cart me nahi jayega
    const stock = getAvailableStock(similar);
    if (stock !== null && stock <= 0) {
      showToast("This product is currently out of stock");
      return;
    }

    try {
      setAddingSimilarId(String(similarId));
      const res: any = await (
        dispatch(addToCart({ productId: similarId, quantity: 1, animationOrigin }) as any) as any
      ).unwrap();
      // Backend limit/stock cap hone par `notice` bhejta hai
      const notice = noticeText(res?.notice);
      if (notice) showToast(notice);
    } catch (e: any) {
      showToast(e?.message || "Unable to add this product");
    } finally {
      setAddingSimilarId(null);
    }
  };

  // Similar card stepper: absolute quantity bhejte hain (backend updateCartItem delta nahi leta).
  // quantity 0 => item cart se remove.
  const handleSimilarQty = async (similar: ProductData, nextQty: number) => {
    const similarId = similar?.id;
    if (!similarId || nextQty < 0 || addingSimilarId) return;

    const maxQty = getMaxQty(similar);
    if (maxQty !== null && nextQty > maxQty) {
      showToast(
        maxQty === getMaxPerCustomer(similar)
          ? `This item has a limit of ${maxQty} per customer.`
          : `Only ${maxQty} left in stock.`,
      );
      return;
    }

    try {
      setAddingSimilarId(String(similarId));
      if (nextQty === 0) {
        await (dispatch(removeCartItem(similarId as any) as any) as any).unwrap();
      } else {
        const res: any = await (
          dispatch(updateCartItem({ productId: similarId as any, quantity: nextQty }) as any) as any
        ).unwrap();
        const notice = noticeText(res?.notice);
        if (notice) showToast(notice);
      }
    } catch (e: any) {
      showToast(
        typeof e === "string" ? e : e?.message || "Couldn't update cart. Try again.",
      );
    } finally {
      setAddingSimilarId(null);
    }
  };

  const handleToggleWishlist = async () => {
    if (!isAuthenticated) {
      showToast("Please sign in to use your wishlist.");
      router.push(ROUTES.login as Href);
      return;
    }
    if (!product?.id || wishlistProcessing) return;

    try {
      setWishlistProcessing(true);
      if (isWishlisted) {
        await (dispatch(removeFromWishlist(product.id) as any) as any).unwrap();
        showToast("Removed from wishlist");
      } else {
        await (dispatch(addToWishlist(product.id) as any) as any).unwrap();
        showToast("Added to wishlist");
      }
    } catch (e: any) {
      showToast(typeof e === "string" ? e : "Unable to update wishlist");
    } finally {
      setWishlistProcessing(false);
    }
  };

  const copySku = async () => {
    if (!sku) return;
    try {
      await Clipboard.setStringAsync(sku);
      showToast("SKU copied");
    } catch {
      showToast("Unable to copy SKU");
    }
  };

  const handleShare = async () => {
    try {
      // Website / deep link ho to message me yahan jod do
      await Share.share({
        title: productName,
        message: `${productName} - ₹${formatPrice(finalPrice)}`,
      });
    } catch {
      // user cancelled
    }
  };

  /* STATES */
  if (loading) return <ProductDetailsSkeleton />;

  if (error || !product) {
    return (
      <View style={styles.errorWrap}>
        <View style={[styles.card, styles.errorCard]}>
          <View style={styles.errorIconWrap}>
            <MaterialIcons name="error-outline" size={40} color={C.rose500} />
          </View>
          <Text style={styles.errorTitle}>Product unavailable</Text>
          <Text style={styles.errorText}>
            {typeof error === "string" ? error : "This product could not be loaded."}
          </Text>
          <Pressable
            onPress={() => router.push(ROUTES.products as Href)}
            style={[styles.btn, styles.btnPrimary, { marginTop: 20, alignSelf: "stretch" }]}
          >
            <Text style={styles.btnPrimaryText}>Browse products</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const imageHeight = Math.min(screenWidth - 24, 400);
  // Sticky bottom bar (qty + Add to Cart / Buy Now) ki approx height
  const bottomBarHeight = 132 + insets.bottom;
  // Floating "View cart" bar (~64px) is sticky bar ke upar baithta hai
  const cartBarSpace = hasCartItems ? 72 : 0;

  const minusDisabled = inCart ? updatingMain : quantity <= 1;
  const plusDisabled = inCart
    ? updatingMain || displayQty >= maxQuantity
    : quantity >= maxQuantity;

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      {/* TOP BAR */}
      <View style={styles.topBar}>
        <Pressable
          onPress={handleBack}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <MaterialIcons name="arrow-back" size={22} color={C.slate800} />
        </Pressable>

        <View style={styles.topBarCenter}>
          <Text style={styles.topBarTitle} numberOfLines={1}>
            {productName || "Product details"}
          </Text>
          {!!categoryNames && (
            <Text style={styles.topBarSub} numberOfLines={1}>
              {categoryNames}
            </Text>
          )}
        </View>

        <Pressable
          onPress={handleShare}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Share product"
        >
          <MaterialIcons name="share" size={20} color={C.slate800} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          padding: 12,
          paddingBottom: bottomBarHeight + cartBarSpace + 16,
        }}
      >
        {/* GALLERY */}
        <View style={styles.card}>
          <View
            ref={mainImageRef}
            collapsable={false}
            style={[styles.mainImageBox, { height: imageHeight }]}
          >
            {discountPercentage > 0 && (
              <View style={styles.saveTag}>
                <MaterialIcons name="local-offer" size={12} color="#fff" />
                <Text style={styles.saveTagText}>{discountPercentage}% OFF</Text>
              </View>
            )}

            <Pressable
              onPress={handleToggleWishlist}
              disabled={wishlistProcessing}
              accessibilityRole="button"
              accessibilityLabel={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
              style={[styles.heartBtn, wishlistProcessing && { opacity: 0.6 }]}
            >
              <MaterialIcons
                name={isWishlisted ? "favorite" : "favorite-border"}
                size={22}
                color={isWishlisted ? C.rose500 : C.slate500}
              />
            </Pressable>

            {mainImage ? (
              <Image
                source={{ uri: mainImage }}
                onError={() => setMainImage("")}
                resizeMode="contain"
                style={styles.mainImage}
                accessibilityLabel={productName}
              />
            ) : (
              <ImagePlaceholder size={64} />
            )}

            {productImages.length > 1 && (
              <View style={styles.imgCounter}>
                <Text style={styles.imgCounterText}>
                  {activeImageIndex + 1} / {productImages.length}
                </Text>
              </View>
            )}
          </View>

          {productImages.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingTop: 12 }}
            >
              {productImages.map((image, index) => (
                <ThumbnailButton
                  key={`${image}-${index}`}
                  image={image}
                  index={index}
                  active={mainImage === image}
                  onPress={() => setMainImage(image)}
                />
              ))}
            </ScrollView>
          )}
        </View>

        {/* PRODUCT INFO */}
        <View style={[styles.card, { marginTop: 12 }]}>
          {!!brandNames && (
            <View style={styles.brandPill}>
              <Text style={styles.brandPillText}>{brandNames}</Text>
            </View>
          )}

          <Text style={styles.title}>{productName}</Text>

          <View style={styles.ratingRow}>
            <View style={styles.ratingChip}>
              <Text style={styles.ratingChipText}>{rating.toFixed(1)}</Text>
              <MaterialIcons name="star" size={13} color="#fff" />
            </View>
            <Text style={styles.ratingMeta}>
              {reviewCount.toLocaleString("en-IN")} {reviewCount === 1 ? "review" : "reviews"}
            </Text>
          </View>

          {/* PRICE BLOCK */}
          <View style={styles.priceBox}>
            <View style={styles.priceRow}>
              <Text style={styles.price}>₹{formatPrice(finalPrice)}</Text>
              {regularPrice > finalPrice && (
                <Text style={styles.priceStrike}>₹{formatPrice(regularPrice)}</Text>
              )}
              {discountPercentage > 0 && (
                <View style={styles.offPill}>
                  <Text style={styles.offPillText}>{discountPercentage}% OFF</Text>
                </View>
              )}
            </View>
            {savedAmount > 0 && (
              <Text style={styles.priceSaved}>
                You save ₹{formatPrice(savedAmount)} on this product
              </Text>
            )}
          </View>

          <ProductQuantityBadge product={product} style={{ marginTop: 12 }} />

          {!!shortText && <Text style={styles.desc}>{shortText}</Text>}

          {/* STOCK STATUS */}
          <View style={styles.stockRow}>
            {isAvailable ? (
              <>
                <View style={[styles.stockChip, styles.stockOk]}>
                  <MaterialIcons name="check-circle" size={17} color={C.brand700} />
                  <Text style={[styles.stockText, { color: C.brand700 }]}>
                    In stock
                    {isStockTracked ? ` · ${availableStock} ${product?.inventory?.unit || "units"}` : ""}
                  </Text>
                </View>
                {isLowStock && (
                  <View style={[styles.stockChip, styles.stockLow]}>
                    <MaterialIcons name="local-fire-department" size={17} color={C.amber700} />
                    <Text style={[styles.stockText, { color: C.amber700 }]}>
                      Only {availableStock} left
                    </Text>
                  </View>
                )}
              </>
            ) : (
              <View style={[styles.stockChip, styles.stockOut]}>
                <MaterialIcons name="remove-circle-outline" size={17} color={C.rose600} />
                <Text style={[styles.stockText, { color: C.rose600 }]}>Out of stock</Text>
              </View>
            )}
          </View>

          {/* INFO GRID */}
          <View style={styles.infoGrid}>
            {!!categoryNames && (
              <InfoCell icon="category" label="Category" value={categoryNames} />
            )}
            {!!brandNames && (
              <InfoCell icon="sell" label="Brand" value={brandNames} />
            )}
            <InfoCell
              icon="inventory-2"
              label="Availability"
              value={isAvailable ? "In stock" : "Out of stock"}
            />
            {isStockTracked && (
              <InfoCell
                icon="inventory"
                label="Available quantity"
                value={`${availableStock} ${product?.inventory?.unit || "units"}`}
              />
            )}
            {!!sku && (
              <InfoCell
                icon="qr-code-2"
                label="SKU"
                value={sku}
                action={
                  <Pressable onPress={copySku} hitSlop={8} accessibilityLabel="Copy SKU">
                    <MaterialIcons name="content-copy" size={15} color={C.slate400} />
                  </Pressable>
                }
              />
            )}
          </View>

          {/* TRUST STRIP */}
          {TRUST_ITEMS.length > 0 && (
            <View style={styles.trustRow}>
              {TRUST_ITEMS.map((t) => (
                <View key={t.label} style={styles.trustItem}>
                  <View style={styles.trustIcon}>
                    <MaterialIcons name={t.icon} size={18} color={C.brand600} />
                  </View>
                  <Text style={styles.trustText}>{t.label}</Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* TABS */}
        <View style={[styles.card, { marginTop: 12, padding: 0, overflow: "hidden" }]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.tabBar}
            contentContainerStyle={{ paddingHorizontal: 12, gap: 8, alignItems: "center" }}
          >
            {tabs.map(([value, label]) => (
              <TabButton
                key={value}
                label={label}
                active={activeTab === value}
                onPress={() => setSelectedTab(value)}
              />
            ))}
          </ScrollView>

          <View style={{ padding: 16 }}>
            {activeTab === "overview" && (
              <View>
                <Text style={styles.sectionTitle}>Product Overview</Text>
                <Text style={styles.overviewText}>
                  {longText || "No description available."}
                </Text>
              </View>
            )}

            {activeTab === "specifications" && <SpecificationsTable rows={specRows} />}

            {activeTab === "tax" && <SpecificationsTable rows={taxRows} />}

            {activeTab === "reviews" && (
              <ReviewSection
                initialReviews={product.reviews || []}
                initialRating={rating}
                initialTotal={reviewCount}
                onUpdateSummary={handleReviewSummaryUpdate}
              />
            )}
          </View>
        </View>

        {/* SIMILAR PRODUCTS */}
        {similarResult.seedId !== String(product.id) ? (
          <View style={styles.simSection}>
            <View style={styles.simHeader}>
              <View style={[styles.skel, { width: 170, height: 22 }]} />
            </View>
            <View style={styles.simGrid}>
              {Array.from({ length: 3 }).map((_, i) => (
                <View key={i} style={{ width: similarCardWidth }}>
                  <View style={[styles.skel, { width: "100%", aspectRatio: 1, borderRadius: 14 }]} />
                  <View style={{ paddingTop: 22, gap: 6 }}>
                    <View style={[styles.skel, { height: 16, width: "55%" }]} />
                    <View style={[styles.skel, { height: 12, width: "40%" }]} />
                    <View style={[styles.skel, { height: 14 }]} />
                    <View style={[styles.skel, { height: 14, width: "70%" }]} />
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : similarResult.products.length > 0 ? (
          <View style={styles.simSection}>
            <View style={styles.simHeader}>
              <View style={styles.simTitleWrap}>
                <View style={styles.simTitleBar} />
                <View>
                  <Text style={styles.simTitle}>Similar products</Text>
                  <Text style={styles.simSubtitle}>You may also like</Text>
                </View>
              </View>

              <Pressable
                onPress={() => router.push(ROUTES.products as Href)}
                style={styles.simViewAll}
                accessibilityRole="button"
              >
                <Text style={styles.simViewAllText}>View all</Text>
                <MaterialIcons name="arrow-forward" size={14} color={C.brand700} />
              </Pressable>
            </View>

            <View
              style={styles.simGrid}
              onLayout={(event) => setSimilarGridWidth(event.nativeEvent.layout.width)}
            >
              {similarResult.products.map((item, index) => (
                <SimilarCard
                  key={String(item?.id ?? index)}
                  item={item}
                  cardWidth={similarCardWidth}
                  cartQty={cartQtyMap.get(String(item?.id)) || 0}
                  busy={addingSimilarId === String(item.id)}
                  onOpen={() => router.push(ROUTES.product(item.id) as Href)}
                  onAdd={(origin) => handleAddSimilarToCart(item, origin)}
                  onQty={(qty) => handleSimilarQty(item, qty)}
                />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* STICKY BOTTOM BAR */}
      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 10 }]}>
        <View style={styles.bottomTopRow}>
          {/* Product cart me hai => stepper CART se sync (updateCartItem / removeCartItem).
              Cart me nahi hai => local quantity, Add to Cart pe wahi quantity add hoti hai. */}
          <View style={styles.qtyBox}>
            <Pressable
              onPress={() =>
                inCart
                  ? handleMainQty(mainCartQty - 1)
                  : setQuantity((v) => Math.max(1, v - 1))
              }
              disabled={minusDisabled}
              style={[styles.qtyBtn, minusDisabled && { opacity: 0.4 }]}
              accessibilityRole="button"
              accessibilityLabel={
                inCart && mainCartQty <= 1 ? "Remove from cart" : "Decrease quantity"
              }
            >
              <MaterialIcons
                name={inCart && mainCartQty <= 1 ? "delete-outline" : "remove"}
                size={18}
                color={inCart && mainCartQty <= 1 ? C.rose600 : C.slate800}
              />
            </Pressable>

            {inCart ? (
              <View style={styles.qtyValueBox}>
                {updatingMain ? (
                  <ActivityIndicator size="small" color={C.brand600} />
                ) : (
                  <Text style={styles.qtyValueText}>{mainCartQty}</Text>
                )}
              </View>
            ) : (
              <TextInput
                value={String(quantity)}
                keyboardType="number-pad"
                onChangeText={(text) => {
                  const n = Number(text.replace(/[^0-9]/g, "") || 1);
                  setQuantity(Math.min(maxQuantity, Math.max(1, n)));
                }}
                style={styles.qtyInput}
              />
            )}

            <Pressable
              onPress={() =>
                inCart
                  ? handleMainQty(mainCartQty + 1)
                  : setQuantity((v) => Math.min(maxQuantity, v + 1))
              }
              disabled={plusDisabled || !isAvailable}
              style={[styles.qtyBtn, (plusDisabled || !isAvailable) && { opacity: 0.4 }]}
              accessibilityRole="button"
              accessibilityLabel="Increase quantity"
            >
              <MaterialIcons name="add" size={18} color={C.slate800} />
            </Pressable>
          </View>

          <View style={styles.totalWrap}>
            <Text style={styles.totalLabel}>
              {inCart ? "In cart" : "Total"}
              {displayQty > 1 ? ` · ${displayQty} items` : ""}
            </Text>
            <Text style={styles.totalValue}>₹{formatPrice(totalPrice)}</Text>
          </View>
        </View>

        <View style={styles.bottomBtnRow}>
          <Pressable
            onPress={handleAddToCart}
            disabled={!isAvailable || addingToCart || updatingMain}
            style={[
              styles.btn,
              styles.btnOutline,
              styles.btnFlex,
              (!isAvailable || addingToCart || updatingMain) && styles.btnDisabled,
            ]}
          >
            {addingToCart ? (
              <ActivityIndicator size="small" color={C.brand700} />
            ) : (
              <MaterialIcons
                name={inCart ? "shopping-cart" : "add-shopping-cart"}
                size={19}
                color={C.brand700}
              />
            )}
            <Text style={styles.btnOutlineText}>
              {addingToCart ? "Adding..." : inCart ? "Go to Cart" : "Add to Cart"}
            </Text>
          </Pressable>

          <Pressable
            onPress={handleBuyNow}
            disabled={!isAvailable || addingToCart || updatingMain}
            style={[
              styles.btn,
              styles.btnPrimary,
              styles.btnFlex,
              (!isAvailable || addingToCart || updatingMain) && styles.btnDisabled,
            ]}
          >
            <MaterialIcons name="bolt" size={19} color={C.gold} />
            <Text style={styles.btnPrimaryText}>Buy Now</Text>
          </Pressable>
        </View>
      </View>

      {/* Blinkit style "View cart": sticky bottom bar ke theek upar FIXED,
          scroll nahi hota. Tap karne par cart page khulta hai. */}
      <FloatingCartBar bottomOffset={bottomBarHeight} />
    </SafeAreaView>
  );
}

/* =========================================================
   SIMILAR PRODUCT CARD  (Blinkit style)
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

function RatingStars({ value }: { value: number }) {
  return (
    <View style={{ flexDirection: "row" }}>
      {[1, 2, 3, 4, 5].map((i) => {
        const name: IconName =
          value >= i ? "star" : value >= i - 0.5 ? "star-half" : "star-border";
        return <MaterialIcons key={i} name={name} size={13} color={BK.star} />;
      })}
    </View>
  );
}

// ( − n + ) — ADD dabane ke baad dikhta hai
function SimilarStepper({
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
    <View style={styles.simStepper}>
      <Pressable
        onPress={onMinus}
        disabled={busy}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Decrease quantity"
        style={styles.simStepBtn}
      >
        <MaterialIcons name="remove" size={16} color="#fff" />
      </Pressable>

      <View style={styles.simStepValue}>
        {busy ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Text style={styles.simStepValueText}>{quantity}</Text>
        )}
      </View>

      <Pressable
        onPress={onPlus}
        disabled={busy || plusDisabled}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy || plusDisabled }}
        accessibilityLabel="Increase quantity"
        style={[styles.simStepBtn, plusDisabled && styles.simStepBtnDisabled]}
      >
        <MaterialIcons name="add" size={16} color="#fff" />
      </Pressable>
    </View>
  );
}

function SimilarCard({
  item,
  cardWidth,
  cartQty,
  busy,
  onOpen,
  onAdd,
  onQty,
}: {
  item: ProductData;
  cardWidth: number;
  cartQty: number;
  busy: boolean;
  onOpen: () => void;
  onAdd: (origin: CartAnimationOrigin) => void;
  onQty: (quantity: number) => void;
}) {
  const [failed, setFailed] = useState(false);
  const imageWrapRef = useRef<View>(null);

  const image = getImageUrl(item?.thumbnail?.url || item?.mainImage || item?.images?.[0]);

  const regular = Number(item?.general?.regularPrice || 0);
  const sale = Number(item?.general?.salePrice || 0);
  const price = sale > 0 && sale < regular ? sale : regular;
  const saved = regular > price ? regular - price : 0;

  // Backend getAvailableStock jaisa
  const stock = getAvailableStock(item);
  const inStock = stock === null || stock > 0;

  const stars = Number(item?.ratings || 0);
  const stockLeft = getStockLeft(item);
  const reviews = Number(item?.numOfReviews || 0);
  const disabled = !inStock || busy;

  const maxQty = getMaxQty(item);
  const plusDisabled = maxQty !== null && cartQty >= maxQty;
  // Stock khatam ho chuka ho to stepper nahi, SOLD OUT dikhega
  const showStepper = inStock && cartQty > 0;

  const handleAdd = () => {
    if (disabled) return;
    imageWrapRef.current?.measureInWindow((x, y, width, height) => {
      onAdd({
        x,
        y,
        width,
        height,
        imageUrl: image || undefined,
        productName: item?.productName,
      });
    });
  };

  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [
        styles.simCard,
        { width: cardWidth },
        pressed && { opacity: 0.85 },
      ]}
    >
      {/* IMAGE BOX + UNIT STRIP + ADD/STEPPER overlap */}
      <View style={styles.simBoxOuter}>
        <View style={styles.simBox}>
          <View ref={imageWrapRef} collapsable={false} style={styles.simImageWrap}>
            {image && !failed ? (
              <Image
                source={{ uri: image }}
                onError={() => setFailed(true)}
                resizeMode="contain"
                style={styles.simImage}
                accessibilityLabel={item?.productName}
              />
            ) : (
              <ImagePlaceholder size={36} />
            )}

            {!inStock && (
              <View style={styles.simSoldOut}>
                <Text style={styles.simSoldOutText}>Out of stock</Text>
              </View>
            )}
          </View>

          {/* "1 unit" / "0.5 kg" strip */}
          <View style={[styles.simUnitStrip, showStepper && { paddingRight: 80 }]}>
            <ProductQuantityBadge
              product={item}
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
          <View style={styles.simStepperWrap}>
            <SimilarStepper
              quantity={cartQty}
              busy={busy}
              plusDisabled={plusDisabled}
              onMinus={() => onQty(cartQty - 1)}
              onPlus={() => onQty(cartQty + 1)}
            />
          </View>
        ) : (
          <Pressable
            onPress={handleAdd}
            disabled={disabled}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={!inStock ? "Out of stock" : `Add ${item?.productName || "product"} to cart`}
            accessibilityState={{ disabled, busy }}
            style={({ pressed }) => [
              styles.simAddButton,
              !inStock && styles.simAddButtonDisabled,
              pressed && !disabled && styles.simAddButtonPressed,
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={BK.green} />
            ) : (
              <Text style={[styles.simAddButtonText, !inStock && { color: C.slate500 }]}>
                {inStock ? "ADD" : "SOLD OUT"}
              </Text>
            )}
          </Pressable>
        )}
      </View>

      {/* TEXT CONTENT */}
      <View style={styles.simBody}>
        <View style={styles.simPriceRow}>
          <Text style={styles.simPrice}>₹{formatPrice(price)}</Text>
          {regular > price && <Text style={styles.simStrike}>₹{formatPrice(regular)}</Text>}
        </View>

        {saved > 0 && (
          <View style={styles.simOfferWrap}>
            <Text style={styles.simOfferText}>₹{formatPrice(saved)} OFF</Text>
          </View>
        )}

        <Text style={styles.simName} numberOfLines={3}>
          {item?.productName || ""}
        </Text>

        {stars > 0 && (
          <View style={styles.simRatingRow}>
            <RatingStars value={stars} />
            {reviews > 0 && <Text style={styles.simReviewCount}>{reviews}</Text>}
          </View>
        )}

        {stockLeft !== null && <StockLeft count={stockLeft} />}
      </View>
    </Pressable>
  );
}

/* =========================================================
   SMALL COMPONENTS
========================================================= */

// Image na ho ya load fail ho to local icon (bahari URL par depend nahi)
function ImagePlaceholder({ size = 40 }: { size?: number }) {
  return (
    <View style={styles.placeholder}>
      <MaterialIcons name="image-not-supported" size={size} color={C.slate400} />
    </View>
  );
}

function ThumbnailButton({
  image,
  index,
  active,
  onPress,
}: {
  image: string;
  index: number;
  active: boolean;
  onPress: () => void;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={`Product thumbnail ${index + 1}`}
      style={[styles.thumb, active && styles.thumbActive]}
    >
      {failed ? (
        <ImagePlaceholder size={22} />
      ) : (
        <Image
          source={{ uri: image }}
          onError={() => setFailed(true)}
          resizeMode="contain"
          style={{ width: "100%", height: "100%" }}
        />
      )}
    </Pressable>
  );
}

function InfoCell({
  icon,
  label,
  value,
  action,
}: {
  icon: IconName;
  label: string;
  value: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.infoCell}>
      <View style={styles.infoIcon}>
        <MaterialIcons name={icon} size={18} color={C.brand600} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue} numberOfLines={1}>
          {value}
        </Text>
      </View>
      {action}
    </View>
  );
}

function TabButton({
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
      style={[styles.tabBtn, active && styles.tabBtnActive]}
      accessibilityRole="tab"
    >
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

function SpecificationsTable({ rows }: { rows: Row[] }) {
  const filtered = rows.filter(([, value]) => value);

  if (filtered.length === 0) {
    return <Text style={styles.overviewText}>No details available.</Text>;
  }

  return (
    <View style={styles.specTable}>
      {filtered.map(([label, value], index) => (
        <View
          key={label}
          style={[
            styles.specRow,
            index % 2 === 0 && { backgroundColor: C.slate50 },
            index !== filtered.length - 1 && styles.specRowBorder,
          ]}
        >
          <Text style={styles.specLabel}>{label}</Text>
          <Text style={styles.specValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

function ProductDetailsSkeleton() {
  return (
    <View style={styles.skelScreen}>
      <ActivityIndicator color={C.brand600} style={{ marginBottom: 12 }} />
      <View style={styles.skelBlock} />
    </View>
  );
}

/* =========================================================
   STYLES
========================================================= */

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  card: {
    borderRadius: 20,
    backgroundColor: C.white,
    padding: 16,
    borderWidth: 1,
    borderColor: C.line,
  },
  placeholder: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.slate100,
  },

  /* top bar */
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: C.bg,
  },
  iconBtn: {
    height: 40,
    width: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.slate200,
  },
  topBarCenter: { flex: 1 },
  topBarTitle: { fontSize: 15, fontWeight: "700", color: C.ink },
  topBarSub: { marginTop: 1, fontSize: 11, color: C.slate500 },

  /* error + skeleton */
  errorWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
    backgroundColor: C.bg,
  },
  errorCard: { width: "100%", maxWidth: 420, alignItems: "center", padding: 28 },
  errorIconWrap: {
    height: 72,
    width: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.rose50,
  },
  errorTitle: { marginTop: 16, fontSize: 20, fontWeight: "700", color: C.ink },
  errorText: { marginTop: 8, fontSize: 14, color: C.slate500, textAlign: "center" },
  skelScreen: { flex: 1, backgroundColor: C.bg, padding: 16 },
  skelBlock: { height: 520, borderRadius: 20, backgroundColor: C.white },
  skel: { borderRadius: 6, backgroundColor: C.slate100 },

  /* buttons */
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    paddingHorizontal: 18,
    height: 48,
  },
  btnFlex: { flex: 1 },
  btnDisabled: { opacity: 0.5 },
  btnPrimary: { backgroundColor: C.ink },
  btnPrimaryText: { fontSize: 14, fontWeight: "700", color: "#fff" },
  btnOutline: {
    backgroundColor: C.brand50,
    borderWidth: 1.5,
    borderColor: C.brand600,
  },
  btnOutlineText: { fontSize: 14, fontWeight: "700", color: C.brand700 },

  /* gallery */
  mainImageBox: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: 16,
    backgroundColor: C.slate50,
  },
  mainImage: { width: "100%", height: "100%" },
  saveTag: {
    position: "absolute",
    left: 12,
    top: 12,
    zIndex: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: C.brand600,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  saveTagText: { fontSize: 11, fontWeight: "800", color: "#fff", letterSpacing: 0.3 },
  heartBtn: {
    position: "absolute",
    right: 12,
    top: 12,
    zIndex: 30,
    height: 42,
    width: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 21,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.slate200,
    shadowColor: "#0f172a",
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  imgCounter: {
    position: "absolute",
    right: 12,
    bottom: 12,
    borderRadius: 999,
    backgroundColor: "rgba(17,17,17,0.65)",
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  imgCounterText: { fontSize: 11, fontWeight: "600", color: "#fff" },
  thumb: {
    height: 66,
    width: 66,
    overflow: "hidden",
    borderRadius: 12,
    borderWidth: 2,
    borderColor: C.slate200,
    backgroundColor: C.white,
    padding: 4,
  },
  thumbActive: { borderColor: C.brand600 },

  /* info */
  brandPill: {
    alignSelf: "flex-start",
    borderRadius: 999,
    backgroundColor: C.brand50,
    borderWidth: 1,
    borderColor: C.brand200,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  brandPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: C.brand700,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  title: {
    marginTop: 10,
    fontSize: 24,
    fontWeight: "700",
    lineHeight: 31,
    color: C.ink,
  },
  ratingRow: { marginTop: 10, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  ratingChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 8,
    backgroundColor: C.brand600,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  ratingChipText: { fontSize: 12, fontWeight: "700", color: "#fff" },
  ratingMeta: { fontSize: 13, color: C.slate500 },

  priceBox: {
    marginTop: 14,
    borderRadius: 16,
    backgroundColor: C.slate50,
    borderWidth: 1,
    borderColor: C.line,
    padding: 14,
  },
  priceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  price: { fontSize: 32, fontWeight: "800", color: C.ink },
  priceStrike: { fontSize: 16, color: C.slate400, textDecorationLine: "line-through" },
  offPill: {
    borderRadius: 999,
    backgroundColor: C.brand100,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  offPillText: { fontSize: 11, fontWeight: "800", color: C.brand700 },
  priceSaved: { marginTop: 6, fontSize: 12, fontWeight: "600", color: C.brand700 },

  desc: { marginTop: 14, fontSize: 14, lineHeight: 23, color: C.slate600 },

  stockRow: { marginTop: 14, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  stockChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  stockOk: { backgroundColor: C.brand50, borderColor: C.brand200 },
  stockLow: { backgroundColor: C.amber50, borderColor: "rgba(217,119,6,0.25)" },
  stockOut: { backgroundColor: C.rose50, borderColor: "#ffe4e6" },
  stockText: { fontSize: 13, fontWeight: "600" },

  infoGrid: { marginTop: 16, flexDirection: "row", flexWrap: "wrap", gap: 10 },
  infoCell: {
    width: "48%",
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  infoIcon: {
    height: 34,
    width: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.brand50,
  },
  infoLabel: { fontSize: 10, fontWeight: "600", color: C.slate400, textTransform: "uppercase", letterSpacing: 0.4 },
  infoValue: { marginTop: 2, fontSize: 12.5, fontWeight: "700", color: C.slate800 },

  trustRow: {
    marginTop: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: C.line,
    paddingTop: 16,
  },
  trustItem: { flex: 1, alignItems: "center", gap: 6 },
  trustIcon: {
    height: 38,
    width: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.brand50,
  },
  trustText: { fontSize: 11, fontWeight: "600", color: C.slate600, textAlign: "center" },

  /* tabs */
  tabBar: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 10 },
  tabBtn: {
    borderRadius: 999,
    backgroundColor: C.slate100,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  tabBtnActive: { backgroundColor: C.ink },
  tabText: { fontSize: 13, fontWeight: "600", color: C.slate600 },
  tabTextActive: { color: "#fff" },
  sectionTitle: { fontSize: 18, fontWeight: "700", color: C.ink },
  overviewText: { marginTop: 12, fontSize: 14, lineHeight: 24, color: C.slate600 },
  specTable: { overflow: "hidden", borderRadius: 14, borderWidth: 1, borderColor: C.slate200 },
  specRow: { flexDirection: "row" },
  specRowBorder: { borderBottomWidth: 1, borderBottomColor: C.slate200 },
  specLabel: {
    width: 135,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 13,
    fontWeight: "600",
    color: C.slate700,
  },
  specValue: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 13, color: C.slate600 },

  /* sticky bottom bar */
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: C.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 16,
    paddingTop: 12,
    shadowColor: "#111111",
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
  bottomTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  qtyBox: {
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.slate200,
    backgroundColor: C.slate50,
  },
  qtyBtn: { height: "100%", width: 40, alignItems: "center", justifyContent: "center" },
  qtyInput: {
    width: 40,
    height: "100%",
    textAlign: "center",
    fontSize: 15,
    fontWeight: "700",
    color: C.ink,
    padding: 0,
  },
  // Cart-synced quantity (read-only) — qtyInput jaisa hi size
  qtyValueBox: {
    width: 40,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  qtyValueText: { fontSize: 15, fontWeight: "700", color: C.ink },
  totalWrap: { alignItems: "flex-end" },
  totalLabel: { fontSize: 11, color: C.slate500, fontWeight: "600" },
  totalValue: { marginTop: 1, fontSize: 22, fontWeight: "800", color: C.ink },
  bottomBtnRow: { marginTop: 12, flexDirection: "row", gap: 10 },

  /* similar section */
  simSection: {
    marginTop: 12,
    borderRadius: 20,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.line,
    overflow: "hidden",
  },
  simHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 12,
  },
  simTitleWrap: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 },
  simTitleBar: { width: 4, height: 34, borderRadius: 2, backgroundColor: C.brand600 },
  simTitle: { fontSize: 19, fontWeight: "700", color: C.ink },
  simSubtitle: { marginTop: 2, fontSize: 12, color: C.slate500 },
  simViewAll: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: C.brand50,
    borderWidth: 1,
    borderColor: C.brand200,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  simViewAllText: { fontSize: 12, fontWeight: "700", color: C.brand700 },

  simGrid: {
    width: "100%",
    alignSelf: "stretch",
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 10,
    rowGap: 20,
    paddingHorizontal: 16,
    paddingBottom: 18,
  },

  /* similar card — Blinkit style */
  simCard: { backgroundColor: "transparent" },

  // outer wrapper: overflow visible so ADD button can hang outside the box
  simBoxOuter: { position: "relative" },
  simBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BK.boxBorder,
    backgroundColor: BK.imageBg,
    overflow: "hidden", // sirf image box rounded
  },
  simImageWrap: {
    aspectRatio: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: BK.imageBg,
    padding: 8,
  },
  simImage: { width: "100%", height: "100%" },
  simSoldOut: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  simSoldOutText: {
    fontSize: 11,
    fontWeight: "700",
    color: C.rose600,
    backgroundColor: C.rose50,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: "hidden",
  },
  simUnitStrip: {
    height: 34,
    justifyContent: "center",
    paddingLeft: 8,
    paddingRight: 58, // ADD button ke liye jagah
    backgroundColor: BK.stripBg,
    borderTopWidth: 1,
    borderTopColor: BK.boxBorder,
  },
  simAddButton: {
    position: "absolute",
    right: -3,
    bottom: -9,
    minWidth: 54,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    borderRadius: 9,
    borderWidth: 1.4,
    borderColor: BK.green,
    backgroundColor: BK.greenBg,
  },
  simAddButtonText: { fontSize: 13, fontWeight: "800", color: BK.greenText, letterSpacing: 0.3 },
  simAddButtonDisabled: { borderColor: C.slate300, backgroundColor: "#f4f2ec" },
  simAddButtonPressed: { backgroundColor: "#f6e9c3" },

  /* similar stepper ( − n + ) — ADD ki jagah */
  simStepperWrap: { position: "absolute", right: -3, bottom: -9 },
  simStepper: {
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 9,
    borderWidth: 1.4,
    borderColor: BK.green,
    backgroundColor: BK.green,
    overflow: "hidden",
  },
  simStepBtn: { width: 24, height: "100%", alignItems: "center", justifyContent: "center" },
  simStepBtnDisabled: { opacity: 0.4 },
  simStepValue: { minWidth: 20, alignItems: "center", justifyContent: "center" },
  simStepValueText: { fontSize: 13, fontWeight: "800", color: "#fff" },

  simBody: { paddingHorizontal: 1, paddingTop: 16 },
  simPrice: { fontSize: 17, fontWeight: "800", color: C.ink },
  simPriceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 5 },
  simStrike: {
    fontSize: 12,
    color: C.slate500,
    textDecorationLine: "line-through",
  },
  simOfferWrap: {
    alignSelf: "flex-start",
    marginTop: 3,
    borderBottomWidth: 1,
    borderBottomColor: BK.offText,
    borderStyle: "dashed",
  },
  simOfferText: { fontSize: 11, fontWeight: "700", color: BK.offText },
  simName: {
    marginTop: 4,
    fontSize: 13.5,
    fontWeight: "500",
    lineHeight: 19,
    color: C.ink,
  },
  simRatingRow: { marginTop: 6, flexDirection: "row", alignItems: "center", gap: 4 },
  simReviewCount: { fontSize: 11, color: C.slate500 },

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