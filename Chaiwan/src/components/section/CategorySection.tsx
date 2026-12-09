import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { router, type Href } from "expo-router";
import { ShoppingCart, ArrowRight, ImageOff, Minus, Plus } from "lucide-react-native";
import Toast from "react-native-toast-message";

import API from "../../utils/axiosInstance";
import {
  addToCart,
  updateCartItem,
  removeCartItem,
  fetchCart,
} from "../../redux/slices/cartSlice";
import ProductQuantityBadge from "./ProductQuantityBadge";
import { getProductAvailability } from "./productAvailability";
import {
  getRecommendedProducts,
  readRecentProductViews,
  recordProductView,
  subscribeToProductViews,
  type Product,
} from "./recommendations";
import { useCategory } from "../../context/CategoryContext";

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

const SECTION_LIMIT = 10;
const PAGE_SIZE = 100;
const COL_GAP = 10; // cards ke beech horizontal gap
const ROW_GAP = 22; // rows ke beech (ADD button overlap ke liye thoda zyada)

/* CHAI-WAN theme: navy and gold */
const C = {
  green: "#c99a2e",
  greenDark: "#a67c1a",
  greenSoft: "#fbf4e3",
  greenLine: "#ead8a4",
  navy: "#0b1b33",
  navyPressed: "#162a4a",
  ink: "#0b1b33",
  text: "#1f2937",
  muted: "#6b7280",
  faint: "#9ca3af",
  line: "#e5e7eb",
  bg: "#faf8f3",
  imageBg: "#faf8f3",
  amberBg: "#fff6dc",
  amberText: "#8a5a00",
  skel: "#eceef1",
};

/* Blinkit-style product card colors (logo gold) */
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

interface Category {
  id?: string | number;
  _id?: string | number;
  slug?: string;
  name?: string;
  label?: string;
  children?: Category[];
}

interface CatalogProduct extends Product {
  name?: string;
  thumbnail?: { url?: string };
  images?: Array<{ url?: string }>;
  brands?: Array<{
    id?: string | number;
    _id?: string | number;
    brandId?: string | number;
    name?: string;
  }>;
  categories?: Array<{ id?: string | number; _id?: string | number }>;
}

async function getAllCatalogProducts(): Promise<CatalogProduct[]> {
  const { data } = await API.get(`/product/all?page=1&limit=${PAGE_SIZE}`);
  const totalPages = Number(data?.totalPages || data?.pagination?.totalPages || 1);

  const rest = await Promise.all(
    Array.from({ length: Math.max(0, totalPages - 1) }, (_, i) =>
      API.get(`/product/all?page=${i + 2}&limit=${PAGE_SIZE}`)
    )
  );

  return [
    ...(Array.isArray(data?.products) ? data.products : []),
    ...rest.flatMap(({ data: pageData }) =>
      Array.isArray(pageData?.products) ? pageData.products : []
    ),
  ];
}

function getCategoryIds(category?: Category | null): string[] {
  if (!category) return [];

  const id = category.id ?? category._id;

  return [
    ...(id == null ? [] : [String(id)]),
    ...(Array.isArray(category.children)
      ? category.children.flatMap(getCategoryIds)
      : []),
  ];
}

function getImageUrl(relativeUrl?: string): string {
  if (!relativeUrl) return "";
  if (/^(https?:|data:)/i.test(relativeUrl)) return relativeUrl;

  return `${IMAGE_BASE}${relativeUrl.startsWith("/") ? "" : "/"}${relativeUrl}`;
}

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

// ---------- Stars ----------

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

// ---------- Stepper ( − 1 + ) — ADD dabane ke baad dikhta hai ----------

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
        onPress={onPlus}
        disabled={busy || plusDisabled}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy || plusDisabled }}
        accessibilityLabel="Increase quantity"
        style={[styles.stepBtn, plusDisabled && styles.stepBtnDisabled]}
      >
        <Plus size={15} color="#fff" strokeWidth={3} />
      </Pressable>
    </View>
  );
}

// ---------- Product card (Blinkit style) ----------
// - sirf image box rounded (image + unit strip)
// - ADD button box ke bottom-right corner par overlap
// - ADD dabane ke baad wahi jagah stepper ( − n + ) aa jata hai
// - text content bina border ke neeche

interface ProductCardProps {
  product: CatalogProduct;
  width: number;
  cartQty: number;
  busy: boolean;
  onPress: (product: CatalogProduct) => void;
  onAddToCart: (product: CatalogProduct) => void;
  onQty: (product: CatalogProduct, quantity: number) => void;
}

const ProductCard = memo(function ProductCard({
  product,
  width,
  cartQty,
  busy,
  onPress,
  onAddToCart,
  onQty,
}: ProductCardProps) {
  const name = product.productName || product.name || "Unnamed Product";
  const sale = product.general?.salePrice;
  const regular = product.general?.regularPrice;
  const price = Number(sale ?? regular ?? 0);

  const hasDiscount =
    sale != null &&
    regular != null &&
    Number(sale) < Number(regular);

  const savings = hasDiscount ? Number(regular) - price : 0;
  const { available: inStock } = getProductAvailability(product);

  const rawImg =
    getImageUrl(product.thumbnail?.url) ||
    getImageUrl(product.images?.[0]?.url);

  const [failedUrl, setFailedUrl] = useState("");
  const showImage = !!rawImg && failedUrl !== rawImg;

  const rating = Number(product.ratings) || 0;
  const stockLeft = getStockLeft(product);
  const reviews = Number(product.numOfReviews) || 0;
  const canAdd = inStock && !busy;

  const maxQty = getMaxQty(product);
  const plusDisabled = maxQty !== null && cartQty >= maxQty;
  // Stock khatam ho chuka ho to stepper nahi, SOLD OUT dikhega
  const showStepper = inStock && cartQty > 0;

  return (
    <Pressable
      onPress={() => onPress(product)}
      style={({ pressed }) => [styles.card, { width }, pressed && styles.cardPressed]}
      accessibilityRole="button"
      accessibilityLabel={name}
    >
      {/* IMAGE BOX + UNIT STRIP + ADD/STEPPER (overlap) */}
      <View style={styles.boxOuter}>
        <View style={styles.imageBox}>
          <View style={styles.imageWrap}>
            {showImage ? (
              <Image
                source={{ uri: rawImg }}
                style={styles.image}
                resizeMode="contain"
                onError={() => setFailedUrl(rawImg)}
                accessibilityLabel={name}
              />
            ) : (
              <View style={styles.imagePlaceholder}>
                <ImageOff size={30} color={C.faint} />
              </View>
            )}

            {!inStock && (
              <View style={styles.soldOverlay}>
                <View style={styles.soldPill}>
                  <Text style={styles.soldPillText}>Sold out</Text>
                </View>
              </View>
            )}
          </View>

          {/* "1 unit" / "0.5 kg" strip */}
          <View style={[styles.unitStrip, showStepper && { paddingRight: 70 }]}>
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
          <View style={styles.stepperWrap}>
            <CardStepper
              quantity={cartQty}
              busy={busy}
              plusDisabled={plusDisabled}
              onMinus={() => onQty(product, cartQty - 1)}
              onPlus={() => onQty(product, cartQty + 1)}
            />
          </View>
        ) : (
          <Pressable
            disabled={!canAdd}
            onPress={() => onAddToCart(product)}
            android_ripple={{ color: "rgba(184,134,11,0.25)" }}
            hitSlop={6}
            style={({ pressed }) => [
              styles.addButton,
              !inStock && styles.addButtonDisabled,
              pressed && canAdd && styles.addButtonPressed,
            ]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canAdd, busy }}
            accessibilityLabel={
              inStock ? `Add ${name} to cart` : `${name} is out of stock`
            }
          >
            {busy ? (
              <ActivityIndicator size="small" color={BK.green} />
            ) : (
              <Text
                style={[
                  styles.addButtonText,
                  !inStock && styles.addButtonTextDisabled,
                ]}
              >
                {inStock ? "ADD" : "SOLD OUT"}
              </Text>
            )}
          </Pressable>
        )}
      </View>

      {/* TEXT CONTENT */}
      <View style={styles.info}>
        <View style={styles.priceRow}>
          <Text style={styles.price} numberOfLines={1}>
            ₹{price.toLocaleString("en-IN")}
          </Text>

          {hasDiscount && (
            <Text style={styles.regularPrice} numberOfLines={1}>
              ₹{Number(regular).toLocaleString("en-IN")}
            </Text>
          )}
        </View>

        {hasDiscount && (
          <View style={styles.offWrap}>
            <Text style={styles.offText}>₹{savings.toLocaleString("en-IN")} OFF</Text>
          </View>
        )}

        <Text style={styles.name} numberOfLines={2}>
          {name}
        </Text>

        {rating > 0 && reviews > 0 && (
          <View style={styles.ratingRow}>
            <Stars value={rating} />
            <Text style={styles.reviews}>{reviews.toLocaleString("en-IN")}</Text>
          </View>
        )}

        {stockLeft !== null && <StockLeft count={stockLeft} />}
      </View>
    </Pressable>
  );
});

// ---------- Product grid section ----------

interface ProductRowSectionProps {
  title: string;
  description?: string;
  products: CatalogProduct[];
  cartQtyMap: Map<string, number>;
  busyId: string | null;
  onViewAll?: () => void;
  onPressProduct: (product: CatalogProduct) => void;
  onAddToCart: (product: CatalogProduct) => void;
  onQty: (product: CatalogProduct, quantity: number) => void;
}

function ProductRowSection({
  title,
  description = "Thoughtfully picked. Ready to make your day.",
  products,
  cartQtyMap,
  busyId,
  onViewAll,
  onPressProduct,
  onAddToCart,
  onQty,
}: ProductRowSectionProps) {
  const { width: screenWidth } = useWindowDimensions();
  const horizontalPadding = 16;
  const cardWidth = Math.floor(
    (screenWidth - horizontalPadding * 2 - COL_GAP * 2) / 3
  );

  const productRows: CatalogProduct[][] = [];
  for (let i = 0; i < products.length; i += 3) {
    productRows.push(products.slice(i, i + 3));
  }

  if (!products.length) return null;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionTitleWrap}>
          <View style={styles.titleRow}>
            <View style={styles.titleBar} />
            <Text style={styles.sectionTitle} numberOfLines={1}>
              {title}
            </Text>
          </View>

          <Text style={styles.sectionDescription} numberOfLines={2}>
            {description}
          </Text>
        </View>

        {onViewAll && (
          <Pressable
            onPress={onViewAll}
            android_ripple={{ color: "rgba(201,154,46,0.18)" }}
            style={styles.viewAll}
            accessibilityRole="button"
            accessibilityLabel={`View all ${title}`}
          >
            <Text style={styles.viewAllText}>View All</Text>
            <View style={styles.viewAllArrow}>
              <ArrowRight size={12} color="#fff" strokeWidth={2.6} />
            </View>
          </Pressable>
        )}
      </View>

      <View style={styles.grid}>
        {productRows.map((row, rowIndex) => (
          <View key={`row-${rowIndex}`} style={styles.gridRow}>
            {row.map((product) => {
              const id = String(product.id ?? product._id);
              return (
                <ProductCard
                  key={id}
                  product={product}
                  width={cardWidth}
                  cartQty={cartQtyMap.get(id) || 0}
                  busy={busyId === id}
                  onPress={onPressProduct}
                  onAddToCart={onAddToCart}
                  onQty={onQty}
                />
              );
            })}

            {row.length < 3 &&
              Array.from({ length: 3 - row.length }).map((_, index) => (
                <View
                  key={`empty-${rowIndex}-${index}`}
                  style={{ width: cardWidth }}
                />
              ))}
          </View>
        ))}
      </View>
    </View>
  );
}

// ---------- Loading skeleton ----------

function SkeletonRow() {
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = Math.floor((screenWidth - 32 - COL_GAP * 2) / 3);

  return (
    <View style={styles.section}>
      <View
        style={[
          styles.skel,
          { width: 170, height: 20, marginBottom: 8 },
        ]}
      />
      <View
        style={[
          styles.skel,
          { width: 230, height: 12, marginBottom: 16 },
        ]}
      />

      <View style={styles.gridRow}>
        {[0, 1, 2].map((index) => (
          <View key={index} style={{ width: cardWidth }}>
            <View style={[styles.imageBox, { borderColor: "transparent" }]}>
              <View style={[styles.imageWrap, { backgroundColor: C.skel }]} />
            </View>
            <View style={[styles.info, { gap: 8 }]}>
              <View style={[styles.skel, { width: "55%", height: 14 }]} />
              <View style={[styles.skel, { width: "90%", height: 12 }]} />
              <View style={[styles.skel, { width: "60%", height: 12 }]} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

// ---------- Screen ----------

export default function CategorySection() {
  const { setSlug } = useCategory();
  const dispatch = useDispatch<any>();

  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [parentCategories, setParentCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Jis product pe add/update chal raha hai (spinner + double-tap block)
  const [busyId, setBusyId] = useState<string | null>(null);
  const [recentViewIds, setRecentViewIds] = useState<string[]>([]);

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

  // Pehle se cart me jo items hain unka stepper bhi dikhe — isliye cart load karo.
  useEffect(() => {
    dispatch(fetchCart());
  }, [dispatch]);

  useEffect(() => {
    let active = true;

    readRecentProductViews().then((ids) => {
      if (active) setRecentViewIds(ids);
    });

    const subscription = subscribeToProductViews((ids) => {
      setRecentViewIds(ids);
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      setProducts(await getAllCatalogProducts());
    } catch (e) {
      console.error("Failed to load products:", e);
      setError("Failed to load products");
      Toast.show({ type: "error", text1: "Failed to load products" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    let active = true;

    API.get("/category/tree")
      .then(({ data }) => {
        if (active && data?.success) {
          setParentCategories(Array.isArray(data.data) ? data.data : []);
        }
      })
      .catch((e) => console.error("Failed to load parent categories:", e));

    return () => {
      active = false;
    };
  }, []);

  // ADD: cart me 1 quantity. Uske baad card pe stepper dikhega (cartQtyMap se).
  const handleAddToCart = useCallback(
    async (product: CatalogProduct) => {
      if (product?.id === undefined || busyId) return;

      // Backend jaisa stock check — out of stock cart me nahi jayega
      if (!getProductAvailability(product).available) {
        Toast.show({ type: "error", text1: "This product is currently out of stock" });
        return;
      }

      const id = String(product.id);
      try {
        setBusyId(id);
        const res: any = await dispatch(
          addToCart({ productId: product.id as any, quantity: 1 })
        ).unwrap();
        // Backend limit/stock cap hone par `notice` bhejta hai
        if (res?.notice) {
          Toast.show({
            type: "info",
            text1: typeof res.notice === "string" ? res.notice : res.notice?.message,
          });
        }
      } catch (err: any) {
        Toast.show({
          type: "error",
          text1: getErrorMessage(err, "Failed to add to cart"),
        });
      } finally {
        setBusyId((cur) => (cur === id ? null : cur));
      }
    },
    [dispatch, busyId]
  );

  // Stepper: absolute quantity bhejte hain (backend updateCartItem delta nahi leta).
  // quantity 0 => item cart se remove.
  const handleQty = useCallback(
    async (product: CatalogProduct, quantity: number) => {
      if (product?.id === undefined || quantity < 0 || busyId) return;

      const maxQty = getMaxQty(product);
      if (maxQty !== null && quantity > maxQty) {
        Toast.show({
          type: "info",
          text1:
            maxQty === getMaxPerCustomer(product)
              ? `This item has a limit of ${maxQty} per customer.`
              : `Only ${maxQty} left in stock.`,
        });
        return;
      }

      const id = String(product.id);
      try {
        setBusyId(id);
        if (quantity === 0) {
          await dispatch(removeCartItem(product.id as any)).unwrap();
        } else {
          const res: any = await dispatch(
            updateCartItem({ productId: product.id as any, quantity })
          ).unwrap();
          if (res?.notice) {
            Toast.show({
              type: "info",
              text1: typeof res.notice === "string" ? res.notice : res.notice?.message,
            });
          }
        }
      } catch (err: any) {
        Toast.show({
          type: "error",
          text1: getErrorMessage(err, "Couldn't update cart. Try again."),
        });
      } finally {
        setBusyId((cur) => (cur === id ? null : cur));
      }
    },
    [dispatch, busyId]
  );

  const handlePressProduct = useCallback((product: CatalogProduct) => {
    recordProductView(product.id);
    router.push({
      pathname: "/product/[id]",
      params: { id: String(product.id) },
    });
  }, []);

  const handleViewAll = useCallback((category: Category) => {
    if (category.slug) setSlug(category.slug);
  }, [setSlug]);

  const categorySections = useMemo(
    () =>
      parentCategories
        .map((category) => {
          const ids = new Set(getCategoryIds(category));
          const categoryProducts = products
            .filter((product) =>
              (product.categories ?? []).some((item) =>
                ids.has(String(item.id ?? item._id))
              )
            )
            .slice(0, SECTION_LIMIT);

          return { category, products: categoryProducts };
        })
        .filter((section) => section.products.length > 0),
    [parentCategories, products]
  );

  const recommendedProducts = useMemo(
    () =>
      getRecommendedProducts(
        products,
        recentViewIds,
        SECTION_LIMIT
      ) as CatalogProduct[],
    [products, recentViewIds]
  );

  const hasProducts = products.length > 0;

  if (loading) {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <SkeletonRow />
          <SkeletonRow />
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.center}>
        <View style={styles.stateIcon}>
          <ShoppingCart size={26} color="#dc2626" />
        </View>

        <Text style={styles.errorText}>{error}</Text>
        <Text style={styles.centerText}>
          Please check your connection and try again.
        </Text>

        <Pressable
          onPress={loadProducts}
          android_ripple={{ color: "rgba(201,154,46,0.3)" }}
          style={styles.retryButton}
          accessibilityRole="button"
        >
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  if (!hasProducts) {
    return (
      <View style={styles.center}>
        <View style={[styles.stateIcon, { backgroundColor: C.greenSoft }]}>
          <ShoppingCart size={26} color={C.green} />
        </View>

        <Text style={styles.emptyTitle}>No products available</Text>
        <Text style={styles.centerText}>
          There are no products available right now.
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
        {recommendedProducts.length > 0 && (
          <ProductRowSection
            title="Recommended for you"
            description={
              recentViewIds.length
                ? "Selected from categories and brands you’ve been exploring."
                : "Popular, well-rated products to start exploring."
            }
            products={recommendedProducts}
            cartQtyMap={cartQtyMap}
            busyId={busyId}
            onPressProduct={handlePressProduct}
            onAddToCart={handleAddToCart}
            onQty={handleQty}
          />
        )}

        {categorySections.map(({ category, products: categoryProducts }) => (
          <ProductRowSection
            key={String(category.id ?? category._id ?? category.slug)}
            title={category.label || category.name || "Shop by category"}
            products={categoryProducts}
            cartQtyMap={cartQtyMap}
            busyId={busyId}
            onViewAll={() => handleViewAll(category)}
            onPressProduct={handlePressProduct}
            onAddToCart={handleAddToCart}
            onQty={handleQty}
          />
        ))}
    </ScrollView>
  );
}

// ---------- Styles ----------

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  // neeche floating "View cart" bar (tabs layout me fixed) ke liye jagah
  content: { paddingTop: 8, paddingBottom: 110 },

  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
    gap: 10,
    backgroundColor: "#fff",
  },
  stateIcon: {
    height: 64,
    width: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fef2f2",
  },
  centerText: {
    fontSize: 14,
    color: C.muted,
    textAlign: "center",
  },
  errorText: { fontSize: 16, fontWeight: "700", color: C.ink },
  emptyTitle: { fontSize: 18, fontWeight: "800", color: C.ink },
  retryButton: {
    marginTop: 8,
    backgroundColor: C.navy,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
    overflow: "hidden",
  },
  retryText: { color: "#fff", fontSize: 14, fontWeight: "700" },

  section: {
    marginBottom: 14,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 14,
  },
  sectionTitleWrap: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  titleBar: {
    width: 4,
    height: 22,
    borderRadius: 2,
    backgroundColor: C.green,
  },
  sectionTitle: {
    flexShrink: 1,
    fontSize: 20,
    fontWeight: "800",
    color: C.ink,
    letterSpacing: -0.3,
  },
  sectionDescription: {
    marginTop: 4,
    paddingLeft: 12,
    fontSize: 12,
    lineHeight: 17,
    color: C.muted,
  },
  viewAll: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    height: 34,
    paddingLeft: 14,
    paddingRight: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.greenLine,
    backgroundColor: "#fff",
    overflow: "hidden",
  },
  viewAllText: {
    fontSize: 12,
    fontWeight: "700",
    color: C.greenDark,
  },
  viewAllArrow: {
    height: 24,
    width: 24,
    borderRadius: 12,
    backgroundColor: C.green,
    alignItems: "center",
    justifyContent: "center",
  },

  grid: { rowGap: ROW_GAP },
  gridRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    columnGap: COL_GAP,
  },

  /* card (Blinkit style) — no border / background / shadow */
  card: { backgroundColor: "transparent" },
  cardPressed: { opacity: 0.85 },

  // wrapper: overflow visible so ADD can hang outside the rounded box
  boxOuter: { position: "relative" },
  imageBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BK.boxBorder,
    backgroundColor: BK.boxBg,
    overflow: "hidden", // sirf image box rounded
  },
  imageWrap: {
    aspectRatio: 1,
    width: "100%",
    backgroundColor: BK.boxBg,
    padding: 6,
  },
  image: { width: "100%", height: "100%" },
  imagePlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  soldOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  soldPill: {
    borderRadius: 999,
    backgroundColor: "rgba(11,27,51,0.9)",
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  soldPillText: { fontSize: 9, fontWeight: "700", color: "#fff" },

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
  addButton: {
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
    overflow: "hidden",
  },
  addButtonText: {
    fontSize: 12,
    fontWeight: "800",
    color: BK.greenText,
    letterSpacing: 0.3,
  },
  addButtonTextDisabled: { color: C.faint },
  addButtonDisabled: {
    borderColor: C.line,
    backgroundColor: "#f4f2ec",
  },
  addButtonPressed: { backgroundColor: BK.greenPressed },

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

  info: { paddingHorizontal: 1, paddingTop: 16 },
  price: {
    fontSize: 16,
    fontWeight: "800",
    color: C.ink,
    letterSpacing: -0.2,
  },
  priceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 5 },
  regularPrice: {
    fontSize: 11,
    fontWeight: "500",
    color: C.muted,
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
  name: {
    marginTop: 4,
    minHeight: 32,
    fontSize: 12.5,
    fontWeight: "500",
    lineHeight: 16,
    color: C.ink,
  },
  ratingRow: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  reviews: { fontSize: 10.5, fontWeight: "500", color: C.muted },

  skel: { borderRadius: 6, backgroundColor: C.skel },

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