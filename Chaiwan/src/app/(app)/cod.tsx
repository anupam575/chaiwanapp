import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, type Href } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import { Ionicons } from "@expo/vector-icons";
import Toast from "react-native-toast-message";

import API from "../../utils/axiosInstance";
import { fetchCart } from "../../redux/slices/cartSlice";
import { fetchAddresses } from "../../redux/slices/addressSlice";

/* =========================================================
   CONFIG
========================================================= */

const TAX_RATE = 0.18;
const FREE_SHIPPING_MINIMUM = 500;
const FLAT_SHIPPING_FEE = 50;

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

const ROUTES = {
  home: "/shop",
  shipping: "/shipping",
  products: "/product",
  // Header/bottom nav me orders ka route /my-orders hai
  orders: "/my-orders",
  orderDetails: (id: Id) => `/order/${id}`,
  product: (id: Id) => `/product/${id}`,
} as const;

/* CHAI-WAN logo palette: white + black + gold */
const C = {
  bg: "#f4f2ec",
  white: "#ffffff",
  border: "#e2ddcf",
  borderSoft: "#eeebe1",
  soft: "#fbfaf6",
  ink: "#111111",
  body: "#403c33",
  muted: "#756f62",
  faint: "#a39c8c",
  gold: "#c2912a",
  goldDark: "#9a7019",
  goldSoft: "#fbf4e3",
  goldLine: "#ecd9a8",
  goldTint: "#fffaf0",
  red: "#c0392b",
  redSoft: "#fdeeee",
  warnBg: "#fff6e8",
  warnText: "#a65b00",
};

// Corner shape: 0 = sharp rectangle
const R = 0;

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");

/* =========================================================
   TYPES
========================================================= */

type Id = string | number;
type PageStage = "review" | "success";
type IconName = React.ComponentProps<typeof Ionicons>["name"];

interface ImageObject {
  url?: string;
  secure_url?: string;
  path?: string;
  src?: string;
}

type ImageValue = string | ImageObject | null | undefined;

interface Product {
  id?: Id;
  productName?: string;
  name?: string;
  mainImage?: ImageValue;
  images?: ImageValue[];
  thumbnail?: ImageValue;
  general?: { regularPrice?: number | string; salePrice?: number | string };
  regularPrice?: number | string;
  salePrice?: number | string;
  inventory?: { initialStock?: number; stock?: number };
  stock?: number;
}

interface CartItem {
  quantity?: number | string;
  product?: Product | null;
}

interface AddressLike {
  id?: Id;
  fullName?: string;
  name?: string;
  address?: string;
  addressLine1?: string;
  landmark?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  pinCode?: string;
  pincode?: string;
  postalCode?: string;
  country?: string;
  phoneNo?: string;
  phone?: string;
  mobile?: string;
}

interface ShippingState {
  selectedAddressId?: Id;
  shippingInfo?: (AddressLike & { selectedAddressId?: Id }) | null;
}

interface PlacedOrder {
  id?: Id;
  createdAt?: string;
  totalPrice?: number | string;
  shippingInfo?: AddressLike | null;
}

interface Pricing {
  itemsPrice: number;
  shippingPrice: number;
  taxPrice: number;
  totalPrice: number;
  quantity: number;
}

/* =========================================================
   HELPERS
========================================================= */

const formatPrice = (value: unknown): string =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function pickUrl(value: ImageValue): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value.url || value.secure_url || value.path || value.src || "";
}

const getRawImagePath = (item: CartItem): string => {
  const product = item?.product;
  return (
    pickUrl(product?.mainImage) ||
    pickUrl(product?.images?.[0]) ||
    pickUrl(product?.thumbnail) ||
    ""
  );
};

const resolveImageUrl = (path: string): string => {
  const value = path.trim().replace(/\\/g, "/").replace(/ /g, "%20");
  if (!value) return "";
  if (/^(https?:|data:)/i.test(value)) return value;
  return `${IMAGE_BASE}${value.startsWith("/") ? "" : "/"}${value}`;
};

const getProductPrice = (item: CartItem): number => {
  const product = item?.product;
  const regularPrice = Number(product?.general?.regularPrice || product?.regularPrice || 0);
  const salePrice = Number(product?.general?.salePrice || product?.salePrice || regularPrice);
  return salePrice > 0 ? salePrice : regularPrice;
};

const getStock = (item: CartItem): number =>
  Number(
    item?.product?.inventory?.initialStock ??
      item?.product?.inventory?.stock ??
      item?.product?.stock ??
      0,
  );

const getProductTitle = (product?: Product | null): string =>
  product?.productName || product?.name || "Product";

const getErrorMessage = (err: any, fallback: string): string =>
  err?.response?.data?.message || (typeof err === "string" ? err : "") || fallback;

let notificationHandlerSet = false;

/**
 * Order confirm hone par device ki default notification tone bajata hai.
 * expo-notifications yahin (lazy) load hota hai, file ke upar import nahi hai,
 * taaki native module fail ho to bhi screen crash / "missing default export" na ho.
 */
async function playOrderConfirmationSound(): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Notifications = require("expo-notifications");

    // Bina handler ke app khuli ho to notification ka sound/banner nahi aata
    if (!notificationHandlerSet) {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldPlaySound: true,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      });
      notificationHandlerSet = true;
    }

    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) {
      permission = await Notifications.requestPermissionsAsync();
    }
    if (!permission.granted) return;

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("order-confirmation", {
        name: "Order confirmations",
        importance: Notifications.AndroidImportance.HIGH,
        sound: "default",
        vibrationPattern: [0, 180, 100, 180],
      });
    }

    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Order placed successfully",
        body: "Your order has been confirmed.",
        sound: "default",
        data: { type: "order-confirmation" },
      },
      trigger: null,
    });
  } catch (error) {
    console.warn("Order confirmation sound unavailable:", error);
  }
}

/* =========================================================
   ANIMATION PRIMITIVES
========================================================= */

/** Fade + slide-up on mount (staggered with `delay`). */
function FadeInUp({
  children,
  delay = 0,
  distance = 20,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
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
      style={[
        style,
        {
          opacity: v,
          transform: [
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Pressable that gently scales down on press. */
function ScalePressable({
  children,
  style,
  onPress,
  disabled,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  disabled?: boolean;
}) {
  const scale = useRef(new Animated.Value(1)).current;

  const to = (value: number) =>
    Animated.spring(scale, { toValue: value, speed: 40, bounciness: 6, useNativeDriver: true }).start();

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

/* =========================================================
   SCREEN
========================================================= */

export default function CODCheckoutScreen() {
  const dispatch = useDispatch<any>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const cartItems: CartItem[] = useSelector((state: any) => state.cart?.cart?.items) || [];

  const shippingState: ShippingState = useSelector((state: any) => state.shipping) || {};

  const selectedAddressId: Id | "" =
    shippingState.selectedAddressId ||
    shippingState.shippingInfo?.selectedAddressId ||
    shippingState.shippingInfo?.id ||
    "";

  const shippingSnapshot = shippingState.shippingInfo || null;

  const addressSlice = useSelector((state: any) => state.address) || {};
  const addresses: AddressLike[] = addressSlice.addresses ?? [];
  const addressLoading: boolean = addressSlice.loading ?? false;

  const [loading, setLoading] = useState(false);
  const [pageStage, setPageStage] = useState<PageStage>("review");
  const [placedOrder, setPlacedOrder] = useState<PlacedOrder | null>(null);
  const [showItems, setShowItems] = useState(true);
  const [confirmationChecked, setConfirmationChecked] = useState(false);

  // shake animation for the confirmation row
  const shake = useRef(new Animated.Value(0)).current;
  const runShake = () =>
    Animated.sequence(
      [9, -9, 6, -6, 0].map((toValue) =>
        Animated.timing(shake, { toValue, duration: 55, useNativeDriver: true }),
      ),
    ).start();

  useEffect(() => {
    if (!addresses.length) dispatch(fetchAddresses());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, addresses.length]);

  const selectedAddress = useMemo<AddressLike | null>(() => {
    const fromAddressSlice = addresses.find(
      (address) => String(address?.id) === String(selectedAddressId),
    );

    if (fromAddressSlice) return fromAddressSlice;

    if (shippingSnapshot?.address && shippingSnapshot?.city && shippingSnapshot?.pinCode) {
      return shippingSnapshot;
    }

    return null;
  }, [addresses, selectedAddressId, shippingSnapshot]);

  useEffect(() => {
    if (
      !addressLoading &&
      addresses.length &&
      !selectedAddress &&
      !shippingSnapshot?.address &&
      pageStage === "review"
    ) {
      Toast.show({ type: "error", text1: "Please select a delivery address first." });
      router.replace(ROUTES.shipping as Href);
    }
  }, [addressLoading, addresses.length, selectedAddress, shippingSnapshot, pageStage, router]);

  const availableCartItems = useMemo(
    () =>
      cartItems.filter(
        (item) => item?.product && getStock(item) > 0 && Number(item?.quantity || 0) > 0,
      ),
    [cartItems],
  );

  const unavailableCartItems = useMemo(
    () =>
      cartItems.filter(
        (item) => !item?.product || getStock(item) <= 0 || Number(item?.quantity || 0) <= 0,
      ),
    [cartItems],
  );

  const pricing = useMemo<Pricing>(() => {
    const itemsPrice = availableCartItems.reduce(
      (total, item) => total + getProductPrice(item) * Number(item?.quantity || 0),
      0,
    );

    const shippingPrice = itemsPrice > FREE_SHIPPING_MINIMUM ? 0 : FLAT_SHIPPING_FEE;
    const taxPrice = Number((itemsPrice * TAX_RATE).toFixed(2));
    const totalPrice = Number((itemsPrice + taxPrice + shippingPrice).toFixed(2));
    const quantity = availableCartItems.reduce(
      (total, item) => total + Number(item?.quantity || 0),
      0,
    );

    return { itemsPrice, shippingPrice, taxPrice, totalPrice, quantity };
  }, [availableCartItems]);

  /* =========================================================
     PLACE ORDER
  ========================================================= */

  const handlePlaceOrder = async () => {
    if (!availableCartItems.length) {
      Toast.show({ type: "error", text1: "No available products found in your cart." });
      return;
    }

    if (!selectedAddress) {
      Toast.show({ type: "error", text1: "Please select a delivery address." });
      router.push(ROUTES.shipping as Href);
      return;
    }

    if (!selectedAddress.id) {
      Toast.show({
        type: "error",
        text1: "Please save your delivery address before placing the order.",
      });
      router.push(ROUTES.shipping as Href);
      return;
    }

    if (!confirmationChecked) {
      runShake();
      Toast.show({
        type: "error",
        text1: "Please confirm that your address and order details are correct.",
      });
      return;
    }

    try {
      setLoading(true);

      const orderData = {
        addressId: selectedAddress.id,
        orderItems: availableCartItems.map((item) => ({
          name: getProductTitle(item.product),
          quantity: Number(item.quantity || 0),
          image: getRawImagePath(item),
          price: getProductPrice(item),
          product: item.product?.id,
        })),
        paymentInfo: {
          id: `COD_${Date.now()}`,
          status: "Cash on Delivery",
          method: "COD",
        },
        itemsPrice: pricing.itemsPrice,
        taxPrice: pricing.taxPrice,
        shippingPrice: pricing.shippingPrice,
        totalPrice: pricing.totalPrice,
      };

      const response = await API.post("/order/new", orderData);
      const order = response?.data?.order || response?.data?.data || response?.data;

      setPlacedOrder({
        ...order,
        id: order?.id || response?.data?.orderId || response?.data?.id,
        createdAt: order?.createdAt || new Date().toISOString(),
        totalPrice: order?.totalPrice || pricing.totalPrice,
        shippingInfo: order?.shippingInfo || null,
      });

      // Success animation/sound tabhi trigger hota hai jab API order confirm kare.
      setPageStage("success");

      void playOrderConfirmationSound();

      await dispatch(fetchCart());
    } catch (err: any) {
      Toast.show({
        type: "error",
        text1: getErrorMessage(err, "Failed to place order. Some products may be unavailable."),
      });
      dispatch(fetchCart());
    } finally {
      setLoading(false);
    }
  };

  if (addressLoading && !selectedAddress) {
    return (
      <View style={styles.screen}>
        <StatusBar barStyle="dark-content" backgroundColor={C.white} />
        <Header topInset={insets.top} activeStep={3} title="Review order" subtitle="Loading details…" />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.gold} />
        </View>
      </View>
    );
  }

  if (pageStage === "success") {
    return (
      <OrderSuccessView
        order={placedOrder}
        topInset={insets.top}
        bottomInset={insets.bottom}
        onContinueShopping={() => router.replace(ROUTES.products as Href)}
        onViewOrder={() => {
          if (placedOrder?.id !== undefined) {
            router.replace(ROUTES.orderDetails(placedOrder.id) as Href);
          }
        }}
        onViewAllOrders={() => router.replace(ROUTES.orders as Href)}
      />
    );
  }

  const placeDisabled = loading || !availableCartItems.length || !selectedAddress;

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" backgroundColor={C.white} />

      <Header
        topInset={insets.top}
        activeStep={3}
        title="Review order"
        subtitle="Step 3 of 3 · Cash on Delivery"
        onBack={() => (router.canGoBack() ? router.back() : router.push(ROUTES.home as Href))}
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {/* Shipping address */}
        <FadeInUp delay={60}>
          <Panel
            icon="location-outline"
            title="Delivery address"
            actionLabel="Change"
            onAction={() => router.push(ROUTES.shipping as Href)}
          >
            {selectedAddress ? (
              <AddressDetails address={selectedAddress} />
            ) : (
              <View style={styles.errorNote}>
                <Ionicons name="alert-circle" size={18} color={C.red} />
                <Text style={styles.errorNoteText}>No delivery address selected.</Text>
              </View>
            )}
          </Panel>
        </FadeInUp>

        {/* Payment */}
        <FadeInUp delay={120}>
          <Panel
            icon="wallet-outline"
            title="Payment method"
            actionLabel="Change"
            onAction={() => router.push(ROUTES.shipping as Href)}
          >
            <View style={styles.codBox}>
              <View style={styles.codIcon}>
                <Ionicons name="cash-outline" size={22} color={C.gold} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.codTitle}>Cash on Delivery</Text>
                <Text style={styles.codSub}>Pay with cash when your package arrives.</Text>
              </View>
              <View style={styles.codCheck}>
                <Ionicons name="checkmark" size={14} color="#fff" />
              </View>
            </View>

            <View style={styles.noteBox}>
              <Ionicons name="information-circle-outline" size={18} color={C.goldDark} />
              <Text style={styles.noteText}>
                Please keep the exact amount ready. The delivery agent may not always have change.
              </Text>
            </View>
          </Panel>
        </FadeInUp>

        {/* Items */}
        <FadeInUp delay={180}>
          <View style={styles.panel}>
            <ItemsToggle
              open={showItems}
              count={pricing.quantity}
              onPress={() => setShowItems((current) => !current)}
            />

            {(showItems || unavailableCartItems.length > 0) && (
              <View style={styles.itemsBody}>
                {showItems &&
                  availableCartItems.map((item, index) => (
                    <OrderItemRow
                      key={String(item?.product?.id ?? index)}
                      item={item}
                      last={index === availableCartItems.length - 1}
                      onOpen={() => {
                        if (item?.product?.id !== undefined) {
                          router.push(ROUTES.product(item.product.id) as Href);
                        }
                      }}
                    />
                  ))}

                {unavailableCartItems.length > 0 && (
                  <View style={styles.warnBox}>
                    <Ionicons name="warning-outline" size={18} color={C.warnText} />
                    <Text style={styles.warnText}>
                      {unavailableCartItems.length} unavailable product
                      {unavailableCartItems.length === 1 ? "" : "s"} will not be included in this order.
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </FadeInUp>

        {/* Delivery info */}
        <FadeInUp delay={240}>
          <View style={styles.infoRow}>
            <InfoCell icon="time-outline" title="Delivery" value="3–5 days" />
            <InfoCell icon="cash-outline" title="Payment" value="On delivery" divider />
            <InfoCell icon="document-text-outline" title="Invoice" value="GST invoice" divider />
          </View>
        </FadeInUp>

        {/* Summary */}
        <FadeInUp delay={300}>
          <Panel icon="receipt-outline" title="Order summary">
            <View style={styles.table}>
              <SummaryRow label={`Items (${pricing.quantity})`} value={formatPrice(pricing.itemsPrice)} />
              <SummaryRow label="GST (18%)" value={formatPrice(pricing.taxPrice)} />
              <SummaryRow
                label="Delivery"
                value={pricing.shippingPrice === 0 ? "FREE" : formatPrice(pricing.shippingPrice)}
                positive={pricing.shippingPrice === 0}
              />
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Total payable</Text>
                <Text style={styles.totalValue}>{formatPrice(pricing.totalPrice)}</Text>
              </View>
            </View>

            {pricing.shippingPrice === 0 && pricing.itemsPrice > 0 && (
              <View style={styles.savingBox}>
                <Ionicons name="gift-outline" size={16} color={C.goldDark} />
                <Text style={styles.savingText}>You're getting free delivery on this order</Text>
              </View>
            )}
          </Panel>
        </FadeInUp>

        <FadeInUp delay={360}>
          <View style={styles.secureRow}>
            <Ionicons name="shield-checkmark-outline" size={16} color={C.goldDark} />
            <Text style={styles.secureText}>Your order and delivery details are sent securely.</Text>
          </View>
          <Text style={styles.legal}>
            By placing your order, you agree to our privacy notice and conditions of use.
          </Text>
        </FadeInUp>
      </ScrollView>

      {/* ---------- Footer: confirm + place order ---------- */}
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <Animated.View style={{ transform: [{ translateX: shake }] }}>
          <ConfirmRow
            checked={confirmationChecked}
            disabled={loading}
            onToggle={() => setConfirmationChecked((current) => !current)}
          />
        </Animated.View>

        <View style={styles.footerMain}>
          <View>
            <Text style={styles.footerLabel}>TOTAL PAYABLE</Text>
            <Text style={styles.footerValue}>{formatPrice(pricing.totalPrice)}</Text>
          </View>

          <View style={{ flex: 1 }}>
            <ScalePressable
              onPress={handlePlaceOrder}
              disabled={placeDisabled}
              style={[
                styles.primaryBtn,
                !confirmationChecked && styles.primaryBtnIdle,
                placeDisabled && !loading && { opacity: 0.5 },
              ]}
            >
              {loading ? (
                <ActivityIndicator size="small" color={C.gold} />
              ) : (
                <Ionicons name="bag-check-outline" size={19} color={C.gold} />
              )}
              <Text style={styles.primaryBtnText}>{loading ? "Placing order…" : "Place order"}</Text>
            </ScalePressable>
          </View>
        </View>
      </View>
    </View>
  );
}

/* =========================================================
   SUCCESS VIEW
========================================================= */

function OrderSuccessView({
  order,
  topInset,
  bottomInset,
  onContinueShopping,
  onViewOrder,
  onViewAllOrders,
}: {
  order: PlacedOrder | null;
  topInset: number;
  bottomInset: number;
  onContinueShopping: () => void;
  onViewOrder: () => void;
  onViewAllOrders: () => void;
}) {
  const box = useRef(new Animated.Value(0)).current;
  const dot = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const boxIn = Animated.spring(box, {
      toValue: 1,
      speed: 10,
      bounciness: 12,
      useNativeDriver: true,
    });
    const dotLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(dot, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(dot, { toValue: 0, duration: 700, useNativeDriver: true }),
      ]),
    );

    boxIn.start();
    dotLoop.start();

    return () => {
      boxIn.stop();
      dotLoop.stop();
    };
  }, [box, dot]);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={C.ink} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: Math.max(bottomInset, 16) + 16 }}
      >
        <View style={[styles.successHero, { paddingTop: topInset + 28 }]}>
          <Animated.View
            style={[
              styles.successBox,
              {
                opacity: box,
                transform: [{ scale: box.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }],
              },
            ]}
          >
            <Ionicons name="checkmark" size={48} color={C.ink} />
          </Animated.View>

          <Text style={styles.successTitle}>Order placed!</Text>
          <Text style={styles.successSub}>
            Thank you. Your Cash on Delivery order has been confirmed.
          </Text>

          <View style={styles.orderTag}>
            <Ionicons name="receipt-outline" size={14} color={C.gold} />
            <Text style={styles.orderTagText}>#{String(order?.id ?? "Pending").toUpperCase()}</Text>
          </View>
        </View>

        <View style={styles.content}>
          <FadeInUp delay={200}>
            <View style={styles.infoRow}>
              <InfoCell icon="cash-outline" title="Payment" value="Cash on Delivery" />
              <InfoCell icon="pricetag-outline" title="Order total" value={formatPrice(order?.totalPrice)} divider />
            </View>
          </FadeInUp>

          <FadeInUp delay={280}>
            <Panel icon="time-outline" title="What happens next?">
              <TimelineStep title="Order confirmed" description="We have received your order." state="done" dot={dot} />
              <TimelineStep title="Preparing shipment" description="Your products will be packed." state="active" dot={dot} />
              <TimelineStep title="Out for delivery" description="Our agent brings your package." state="todo" dot={dot} />
              <TimelineStep title="Pay on delivery" description="Pay in cash when it arrives." state="todo" dot={dot} last />
            </Panel>
          </FadeInUp>

          {!!order?.shippingInfo && (
            <FadeInUp delay={360}>
              <Panel icon="location-outline" title="Delivering to">
                <AddressDetails address={order.shippingInfo} />
              </Panel>
            </FadeInUp>
          )}

          <FadeInUp delay={440}>
            <View style={{ gap: 10 }}>
              <ScalePressable
                onPress={onViewOrder}
                disabled={order?.id === undefined}
                style={[styles.primaryBtn, order?.id === undefined && { opacity: 0.5 }]}
              >
                <Ionicons name="cube-outline" size={19} color={C.gold} />
                <Text style={styles.primaryBtnText}>View order details</Text>
              </ScalePressable>

              <ScalePressable onPress={onViewAllOrders} style={styles.outlineBtn}>
                <Ionicons name="list-outline" size={19} color={C.ink} />
                <Text style={styles.outlineBtnText}>View all orders</Text>
              </ScalePressable>

              <ScalePressable onPress={onContinueShopping} style={styles.ghostBtn}>
                <Text style={styles.ghostBtnText}>Continue shopping</Text>
              </ScalePressable>
            </View>
          </FadeInUp>
        </View>
      </ScrollView>

      <Confetti />
    </View>
  );
}

/* =========================================================
   CONFETTI
========================================================= */

const CONFETTI_COLORS = ["#c2912a", "#e6c35c", "#111111", "#f5b301", "#d4a62a", "#8a6410"];

function Confetti() {
  const particles = useRef(
    Array.from({ length: 26 }, (_, i) => ({
      x: Math.random() * SCREEN_W,
      size: 6 + Math.random() * 6,
      delay: Math.random() * 700,
      duration: 2000 + Math.random() * 1600,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      rotate: Math.random() * 360,
      drift: (Math.random() - 0.5) * 80,
      anim: new Animated.Value(0),
    })),
  ).current;

  useEffect(() => {
    const animations = particles.map((p) =>
      Animated.timing(p.anim, {
        toValue: 1,
        duration: p.duration,
        delay: p.delay,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    );
    animations.forEach((a) => a.start());
    return () => animations.forEach((a) => a.stop());
  }, [particles]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {particles.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: "absolute",
            top: -24,
            left: p.x,
            width: p.size,
            height: p.size * 1.6,
            backgroundColor: p.color,
            opacity: p.anim.interpolate({
              inputRange: [0, 0.08, 0.85, 1],
              outputRange: [0, 1, 1, 0],
            }),
            transform: [
              { translateY: p.anim.interpolate({ inputRange: [0, 1], outputRange: [0, SCREEN_H * 0.75] }) },
              { translateX: p.anim.interpolate({ inputRange: [0, 1], outputRange: [0, p.drift] }) },
              {
                rotate: p.anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [`${p.rotate}deg`, `${p.rotate + 540}deg`],
                }),
              },
            ],
          }}
        />
      ))}
    </View>
  );
}

/* =========================================================
   SMALL COMPONENTS
========================================================= */

const STEPS = ["Cart", "Address", "Confirm"];

function Header({
  topInset,
  activeStep,
  title,
  subtitle,
  onBack,
}: {
  topInset: number;
  activeStep: number;
  title: string;
  subtitle: string;
  onBack?: () => void;
}) {
  return (
    <View style={[styles.header, { paddingTop: topInset + 8 }]}>
      <View style={styles.headerRow}>
        {onBack && (
          <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn} accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={20} color={C.ink} />
          </Pressable>
        )}

        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{title}</Text>
          <Text style={styles.headerSub}>{subtitle}</Text>
        </View>

        <View style={styles.secureTag}>
          <Ionicons name="lock-closed" size={12} color={C.gold} />
          <Text style={styles.secureTagText}>SECURE</Text>
        </View>
      </View>

      <View style={styles.stepper}>
        {STEPS.map((label, index) => {
          const done = index + 1 < activeStep;
          const active = index + 1 === activeStep;
          return (
            <View key={label} style={{ flex: 1 }}>
              <View style={[styles.stepBar, done && { backgroundColor: C.gold }, active && { backgroundColor: C.ink }]} />
              <View style={styles.stepLabelRow}>
                {done ? (
                  <Ionicons name="checkmark" size={14} color={C.goldDark} />
                ) : (
                  <Text style={[styles.stepLabel, active && styles.stepLabelOn]}>{index + 1}.</Text>
                )}
                <Text style={[styles.stepLabel, (done || active) && styles.stepLabelOn]}>{label}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Panel({
  icon,
  title,
  actionLabel,
  onAction,
  children,
}: {
  icon: IconName;
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.panel}>
      <View style={styles.panelHead}>
        <View style={styles.headIcon}>
          <Ionicons name={icon} size={15} color={C.gold} />
        </View>
        <Text style={styles.panelTitle}>{title}</Text>
        {!!actionLabel && (
          <Pressable onPress={onAction} hitSlop={8} style={styles.changeBtn}>
            <Text style={styles.changeText}>{actionLabel}</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.panelBody}>{children}</View>
    </View>
  );
}

function ItemsToggle({ open, count, onPress }: { open: boolean; count: number; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={styles.panelHead}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
    >
      <View style={styles.headIcon}>
        <Ionicons name="bag-handle-outline" size={15} color={C.gold} />
      </View>
      <Text style={styles.panelTitle}>Items ({count})</Text>
      <Text style={styles.toggleText}>{open ? "Hide" : "Show"}</Text>
      <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={C.goldDark} />
    </Pressable>
  );
}

function ProductThumb({ uri, size = 68 }: { uri: string; size?: number }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  return (
    <View style={[styles.thumb, { width: size, height: size }]}>
      {uri && !failed ? (
        <Image source={{ uri }} resizeMode="contain" onError={() => setFailed(true)} style={styles.thumbImg} />
      ) : (
        <Ionicons name="image-outline" size={24} color={C.faint} />
      )}
    </View>
  );
}

function OrderItemRow({ item, last, onOpen }: { item: CartItem; last: boolean; onOpen: () => void }) {
  const quantity = Number(item?.quantity || 0);
  const price = getProductPrice(item);

  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [styles.itemRow, !last && styles.itemRowBorder, pressed && { opacity: 0.85 }]}
    >
      <ProductThumb uri={resolveImageUrl(getRawImagePath(item))} />

      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.itemName} numberOfLines={2}>
          {getProductTitle(item?.product)}
        </Text>
        <Text style={styles.itemUnit}>
          Qty {quantity} × {formatPrice(price)}
        </Text>
        <Text style={styles.stockText}>In stock</Text>
      </View>

      <Text style={styles.itemTotal}>{formatPrice(price * quantity)}</Text>
    </Pressable>
  );
}

function AddressDetails({ address }: { address: AddressLike }) {
  const line2 = address?.landmark || address?.addressLine2;
  const phone = address?.phoneNo || address?.phone || address?.mobile;

  return (
    <View>
      <Text style={styles.addressName}>{address?.fullName || address?.name || "Customer"}</Text>

      <Text style={styles.addressText}>
        {address?.address || address?.addressLine1}
        {line2 ? `, ${line2}` : ""}
        {"\n"}
        {address?.city}
        {address?.state ? `, ${address.state}` : ""}{" "}
        {address?.pinCode || address?.pincode || address?.postalCode}
        {"\n"}
        {address?.country === "IN" ? "India" : address?.country || "India"}
      </Text>

      {!!phone && (
        <View style={styles.addressPhone}>
          <Ionicons name="call-outline" size={14} color={C.goldDark} />
          <Text style={styles.addressPhoneText}>+91 {phone}</Text>
        </View>
      )}
    </View>
  );
}

function SummaryRow({ label, value, positive = false }: { label: string; value: string; positive?: boolean }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={[styles.summaryValue, positive && { color: C.goldDark, fontWeight: "800" }]}>{value}</Text>
    </View>
  );
}

function InfoCell({
  icon,
  title,
  value,
  divider,
}: {
  icon: IconName;
  title: string;
  value: string;
  divider?: boolean;
}) {
  return (
    <View style={[styles.infoCell, divider && styles.infoDivider]}>
      <Ionicons name={icon} size={20} color={C.goldDark} />
      <Text style={styles.infoTitle}>{title}</Text>
      <Text style={styles.infoValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

function ConfirmRow({
  checked,
  disabled,
  onToggle,
}: {
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <Pressable
      onPress={onToggle}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={[styles.confirmRow, checked && styles.confirmRowOn]}
    >
      <View style={[styles.checkbox, checked && styles.checkboxOn]}>
        {checked && <Ionicons name="checkmark" size={15} color="#fff" />}
      </View>
      <Text style={styles.confirmText}>
        I have reviewed the delivery address, products and payable amount.
      </Text>
    </Pressable>
  );
}

function TimelineStep({
  title,
  description,
  state,
  dot,
  last = false,
}: {
  title: string;
  description: string;
  state: "done" | "active" | "todo";
  dot: Animated.Value;
  last?: boolean;
}) {
  return (
    <View style={styles.tlRow}>
      <View style={styles.tlLeft}>
        <View
          style={[
            styles.tlBox,
            state === "done" && { backgroundColor: C.gold, borderColor: C.gold },
            state === "active" && { borderColor: C.ink },
          ]}
        >
          {state === "done" && <Ionicons name="checkmark" size={14} color="#fff" />}
          {state === "active" && (
            <Animated.View
              style={[styles.tlPulse, { opacity: dot.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }]}
            />
          )}
        </View>
        {!last && <View style={[styles.tlLine, state === "done" && { backgroundColor: C.gold }]} />}
      </View>

      <View style={{ flex: 1, paddingBottom: last ? 0 : 18 }}>
        <Text style={[styles.tlTitle, state === "todo" && { color: C.muted }]}>{title}</Text>
        <Text style={styles.tlDesc}>{description}</Text>
      </View>
    </View>
  );
}

/* =========================================================
   STYLES
========================================================= */

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 12, paddingBottom: 20, gap: 12 },

  /* header */
  header: {
    backgroundColor: C.white,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { fontSize: 19, fontWeight: "800", color: C.ink },
  headerSub: { marginTop: 1, fontSize: 12, color: C.muted },
  secureTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: R,
    backgroundColor: C.ink,
  },
  secureTagText: { fontSize: 10.5, fontWeight: "800", color: "#fff", letterSpacing: 0.8 },
  stepper: { marginTop: 12, flexDirection: "row", gap: 4 },
  stepBar: { height: 4, backgroundColor: C.borderSoft },
  stepLabelRow: { marginTop: 6, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  stepLabel: { fontSize: 12, fontWeight: "600", color: C.faint },
  stepLabelOn: { color: C.ink, fontWeight: "800" },

  /* panels */
  panel: { backgroundColor: C.white, borderRadius: R, borderWidth: 1, borderColor: C.border },
  panelHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: C.borderSoft,
  },
  headIcon: {
    width: 26,
    height: 26,
    borderRadius: R,
    backgroundColor: C.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  panelTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: "800",
    color: C.ink,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  panelBody: { padding: 12 },
  changeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.gold,
    backgroundColor: C.goldSoft,
  },
  changeText: { fontSize: 12, fontWeight: "800", color: C.goldDark },
  toggleText: { fontSize: 12, fontWeight: "800", color: C.goldDark },

  /* address */
  addressName: { fontSize: 15, fontWeight: "800", color: C.ink },
  addressText: { marginTop: 4, fontSize: 13.5, lineHeight: 21, color: C.body },
  addressPhone: {
    marginTop: 10,
    paddingTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: C.borderSoft,
  },
  addressPhoneText: { fontSize: 13, fontWeight: "700", color: C.body },
  errorNote: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, backgroundColor: C.redSoft },
  errorNoteText: { flex: 1, fontSize: 13, color: C.red },

  /* payment */
  codBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.gold,
    backgroundColor: C.goldTint,
  },
  codIcon: {
    width: 44,
    height: 44,
    borderRadius: R,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.ink,
  },
  codTitle: { fontSize: 14.5, fontWeight: "800", color: C.ink },
  codSub: { marginTop: 2, fontSize: 12, color: C.muted },
  codCheck: {
    width: 22,
    height: 22,
    borderRadius: R,
    backgroundColor: C.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  noteBox: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 10,
    borderLeftWidth: 4,
    borderLeftColor: C.gold,
    backgroundColor: C.soft,
  },
  noteText: { flex: 1, fontSize: 12, lineHeight: 18, color: C.muted },

  /* items */
  itemsBody: { paddingHorizontal: 12, paddingBottom: 4 },
  itemRow: { flexDirection: "row", gap: 12, paddingVertical: 12 },
  itemRowBorder: { borderBottomWidth: 1, borderBottomColor: C.borderSoft },
  thumb: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: R,
    backgroundColor: C.soft,
    borderWidth: 1,
    borderColor: C.border,
  },
  thumbImg: { width: "88%", height: "88%" },
  itemName: { fontSize: 14, fontWeight: "700", lineHeight: 19, color: C.ink },
  itemUnit: { marginTop: 4, fontSize: 12.5, color: C.muted },
  stockText: { marginTop: 4, fontSize: 11, fontWeight: "800", color: C.goldDark },
  itemTotal: { fontSize: 14, fontWeight: "800", color: C.ink },
  warnBox: {
    marginVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    backgroundColor: C.warnBg,
  },
  warnText: { flex: 1, fontSize: 12, lineHeight: 18, color: C.warnText },

  /* info cells */
  infoRow: { flexDirection: "row", backgroundColor: C.white, borderRadius: R, borderWidth: 1, borderColor: C.border },
  infoCell: { flex: 1, alignItems: "center", paddingVertical: 12, paddingHorizontal: 6 },
  infoDivider: { borderLeftWidth: 1, borderLeftColor: C.borderSoft },
  infoTitle: {
    marginTop: 6,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: C.faint,
  },
  infoValue: { marginTop: 2, fontSize: 12.5, fontWeight: "800", color: C.ink, textAlign: "center" },

  /* summary */
  table: { borderRadius: R, borderWidth: 1, borderColor: C.border },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: C.borderSoft,
  },
  summaryLabel: { fontSize: 13.5, color: C.muted },
  summaryValue: { fontSize: 13.5, fontWeight: "700", color: C.ink },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    backgroundColor: C.ink,
  },
  totalLabel: { fontSize: 14, fontWeight: "800", color: "#fff" },
  totalValue: { fontSize: 19, fontWeight: "800", color: C.gold },
  savingBox: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: C.goldLine,
    backgroundColor: C.goldSoft,
  },
  savingText: { flex: 1, fontSize: 12, fontWeight: "700", color: C.goldDark },

  secureRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  secureText: { fontSize: 12, color: C.muted },
  legal: { marginTop: 6, textAlign: "center", fontSize: 11, lineHeight: 16, color: C.faint },

  /* footer */
  footer: {
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 10,
    backgroundColor: C.white,
    borderTopWidth: 1,
    borderTopColor: C.border,
    elevation: 8,
  },
  confirmRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.soft,
  },
  confirmRowOn: { borderColor: C.gold, backgroundColor: C.goldTint },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: R,
    borderWidth: 1.5,
    borderColor: "#c9c5b8",
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxOn: { backgroundColor: C.gold, borderColor: C.gold },
  confirmText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "600", color: C.body },
  footerMain: { flexDirection: "row", alignItems: "center", gap: 14 },
  footerLabel: { fontSize: 10, fontWeight: "800", color: C.muted, letterSpacing: 0.6 },
  footerValue: { fontSize: 19, fontWeight: "800", color: C.ink },

  /* buttons */
  primaryBtn: {
    height: 52,
    borderRadius: R,
    backgroundColor: C.ink,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnIdle: { backgroundColor: "#4a4a48" },
  primaryBtnText: { fontSize: 15, fontWeight: "800", color: "#fff" },
  outlineBtn: {
    height: 52,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.ink,
    backgroundColor: C.white,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  outlineBtnText: { fontSize: 15, fontWeight: "800", color: C.ink },
  ghostBtn: { height: 44, alignItems: "center", justifyContent: "center" },
  ghostBtnText: { fontSize: 14, fontWeight: "700", color: C.goldDark },

  /* success */
  successHero: {
    alignItems: "center",
    backgroundColor: C.ink,
    paddingBottom: 28,
    paddingHorizontal: 24,
    borderBottomWidth: 4,
    borderBottomColor: C.gold,
  },
  successBox: {
    width: 84,
    height: 84,
    marginBottom: 16,
    borderRadius: R,
    backgroundColor: C.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  successTitle: { fontSize: 26, fontWeight: "800", color: "#fff" },
  successSub: { marginTop: 6, fontSize: 14, lineHeight: 21, textAlign: "center", color: "#cfc9ba" },
  orderTag: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.gold,
  },
  orderTagText: { fontSize: 13, fontWeight: "800", letterSpacing: 0.6, color: "#fff" },

  /* timeline */
  tlRow: { flexDirection: "row", gap: 12 },
  tlLeft: { alignItems: "center", width: 26 },
  tlBox: {
    width: 26,
    height: 26,
    borderRadius: R,
    borderWidth: 2,
    borderColor: C.border,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  tlPulse: { width: 10, height: 10, backgroundColor: C.ink },
  tlLine: { flex: 1, width: 2, marginVertical: 2, backgroundColor: C.border },
  tlTitle: { fontSize: 14, fontWeight: "800", color: C.ink },
  tlDesc: { marginTop: 2, fontSize: 12, lineHeight: 18, color: C.muted },
});